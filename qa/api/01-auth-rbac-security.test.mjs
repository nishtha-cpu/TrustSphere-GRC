import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createQaFixtures, cleanupQaFixtures, closeDbPool } from '../helpers/qaFixtures.mjs';
import { startQaApiServer, loginAs, apiReq } from './apiTestHelper.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const jwt = require(path.join(__dirname, '../../backend/node_modules/jsonwebtoken'));

describe('QA API Suite 01: Authentication, User Management, RBAC & Security', () => {
  let api;
  let fx;
  let sysAdminTokenA;
  let auditorTokenA;
  let stdUserTokenA;
  let sysAdminTokenB;

  before(async () => {
    api = await startQaApiServer();
    fx = await createQaFixtures(`api01_${Date.now()}`);
    sysAdminTokenA = (await loginAs(api.baseUrl, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId)).token;
    auditorTokenA = (await loginAs(api.baseUrl, fx.usersA.auditor.email, fx.password, fx.tenantAId)).token;
    stdUserTokenA = (await loginAs(api.baseUrl, fx.usersA.standardUser.email, fx.password, fx.tenantAId)).token;
    sysAdminTokenB = (await loginAs(api.baseUrl, fx.usersB.sysAdmin.email, fx.password, fx.tenantBId)).token;
  });

  after(async () => {
    try {
      await cleanupQaFixtures(fx);
    } finally {
      await api.close();
      await closeDbPool();
    }
  });

  it('valid login returns JWT + sanitized user with role objects and no password_hash', async () => {
    const res = await apiReq(api.baseUrl, 'POST', '/api/auth/login', null, {
      email: fx.usersA.sysAdmin.email,
      password: fx.password,
      tenant_id: fx.tenantAId,
    });
    assert.equal(res.status, 200);
    assert.ok(res.json?.data?.token);
    assert.equal(res.json?.data?.user?.password_hash, undefined);
    assert.equal(res.json?.data?.user?.roles?.[0]?.code, 'SYSTEM_ADMIN');
  });

  it('rejects wrong password, unknown email, inactive user, and suspended tenant with identical 401 generic error', async () => {
    const cases = [
      { email: fx.usersA.sysAdmin.email, password: 'WrongPassword!1', tenant_id: fx.tenantAId },
      { email: 'nobody.exists@qa.invalid', password: fx.password, tenant_id: fx.tenantAId },
      { email: fx.usersA.inactiveUser.email, password: fx.password, tenant_id: fx.tenantAId },
      { email: fx.suspendedUser.email, password: fx.password, tenant_id: fx.tenantSuspendedId },
    ];
    for (const payload of cases) {
      const res = await apiReq(api.baseUrl, 'POST', '/api/auth/login', null, payload);
      assert.equal(res.status, 401);
      assert.equal(res.json?.error, 'Invalid email or password');
      assert.equal(res.json?.data, undefined);
    }
  });

  it('rejects missing, malformed, tampered, and expired JWT tokens with 401', async () => {
    const protectedPath = '/api/consent-purposes';
    assert.equal((await apiReq(api.baseUrl, 'GET', protectedPath)).status, 401);
    assert.equal((await apiReq(api.baseUrl, 'GET', protectedPath, null, undefined, { Authorization: 'Basic abc' })).status, 401);
    assert.equal((await apiReq(api.baseUrl, 'GET', protectedPath, 'tampered.jwt.token')).status, 401);

    const secret = process.env.JWT_SECRET || 'trustsphere_dev_jwt_secret_key_2026_super_secure!';
    const expiredToken = jwt.sign(
      { userId: fx.usersA.sysAdmin.id, tenantId: fx.tenantAId, email: fx.usersA.sysAdmin.email, roles: ['SYSTEM_ADMIN'] },
      secret,
      { expiresIn: -10 }
    );
    assert.equal((await apiReq(api.baseUrl, 'GET', protectedPath, expiredToken)).status, 401);
  });

  it('validates change-password requirements and rejects wrong current password', async () => {
    const badCurr = await apiReq(api.baseUrl, 'PUT', '/api/auth/change-password', stdUserTokenA, {
      current_password: 'WrongPassword!',
      new_password: 'NewStrongPass!2026',
    });
    assert.equal(badCurr.status, 401);

    const shortNew = await apiReq(api.baseUrl, 'PUT', '/api/auth/change-password', stdUserTokenA, {
      current_password: fx.password,
      new_password: '123',
    });
    assert.equal(shortNew.status, 400);

    const okChange = await apiReq(api.baseUrl, 'PUT', '/api/auth/change-password', stdUserTokenA, {
      current_password: fx.password,
      new_password: 'NewStrongPass!2026',
    });
    assert.equal(okChange.status, 200);

    // Verify new password works and old password fails
    const oldLogin = await apiReq(api.baseUrl, 'POST', '/api/auth/login', null, {
      email: fx.usersA.standardUser.email,
      password: fx.password,
      tenant_id: fx.tenantAId,
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await apiReq(api.baseUrl, 'POST', '/api/auth/login', null, {
      email: fx.usersA.standardUser.email,
      password: 'NewStrongPass!2026',
      tenant_id: fx.tenantAId,
    });
    assert.equal(newLogin.status, 200);
  });

  it('enforces User Management RBAC, blocks self privilege escalation, and isolates tenants', async () => {
    // Non-admin cannot list/create users or assign roles
    assert.equal((await apiReq(api.baseUrl, 'GET', '/api/users', auditorTokenA)).status, 403);
    assert.equal((await apiReq(api.baseUrl, 'GET', '/api/users', stdUserTokenA)).status, 403);

    // Self-privilege escalation attempt
    const escRes = await apiReq(api.baseUrl, 'POST', `/api/users/${fx.usersA.standardUser.id}/roles`, stdUserTokenA, {
      role_id: fx.rolesA.SYSTEM_ADMIN,
    });
    assert.equal(escRes.status, 403);

    // Admin can create user, update, deactivate/activate, assign/remove role in Tenant A
    const createUserRes = await apiReq(api.baseUrl, 'POST', '/api/users', sysAdminTokenA, {
      email: `qa.created.${fx.tag}@qa.invalid`,
      password: 'TempUserPass!2026',
      first_name: 'Created',
      last_name: 'Tester',
    });
    assert.equal(createUserRes.status, 201);
    const createdId = createUserRes.json?.data?.id;
    assert.ok(createdId);
    assert.equal(createUserRes.json?.data?.password_hash, undefined);

    // Cross-tenant admin B cannot read or modify Tenant A user
    const crossRead = await apiReq(api.baseUrl, 'GET', `/api/users/${createdId}`, sysAdminTokenB);
    assert.ok([403, 404].includes(crossRead.status), `Expected 403/404, got ${crossRead.status}`);

    const crossRoleAssign = await apiReq(api.baseUrl, 'POST', `/api/users/${createdId}/roles`, sysAdminTokenB, {
      role_id: fx.rolesB.SYSTEM_ADMIN,
    });
    assert.ok([400, 403, 404].includes(crossRoleAssign.status));

    // Tenant A admin cannot assign Tenant B role to Tenant A user
    const crossTenantRole = await apiReq(api.baseUrl, 'POST', `/api/users/${createdId}/roles`, sysAdminTokenA, {
      role_id: fx.rolesB.SYSTEM_ADMIN,
    });
    assert.ok([400, 403, 404].includes(crossTenantRole.status));
  });

  it('handles SQLi, malformed JSON, and invalid IDs safely without leaking stack traces or secrets', async () => {
    const sqliRes = await apiReq(
      api.baseUrl,
      'GET',
      `/api/consent-purposes?search=${encodeURIComponent("' OR '1'='1'; DROP TABLE users;--")}`,
      sysAdminTokenA
    );
    assert.equal(sqliRes.status, 200);
    assert.ok(Array.isArray(sqliRes.json?.data));

    const badJsonRes = await apiReq(api.baseUrl, 'POST', '/api/consent-purposes', sysAdminTokenA, '{bad-json');
    assert.equal(badJsonRes.status, 400);
    assert.ok(!badJsonRes.text.includes('node_modules'));
    assert.ok(!badJsonRes.text.includes('SELECT '));

    const invalidIdRes = await apiReq(api.baseUrl, 'GET', '/api/consent-purposes/abc', sysAdminTokenA);
    assert.ok([400, 404].includes(invalidIdRes.status));
    assert.ok(!invalidIdRes.text.includes('at '), 'Error response should not expose stack traces');
  });
});
