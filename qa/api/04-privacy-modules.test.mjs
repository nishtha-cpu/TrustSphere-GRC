import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createQaFixtures, cleanupQaFixtures, closeDbPool } from '../helpers/qaFixtures.mjs';
import { startQaApiServer, loginAs, apiReq } from './apiTestHelper.mjs';

describe('QA API Suite 04: Privacy Modules (DPRM, DPIA, Cookies, RoPA, Data Inventory, TPRM, Incidents, Dashboard)', () => {
  let api;
  let fx;
  let sysAdminTokenA;
  let riskMgrTokenA;
  let policyMgrTokenA;
  let auditorTokenA;
  let sysAdminTokenB;

  before(async () => {
    api = await startQaApiServer();
    fx = await createQaFixtures(`api04_${Date.now()}`);
    sysAdminTokenA = (await loginAs(api.baseUrl, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId)).token;
    riskMgrTokenA = (await loginAs(api.baseUrl, fx.usersA.riskMgr.email, fx.password, fx.tenantAId)).token;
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

  it('DPRM / DSR full 7-stage workflow, RBAC approval restrictions, history, and tenant isolation', async () => {
    const createDsr = await apiReq(api.baseUrl, 'POST', '/api/dsr', sysAdminTokenA, {
      request_type: 'ERASURE',
      data_subject_name: 'QA Subject',
      data_subject_identifier: 'qa.subject@qa.invalid',
      description: 'Erase all marketing data',
    });
    assert.equal(createDsr.status, 201);
    const dsrId = createDsr.json.data.id;
    assert.equal(createDsr.json.data.status, 'SUBMITTED');

    // Verify identity -> Assign -> Collect Data
    assert.equal((await apiReq(api.baseUrl, 'PATCH', `/api/dsr/${dsrId}/verify-identity`, sysAdminTokenA, { verification_status: 'VERIFIED', notes: 'ID checked' })).status, 200);
    assert.equal((await apiReq(api.baseUrl, 'PATCH', `/api/dsr/${dsrId}/assign`, sysAdminTokenA, { assigned_to: fx.usersA.policyMgr.id, notes: 'Assigned' })).status, 200);
    assert.equal((await apiReq(api.baseUrl, 'PATCH', `/api/dsr/${dsrId}/collect-data`, sysAdminTokenA, { data_collection_notes: 'Collected across 2 systems' })).status, 200);

    // AUDITOR cannot approve DSR; POLICY_MGR / SYSTEM_ADMIN can
    assert.equal((await apiReq(api.baseUrl, 'PATCH', `/api/dsr/${dsrId}/approve`, auditorTokenA, { approval_status: 'APPROVED' })).status, 403);
    assert.equal((await apiReq(api.baseUrl, 'PATCH', `/api/dsr/${dsrId}/approve`, policyMgrTokenA, { approval_status: 'APPROVED', approval_notes: 'Approved' })).status, 200);

    // Generate response -> Close
    assert.equal((await apiReq(api.baseUrl, 'PATCH', `/api/dsr/${dsrId}/generate-response`, sysAdminTokenA, { response_summary: 'Erasure completed', response_file_name: 'erasure-confirmation.pdf' })).status, 200);
    const closeRes = await apiReq(api.baseUrl, 'PATCH', `/api/dsr/${dsrId}/close`, sysAdminTokenA, { resolution_notes: 'Closed cleanly' });
    assert.equal(closeRes.status, 200);
    assert.equal(closeRes.json.data.status, 'CLOSED');

    // History integrity
    const histRes = await apiReq(api.baseUrl, 'GET', `/api/dsr/${dsrId}/history`, auditorTokenA);
    assert.equal(histRes.status, 200);
    assert.ok(histRes.json.data.length >= 6);

    // Cross-tenant isolation
    assert.equal((await apiReq(api.baseUrl, 'GET', `/api/dsr/${dsrId}`, sysAdminTokenB)).status, 404);
  });

  it('DPIA / PIA creation, scoring, valid/invalid transitions, remediations, and tenant isolation', async () => {
    assert.equal((await apiReq(api.baseUrl, 'POST', '/api/dpia', auditorTokenA, { title: 'Blocked' })).status, 403);
    assert.equal((await apiReq(api.baseUrl, 'POST', '/api/dpia', riskMgrTokenA, {})).status, 400);

    const dpiaRes = await apiReq(api.baseUrl, 'POST', '/api/dpia', riskMgrTokenA, {
      title: 'QA AI Profiling DPIA',
      description: 'Automated profiling review',
      data_collection_score: 80,
      data_processing_score: 80,
      data_sharing_score: 70,
      data_retention_score: 70,
      security_controls_score: 80,
    });
    assert.equal(dpiaRes.status, 201);
    const dpiaId = dpiaRes.json.data.id;
    assert.equal(dpiaRes.json.data.overall_risk_score, 76);
    assert.equal(dpiaRes.json.data.risk_level, 'CRITICAL');

    // Cannot approve directly from DRAFT
    assert.equal((await apiReq(api.baseUrl, 'PUT', `/api/dpia/${dpiaId}/status`, riskMgrTokenA, { status: 'APPROVED' })).status, 400);

    // Valid transition DRAFT -> IN_REVIEW -> APPROVED
    assert.equal((await apiReq(api.baseUrl, 'PUT', `/api/dpia/${dpiaId}/status`, riskMgrTokenA, { status: 'IN_REVIEW' })).status, 200);
    assert.equal((await apiReq(api.baseUrl, 'PUT', `/api/dpia/${dpiaId}/status`, riskMgrTokenA, { status: 'APPROVED', reviewer_notes: 'Approved with controls' })).status, 200);

    // Remediation
    const remRes = await apiReq(api.baseUrl, 'POST', `/api/dpia/${dpiaId}/remediations`, riskMgrTokenA, {
      risk_item: 'Automated profiling bias',
      action_plan: 'Add human-in-the-loop review',
    });
    assert.equal(remRes.status, 201);

    // Cross-tenant isolation
    assert.equal((await apiReq(api.baseUrl, 'GET', `/api/dpia/${dpiaId}`, sysAdminTokenB)).status, 404);
  });

  it('Cookie Management inventory, banner recording, analytics, and validation', async () => {
    assert.equal((await apiReq(api.baseUrl, 'POST', '/api/cookies/inventory', auditorTokenA, { name: 'x', domain: 'x.com' })).status, 403);
    const addCookie = await apiReq(api.baseUrl, 'POST', '/api/cookies/inventory', policyMgrTokenA, {
      name: '_qa_ga',
      domain: 'qa.trustsphere.invalid',
      provider: 'QA Analytics',
      party_type: 'THIRD_PARTY',
      category: 'ANALYTICS',
      duration: '1 Year',
    });
    assert.equal(addCookie.status, 201);

    const bannerSave = await apiReq(api.baseUrl, 'POST', '/api/cookies/consent', null, {
      session_identifier: `QA_SESS_${fx.tag}`,
      essential_accepted: true,
      analytics_accepted: true,
    }, { 'x-tenant-id': String(fx.tenantAId) });
    assert.equal(bannerSave.status, 201);

    const analytics = await apiReq(api.baseUrl, 'GET', '/api/cookies/analytics', auditorTokenA);
    assert.equal(analytics.status, 200);
    assert.equal(analytics.json.data.total_cookies, 1);
    assert.equal(analytics.json.data.analytics.total_sessions, 1);
  });

  it('RoPA, Data Inventory & Data Flows, TPRM (exact 25/20/25/15/15 scoring), Incidents, and Dashboard KPIs', async () => {
    // RoPA
    const ropaRes = await apiReq(api.baseUrl, 'POST', '/api/ropa', policyMgrTokenA, {
      activity_name: 'QA Customer Onboarding',
      purpose_description: 'Identity verification and onboarding',
      legal_basis: 'CONTRACT',
      retention_period: '7 Years',
      controller_name: 'QA Tenant A Corp',
    });
    assert.equal(ropaRes.status, 201);
    const ropaId = ropaRes.json.data.id;

    // Data Inventory & Flows
    const srcAsset = await apiReq(api.baseUrl, 'POST', '/api/data-inventory/assets', riskMgrTokenA, {
      asset_name: 'QA CRM DB',
      asset_type: 'DATABASE',
      system_source: 'MySQL',
      location: 'ap-south-1',
      retention_policy: '7 Years',
      sensitivity_level: 'RESTRICTED',
    });
    assert.equal(srcAsset.status, 201);
    const srcAssetId = srcAsset.json.data.id;

    const flowRes = await apiReq(api.baseUrl, 'POST', '/api/data-inventory/flows', riskMgrTokenA, {
      flow_name: 'CRM to Billing Sync',
      source_asset_id: srcAssetId,
      ropa_id: ropaId,
      recipient_name: 'Billing Engine',
      transfer_mechanism: 'Internal TLS',
    });
    assert.equal(flowRes.status, 201);

    // Cross-tenant check on Data Flow (Tenant B trying to link Tenant A asset!)
    const crossFlow = await apiReq(api.baseUrl, 'POST', '/api/data-inventory/flows', sysAdminTokenB, {
      flow_name: 'Cross Tenant Flow Attempt',
      source_asset_id: srcAssetId,
      recipient_name: 'Attacker',
      transfer_mechanism: 'HTTPS',
    });
    assert.ok([400, 403, 404].includes(crossFlow.status), `Cross-tenant data flow must be blocked, got ${crossFlow.status}`);

    // TPRM Vendor & Exact Weighted Scoring
    const vendorRes = await apiReq(api.baseUrl, 'POST', '/api/tprm/vendors', riskMgrTokenA, {
      vendor_name: 'QA Cloud Mailer',
      vendor_type: 'SAAS',
      services_provided: 'Transactional Emails',
      contact_email: 'security@qamailer.invalid',
    });
    assert.equal(vendorRes.status, 201);
    const vendorId = vendorRes.json.data.id;

    // 80*0.25 + 60*0.20 + 80*0.25 + 40*0.15 + 100*0.15 = 20 + 12 + 20 + 6 + 15 = 73 (HIGH)
    const tprmAssess = await apiReq(api.baseUrl, 'POST', `/api/tprm/vendors/${vendorId}/assessments`, riskMgrTokenA, {
      sensitivity_score: 80,
      compliance_exposure_score: 60,
      security_controls_score: 80,
      vendor_maturity_score: 40,
      incident_history_score: 100,
    });
    assert.equal(tprmAssess.status, 201);
    assert.equal(tprmAssess.json.data.overall_risk_score, 73);
    assert.equal(tprmAssess.json.data.risk_level, 'HIGH');

    // Cross-tenant check on TPRM finding (Tenant B trying to add finding to Tenant A vendor!)
    const crossFinding = await apiReq(api.baseUrl, 'POST', `/api/tprm/vendors/${vendorId}/findings`, sysAdminTokenB, {
      finding_title: 'Cross Tenant Finding',
      category: 'SECURITY',
      remediation_plan: 'Should be rejected',
    });
    assert.ok([400, 403, 404].includes(crossFinding.status), `Cross-tenant TPRM finding must be blocked, got ${crossFinding.status}`);

    // Privacy Incident lifecycle
    const incRes = await apiReq(api.baseUrl, 'POST', '/api/incidents', riskMgrTokenA, {
      title: 'QA Misconfigured Bucket',
      description: 'Temporary read access exposure',
      affected_data_categories: 'Email Addresses',
      affected_subjects_count: 25,
      severity: 'HIGH',
    });
    assert.equal(incRes.status, 201);
    const incId = incRes.json.data.id;

    assert.equal((await apiReq(api.baseUrl, 'PUT', `/api/incidents/${incId}/status`, riskMgrTokenA, { status: 'CONTAINMENT', containment_actions: 'Blocked public access' })).status, 200);
    assert.equal((await apiReq(api.baseUrl, 'PUT', `/api/incidents/${incId}/status`, riskMgrTokenA, { status: 'INVALID_STAGE' })).status, 400);

    // Dashboard KPIs match QA Tenant A records
    const dashRes = await apiReq(api.baseUrl, 'GET', '/api/dashboard/compliance-overview', auditorTokenA);
    assert.equal(dashRes.status, 200);
    assert.equal(dashRes.json.data.incidents.active, 1);
    assert.equal(dashRes.json.data.vendors.total, 1);
    assert.equal(dashRes.json.data.governance.ropa_count, 1);
    assert.equal(dashRes.json.data.governance.data_asset_count, 1);

    // System Audit Logs populated in DB for Tenant A actions
    const [auditRows] = await fx.pool.query(
      `SELECT module, action FROM system_audit_logs WHERE tenant_id = ?`,
      [fx.tenantAId]
    );
    assert.ok(auditRows.length >= 4, 'Sensitive actions should produce system_audit_logs rows');
  });
});
