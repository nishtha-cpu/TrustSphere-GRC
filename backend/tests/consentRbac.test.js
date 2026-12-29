const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');

const dbModulePath = require.resolve('../config/database');

const PURPOSES = [
  {
    id: 11,
    tenant_id: 1,
    purpose_code: 'PURP-ACTIVE',
    name: 'Active Purpose',
    description: 'Marketing emails',
    legal_basis: 'CONSENT',
    status: 'ACTIVE',
    version: 1,
    deleted_at: null,
  },
];

const ROLE_BY_USER = {
  1: [{ code: 'SYSTEM_ADMIN' }],
  2: [{ code: 'TENANT_ADMIN' }],
  3: [{ code: 'POLICY_MGR' }],
  4: [{ code: 'AUDITOR' }],
};

function installDbStub() {
  require.cache[dbModulePath] = {
    id: dbModulePath,
    filename: dbModulePath,
    loaded: true,
    exports: {
      query: async (sql, params = []) => {
        const normalized = sql.replace(/\s+/g, ' ').trim();

        if (normalized.includes('FROM user_roles ur JOIN roles r')) {
          const userId = Number(params[0]);
          return [ROLE_BY_USER[userId] || []];
        }

        if (normalized.includes('FROM consent_purposes') && normalized.startsWith('SELECT')) {
          const id = Number(params[0]);
          const tenantId = Number(params[1]);
          return [PURPOSES.filter((p) => p.id === id && p.tenant_id === tenantId && p.deleted_at === null)];
        }

        if (normalized.startsWith('UPDATE consent_purposes SET')) {
          return [{ affectedRows: 1 }];
        }

        throw new Error(`Unexpected SQL in consentRbac.test.js: ${normalized}`);
      },
    },
  };
}

function issueToken(userId, roleCode) {
  return jwt.sign(
    { userId, tenantId: 1, email: `${roleCode.toLowerCase()}@trustsphere.test`, roles: [roleCode] },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
}

describe('Backend Consent Purpose RBAC Enforcement', () => {
  let server;
  let baseUrl;

  before(async () => {
    process.env.JWT_SECRET = 'test-secret-for-consent-rbac';
    installDbStub();
    const consentRoutes = require(path.join(__dirname, '../routes/consentRoutes'));
    const app = express();
    app.use(express.json());
    app.use('/api', consentRoutes);

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    delete require.cache[dbModulePath];
  });

  it('allows SYSTEM_ADMIN, TENANT_ADMIN, and POLICY_MGR to update purposes via PUT /api/consent-purposes/:id', async () => {
    for (const [userId, role] of [
      [1, 'SYSTEM_ADMIN'],
      [2, 'TENANT_ADMIN'],
      [3, 'POLICY_MGR'],
    ]) {
      const res = await fetch(`${baseUrl}/api/consent-purposes/11`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${issueToken(userId, role)}`,
        },
        body: JSON.stringify({ name: `Updated by ${role}` }),
      });
      assert.equal(res.status, 200, `${role} should be authorized to update consent purpose`);
    }
  });

  it('rejects read-only AUDITOR with 403 on PUT and DELETE /api/consent-purposes/:id', async () => {
    const auditorToken = issueToken(4, 'AUDITOR');

    const putRes = await fetch(`${baseUrl}/api/consent-purposes/11`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${auditorToken}`,
      },
      body: JSON.stringify({ name: 'Unauthorized Update' }),
    });
    assert.equal(putRes.status, 403);

    const delRes = await fetch(`${baseUrl}/api/consent-purposes/11`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${auditorToken}` },
    });
    assert.equal(delRes.status, 403);
  });

  it('rejects POLICY_MGR with 403 on DELETE /api/consent-purposes/:id (archive restricted to admins)', async () => {
    const policyMgrToken = issueToken(3, 'POLICY_MGR');

    const delRes = await fetch(`${baseUrl}/api/consent-purposes/11`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${policyMgrToken}` },
    });
    assert.equal(delRes.status, 403);
  });
});
