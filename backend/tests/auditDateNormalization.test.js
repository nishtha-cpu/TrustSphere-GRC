const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');

const dbModulePath = require.resolve('../config/database');
const auditServicePath = require.resolve('../services/auditService');
const auditControllerPath = require.resolve('../controllers/auditController');
const auditRoutesPath = require.resolve('../routes/auditRoutes');

let auditsStore = [];
let nextAuditId = 50;
let sqlLog = [];

const USERS = [
  { id: 14, tenant_id: 1, first_name: 'Lead', last_name: 'Auditor', email: 'lead14@t1.invalid', deleted_at: null },
  { id: 99, tenant_id: 2, first_name: 'Tenant2', last_name: 'Admin', email: 'admin@t2.invalid', deleted_at: null },
];

const STRICT_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function assertStrictSqlDateParam(val, colName) {
  if (val === null) return;
  if (val === '') {
    const err = new Error(`Incorrect date value: '' for column '${colName}'`);
    err.code = 'ER_TRUNCATED_WRONG_VALUE';
    err.errno = 1292;
    throw err;
  }
  if (typeof val === 'string' && !STRICT_DATE_REGEX.test(val)) {
    const err = new Error(`Incorrect date value: '${val}' for column '${colName}'`);
    err.code = 'ER_TRUNCATED_WRONG_VALUE';
    err.errno = 1292;
    throw err;
  }
}

function installAuditDbStub() {
  require.cache[dbModulePath] = {
    id: dbModulePath,
    filename: dbModulePath,
    loaded: true,
    exports: {
      query: async (sql, params = []) => {
        const q = sql.replace(/\s+/g, ' ').trim();
        sqlLog.push({ q, params });

        if (q.includes('FROM user_roles ur JOIN roles r')) {
          return [[{ code: 'SYSTEM_ADMIN' }]];
        }

        if (q.startsWith('SELECT id FROM users WHERE id = ? AND tenant_id = ?')) {
          const [uid, tid] = params.map(Number);
          return [USERS.filter((u) => u.id === uid && u.tenant_id === tid)];
        }

        if (q.startsWith('INSERT INTO audits')) {
          const [
            tenant_id,
            audit_code,
            title,
            description,
            audit_type,
            lead_auditor_id,
            status,
            planned_start_date,
            planned_end_date,
            actual_start_date,
            actual_end_date,
            scope,
            objectives,
          ] = params;

          assertStrictSqlDateParam(planned_start_date, 'planned_start_date');
          assertStrictSqlDateParam(planned_end_date, 'planned_end_date');
          assertStrictSqlDateParam(actual_start_date, 'actual_start_date');
          assertStrictSqlDateParam(actual_end_date, 'actual_end_date');

          const newId = nextAuditId++;
          auditsStore.push({
            id: newId,
            tenant_id: Number(tenant_id),
            audit_code,
            title,
            description,
            audit_type,
            lead_auditor_id: Number(lead_auditor_id),
            status,
            planned_start_date,
            planned_end_date,
            actual_start_date,
            actual_end_date,
            scope,
            objectives,
            deleted_at: null,
          });
          return [{ insertId: newId }];
        }

        if (q.startsWith('UPDATE audits SET title = ?')) {
          const [
            title,
            description,
            audit_type,
            lead_auditor_id,
            status,
            planned_start_date,
            planned_end_date,
            actual_start_date,
            actual_end_date,
            scope,
            objectives,
            id,
            tenant_id,
          ] = params;

          assertStrictSqlDateParam(planned_start_date, 'planned_start_date');
          assertStrictSqlDateParam(planned_end_date, 'planned_end_date');
          assertStrictSqlDateParam(actual_start_date, 'actual_start_date');
          assertStrictSqlDateParam(actual_end_date, 'actual_end_date');

          const row = auditsStore.find(
            (a) => a.id === Number(id) && a.tenant_id === Number(tenant_id) && a.deleted_at === null
          );
          if (!row) return [{ affectedRows: 0 }];

          Object.assign(row, {
            title,
            description,
            audit_type,
            lead_auditor_id: Number(lead_auditor_id),
            status,
            planned_start_date,
            planned_end_date,
            actual_start_date,
            actual_end_date,
            scope,
            objectives,
          });
          return [{ affectedRows: 1 }];
        }

        if (q.includes('FROM audits a') && q.includes('WHERE a.id = ?')) {
          const id = Number(params[0]);
          const tid = params.length > 1 ? Number(params[1]) : null;
          const rows = auditsStore.filter(
            (a) => a.id === id && (tid === null || a.tenant_id === tid) && a.deleted_at === null
          );
          return [rows];
        }

        if (q.includes('FROM audits a') && q.includes('WHERE a.tenant_id = ?')) {
          const tid = Number(params[0]);
          return [auditsStore.filter((a) => a.tenant_id === tid && a.deleted_at === null)];
        }

        return [[]];
      },
    },
  };
}

