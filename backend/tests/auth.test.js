const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const express = require('express');
const bcrypt = require('bcryptjs');

const dbModulePath = require.resolve('../config/database');

const TEST_USER = {
  id: 42,
  tenant_id: 1,
  email: 'qa.user@trustsphere.test',
  password_hash: bcrypt.hashSync('CorrectPass!2026', 8),
  first_name: 'QA',
  last_name: 'User',
  status: 'ACTIVE',
  deleted_at: null,
};

const INACTIVE_USER = {
  id: 43,
  tenant_id: 1,
  email: 'inactive.user@trustsphere.test',
  password_hash: bcrypt.hashSync('CorrectPass!2026', 8),
  first_name: 'Inactive',
  last_name: 'User',
  status: 'INACTIVE',
  deleted_at: null,
};

const TEST_TENANT = { id: 1, status: 'ACTIVE', deleted_at: null };
const TEST_ROLES = [{ id: 1, code: 'ADMIN', name: 'Administrator' }];

function installDbStub() {
  const users = [TEST_USER, INACTIVE_USER];
  require.cache[dbModulePath] = {
    id: dbModulePath,
    filename: dbModulePath,
    loaded: true,
    exports: {
      query: async (sql, params = []) => {
        const normalized = sql.replace(/\s+/g, ' ').trim();

        if (normalized.includes('FROM users') && normalized.includes('LOWER(email) = ?')) {
          const email = String(params[0]).toLowerCase();
          const tenantId = params.length > 1 ? Number(params[1]) : null;
          const matches = users.filter(
            (u) =>
              u.deleted_at === null &&
              u.email.toLowerCase() === email &&
              (tenantId === null || u.tenant_id === tenantId)
          );
          return [matches];
        }

        if (normalized.includes('FROM users') && normalized.includes('WHERE id = ?')) {
          const id = Number(params[0]);
          const tenantId = Number(params[1]);
          const matches = users.filter(
            (u) => u.deleted_at === null && u.id === id && u.tenant_id === tenantId
          );
          return [matches];
        }

        if (normalized.includes('FROM tenants')) {
          const tenantId = Number(params[0]);
          return [tenantId === TEST_TENANT.id ? [TEST_TENANT] : []];
        }

        if (normalized.includes('FROM user_roles')) {
          const userId = Number(params[0]);
          return [userId === TEST_USER.id ? TEST_ROLES : []];
        }

        throw new Error(`Unexpected SQL query in auth.test.js: ${normalized}`);
      },
    },
  };
}

describe('Backend Authentication API (/api/auth/login)', () => {
  let server;
  let baseUrl;

  before(async () => {
    installDbStub();
    const authRoutes = require(path.join(__dirname, '../routes/authRoutes'));
    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRoutes);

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

  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret-for-auth-suite';
  });

  it('authenticates valid credentials and issues a usable JWT token', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: TEST_USER.email,
        password: 'CorrectPass!2026',
        tenant_id: 1,
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.message, 'Login successful');
    assert.ok(body.data?.token);
    assert.equal(body.data?.user?.email, TEST_USER.email);
    assert.equal(body.data?.user?.password_hash, undefined);

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${body.data.token}` },
    });
    assert.equal(meRes.status, 200);
    const meBody = await meRes.json();
    assert.equal(meBody.data?.user?.email, TEST_USER.email);
  });

  it('rejects invalid password with 401 generic error and no token', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: TEST_USER.email,
        password: 'WrongPassword!999',
        tenant_id: 1,
      }),
    });

    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.error, 'Invalid email or password');
    assert.equal(body.data, undefined);
  });

  it('rejects unknown email with identical 401 generic error without leaking existence', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'nonexistent@trustsphere.test',
        password: 'AnyPassword!123',
        tenant_id: 1,
      }),
    });

    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.error, 'Invalid email or password');
    assert.equal(body.data, undefined);
  });

  it('rejects inactive user with identical 401 generic error without leaking status', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: INACTIVE_USER.email,
        password: 'CorrectPass!2026',
        tenant_id: 1,
      }),
    });

    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.error, 'Invalid email or password');
    assert.equal(body.data, undefined);
  });
});
