const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');

const dbModulePath = require.resolve('../config/database');
const fileStorage = require('../utils/fileStorage');

function restoreModule(modPath) {
  delete require.cache[modPath];
}

describe('File Storage & Evidence Freshness Unit Tests', () => {
  it('validates MIME + magic bytes, writes safely, resolves paths, and cleans up', () => {
    const validPdf = {
      originalname: 'dpdp-policy.pdf',
      mimetype: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n%Test Policy\n1 0 obj\n<<>>\nendobj\n%%EOF'),
      size: 48,
    };

    const meta = fileStorage.persistUploadedFile({
      file: validPdf,
      category: 'qa-unit-test',
      tenantId: 9999,
      rules: fileStorage.POLICY_DOC_RULES,
    });

    assert.ok(meta.storagePath.startsWith('qa-unit-test/tenant_9999/'));
    assert.equal(meta.mimeType, 'application/pdf');
    assert.equal(meta.checksumSha256.length, 64);

    const resolved = fileStorage.resolveSafeStoragePath(meta.storagePath);
    assert.ok(resolved && fs.existsSync(resolved));

    // Path traversal blocked
    assert.equal(fileStorage.resolveSafeStoragePath('../../.env'), null);

    fileStorage.removeStoredFile(meta.storagePath);
    assert.equal(fs.existsSync(resolved), false);
  });

  it('rejects unsupported file extensions and spoofed PDF magic bytes', () => {
    assert.throws(
      () =>
        fileStorage.persistUploadedFile({
          file: {
            originalname: 'malware.exe',
            mimetype: 'application/octet-stream',
            buffer: Buffer.from('MZ\x90\x00'),
            size: 4,
          },
          category: 'qa-unit-test',
          tenantId: 9999,
          rules: fileStorage.POLICY_DOC_RULES,
        }),
      (err) => err.status === 400
    );

    assert.throws(
      () =>
        fileStorage.persistUploadedFile({
          file: {
            originalname: 'fake.pdf',
            mimetype: 'application/pdf',
            buffer: Buffer.from('NOT-A-PDF-HEADER'),
            size: 16,
          },
          category: 'qa-unit-test',
          tenantId: 9999,
          rules: fileStorage.POLICY_DOC_RULES,
        }),
      (err) => err.status === 400
    );
  });

  it('rejects files larger than 10 MB', () => {
    assert.throws(
      () =>
        fileStorage.persistUploadedFile({
          file: {
            originalname: 'huge.txt',
            mimetype: 'text/plain',
            buffer: Buffer.alloc(10),
            size: 10 * 1024 * 1024 + 1,
          },
          category: 'qa-unit-test',
          tenantId: 9999,
          rules: fileStorage.POLICY_DOC_RULES,
        }),
      (err) => err.status === 413
    );
  });

  it('computes evidence freshness states accurately (VALID, EXPIRING_SOON, EXPIRED, REVOKED)', () => {
    const { computeEvidenceFreshness } = require('../services/complianceAutomationService');

    const past = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10);
    const soon = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    const future = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);

    assert.equal(computeEvidenceFreshness(past, 'VALID'), 'EXPIRED');
    assert.equal(computeEvidenceFreshness(soon, 'VALID'), 'EXPIRING_SOON');
    assert.equal(computeEvidenceFreshness(future, 'VALID'), 'VALID');
    assert.equal(computeEvidenceFreshness(null, 'VALID'), 'VALID');
    assert.equal(computeEvidenceFreshness(future, 'REVOKED'), 'REVOKED');
  });
});

