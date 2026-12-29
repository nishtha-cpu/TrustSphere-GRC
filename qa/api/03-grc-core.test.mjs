import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createQaFixtures, cleanupQaFixtures, closeDbPool } from '../helpers/qaFixtures.mjs';
import { startQaApiServer, loginAs, apiReq } from './apiTestHelper.mjs';

describe('QA API Suite 03: Core GRC Modules (Risks, Audits, Policies)', () => {
  let api;
  let fx;
  let sysAdminTokenA;
  let riskMgrTokenA;
  let riskMgrAliasTokenA;
  let policyMgrTokenA;
  let auditorTokenA;
  let sysAdminTokenB;

  before(async () => {
    api = await startQaApiServer();
    fx = await createQaFixtures(`api03_${Date.now()}`);
    sysAdminTokenA = (await loginAs(api.baseUrl, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId)).token;
    riskMgrTokenA = (await loginAs(api.baseUrl, fx.usersA.riskMgr.email, fx.password, fx.tenantAId)).token;
    riskMgrAliasTokenA = (await loginAs(api.baseUrl, fx.usersA.riskMgrAlias.email, fx.password, fx.tenantAId)).token;
    policyMgrTokenA = (await loginAs(api.baseUrl, fx.usersA.policyMgr.email, fx.password, fx.tenantAId)).token;
    auditorTokenA = (await loginAs(api.baseUrl, fx.usersA.auditor.email, fx.password, fx.tenantAId)).token;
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

  it('Risk Register & Risk Assessment scoring, validation, RBAC, and tenant isolation', async () => {
    // Missing required fields rejected
    assert.equal((await apiReq(api.baseUrl, 'POST', '/api/risks', riskMgrTokenA, { title: 'Missing code' })).status, 400);

    // Auditor cannot create risk
    assert.equal(
      (await apiReq(api.baseUrl, 'POST', '/api/risks', auditorTokenA, {
        risk_code: 'RSK-AUD-01',
        title: 'Unauthorized',
        description: 'Should fail',
        category_id: fx.categoryAId,
        owner_id: fx.usersA.auditor.id,
      })).status,
      403
    );

    // Cross-tenant category/owner rejected
    const crossOwner = await apiReq(api.baseUrl, 'POST', '/api/risks', riskMgrTokenA, {
      risk_code: 'RSK-CROSS-01',
      title: 'Cross Tenant Owner',
      description: 'Should fail',
      category_id: fx.categoryBId,
      owner_id: fx.usersB.sysAdmin.id,
    });
    assert.equal(crossOwner.status, 400);

    // Both RISK_MANAGER and RISK_MGR alias can create risks
    const r1 = await apiReq(api.baseUrl, 'POST', '/api/risks', riskMgrAliasTokenA, {
      risk_code: `RSK-QA-${fx.tag}`,
      title: 'QA Privacy Risk',
      description: 'Unencrypted backup storage risk',
      category_id: fx.categoryAId,
      owner_id: fx.usersA.riskMgr.id,
      status: 'IDENTIFIED',
    });
    assert.equal(r1.status, 201);
    const riskId = r1.json.data.id;

    // Risk Assessment likelihood x impact scoring
    const assess = await apiReq(api.baseUrl, 'POST', '/api/risk-assessments', riskMgrTokenA, {
      risk_id: riskId,
      assessment_type: 'INHERENT',
      likelihood_score: 4,
      impact_score: 5,
      risk_level: 'CRITICAL',
      assessor_id: fx.usersA.riskMgr.id,
      notes: 'High severity assessment',
    });
    assert.equal(assess.status, 201);
    assert.equal(Number(assess.json.data.inherent_score || assess.json.data.risk_score), 20);

    // Update risk
    const upd = await apiReq(api.baseUrl, 'PUT', `/api/risks/${riskId}`, riskMgrTokenA, {
      status: 'ASSESSED',
      title: 'QA Privacy Risk Updated',
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.json.data.status, 'ASSESSED');

    // Cross-tenant B cannot read or delete Tenant A risk
    assert.equal((await apiReq(api.baseUrl, 'GET', `/api/risks/${riskId}`, sysAdminTokenB)).status, 404);
    assert.equal((await apiReq(api.baseUrl, 'DELETE', `/api/risks/${riskId}`, sysAdminTokenB)).status, 404);

    // RISK_MANAGER cannot delete risk; SYSTEM_ADMIN can archive/soft-delete
    assert.equal((await apiReq(api.baseUrl, 'DELETE', `/api/risks/${riskId}`, riskMgrTokenA)).status, 403);
    assert.equal((await apiReq(api.baseUrl, 'DELETE', `/api/risks/${riskId}`, sysAdminTokenA)).status, 200);
  });

  it('Audit Management: Audit CRUD, Team, Findings, CAPA, Evidence, RBAC, and tenant isolation', async () => {
    const createAudit = await apiReq(api.baseUrl, 'POST', '/api/audits', auditorTokenA, {
      audit_code: `AUD-QA-${fx.tag}`,
      title: 'QA DPDP Compliance Audit',
      description: 'Annual privacy governance audit',
      audit_type: 'INTERNAL',
      status: 'PLANNED',
      lead_auditor_id: fx.usersA.auditor.id,
      planned_start_date: '2026-10-01',
      planned_end_date: '2026-10-30',
    });
    assert.equal(createAudit.status, 201);
    const auditId = createAudit.json.data.id;

    // Assign team member
    const teamAdd = await apiReq(api.baseUrl, 'POST', `/api/audits/${auditId}/team`, auditorTokenA, {
      user_id: fx.usersA.secOfficer.id,
      role_in_audit: 'OBSERVER',
    });
    assert.equal(teamAdd.status, 201);

    // Create finding
    const findingRes = await apiReq(api.baseUrl, 'POST', `/api/audits/${auditId}/findings`, auditorTokenA, {
      finding_code: `FND-QA-${fx.tag}`,
      title: 'Missing DPIA for Marketing Flow',
      description: 'New CRM integration lacks DPIA signoff',
      severity: 'HIGH',
      status: 'OPEN',
      identified_by: fx.usersA.auditor.id,
      identified_date: '2026-10-05',
    });
    assert.equal(findingRes.status, 201);
    const findingId = findingRes.json.data.id;

    // Create CAPA linked to finding
    const capaRes = await apiReq(api.baseUrl, 'POST', `/api/findings/${findingId}/capa`, auditorTokenA, {
      capa_code: `CAPA-QA-${fx.tag}`,
      title: 'Complete CRM DPIA',
      action_plan: 'Run DPIA workshop and obtain signoff',
      owner_id: fx.usersA.riskMgr.id,
      due_date: '2026-11-01',
      status: 'ASSIGNED',
    });
    assert.equal(capaRes.status, 201);
    const capaId = capaRes.json.data.id;

    // Add evidence metadata
    const evRes = await apiReq(api.baseUrl, 'POST', `/api/audits/${auditId}/evidence`, auditorTokenA, {
      file_name: 'dpia-checklist.pdf',
      file_key: 's3://qa-bucket/dpia-checklist.pdf',
      file_size_bytes: 102400,
      mime_type: 'application/pdf',
      uploaded_by: fx.usersA.auditor.id,
    });
    assert.equal(evRes.status, 201);

    // Cross-tenant B cannot read Tenant A audit or findings or CAPA
    assert.equal((await apiReq(api.baseUrl, 'GET', `/api/audits/${auditId}`, sysAdminTokenB)).status, 404);
    assert.equal((await apiReq(api.baseUrl, 'GET', `/api/findings/${findingId}`, sysAdminTokenB)).status, 404);
    assert.equal((await apiReq(api.baseUrl, 'GET', `/api/capa/${capaId}`, sysAdminTokenB)).status, 404);

    // Auditor cannot delete audit (admin-only); SYSTEM_ADMIN can
    assert.equal((await apiReq(api.baseUrl, 'DELETE', `/api/audits/${auditId}`, auditorTokenA)).status, 403);
    assert.equal((await apiReq(api.baseUrl, 'DELETE', `/api/audits/${auditId}`, sysAdminTokenA)).status, 200);
  });

  it('Policy Management: Draft -> Review -> Approve/Publish workflow, invalid transitions, RBAC, and tenant isolation', async () => {
    // Auditor cannot create policy
    assert.equal(
      (await apiReq(api.baseUrl, 'POST', '/api/policies', auditorTokenA, {
        policy_code: 'POL-FAIL',
        title: 'Unauthorized Policy',
        policy_type: 'PRIVACY',
        owner_id: fx.usersA.auditor.id,
      })).status,
      403
    );

    const polRes = await apiReq(api.baseUrl, 'POST', '/api/policies', policyMgrTokenA, {
      policy_code: `POL-QA-${fx.tag}`,
      title: 'QA Data Retention Policy',
      description: 'Retention rules under DPDP Act',
      policy_type: 'DATA_RETENTION',
      owner_id: fx.usersA.policyMgr.id,
    });
    assert.equal(polRes.status, 201);
    const policyId = polRes.json.data.id;

    // Create Policy Version v1 (DRAFT)
    const verRes = await apiReq(api.baseUrl, 'POST', `/api/policies/${policyId}/versions`, policyMgrTokenA, {
      version_number: 1,
      version_label: '1.0',
      content: '# QA Data Retention Policy\nAll personal data purged after purpose fulfillment.',
      change_summary: 'Initial draft',
      created_by: fx.usersA.policyMgr.id,
    });
    assert.equal(verRes.status, 201);
    const versionId = verRes.json.data.id;

    // Invalid transition: cannot approve directly from DRAFT before review
    const badApprove = await apiReq(api.baseUrl, 'PUT', `/api/policy-versions/${versionId}/approve`, sysAdminTokenA, {
      approved_by: fx.usersA.sysAdmin.id,
    });
    assert.equal(badApprove.status, 400);

    // Valid transition: DRAFT -> UNDER_REVIEW -> APPROVED
    const revRes = await apiReq(api.baseUrl, 'PUT', `/api/policy-versions/${versionId}/review`, policyMgrTokenA, {
      reviewer_id: fx.usersA.policyMgr.id,
    });
    assert.equal(revRes.status, 200);

    // Auditor cannot approve
    assert.equal(
      (await apiReq(api.baseUrl, 'PUT', `/api/policy-versions/${versionId}/approve`, auditorTokenA, {})).status,
      403
    );

    const appRes = await apiReq(api.baseUrl, 'PUT', `/api/policy-versions/${versionId}/approve`, sysAdminTokenA, {
      approver_id: fx.usersA.sysAdmin.id,
    });
    assert.equal(appRes.status, 200);

    // Cross-tenant isolation
    assert.equal((await apiReq(api.baseUrl, 'GET', `/api/policies/${policyId}`, sysAdminTokenB)).status, 404);
    assert.equal((await apiReq(api.baseUrl, 'DELETE', `/api/policies/${policyId}`, policyMgrTokenA)).status, 403);
    assert.equal((await apiReq(api.baseUrl, 'DELETE', `/api/policies/${policyId}`, sysAdminTokenA)).status, 200);
  });
});
