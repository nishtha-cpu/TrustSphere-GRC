const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const express = require('express');
const jwt = require('jsonwebtoken');

const dbModulePath = require.resolve('../config/database');
const fileStorage = require('../utils/fileStorage');
const bank = require('../data/prayogbharti_tprm_v2_bank.json');

describe('PrayogBharti Official TPRM V2.0 Question Bank & File Storage', () => {
  it('contains all 109 sequential questions across 18 exact sections with Evidence Expected and option sets', () => {
    assert.equal(bank.template_code, 'PRAYOGBHARTI_TPRA');
    assert.equal(bank.version, '2.0');
    assert.equal(bank.organisation, 'PrayogBharti Foundation');
    assert.equal(bank.sections.length, 18);
    assert.equal(bank.questions.length, 109);

    const expectedSectionCounts = [6, 8, 4, 3, 13, 10, 3, 7, 3, 10, 4, 5, 6, 14, 4, 2, 2, 5];
    assert.deepEqual(
      bank.sections.map((s) => s.question_count),
      expectedSectionCounts
    );
    assert.equal(
      expectedSectionCounts.reduce((a, b) => a + b, 0),
      109
    );

    const numbers = bank.questions.map((q) => q.question_number);
    assert.deepEqual(
      numbers,
      Array.from({ length: 109 }, (_, i) => i + 1)
    );

    for (const q of bank.questions) {
      assert.ok(q.question_text && q.question_text.length > 10, `Q${q.question_number} missing wording`);
      assert.ok(q.evidence_expected && q.evidence_expected.length > 2, `Q${q.question_number} missing evidence_expected`);
      assert.deepEqual(q.status_options, ['Yes', 'No', 'Partial', 'Not Applicable']);
      assert.deepEqual(q.risk_rating_options, ['High', 'Medium', 'Low', 'No Risk']);
    }
  });

  it('validates TPRM evidence files safely and blocks invalid extensions, spoofed PDF headers, oversized files, and traversal', () => {
    const meta = fileStorage.persistUploadedFile({
      file: {
        originalname: 'iso27001-cert.pdf',
        mimetype: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4\n%Valid Cert\n%%EOF'),
        size: 26,
      },
      category: 'tprm-unit-test',
      tenantId: 8888,
    });
    assert.ok(meta.storagePath.startsWith('tprm-unit-test/tenant_8888/'));
    assert.equal(fileStorage.resolveSafeStoragePath('../../.env'), null);
    fileStorage.removeStoredFile(meta.storagePath);

    assert.throws(
      () =>
        fileStorage.persistUploadedFile({
          file: {
            originalname: 'script.exe',
            mimetype: 'application/octet-stream',
            buffer: Buffer.from('MZ\x90\x00'),
            size: 4,
          },
          category: 'tprm-unit-test',
          tenantId: 8888,
        }),
      (err) => err.status === 400
    );

    assert.throws(
      () =>
        fileStorage.persistUploadedFile({
          file: {
            originalname: 'spoof.pdf',
            mimetype: 'application/pdf',
            buffer: Buffer.from('NOT_A_PDF'),
            size: 9,
          },
          category: 'tprm-unit-test',
          tenantId: 8888,
        }),
      (err) => err.status === 400
    );

    assert.throws(
      () =>
        fileStorage.persistUploadedFile({
          file: {
            originalname: 'oversize.txt',
            mimetype: 'text/plain',
            buffer: Buffer.alloc(10),
            size: 10 * 1024 * 1024 + 5,
          },
          category: 'tprm-unit-test',
          tenantId: 8888,
        }),
      (err) => err.status === 413
    );
  });
});

