import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createQaFixtures, cleanupQaFixtures } from '../helpers/qaFixtures.mjs';
import { startQaApiServer, loginAs, apiReq } from './apiTestHelper.mjs';

describe('QA API 05: PrayogBharti TPRM V2.0 Official Questionnaire End-to-End API', () => {
  let server;
  let fx;
  let sysAdminA;
  let riskMgrA;
  let auditorA;
  let vendorRespondentA;
  let sysAdminB;

  before(async () => {
    fx = await createQaFixtures(`tprm05_${Date.now()}`);
    server = await startQaApiServer();

    [sysAdminA, riskMgrA, auditorA, vendorRespondentA, sysAdminB] = await Promise.all([
      loginAs(server.baseUrl, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId),
      loginAs(server.baseUrl, fx.usersA.riskMgr.email, fx.password, fx.tenantAId),
      loginAs(server.baseUrl, fx.usersA.auditor.email, fx.password, fx.tenantAId),
      loginAs(server.baseUrl, fx.usersA.standardUser.email, fx.password, fx.tenantAId),
      loginAs(server.baseUrl, fx.usersB.sysAdmin.email, fx.password, fx.tenantBId),
    ]);
  });

  after(async () => {
    await server?.close();
    await cleanupQaFixtures(fx);
  });

  it('imports all 109 official questions and executes complete 11-step vendor -> evaluator workflow + versioning + isolation', async () => {
    // 1. Verify Official V2.0 Question Bank in live MySQL
    const versionsRes = await apiReq(server.baseUrl, 'GET', '/api/tprm/question-bank/versions', auditorA.token);
    assert.equal(versionsRes.status, 200);
    const officialV2 = versionsRes.json.data.find((v) => v.template_code === 'PRAYOGBHARTI_TPRA' && v.version_label === '2.0');
    assert.ok(officialV2, 'Official PrayogBharti TPRA V2.0 must be seeded');
    assert.equal(officialV2.question_count, 109);
    assert.equal(officialV2.section_count, 18);

    const bankDetails = await apiReq(server.baseUrl, 'GET', `/api/tprm/question-bank/versions/${officialV2.id}`, auditorA.token);
    assert.equal(bankDetails.status, 200);
    assert.equal(bankDetails.json.data.questions.length, 109);
    assert.equal(bankDetails.json.data.sections.length, 18);
    assert.equal(bankDetails.json.data.questions[0].question_number, 1);
    assert.equal(bankDetails.json.data.questions[108].question_number, 109);

    // Locked official baseline cannot be modified directly
    const lockAttempt = await apiReq(server.baseUrl, 'PUT', `/api/tprm/question-bank/versions/${officialV2.id}`, riskMgrA.token, {
      title: 'Overwritten Title',
    });
    assert.equal(lockAttempt.status, 403);

    // 2. Register Vendor & Create V2.0 Assessment in DRAFT (Steps 1-4)
    const vendorRes = await apiReq(server.baseUrl, 'POST', '/api/tprm/vendors', riskMgrA.token, {
      vendor_name: `QA Official TPRA Vendor ${fx.tag}`,
      vendor_type: 'SAAS',
      services_provided: 'Cloud ERP',
      contact_email: fx.usersA.standardUser.email,
    });
    assert.equal(vendorRes.status, 201);
    const vendorId = vendorRes.json.data.id;

    const createAssess = await apiReq(server.baseUrl, 'POST', '/api/tprm/assessments', riskMgrA.token, {
      vendor_id: vendorId,
      questionnaire_version_id: officialV2.id,
      application_name: 'Cloud ERP SaaS',
      vendor_address: 'Bengaluru, India',
      scope_of_work: 'Payroll and attendance processing',
      contract_period: '2027-2029',
      vendor_respondent_user_id: fx.usersA.standardUser.id,
      evaluator_spoc_user_id: fx.usersA.riskMgr.id,
      evaluator_spoc_department: 'GRC & InfoSec',
      share_immediately: false,
    });
    assert.equal(createAssess.status, 201);
    const assessmentId = createAssess.json.data.assessment.id;
    assert.equal(createAssess.json.data.assessment.status, 'DRAFT');
    assert.equal(createAssess.json.data.items.length, 109);

    // Vendor cannot access unshared DRAFT
    assert.equal((await apiReq(server.baseUrl, 'GET', `/api/tprm/assessments/${assessmentId}`, vendorRespondentA.token)).status, 403);

    // 3. Share Questionnaire with Vendor (Step 5)
    const shareRes = await apiReq(server.baseUrl, 'POST', `/api/tprm/assessments/${assessmentId}/share`, riskMgrA.token, {});
    assert.equal(shareRes.status, 200);
    assert.equal(shareRes.json.data.assessment.status, 'SHARED_WITH_VENDOR');

    // Assigned vendor can access; Tenant B is isolated (404)
    assert.equal((await apiReq(server.baseUrl, 'GET', `/api/tprm/assessments/${assessmentId}`, vendorRespondentA.token)).status, 200);
    assert.equal((await apiReq(server.baseUrl, 'GET', `/api/tprm/assessments/${assessmentId}`, sysAdminB.token)).status, 404);

    // 4. Vendor saves partial draft (Q1..Q10) & resumes (Step 6)
    const allItems = bankDetails.json.data.questions;
    const partialPayload = allItems.slice(0, 10).map((q) => ({
      question_id: q.id,
      vendor_status: 'Yes',
      vendor_response: `Implemented control for Q${q.question_number}`,
    }));

    const draftRes = await apiReq(server.baseUrl, 'PUT', `/api/tprm/assessments/${assessmentId}/responses`, vendorRespondentA.token, {
      responses: partialPayload,
    });
    assert.equal(draftRes.status, 200);
    assert.equal(draftRes.json.data.assessment.status, 'IN_PROGRESS');
    assert.equal(draftRes.json.data.assessment.answered_count, 10);

    // Vendor cannot smuggle evaluator_risk_rating via /responses
    const tamperRes = await apiReq(server.baseUrl, 'PUT', `/api/tprm/assessments/${assessmentId}/responses`, vendorRespondentA.token, {
      responses: [{ question_id: allItems[0].id, vendor_status: 'Yes', evaluator_risk_rating: 'No Risk' }],
    });
    assert.equal(tamperRes.status, 403);

    // 5. Vendor uploads supporting PDF evidence to Q1 & verifies download + RBAC (Step 7)
    const pdfBuf = Buffer.from('%PDF-1.4\n%ISO27001 Certificate QA\n%%EOF');
    const fd = new FormData();
    fd.append('file', new Blob([pdfBuf], { type: 'application/pdf' }), 'iso-27001-cert.pdf');
    const upRes = await fetch(`${server.baseUrl}/api/tprm/assessments/${assessmentId}/questions/${allItems[0].id}/evidence`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${vendorRespondentA.token}` },
      body: fd,
    });
    assert.equal(upRes.status, 201);
    const evId = (await upRes.json()).data.id;

    // Invalid executable rejected
    const badFd = new FormData();
    badFd.append('file', new Blob([Buffer.from('MZ\x90\x00')], { type: 'application/octet-stream' }), 'bad.exe');
    assert.equal(
      (
        await fetch(`${server.baseUrl}/api/tprm/assessments/${assessmentId}/questions/${allItems[0].id}/evidence`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${vendorRespondentA.token}` },
          body: badFd,
        })
      ).status,
      400
    );

    // Download evidence matches bytes; Tenant B blocked
    const dlRes = await fetch(`${server.baseUrl}/api/tprm/assessments/${assessmentId}/evidence/${evId}/download`, {
      headers: { Authorization: `Bearer ${riskMgrA.token}` },
    });
    assert.equal(dlRes.status, 200);
    assert.equal(Buffer.from(await dlRes.arrayBuffer()).equals(pdfBuf), true);
    assert.equal(
      (
        await fetch(`${server.baseUrl}/api/tprm/assessments/${assessmentId}/evidence/${evId}/download`, {
          headers: { Authorization: `Bearer ${sysAdminB.token}` },
        })
      ).status,
      404
    );

    // 6. Premature submit fails when questions remain unanswered; full 109 submit succeeds (Step 8)
    const badSubmit = await apiReq(server.baseUrl, 'POST', `/api/tprm/assessments/${assessmentId}/submit`, vendorRespondentA.token, {});
    assert.equal(badSubmit.status, 400);

    const restPayload = allItems.slice(10).map((q) => ({
      question_id: q.id,
      vendor_status: q.question_number % 10 === 0 ? 'Partial' : 'Yes',
      vendor_response: `Documented response for Q${q.question_number}`,
    }));
    assert.equal(
      (
        await apiReq(server.baseUrl, 'PUT', `/api/tprm/assessments/${assessmentId}/responses`, vendorRespondentA.token, {
          responses: restPayload,
        })
      ).status,
      200
    );

    const subRes = await apiReq(server.baseUrl, 'POST', `/api/tprm/assessments/${assessmentId}/submit`, vendorRespondentA.token, {});
    assert.equal(subRes.status, 200);
    assert.equal(subRes.json.data.assessment.status, 'SUBMITTED');
    assert.equal(subRes.json.data.assessment.answered_count, 109);

    // 7. Evaluator Review, Risk Rating, Conclusion & Finalization (Steps 9-11)
    assert.equal((await apiReq(server.baseUrl, 'POST', `/api/tprm/assessments/${assessmentId}/evaluate`, vendorRespondentA.token, {})).status, 404); // wrong method
    assert.equal((await apiReq(server.baseUrl, 'PUT', `/api/tprm/assessments/${assessmentId}/evaluate`, vendorRespondentA.token, { evaluations: [] })).status, 403);
    assert.equal((await apiReq(server.baseUrl, 'POST', `/api/tprm/assessments/${assessmentId}/start-review`, auditorA.token, {})).status, 403);

    const startRev = await apiReq(server.baseUrl, 'POST', `/api/tprm/assessments/${assessmentId}/start-review`, riskMgrA.token, {});
    assert.equal(startRev.status, 200);
    assert.equal(startRev.json.data.assessment.status, 'IN_REVIEW');

    const evalSave = await apiReq(server.baseUrl, 'PUT', `/api/tprm/assessments/${assessmentId}/evaluate`, riskMgrA.token, {
      data_sensitivity: 'HIGH_RISK',
      evaluations: [
        { question_id: allItems[0].id, evaluator_risk_rating: 'No Risk', evaluator_conclusion: 'Verified ISO 27001 cert' },
        { question_id: allItems[9].id, evaluator_risk_rating: 'Medium', evaluator_conclusion: 'Needs consent screenshot verification' },
      ],
    });
    assert.equal(evalSave.status, 200);
    assert.equal(evalSave.json.data.assessment.rated_count, 2);

    const finRes = await apiReq(server.baseUrl, 'POST', `/api/tprm/assessments/${assessmentId}/finalize`, riskMgrA.token, {
      decision: 'FINALIZED',
      overall_risk_outcome: 'Medium',
      data_sensitivity: 'HIGH_RISK',
      evaluator_conclusion: 'Approved with minor Q10 consent follow-up action',
    });
    assert.equal(finRes.status, 200);
    assert.equal(finRes.json.data.assessment.status, 'FINALIZED');
    assert.equal(finRes.json.data.assessment.overall_risk_outcome, 'Medium');
    assert.ok(finRes.json.data.history.some((h) => h.action === 'ASSESSMENT_FINALIZED'));

    // 8. Future Question Bank Version Cloning + Historical Assessment Preservation
    const cloneRes = await apiReq(server.baseUrl, 'POST', '/api/tprm/question-bank/versions', sysAdminA.token, {
      clone_from_version_id: officialV2.id,
      version_label: '3.0',
      title: 'PrayogBharti TPRA V3.0 Draft',
      status: 'DRAFT',
    });
    assert.equal(cloneRes.status, 201);
    const v3Id = cloneRes.json.data.version.id;
    assert.equal(cloneRes.json.data.questions.length, 109);

    const addQRes = await apiReq(server.baseUrl, 'POST', `/api/tprm/question-bank/versions/${v3Id}/questions`, sysAdminA.token, {
      section_title: 'AI Governance Extensions',
      question_text: 'Does the vendor enforce AI training data opt-out safeguards?',
      evidence_expected: 'AI Governance Policy',
    });
    assert.equal(addQRes.status, 201);

    // Historical V2.0 assessment STILL locked at V2.0 with exactly 109 questions
    const histAssess = await apiReq(server.baseUrl, 'GET', `/api/tprm/assessments/${assessmentId}`, auditorA.token);
    assert.equal(histAssess.status, 200);
    assert.equal(histAssess.json.data.version.version_label, '2.0');
    assert.equal(histAssess.json.data.items.length, 109);
  });
});