describe('Policy Workflow & Compliance Routes RBAC + Immutability Tests', () => {
  let server;
  let baseUrl;
  let policyState;
  let versionState;
  let historyState;

  const SECRET = process.env.JWT_SECRET || 'trustsphere_dev_jwt_secret_key_2026_super_secure!';

  function signUser(userId, roleCode, tenantId = 1) {
    const activeSecret = process.env.JWT_SECRET || SECRET;
    return jwt.sign({ userId, tenantId, email: `${roleCode.toLowerCase()}@t${tenantId}.invalid` }, activeSecret, { expiresIn: '1h' });
  }

  function makeRole(userId) {
    if (Number(userId) === 10) return [{ code: 'AUDITOR' }];
    if (Number(userId) === 20) return [{ code: 'POLICY_MGR' }];
    if (Number(userId) === 30) return [{ code: 'SYSTEM_ADMIN' }];
    return [];
  }

  function installStub() {
    const conn = {
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      query: async (sql, params) => stubQuery(sql, params),
    };

    async function stubQuery(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim();

      if (q.includes('FROM user_roles ur JOIN roles r')) {
        return [makeRole(params[0])];
      }
      if (q.includes('FROM users WHERE id = ? AND tenant_id = ?')) {
        return Number(params[1]) === 1 ? [[{ id: Number(params[0]), first_name: 'QA', last_name: 'User', email: 'qa@t1.invalid' }]] : [[]];
      }
      if (q.includes('FROM policy_versions') && q.includes('WHERE') && q.includes('id = ?') && q.includes('tenant_id = ?') && !q.startsWith('UPDATE')) {
        return versionState ? [[versionState]] : [[]];
      }
      if (q.includes('FROM policies p') && q.includes('WHERE p.id = ? AND p.tenant_id = ?')) {
        return policyState ? [[policyState]] : [[]];
      }
      if (q.startsWith('UPDATE policies SET')) {
        if (q.includes("status = 'SUBMITTED_FOR_REVIEW'")) policyState.status = 'SUBMITTED_FOR_REVIEW';
        else if (q.includes("status = 'UNDER_REVIEW'")) policyState.status = 'UNDER_REVIEW';
        else if (q.includes("status = 'REJECTED'")) {
          policyState.status = 'REJECTED';
          policyState.rejection_reason = params[1];
        } else if (q.includes("status = 'APPROVED'")) {
          policyState.status = 'APPROVED';
          if (versionState) versionState.status = 'APPROVED';
        } else if (q.includes("status = 'PUBLISHED'")) {
          policyState.status = 'PUBLISHED';
          if (versionState) versionState.status = 'PUBLISHED';
        }
        return [{ affectedRows: 1 }];
      }
      if (q.startsWith('SELECT id FROM policy_versions WHERE policy_id = ?')) {
        return versionState ? [[{ id: versionState.id }]] : [[]];
      }
      if (q.startsWith('UPDATE policy_versions SET')) {
        return [{ affectedRows: 1 }];
      }
      if (q.startsWith('INSERT INTO policy_audit_history')) {
        historyState.push({ action: params[3], from_status: params[4], to_status: params[5] });
        return [{ insertId: historyState.length }];
      }
      if (q.startsWith('INSERT INTO user_notifications')) {
        return [{ insertId: 1 }];
      }
      if (q.startsWith('INSERT INTO system_audit_logs')) {
        return [{ insertId: 1 }];
      }
      if (q.startsWith('SELECT * FROM compliance_controls')) {
        return [[]];
      }
      return [[]];
    }

    require.cache[dbModulePath] = {
      id: dbModulePath,
      filename: dbModulePath,
      loaded: true,
      exports: {
        query: stubQuery,
        getConnection: async () => conn,
      },
    };
  }

  beforeEach(() => {
    policyState = {
      id: 77,
      tenant_id: 1,
      policy_code: 'POL-UT-77',
      title: 'Unit Test Privacy Policy',
      policy_type: 'PRIVACY',
      owner_id: 20,
      owner_name: 'Policy Mgr',
      status: 'DRAFT',
      current_version_id: 501,
    };
    versionState = {
      id: 501,
      tenant_id: 1,
      policy_id: 77,
      version_number: '1.0',
      version_label: 'v1.0 Draft',
      status: 'DRAFT',
      approved_at: null,
      published_at: null,
      is_current: 0,
    };
    historyState = [];
  });

  before(async () => {
    installStub();
    [
      '../services/notificationService',
      '../services/policyService',
      '../controllers/policyController',
      '../routes/policyRoutes',
      '../routes/policyVersionRoutes',
      '../services/complianceAutomationService',
      '../controllers/complianceAutomationController',
      '../routes/complianceRoutes',
    ].forEach((rel) => restoreModule(require.resolve(rel)));

    const app = express();
    app.use(express.json());
    app.use('/api/policies', require('../routes/policyRoutes'));
    app.use('/api/policy-versions', require('../routes/policyVersionRoutes'));
    app.use('/api/compliance', require('../routes/complianceRoutes'));
    app.use(require('../middleware/errorMiddleware').safeErrorHandler);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    restoreModule(dbModulePath);
  });

  it('blocks AUDITOR (read-only) from mutating policy workflow, versions, documents, and compliance controls', async () => {
    const auditorToken = signUser(10, 'AUDITOR');

    const submitRes = await fetch(`${baseUrl}/api/policies/77/submit-review`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auditorToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(submitRes.status, 403);

    const startRes = await fetch(`${baseUrl}/api/policies/77/start-review`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auditorToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(startRes.status, 403);

    const approveRes = await fetch(`${baseUrl}/api/policies/77/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auditorToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(approveRes.status, 403);

    const evalRes = await fetch(`${baseUrl}/api/compliance/controls/evaluate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auditorToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(evalRes.status, 403);

    const seedRes = await fetch(`${baseUrl}/api/compliance/controls/seed-dpdp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auditorToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(seedRes.status, 403);
  });

  it('enforces full lifecycle transitions and blocks overwriting approved/published versions', async () => {
    const mgrToken = signUser(20, 'POLICY_MGR');

    // Cannot publish straight from DRAFT
    const badPub = await fetch(`${baseUrl}/api/policies/77/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${mgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(badPub.status, 400);

    // DRAFT -> SUBMITTED_FOR_REVIEW
    const sub = await fetch(`${baseUrl}/api/policies/77/submit-review`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${mgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewer_id: 30, approver_id: 30, comments: 'Ready for privacy review' }),
    });
    assert.equal(sub.status, 200);
    assert.equal(policyState.status, 'SUBMITTED_FOR_REVIEW');

    // SUBMITTED_FOR_REVIEW -> UNDER_REVIEW
    const start = await fetch(`${baseUrl}/api/policies/77/start-review`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${mgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ comments: 'Inspecting clauses' }),
    });
    assert.equal(start.status, 200);
    assert.equal(policyState.status, 'UNDER_REVIEW');

    // Reject requires reason
    const badReject = await fetch(`${baseUrl}/api/policies/77/reject`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${mgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ rejection_reason: '' }),
    });
    assert.equal(badReject.status, 400);

    // UNDER_REVIEW -> REJECTED
    const reject = await fetch(`${baseUrl}/api/policies/77/reject`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${mgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ rejection_reason: 'Clarify retention duration' }),
    });
    assert.equal(reject.status, 200);
    assert.equal(policyState.status, 'REJECTED');

    // Re-submit REJECTED -> SUBMITTED_FOR_REVIEW -> APPROVED -> PUBLISHED
    const resub = await fetch(`${baseUrl}/api/policies/77/submit-review`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${mgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ comments: 'Added retention timeline' }),
    });
    assert.equal(resub.status, 200);

    const approve = await fetch(`${baseUrl}/api/policies/77/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${mgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ approval_comments: 'Approved by DPO' }),
    });
    assert.equal(approve.status, 200);
    assert.equal(policyState.status, 'APPROVED');

    // Cannot overwrite approved version
    versionState.approved_at = '2026-12-30T00:00:00.000Z';
    const overwriteRes = await fetch(`${baseUrl}/api/policy-versions/501`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${mgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'Tampered content' }),
    });
    assert.equal(overwriteRes.status, 400);

    // APPROVED -> PUBLISHED
    const pub = await fetch(`${baseUrl}/api/policies/77/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${mgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ comments: 'Effective today' }),
    });
    assert.equal(pub.status, 200);
    assert.equal(policyState.status, 'PUBLISHED');
    assert.ok(historyState.some((h) => h.action === 'REJECTED'));
    assert.ok(historyState.some((h) => h.action === 'APPROVED'));
    assert.ok(historyState.some((h) => h.action === 'PUBLISHED'));
  });
});