describe('TPRM V2.0 Authorization, Vendor Isolation & Locked Question Bank Security', () => {
  let server;
  let baseUrl;
  let assessmentRow;

  const SECRET = process.env.JWT_SECRET || 'trustsphere_dev_jwt_secret_key_2026_super_secure!';

  function sign(userId, email, tenantId = 1) {
    return jwt.sign({ userId, tenantId, email }, SECRET, { expiresIn: '1h' });
  }

  function rolesForUser(userId) {
    if (Number(userId) === 10) return [{ code: 'RISK_MANAGER' }];
    if (Number(userId) === 20) return [{ code: 'AUDITOR' }];
    return []; // User 30 (assigned vendor) and User 31 (other vendor) have no internal role
  }

  beforeEach(() => {
    assessmentRow = {
      id: 500,
      tenant_id: 1,
      assessment_number: 'TPRA-500',
      vendor_id: 7,
      vendor_name: 'Cloud Vendor',
      vendor_code: 'VEND-7',
      vendor_type: 'SAAS',
      vendor_contact_email: 'vendor@ext.invalid',
      vendor_risk_classification: 'MEDIUM',
      assessment_mode: 'QUESTIONNAIRE_V2',
      questionnaire_version_id: 1,
      vendor_respondent_user_id: 30,
      vendor_respondent_email: 'vendor30@ext.invalid',
      status: 'SHARED_WITH_VENDOR',
      template_code: 'PRAYOGBHARTI_TPRA',
      version_label: '2.0',
      is_official: 1,
    };
  });

  before(async () => {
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
        return [rolesForUser(params[0])];
      }
      if (q.includes('FROM tprm_questionnaire_versions WHERE id = ?')) {
        return [[{ id: 1, tenant_id: null, template_code: 'PRAYOGBHARTI_TPRA', version_label: '2.0', is_official: 1, is_locked: 1 }]];
      }
      if (q.includes('FROM tprm_assessments a JOIN vendors v')) {
        return Number(params[0]) === 500 && Number(params[1]) === 1 ? [[assessmentRow]] : [[]];
      }
      if (q.startsWith('SELECT * FROM tprm_assessments WHERE id = ? AND tenant_id = ?')) {
        return Number(params[0]) === 500 && Number(params[1]) === 1 ? [[assessmentRow]] : [[]];
      }
      if (q.startsWith('SELECT * FROM tprm_questionnaire_sections')) return [[]];
      if (q.startsWith('SELECT * FROM tprm_questionnaire_questions')) return [[]];
      if (q.startsWith('SELECT * FROM tprm_assessment_responses')) return [[]];
      if (q.startsWith('SELECT qe.* FROM tprm_question_evidence')) return [[]];
      if (q.startsWith('SELECT h.*')) return [[]];
      return [[]];
    }

    require.cache[dbModulePath] = {
      id: dbModulePath,
      filename: dbModulePath,
      loaded: true,
      exports: { query: stubQuery, getConnection: async () => conn },
    };

    ['../services/tprmService', '../controllers/tprmController', '../routes/tprmRoutes'].forEach((rel) => {
      delete require.cache[require.resolve(rel)];
    });

    const app = express();
    app.use(express.json());
    app.use('/api/tprm', require('../routes/tprmRoutes'));
    app.use(require('../middleware/errorMiddleware').safeErrorHandler);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    delete require.cache[dbModulePath];
  });

  it('blocks vendor respondents from accessing unassigned assessments and editing evaluator ratings/conclusions', async () => {
    const assignedVendorToken = sign(30, 'vendor30@ext.invalid', 1);
    const otherVendorToken = sign(31, 'other31@ext.invalid', 1);

    // Other vendor blocked
    const unassignedRes = await fetch(`${baseUrl}/api/tprm/assessments/500`, {
      headers: { Authorization: `Bearer ${otherVendorToken}` },
    });
    assert.equal(unassignedRes.status, 403);

    // Assigned vendor allowed to GET
    const assignedRes = await fetch(`${baseUrl}/api/tprm/assessments/500`, {
      headers: { Authorization: `Bearer ${assignedVendorToken}` },
    });
    assert.equal(assignedRes.status, 200);

    // Assigned vendor blocked from calling /evaluate or /finalize
    assert.equal(
      (
        await fetch(`${baseUrl}/api/tprm/assessments/500/evaluate`, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${assignedVendorToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ evaluations: [{ question_id: 1, evaluator_risk_rating: 'No Risk' }] }),
        })
      ).status,
      403
    );

    assert.equal(
      (
        await fetch(`${baseUrl}/api/tprm/assessments/500/finalize`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${assignedVendorToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ overall_risk_outcome: 'No Risk' }),
        })
      ).status,
      403
    );

    // Assigned vendor injecting evaluator fields into /responses rejected with 403
    assert.equal(
      (
        await fetch(`${baseUrl}/api/tprm/assessments/500/responses`, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${assignedVendorToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            responses: [{ question_id: 1, vendor_status: 'Yes', evaluator_risk_rating: 'Low' }],
          }),
        })
      ).status,
      403
    );
  });

  it('blocks AUDITOR from mutating assessments and blocks modifying locked Official V2.0 question bank', async () => {
    const auditorToken = sign(20, 'auditor@t1.invalid', 1);
    const riskMgrToken = sign(10, 'riskmgr@t1.invalid', 1);

    assert.equal(
      (
        await fetch(`${baseUrl}/api/tprm/assessments/500/responses`, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${auditorToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ responses: [] }),
        })
      ).status,
      403
    );

    assert.equal(
      (
        await fetch(`${baseUrl}/api/tprm/question-bank/versions/1`, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${riskMgrToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: 'Tampered V2.0' }),
        })
      ).status,
      403
    );

    assert.equal(
      (
        await fetch(`${baseUrl}/api/tprm/question-bank/versions/1/questions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${riskMgrToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ section_title: 'Sec', question_text: 'Injected Q' }),
        })
      ).status,
      403
    );
  });
});
