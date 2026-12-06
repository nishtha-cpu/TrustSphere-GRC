const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');

const dbModulePath = require.resolve('../config/database');

const ASSETS = [{ id: 101, tenant_id: 1, asset_name: 'T1 Secret DB', deleted_at: null }];
const VENDORS = [{ id: 201, tenant_id: 1, vendor_name: 'T1 Vendor', deleted_at: null }];
const PURPOSES = [{ id: 301, tenant_id: 1, purpose_code: 'P1', deleted_at: null }];

function installDbStub() {
  require.cache[dbModulePath] = {
    id: dbModulePath,
    filename: dbModulePath,
    loaded: true,
    exports: {
      query: async (sql, params = []) => {
        const q = sql.replace(/\s+/g, ' ').trim();
        if (q.includes('FROM user_roles ur JOIN roles r')) {
          return [[{ code: 'SYSTEM_ADMIN' }]];
        }
        if (q.includes('FROM data_assets')) {
          const [id, tenantId] = params.map(Number);
          return [ASSETS.filter((a) => a.id === id && a.tenant_id === tenantId)];
        }
        if (q.includes('FROM vendors')) {
          const [id, tenantId] = params.map(Number);
          return [VENDORS.filter((v) => v.id === id && v.tenant_id === tenantId)];
        }
        if (q.includes('FROM consent_purposes')) {
          const [id, tenantId] = params.map(Number);
          return [PURPOSES.filter((p) => p.id === id && p.tenant_id === tenantId)];
        }
        if (q.includes('FROM tprm_assessments') || q.includes('FROM tprm_findings')) {
          return [[]];
        }
        if (q.startsWith('INSERT INTO')) {
          return [{ insertId: 999 }];
        }
        if (q.includes('FROM data_flows WHERE id = ?')) {
          return [[{ id: 999, tenant_id: Number(params[1]) }]];
        }
        return [[]];
      },
      getConnection: async () => ({
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async () => [{ insertId: 1 }],
      }),
    },
  };
}

function tokenForTenant(tenantId) {
  return jwt.sign(
    { userId: 1, tenantId, email: `admin.t${tenantId}@test.invalid`, roles: ['SYSTEM_ADMIN'] },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
}

describe('Cross-Tenant Reference Isolation (BUG-004)', () => {
  let server;
  let baseUrl;

  before(async () => {
    process.env.JWT_SECRET = 'test-secret-bug-004';
    installDbStub();
    const app = express();
    app.use(express.json());
    app.use('/api/data-inventory', require(path.join(__dirname, '../routes/dataInventoryRoutes')));
    app.use('/api/tprm', require(path.join(__dirname, '../routes/tprmRoutes')));
    app.use('/api/dpia', require(path.join(__dirname, '../routes/dpiaRoutes')));

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    delete require.cache[dbModulePath];
  });

  it('blocks Tenant 2 from creating a Data Flow referencing Tenant 1 asset', async () => {
    const res = await fetch(`${baseUrl}/api/data-inventory/flows`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenForTenant(2)}`,
      },
      body: JSON.stringify({
        flow_name: 'Cross-Tenant Flow',
        source_asset_id: 101,
        recipient_name: 'External',
        transfer_mechanism: 'TLS',
      }),
    });
    assert.equal(res.status, 404);
  });

  it('allows Tenant 1 to create a Data Flow referencing its own asset', async () => {
    const res = await fetch(`${baseUrl}/api/data-inventory/flows`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenForTenant(1)}`,
      },
      body: JSON.stringify({
        flow_name: 'Same-Tenant Flow',
        source_asset_id: 101,
        recipient_name: 'Internal',
        transfer_mechanism: 'TLS',
      }),
    });
    assert.equal(res.status, 201);
  });

  it('blocks Tenant 2 from adding a TPRM finding to Tenant 1 vendor', async () => {
    const res = await fetch(`${baseUrl}/api/tprm/vendors/201/findings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenForTenant(2)}`,
      },
      body: JSON.stringify({
        finding_title: 'Cross-Tenant Finding',
        category: 'SECURITY',
        remediation_plan: 'Fix',
      }),
    });
    assert.equal(res.status, 404);
  });

  it('blocks Tenant 2 from creating a DPIA linked to Tenant 1 consent purpose', async () => {
    const res = await fetch(`${baseUrl}/api/dpia`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenForTenant(2)}`,
      },
      body: JSON.stringify({
        title: 'Cross-Tenant DPIA',
        purpose_id: 301,
      }),
    });
    assert.equal(res.status, 404);
  });
});
