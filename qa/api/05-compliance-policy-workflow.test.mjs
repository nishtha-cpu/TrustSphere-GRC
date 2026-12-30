import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createQaFixtures, cleanupQaFixtures } from '../helpers/qaFixtures.mjs';
import { startQaApiServer, loginAs, apiReq } from './apiTestHelper.mjs';

describe('QA API 05: Policy Workflow, Document Upload, Compliance Automation & DPDP Governance', () => {
  let server;
  let fx;
  let sysAdminA;
  let policyMgrA;
  let auditorA;
  let sysAdminB;

  before(async () => {
    fx = await createQaFixtures(`api05_${Date.now()}`);
    server = await startQaApiServer();

    const [aSys, aPol, aAud, bSys] = await Promise.all([
      loginAs(server.baseUrl, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId),
      loginAs(server.baseUrl, fx.usersA.policyMgr.email, fx.password, fx.tenantAId),
      loginAs(server.baseUrl, fx.usersA.auditor.email, fx.password, fx.tenantAId),
      loginAs(server.baseUrl, fx.usersB.sysAdmin.email, fx.password, fx.tenantBId),
    ]);
    sysAdminA = aSys;
    policyMgrA = aPol;
    auditorA = aAud;
    sysAdminB = bSys;
  });

  after(async () => {
    await server?.close();
    await cleanupQaFixtures(fx);
  });

  it('supports Policy document upload/download, version immutability, full approval workflow, audit trail & tenant isolation', async () => {
    // 1. Create Policy in Tenant A
    const createPol = await apiReq(server.baseUrl, 'POST', '/api/policies', policyMgrA.token, {
      policy_code: `POL-QA-${fx.tag}`,
      title: 'DPDP Enterprise Governance Policy',
      policy_type: 'PRIVACY',
      owner_id: fx.usersA.policyMgr.id,
      status: 'DRAFT',
      description: 'End-to-end DPDP compliance policy',
    });
    assert.equal(createPol.status, 201);
    const policyId = createPol.json.data.id;

    // 2. Create v1.0 & v2.0 versions
    const ver1 = await apiReq(server.baseUrl, 'POST', `/api/policies/${policyId}/versions`, policyMgrA.token, {
      version_number: 1,
      version_label: 'v1.0',
      content: 'Section 1: Lawful consent collection.',
      change_summary: 'Initial draft',
    });
    assert.equal(ver1.status, 201);

    const ver2 = await apiReq(server.baseUrl, 'POST', `/api/policies/${policyId}/versions`, policyMgrA.token, {
      version_number: 2,
      version_label: 'v2.0',
      content: 'Section 1: Lawful consent collection.\nSection 2: 72-hour breach reporting.',
      change_summary: 'Added breach notification obligation',
    });
    assert.equal(ver2.status, 201);
    const ver2Id = ver2.json.data.id;

    // 3. Upload valid PDF document using FormData
    const pdfContent = Buffer.from('%PDF-1.4\n%TrustSphere QA Policy Document\n%%EOF');
    const fd = new FormData();
    fd.append('file', new Blob([pdfContent], { type: 'application/pdf' }), 'privacy-charter.pdf');
    fd.append('version_id', String(ver2Id));

    const upRes = await fetch(`${server.baseUrl}/api/policies/${policyId}/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${policyMgrA.token}` },
      body: fd,
    });
    const upJson = await upRes.json();
    assert.equal(upRes.status, 201);
    const docId = upJson.data.id;
    assert.equal(upJson.data.original_file_name, 'privacy-charter.pdf');

    // 4. Reject invalid executable file type (spoofed .pdf with MZ header or .exe)
    const badFd = new FormData();
    badFd.append('file', new Blob([Buffer.from('MZ\x90\x00')], { type: 'application/octet-stream' }), 'evil.exe');
    const badUp = await fetch(`${server.baseUrl}/api/policies/${policyId}/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${policyMgrA.token}` },
      body: badFd,
    });
    assert.equal(badUp.status, 400);

    // 5. Reject AUDITOR upload (RBAC)
    const audFd = new FormData();
    audFd.append('file', new Blob([pdfContent], { type: 'application/pdf' }), 'auditor.pdf');
    const audUp = await fetch(`${server.baseUrl}/api/policies/${policyId}/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auditorA.token}` },
      body: audFd,
    });
    assert.equal(audUp.status, 403);

    // 6. Tenant B cannot download Tenant A policy document
    const crossDl = await fetch(`${server.baseUrl}/api/policies/${policyId}/documents/${docId}/download`, {
      headers: { Authorization: `Bearer ${sysAdminB.token}` },
    });
    assert.equal(crossDl.status, 404);

    // Tenant A download succeeds with matching bytes
    const goodDl = await fetch(`${server.baseUrl}/api/policies/${policyId}/documents/${docId}/download`, {
      headers: { Authorization: `Bearer ${auditorA.token}` },
    });
    assert.equal(goodDl.status, 200);
    const dlBuf = Buffer.from(await goodDl.arrayBuffer());
    assert.equal(dlBuf.equals(pdfContent), true);

    // 7. Full Workflow: DRAFT -> SUBMITTED_FOR_REVIEW -> UNDER_REVIEW -> REJECTED -> SUBMITTED_FOR_REVIEW -> APPROVED -> PUBLISHED
    assert.equal((await apiReq(server.baseUrl, 'POST', `/api/policies/${policyId}/submit-review`, policyMgrA.token, {
      reviewer_id: fx.usersA.sysAdmin.id,
      approver_id: fx.usersA.sysAdmin.id,
      comments: 'Submitting for QA approval',
    })).status, 200);

    // AUDITOR cannot start review or approve
    assert.equal((await apiReq(server.baseUrl, 'POST', `/api/policies/${policyId}/start-review`, auditorA.token, {})).status, 403);
    assert.equal((await apiReq(server.baseUrl, 'POST', `/api/policies/${policyId}/approve`, auditorA.token, {})).status, 403);

    assert.equal((await apiReq(server.baseUrl, 'POST', `/api/policies/${policyId}/start-review`, sysAdminA.token, {
      comments: 'Review started',
    })).status, 200);

    assert.equal((await apiReq(server.baseUrl, 'POST', `/api/policies/${policyId}/reject`, sysAdminA.token, {
      rejection_reason: 'Need executive sign-off clause',
    })).status, 200);

    assert.equal((await apiReq(server.baseUrl, 'POST', `/api/policies/${policyId}/submit-review`, policyMgrA.token, {
      comments: 'Resubmitting updated clauses',
    })).status, 200);

    const appRes = await apiReq(server.baseUrl, 'POST', `/api/policies/${policyId}/approve`, sysAdminA.token, {
      approval_comments: 'Approved by Admin',
      set_current_version_id: ver2Id,
    });
    assert.equal(appRes.status, 200);

    // Immutability check: approved version cannot be overwritten via PUT
    const immutRes = await apiReq(server.baseUrl, 'PUT', `/api/policy-versions/${ver2Id}`, policyMgrA.token, {
      content: 'Unauthorized silent overwrite',
    });
    assert.equal(immutRes.status, 400);

    const pubRes = await apiReq(server.baseUrl, 'POST', `/api/policies/${policyId}/publish`, policyMgrA.token, {
      comments: 'Published for organization',
    });
    assert.equal(pubRes.status, 200);
    assert.equal(pubRes.json.data.status, 'PUBLISHED');

    // 8. Policy Dashboard & Audit History
    const dashRes = await apiReq(server.baseUrl, 'GET', '/api/policies/dashboard/summary', auditorA.token);
    assert.equal(dashRes.status, 200);
    assert.ok(dashRes.json.data.summary.published_policies >= 1);

    const histRes = await apiReq(server.baseUrl, 'GET', `/api/policies/${policyId}/audit-history`, auditorA.token);
    assert.equal(histRes.status, 200);
    assert.ok(histRes.json.data.some((h) => h.action === 'PUBLISHED'));
  });

  it('executes Automated Compliance controls evaluation, evidence lifecycle, mapping, tasks, reports & notifications', async () => {
    // 1. AUDITOR cannot seed DPDP controls
    assert.equal((await apiReq(server.baseUrl, 'POST', '/api/compliance/controls/seed-dpdp', auditorA.token, {})).status, 403);

    // 2. Seed and evaluate DPDP controls
    const seedRes = await apiReq(server.baseUrl, 'POST', '/api/compliance/controls/seed-dpdp', sysAdminA.token, {});
    assert.equal(seedRes.status, 201);
    assert.ok(seedRes.json.data.evaluations_count >= 8);

    const controlsRes = await apiReq(server.baseUrl, 'GET', '/api/compliance/controls', sysAdminA.token);
    assert.equal(controlsRes.status, 200);
    const controlId = controlsRes.json.data[0].id;

    // 3. Upload Compliance Evidence with future expiry -> VALID
    const futureDate = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
    const evFd = new FormData();
    evFd.append('title', 'DPDP Audit Evidence Pack');
    evFd.append('expires_at', futureDate);
    evFd.append('control_id', String(controlId));
    evFd.append('file', new Blob([Buffer.from('Evidence content OK')], { type: 'text/plain' }), 'evidence-pack.txt');

    const evUpRes = await fetch(`${server.baseUrl}/api/compliance/evidence`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${sysAdminA.token}` },
      body: evFd,
    });
    const evUpJson = await evUpRes.json();
    assert.equal(evUpRes.status, 201);
    const evidenceId = evUpJson.data.id;
    assert.equal(evUpJson.data.status, 'VALID');

    // 4. Verify control mapping & freshness renewal/revocation
    const mapList = await apiReq(server.baseUrl, 'GET', `/api/compliance/controls/${controlId}/evidence`, auditorA.token);
    assert.equal(mapList.status, 200);
    assert.equal(mapList.json.data.length, 1);

    const revRes = await apiReq(server.baseUrl, 'PUT', `/api/compliance/evidence/${evidenceId}`, sysAdminA.token, {
      revoke: true,
      notes: 'QA revocation test',
    });
    assert.equal(revRes.status, 200);
    assert.equal(revRes.json.data.status, 'REVOKED');

    // 5. Create & Complete Task -> triggers notification for assigned user
    const taskRes = await apiReq(server.baseUrl, 'POST', '/api/compliance/tasks', sysAdminA.token, {
      control_id: controlId,
      title: 'Collect Fresh DPDP Signoff Evidence',
      assigned_to: fx.usersA.policyMgr.id,
      priority: 'HIGH',
      due_date: futureDate,
    });
    assert.equal(taskRes.status, 201);
    const taskId = taskRes.json.data.id;

    const notifRes = await apiReq(server.baseUrl, 'GET', '/api/compliance/notifications', policyMgrA.token);
    assert.equal(notifRes.status, 200);
    assert.ok(notifRes.json.data.some((n) => n.title.includes('compliance task')));

    const compTask = await apiReq(server.baseUrl, 'PUT', `/api/compliance/tasks/${taskId}`, policyMgrA.token, {
      status: 'COMPLETED',
      resolution_notes: 'Completed QA task',
    });
    assert.equal(compTask.status, 200);
    assert.equal(compTask.json.data.status, 'COMPLETED');

    // 6. Export CSV & JSON Reports and confirm Tenant B isolation
    const csvRes = await fetch(`${server.baseUrl}/api/compliance/reports/export?format=csv`, {
      headers: { Authorization: `Bearer ${auditorA.token}` },
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('DPDP_PILLAR') && csvText.includes('CONTROL'));

    const crossEv = await apiReq(server.baseUrl, 'GET', `/api/compliance/evidence/${evidenceId}/download`, sysAdminB.token);
    assert.equal(crossEv.status, 404);
  });
});
