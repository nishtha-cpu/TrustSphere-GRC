import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createQaFixtures, cleanupQaFixtures, closeDbPool } from '../helpers/qaFixtures.mjs';
import { startQaApiServer, loginAs, apiReq } from './apiTestHelper.mjs';

describe('QA API Suite 02: Consent Management Deep Edge-to-Edge Tests', () => {
  let api;
  let fx;
  let sysAdminTokenA;
  let policyMgrTokenA;
  let auditorTokenA;
  let stdUserTokenA;
  let sysAdminTokenB;

  before(async () => {
    api = await startQaApiServer();
    fx = await createQaFixtures(`api02_${Date.now()}`);
    sysAdminTokenA = (await loginAs(api.baseUrl, fx.usersA.sysAdmin.email, fx.password, fx.tenantAId)).token;
    policyMgrTokenA = (await loginAs(api.baseUrl, fx.usersA.policyMgr.email, fx.password, fx.tenantAId)).token;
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

  it('validates processing purpose creation, duplicates, legal basis, versioning, archive, RBAC, and tenant isolation', async () => {
    // Missing required fields
    assert.equal((await apiReq(api.baseUrl, 'POST', '/api/consent-purposes', sysAdminTokenA, { name: 'Missing Code' })).status, 400);
    assert.equal((await apiReq(api.baseUrl, 'POST', '/api/consent-purposes', sysAdminTokenA, { purpose_code: 'PURP-NO-NAME' })).status, 400);

    // Invalid legal basis
    const badBasis = await apiReq(api.baseUrl, 'POST', '/api/consent-purposes', sysAdminTokenA, {
      purpose_code: 'PURP-BAD-BASIS',
      name: 'Invalid Basis',
      legal_basis: 'INVALID_BASIS',
    });
    assert.equal(badBasis.status, 400);

    // Unauthorized role cannot create purpose
    assert.equal(
      (await apiReq(api.baseUrl, 'POST', '/api/consent-purposes', auditorTokenA, {
        purpose_code: 'PURP-AUD-FAIL',
        name: 'Auditor Attempt',
        legal_basis: 'CONSENT',
      })).status,
      403
    );

    // Valid create by POLICY_MGR
    const createRes = await apiReq(api.baseUrl, 'POST', '/api/consent-purposes', policyMgrTokenA, {
      purpose_code: 'purp-qa-mkt',
      name: 'QA Marketing Emails',
      description: 'Email address and marketing opt-in preferences',
      legal_basis: 'CONSENT',
    });
    assert.equal(createRes.status, 201);
    const purpose = createRes.json?.data;
    assert.equal(purpose.purpose_code, 'PURP-QA-MKT');
    assert.equal(purpose.version, 1);
    assert.equal(purpose.status, 'ACTIVE');

    // Duplicate purpose code rejected (400 or 409)
    const dupRes = await apiReq(api.baseUrl, 'POST', '/api/consent-purposes', sysAdminTokenA, {
      purpose_code: 'PURP-QA-MKT',
      name: 'Duplicate Code',
      legal_basis: 'CONSENT',
    });
    assert.ok([400, 409].includes(dupRes.status), `Duplicate should return 400/409, got ${dupRes.status}`);

    // Search & filter
    const searchRes = await apiReq(api.baseUrl, 'GET', '/api/consent-purposes?search=PURP-QA-MKT&status=ACTIVE', auditorTokenA);
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.json?.data?.length, 1);

    // Update purpose increments version and keeps purpose_code immutable
    const updateRes = await apiReq(api.baseUrl, 'PUT', `/api/consent-purposes/${purpose.id}`, sysAdminTokenA, {
      purpose_code: 'PURP-HACKED-CODE',
      name: 'QA Marketing Emails Updated',
      legal_basis: 'LEGITIMATE_INTERESTS',
    });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.json?.data?.purpose_code, 'PURP-QA-MKT');
    assert.equal(updateRes.json?.data?.name, 'QA Marketing Emails Updated');
    assert.equal(updateRes.json?.data?.version, 2);

    // Cross-tenant B cannot view, update, or delete Tenant A's purpose
    assert.equal((await apiReq(api.baseUrl, 'GET', `/api/consent-purposes/${purpose.id}`, sysAdminTokenB)).status, 404);
    assert.equal(
      (await apiReq(api.baseUrl, 'PUT', `/api/consent-purposes/${purpose.id}`, sysAdminTokenB, { name: 'Cross Tenant' })).status,
      404
    );
    assert.equal((await apiReq(api.baseUrl, 'DELETE', `/api/consent-purposes/${purpose.id}`, sysAdminTokenB)).status, 404);

    // POLICY_MGR and AUDITOR cannot archive; SYSTEM_ADMIN can archive
    assert.equal((await apiReq(api.baseUrl, 'DELETE', `/api/consent-purposes/${purpose.id}`, policyMgrTokenA)).status, 403);
    assert.equal((await apiReq(api.baseUrl, 'DELETE', `/api/consent-purposes/${purpose.id}`, auditorTokenA)).status, 403);
    const delRes = await apiReq(api.baseUrl, 'DELETE', `/api/consent-purposes/${purpose.id}`, sysAdminTokenA);
    assert.equal(delRes.status, 200);
  });

  it('covers consent lifecycle (GRANTED, DENIED, WITHDRAWN, EXPIRED), history immutability, preference center, export & analytics', async () => {
    const pRes = await apiReq(api.baseUrl, 'POST', '/api/consent-purposes', sysAdminTokenA, {
      purpose_code: 'PURP-QA-LIFE',
      name: 'QA Lifecycle Purpose',
      description: 'Personalization data',
      legal_basis: 'CONSENT',
    });
    assert.equal(pRes.status, 201);
    const purposeId = pRes.json.data.id;

    // Cross-tenant B cannot create a consent referencing Tenant A's purpose
    const crossPurposeConsent = await apiReq(api.baseUrl, 'POST', '/api/consents', sysAdminTokenB, {
      purpose_id: purposeId,
      data_subject_identifier: 'cross@qa.invalid',
      status: 'GRANTED',
      source: 'WEB_FORM',
    });
    assert.ok([400, 403, 404].includes(crossPurposeConsent.status));

    // Create GRANTED consent for Tenant A standardUser
    const grantRes = await apiReq(api.baseUrl, 'POST', '/api/consents', sysAdminTokenA, {
      purpose_id: purposeId,
      user_id: fx.usersA.standardUser.id,
      data_subject_identifier: fx.usersA.standardUser.email,
      status: 'GRANTED',
      source: 'WEB_PORTAL',
    });
    assert.equal(grantRes.status, 201);
    const consentId = grantRes.json.data.id;

    // Create DENIED consent on a second purpose
    const p2Res = await apiReq(api.baseUrl, 'POST', '/api/consent-purposes', sysAdminTokenA, {
      purpose_code: 'PURP-QA-DENY',
      name: 'QA Denied Purpose',
      legal_basis: 'CONSENT',
    });
    const denyRes = await apiReq(api.baseUrl, 'POST', '/api/consents', sysAdminTokenA, {
      purpose_id: p2Res.json.data.id,
      data_subject_identifier: 'denied.subject@qa.invalid',
      status: 'DENIED',
      source: 'API',
    });
    assert.equal(denyRes.status, 201);
    assert.equal(denyRes.json.data.status, 'DENIED');

    // Create already-past expiry consent to verify EXPIRED handling in analytics
    const p3Res = await apiReq(api.baseUrl, 'POST', '/api/consent-purposes', sysAdminTokenA, {
      purpose_code: 'PURP-QA-EXP',
      name: 'QA Expired Purpose',
      legal_basis: 'CONSENT',
    });
    const expCreate = await apiReq(api.baseUrl, 'POST', '/api/consents', sysAdminTokenA, {
      purpose_id: p3Res.json.data.id,
      data_subject_identifier: 'expired.subject@qa.invalid',
      status: 'GRANTED',
      source: 'MOBILE_APP',
      expires_at: '2020-01-01T00:00:00.000Z',
    });
    assert.equal(expCreate.status, 201);

    // Withdraw granted consent
    const withdrawRes = await apiReq(api.baseUrl, 'POST', `/api/consents/${consentId}/withdraw`, sysAdminTokenA, {
      notes: 'QA withdrawal verification',
    });
    assert.equal(withdrawRes.status, 200);
    assert.equal(withdrawRes.json.data.status, 'WITHDRAWN');

    // Verify history audit log contains creation + withdrawal and cannot be deleted/mutated via API
    const histRes = await apiReq(api.baseUrl, 'GET', `/api/consents/${consentId}/history`, auditorTokenA);
    assert.equal(histRes.status, 200);
    assert.ok(histRes.json.data.length >= 2);
    const delHist = await apiReq(api.baseUrl, 'DELETE', `/api/consents/${consentId}/history`, sysAdminTokenA);
    assert.equal(delHist.status, 404);

    // Renew withdrawn consent
    const renewRes = await apiReq(api.baseUrl, 'POST', `/api/consents/${consentId}/renew`, sysAdminTokenA, {
      notes: 'QA renewal verification',
    });
    assert.equal(renewRes.status, 200);
    assert.equal(renewRes.json.data.status, 'GRANTED');

    // Analytics reflects counts accurately (after marking past-due expiry)
    const analyticsRes = await apiReq(api.baseUrl, 'GET', '/api/consents/analytics/trends', auditorTokenA);
    assert.equal(analyticsRes.status, 200);
    assert.equal(analyticsRes.json.data.summary.total_consents, 3);
    assert.equal(analyticsRes.json.data.summary.active_consents, 1);
    assert.equal(analyticsRes.json.data.summary.denied_consents, 1);
    assert.equal(analyticsRes.json.data.summary.expired_consents, 1);

    // Standard user self-service Preference Center: view, update, history, download JSON & CSV
    const myPrefs = await apiReq(api.baseUrl, 'GET', '/api/preference-center/my-preferences', stdUserTokenA);
    assert.equal(myPrefs.status, 200);
    assert.ok(myPrefs.json.data.length >= 1);

    const updPref = await apiReq(api.baseUrl, 'POST', '/api/preference-center/my-preferences', stdUserTokenA, {
      purpose_id: purposeId,
      status: 'WITHDRAWN',
      notes: 'Self-service opt out',
    });
    assert.equal(updPref.status, 200);

    const myHist = await apiReq(api.baseUrl, 'GET', '/api/preference-center/my-history', stdUserTokenA);
    assert.equal(myHist.status, 200);
    assert.ok(myHist.json.data.length >= 3);

    const dlJson = await apiReq(api.baseUrl, 'GET', '/api/preference-center/download?format=json', stdUserTokenA);
    assert.equal(dlJson.status, 200);
    assert.ok(!dlJson.text.includes('denied.subject@qa.invalid'), 'Export must never leak other users records');

    const dlCsv = await apiReq(api.baseUrl, 'GET', '/api/preference-center/download?format=csv', stdUserTokenA);
    assert.equal(dlCsv.status, 200);
    assert.ok(dlCsv.text.includes('PURP-QA-LIFE'));

    // Tenant B admin cannot read Tenant A's consent
    assert.equal((await apiReq(api.baseUrl, 'GET', `/api/consents/${consentId}`, sysAdminTokenB)).status, 404);
  });
});