function tokenFor(tenantId, userId) {
  return jwt.sign(
    { userId, tenantId, email: `user${userId}@t${tenantId}.invalid`, roles: ['SYSTEM_ADMIN'] },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
}

async function reqJson(baseUrl, method, urlPath, token, body) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json() };
}

describe('Audit Management Date & Optional Text Normalization Regression Suite', () => {
  let server;
  let baseUrl;
  let t1Token;
  let t2Token;

  before(async () => {
    process.env.JWT_SECRET = 'test-secret-audit-dates';
    delete require.cache[auditServicePath];
    delete require.cache[auditControllerPath];
    delete require.cache[auditRoutesPath];
    installAuditDbStub();

    const app = express();
    app.use(express.json());
    app.use('/api/audits', require(auditRoutesPath));

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    t1Token = tokenFor(1, 14);
    t2Token = tokenFor(2, 99);
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    delete require.cache[dbModulePath];
    delete require.cache[auditServicePath];
    delete require.cache[auditControllerPath];
    delete require.cache[auditRoutesPath];
  });

  beforeEach(() => {
    sqlLog = [];
    auditsStore = [
      {
        id: 32,
        tenant_id: 1,
        audit_code: 'AUD-RBAC-032',
        title: 'Initial RBAC Audit',
        description: 'Existing description',
        audit_type: 'INTERNAL',
        lead_auditor_id: 14,
        status: 'PLANNED',
        planned_start_date: new Date(2026, 9, 1), // Simulate mysql2 Date return for 2026-10-01
        planned_end_date: '2026-10-31',
        actual_start_date: null,
        actual_end_date: null,
        scope: 'Existing scope',
        objectives: 'Existing objectives',
        deleted_at: null,
      },
    ];
  });

  it('reproduces & fixes reported failure: UPDATE audit 32 with empty strings for dates, scope, and objectives', async () => {
    const res = await reqJson(baseUrl, 'PUT', '/api/audits/32', t1Token, {
      title: 'RBAC Test Audit',
      audit_type: 'INTERNAL',
      lead_auditor_id: 14,
      status: 'PLANNED',
      planned_start_date: '',
      planned_end_date: '',
      actual_start_date: '',
      actual_end_date: '',
      scope: '',
      objectives: '',
    });

    assert.equal(res.status, 200);
    assert.equal(res.json.data.title, 'RBAC Test Audit');
    assert.equal(res.json.data.planned_start_date, null);
    assert.equal(res.json.data.planned_end_date, null);
    assert.equal(res.json.data.actual_start_date, null);
    assert.equal(res.json.data.actual_end_date, null);
    assert.equal(res.json.data.scope, null);
    assert.equal(res.json.data.objectives, null);
    // Omitted description remains preserved
    assert.equal(res.json.data.description, 'Existing description');

    const updateCall = sqlLog.find((c) => c.q.startsWith('UPDATE audits SET title = ?'));
    assert.ok(updateCall);
    // Bound parameters for all 4 date columns + scope + objectives must be null (never '')
    assert.strictEqual(updateCall.params[5], null);
    assert.strictEqual(updateCall.params[6], null);
    assert.strictEqual(updateCall.params[7], null);
    assert.strictEqual(updateCall.params[8], null);
    assert.strictEqual(updateCall.params[9], null);
    assert.strictEqual(updateCall.params[10], null);
  });

  it('CREATE audit supports all date fields empty, whitespace-only, or omitted alongside empty optional text', async () => {
    const res = await reqJson(baseUrl, 'POST', '/api/audits', t1Token, {
      audit_code: 'AUD-EMPTY-001',
      title: 'All Empty Dates Audit',
      description: '   ',
      audit_type: 'INTERNAL',
      lead_auditor_id: 14,
      status: 'PLANNED',
      planned_start_date: '',
      planned_end_date: '   ',
      scope: '',
      objectives: null,
    });

    assert.equal(res.status, 201);
    assert.equal(res.json.data.description, null);
    assert.equal(res.json.data.scope, null);
    assert.equal(res.json.data.objectives, null);
    assert.equal(res.json.data.planned_start_date, null);
    assert.equal(res.json.data.planned_end_date, null);
    assert.equal(res.json.data.actual_start_date, null);
    assert.equal(res.json.data.actual_end_date, null);
  });

  it('CREATE with only planned dates populated, then UPDATE with actual dates later', async () => {
    const createRes = await reqJson(baseUrl, 'POST', '/api/audits', t1Token, {
      audit_code: 'AUD-PHASED-001',
      title: 'Phased Audit',
      audit_type: 'REGULATORY',
      lead_auditor_id: 14,
      planned_start_date: '2026-11-01',
      planned_end_date: '2026-11-15',
      actual_start_date: '',
      actual_end_date: '',
    });

    assert.equal(createRes.status, 201);
    const id = createRes.json.data.id;
    assert.equal(createRes.json.data.planned_start_date, '2026-11-01');
    assert.equal(createRes.json.data.planned_end_date, '2026-11-15');
    assert.equal(createRes.json.data.actual_start_date, null);
    assert.equal(createRes.json.data.actual_end_date, null);

    // Populate actual dates later without passing planned dates (partial update)
    const updateRes = await reqJson(baseUrl, 'PUT', `/api/audits/${id}`, t1Token, {
      status: 'CLOSED',
      actual_start_date: '2026-11-02',
      actual_end_date: '2026-11-14',
    });

    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.json.data.status, 'CLOSED');
    assert.equal(updateRes.json.data.planned_start_date, '2026-11-01');
    assert.equal(updateRes.json.data.planned_end_date, '2026-11-15');
    assert.equal(updateRes.json.data.actual_start_date, '2026-11-02');
    assert.equal(updateRes.json.data.actual_end_date, '2026-11-14');
  });

  it('CREATE audit with all date fields populated and EDIT without changing dates preserves exact calendar dates', async () => {
    const createRes = await reqJson(baseUrl, 'POST', '/api/audits', t1Token, {
      audit_code: 'AUD-FULL-001',
      title: 'Full Dates Audit',
      description: 'Full lifecycle check',
      audit_type: 'CERTIFICATION',
      lead_auditor_id: 14,
      status: 'IN_PROGRESS',
      planned_start_date: '2026-12-01',
      planned_end_date: '2026-12-10',
      actual_start_date: '2026-12-02',
      actual_end_date: '2026-12-09',
      scope: 'ISO 27001 Annex A',
      objectives: 'Verify controls',
    });
    assert.equal(createRes.status, 201);
    const createdId = createRes.json.data.id;

    // Partial update changing only title must preserve existing dates/scope/objectives
    const editRes = await reqJson(baseUrl, 'PUT', `/api/audits/${createdId}`, t1Token, {
      title: 'Full Dates Audit Renamed',
    });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.json.data.title, 'Full Dates Audit Renamed');
    assert.equal(editRes.json.data.planned_start_date, '2026-12-01');
    assert.equal(editRes.json.data.planned_end_date, '2026-12-10');
    assert.equal(editRes.json.data.actual_start_date, '2026-12-02');
    assert.equal(editRes.json.data.actual_end_date, '2026-12-09');
    assert.equal(editRes.json.data.scope, 'ISO 27001 Annex A');

    // Editing pre-existing audit 32 (where DB returned JS Date object) preserves exact YYYY-MM-DD without TZ shift
    const edit32 = await reqJson(baseUrl, 'PUT', '/api/audits/32', t1Token, {
      title: 'Title Only Update',
    });
    assert.equal(edit32.status, 200);
    assert.equal(edit32.json.data.planned_start_date, '2026-10-01');
    assert.equal(edit32.json.data.planned_end_date, '2026-10-31');
  });

  it('rejects malformed non-empty date strings with 400 and enforces tenant isolation', async () => {
    const badDateRes = await reqJson(baseUrl, 'PUT', '/api/audits/32', t1Token, {
      planned_start_date: '2026-02-30',
    });
    assert.equal(badDateRes.status, 400);
    assert.match(badDateRes.json.error, /Invalid/i);

    // Tenant 2 cannot read or update Tenant 1 audit ID 32
    const crossRead = await reqJson(baseUrl, 'GET', '/api/audits/32', t2Token);
    assert.equal(crossRead.status, 404);

    const crossUpdate = await reqJson(baseUrl, 'PUT', '/api/audits/32', t2Token, {
      title: 'Cross Tenant Hijack Attempt',
      planned_start_date: '',
    });
    assert.equal(crossUpdate.status, 404);
    assert.equal(auditsStore.find((a) => a.id === 32).title, 'Initial RBAC Audit');
  });
});
