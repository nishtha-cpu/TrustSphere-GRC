const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const express = require('express');

const dbModulePath = require.resolve('../config/database');

function installDbStub() {
  require.cache[dbModulePath] = {
    id: dbModulePath,
    filename: dbModulePath,
    loaded: true,
    exports: {
      query: async (sql, params = []) => {
        const q = sql.replace(/\s+/g, ' ').trim();
        if (q.includes('FROM tenants')) {
          return Number(params[0]) === 1 ? [[{ id: 1 }]] : [[]];
        }
        if (q.startsWith('INSERT INTO cookie_consents')) {
          return [{ insertId: 55 }];
        }
        return [[]];
      },
    },
  };
}

describe('Cookie Consent Public Banner Route Ordering (BUG-005)', () => {
  let server;
  let baseUrl;

  before(async () => {
    installDbStub();
    const app = express();
    app.use(express.json());
    // Mirror server.js ordering: /api/cookies mounted before /api auth-protected routes
    app.use('/api/cookies', require(path.join(__dirname, '../routes/cookieRoutes')));
    app.use('/api', require(path.join(__dirname, '../routes/userRoutes')));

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

  it('allows unauthenticated banner consent recording for active tenant', async () => {
    const res = await fetch(`${baseUrl}/api/cookies/consent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-tenant-id': '1' },
      body: JSON.stringify({
        session_identifier: 'SESS_TEST_1',
        essential_accepted: true,
        analytics_accepted: true,
      }),
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.data.session_identifier, 'SESS_TEST_1');
  });

  it('rejects invalid or nonexistent x-tenant-id on public banner endpoint', async () => {
    const badRes = await fetch(`${baseUrl}/api/cookies/consent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-tenant-id': 'abc' },
      body: JSON.stringify({ session_identifier: 'SESS_TEST_2' }),
    });
    assert.equal(badRes.status, 400);

    const missingTenantRes = await fetch(`${baseUrl}/api/cookies/consent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-tenant-id': '999999' },
      body: JSON.stringify({ session_identifier: 'SESS_TEST_3' }),
    });
    assert.equal(missingTenantRes.status, 404);
  });

  it('still enforces auth on protected /api/cookies/inventory endpoint', async () => {
    const res = await fetch(`${baseUrl}/api/cookies/inventory`);
    assert.equal(res.status, 401);
  });
});
