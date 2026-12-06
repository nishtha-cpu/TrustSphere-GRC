import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const qaRoot = path.resolve(__dirname, '..');
const reportsDir = path.join(qaRoot, 'reports');
const templatePath = 'C:/Users/CloudWire/Downloads/TrustSphere_GRC_Deployment_QA_Tracker.xlsx';
const playwrightJsonPath = path.join(qaRoot, 'results', 'playwright-results.json');

fs.mkdirSync(reportsDir, { recursive: true });

const TEST_DATE = '2026-12-06';
const TESTER = 'Antigravity Automated QA';

// Parse Playwright JSON results for live verified timings & pass counts
let pwStats = { total: 0, passed: 0, failed: 0, specs: [] };
if (fs.existsSync(playwrightJsonPath)) {
  const pw = JSON.parse(fs.readFileSync(playwrightJsonPath, 'utf8'));
  const walkSuite = (suite, filePrefix = '') => {
    const file = suite.file || filePrefix;
    for (const spec of suite.specs || []) {
      const ok = spec.ok;
      const dur = spec.tests?.[0]?.results?.[0]?.duration ?? 0;
      pwStats.total += 1;
      if (ok) pwStats.passed += 1;
      else pwStats.failed += 1;
      pwStats.specs.push({ file, title: spec.title, ok, durationMs: dur });
    }
    for (const child of suite.suites || []) {
      walkSuite(child, file);
    }
  };
  for (const s of pw.suites || []) walkSuite(s);
}

// Per-TC results for all 79 planned QA Test Cases in TrustSphere_GRC_Deployment_QA_Tracker.xlsx
const tcUpdates = {
  // TS-01 Authentication & Session
  'TS-01-TC-001': {
    status: 'Passed',
    actual: 'Valid login via UI & POST /api/auth/login succeeds (200), returns JWT + role objects [{id,code,name}], redirects to Dashboard.',
    evidence: 'qa/api/01-auth-rbac-security.test.mjs; qa/e2e/01-auth-session.spec.mjs; backend/tests/auth.test.js',
    remarks: '[Automated] Verified empty initial fields and valid multi-tenant authentication.',
  },
  'TS-01-TC-002': {
    status: 'Passed',
    actual: 'Invalid password returns 401 "Invalid email or password" and stays visible on LoginPage without reload or session creation.',
    evidence: 'BUG-001 (Closed, commit d673dfd); qa/e2e/01-auth-session.spec.mjs; frontend/tests/loginFlow.test.mjs',
    remarks: '[Automated] BUG-001 fix preserved and verified across unit, API, and Chrome E2E.',
  },
  'TS-01-TC-003': {
    status: 'Passed',
    actual: 'Unknown email returns identical 401 generic error "Invalid email or password" without email enumeration.',
    evidence: 'qa/api/01-auth-rbac-security.test.mjs; qa/e2e/01-auth-session.spec.mjs; backend/tests/auth.test.js',
    remarks: '[Automated] Error body matches invalid password response identically.',
  },
  'TS-01-TC-004': {
    status: 'Passed',
    actual: 'Browser page.reload() preserves authenticated session cleanly from sessionStorage/token without dropping user state.',
    evidence: 'qa/e2e/01-auth-session.spec.mjs',
    remarks: '[Automated] Verified session persistence across Chrome reload.',
  },
  'TS-01-TC-005': {
    status: 'Passed',
    actual: 'Clicking Logout clears session, returns to LoginPage, and subsequent browser history/reload requires re-authentication.',
    evidence: 'qa/e2e/01-auth-session.spec.mjs; qa/api/01-auth-rbac-security.test.mjs',
    remarks: '[Automated] Note: BRD NFR Multi-Factor Authentication (MFA) is not implemented (logged as BUG-011).',
  },

  // TS-02 Dashboard & Navigation
  'TS-02-TC-001': {
    status: 'Passed',
    actual: 'Compliance Dashboard loads cleanly for authorized GRC/admin roles with zero console errors or blank blocking widgets.',
    evidence: 'qa/e2e/02-dashboard-navigation.spec.mjs',
    remarks: '[Automated] Observation: standard USER role lands on Dashboard causing 403 console error before navigating to Preference Center (BUG-018).',
  },
  'TS-02-TC-002': {
    status: 'Passed',
    actual: 'All 13 header navigation tabs (Dashboard, Consent, Preference Center, Risks, Audits, Policies, DPRM, DPIA, Cookies, RoPA, Data Inventory, TPRM, Incidents) open cleanly without uncaught errors.',
    evidence: 'qa/e2e/02-dashboard-navigation.spec.mjs',
    remarks: '[Automated] User Management UI and Audit Logs UI are absent from header navigation (BUG-012, BUG-013).',
  },
  'TS-02-TC-003': {
    status: 'Passed',
    actual: 'GET /api/dashboard/compliance-overview counts match newly created isolated QA Tenant A records (incidents=1, vendors=1, ropa=1, assets=1).',
    evidence: 'qa/api/04-privacy-modules.test.mjs',
    remarks: '[Automated] Verified live DB count consistency in isolated Tenant A.',
  },
  'TS-02-TC-004': {
    status: 'Passed',
    actual: 'Desktop (1440x900) and narrow (768x900) viewports render without header overlapping .main-content or horizontal overflow.',
    evidence: 'BUG-009 (Closed, commit a8cb8a7); qa/e2e/01-auth-session.spec.mjs',
    remarks: '[Automated] Fixed fixed-height .header overlap issue on wrapped navigation bars.',
  },

  // TS-03 User Management & RBAC
  'TS-03-TC-001': {
    status: 'Blocked',
    actual: 'Backend GET /api/users works (200 for admins, 403 for non-admins), but NO Frontend User Management UI page exists in App.jsx/Header.jsx.',
    evidence: 'BUG-012; qa/api/01-auth-rbac-security.test.mjs (API passed); frontend/src/components/Header.jsx',
    remarks: '[Blocked - Missing UI] Backend API verified; browser UI screen not implemented.',
  },
  'TS-03-TC-002': {
    status: 'Blocked',
    actual: 'Backend POST /api/users creates tenant-scoped users cleanly, but no Frontend User Creation form exists in the UI.',
    evidence: 'BUG-012; qa/api/01-auth-rbac-security.test.mjs (API passed)',
    remarks: '[Blocked - Missing UI] Backend API verified; browser UI form not implemented.',
  },
  'TS-03-TC-003': {
    status: 'Passed',
    actual: 'AUDITOR, POLICY_MGR, RISK_MGR, and USER roles strictly enforced on both frontend buttons (BUG-003, BUG-010) and backend RBAC middleware (403 on unauthorized actions).',
    evidence: 'BUG-003 (9e1557b); BUG-010 (73aa6dc); qa/api/01..04; qa/e2e/03-consent-module.spec.mjs',
    remarks: '[Automated] Verified role-object parsing [{id,code,name}] and RISK_MGR alias parity.',
  },
  'TS-03-TC-004': {
    status: 'Passed',
    actual: 'Non-admin user attempts to call PUT /api/users/:id/roles or POST /api/users to self-elevate are blocked with HTTP 403 Forbidden.',
    evidence: 'qa/api/01-auth-rbac-security.test.mjs',
    remarks: '[Automated] Privilege escalation blocked server-side.',
  },
  'TS-03-TC-005': {
    status: 'Passed',
    actual: 'Tenant B admin cannot read/modify/link Tenant A records across Risks, Audits, Policies, Consent, DSR, DPIA, Data Flows, and TPRM Findings.',
    evidence: 'BUG-004 (Closed, commit 07f9a05); BUG-008 (2ecdd89); backend/tests/tenantIsolation.test.js; qa/api/01..04',
    remarks: '[Automated] Fixed 3 cross-tenant foreign-key gaps in BUG-004 and hardcoded tenant_id:1 in BUG-008.',
  },

  // TS-04 Risk Management
  'TS-04-TC-001': {
    status: 'Passed',
    actual: 'Authorized RISK_MANAGER/RISK_MGR creates risks via UI modal and POST /api/risks; appears immediately in Risk Register.',
    evidence: 'BUG-008 (2ecdd89); BUG-010 (73aa6dc); qa/e2e/04-grc-core-modules.spec.mjs; qa/api/03-grc-core.test.mjs',
    remarks: '[Automated] Note: RiskForm still uses numeric category_id input instead of dynamic category dropdown (BUG-017).',
  },
  'TS-04-TC-002': {
    status: 'Passed',
    actual: 'Editing risk fields updates PUT /api/risks/:id and persists accurately across browser reload.',
    evidence: 'qa/e2e/04-grc-core-modules.spec.mjs; qa/api/03-grc-core.test.mjs',
    remarks: '[Automated] Verified UI & API persistence.',
  },
  'TS-04-TC-003': {
    status: 'Passed',
    actual: 'Submitting risk with missing required fields or cross-tenant owner/category is rejected with HTTP 400; UI required validation blocks blank form submit.',
    evidence: 'qa/api/03-grc-core.test.mjs',
    remarks: '[Automated] Validation verified.',
  },
  'TS-04-TC-004': {
    status: 'Passed',
    actual: 'Likelihood 4 x Impact 5 yields inherent/risk score = 20 in both backend POST /api/risk-assessments and RiskDetailsModal UI.',
    evidence: 'qa/api/03-grc-core.test.mjs; qa/e2e/04-grc-core-modules.spec.mjs',
    remarks: '[Automated] Scoring formula verified.',
  },
  'TS-04-TC-005': {
    status: 'Passed',
    actual: 'SYSTEM_ADMIN soft-deletes/archives risk (200); non-admin RISK_MANAGER blocked with 403; cross-tenant B blocked with 404.',
    evidence: 'qa/api/03-grc-core.test.mjs',
    remarks: '[Automated] API archive & RBAC verified.',
  },

  // TS-05 Audit Management
  'TS-05-TC-001': {
    status: 'Passed',
    actual: 'AUDITOR/admin creates audit via UI and POST /api/audits (201) and audit displays in list and persists across reload.',
    evidence: 'BUG-008 (2ecdd89); qa/e2e/04-grc-core-modules.spec.mjs; qa/api/03-grc-core.test.mjs',
    remarks: '[Automated] Audit CRUD & admin-only DELETE verified.',
  },
  'TS-05-TC-002': {
    status: 'Passed',
    actual: 'POST /api/audits/:id/team assigns tenant user with OBSERVER/AUDITOR role (201) and persists.',
    evidence: 'qa/api/03-grc-core.test.mjs',
    remarks: '[Automated] Verified Audit Team API.',
  },
  'TS-05-TC-003': {
    status: 'Passed',
    actual: 'POST /api/audits/:id/findings creates HIGH finding linked to parent audit and tenant; cross-tenant read blocked (404).',
    evidence: 'qa/api/03-grc-core.test.mjs',
    remarks: '[Automated] Verified Findings API & isolation.',
  },
  'TS-05-TC-004': {
    status: 'Passed',
    actual: 'POST /api/findings/:id/capa creates corrective action with owner_id & due_date linked to finding (201).',
    evidence: 'qa/api/03-grc-core.test.mjs',
    remarks: '[Automated] Verified CAPA API & tenant isolation.',
  },
  'TS-05-TC-005': {
    status: 'Passed',
    actual: 'POST /api/audits/:id/evidence saves file metadata (file_name, file_key, size, mime_type) with 201.',
    evidence: 'qa/api/03-grc-core.test.mjs',
    remarks: '[Automated] Confirms metadata-only storage; physical binary file upload/S3 integration is not implemented (BUG-017).',
  },

  // TS-06 Policy Management
  'TS-06-TC-001': {
    status: 'Passed',
    actual: 'POLICY_MGR/admin creates policy via UI and POST /api/policies (201); version v1 initializes in DRAFT status; AUDITOR blocked (403).',
    evidence: 'qa/e2e/04-grc-core-modules.spec.mjs; qa/api/03-grc-core.test.mjs',
    remarks: '[Automated] Policy creation & RBAC verified.',
  },
  'TS-06-TC-002': {
    status: 'Passed',
    actual: 'PUT /api/policy-versions/:id/review transitions policy version from DRAFT to UNDER_REVIEW (200).',
    evidence: 'qa/api/03-grc-core.test.mjs',
    remarks: '[Automated] Workflow review step verified.',
  },
  'TS-06-TC-003': {
    status: 'Passed',
    actual: 'SYSTEM_ADMIN approves UNDER_REVIEW policy version via PUT /approve (200); AUDITOR approval attempt denied with 403.',
    evidence: 'qa/api/03-grc-core.test.mjs',
    remarks: '[Automated] Approver RBAC verified.',
  },
  'TS-06-TC-004': {
    status: 'Passed',
    actual: 'Policy Version v1 created with version_number, label, markdown content, and change_summary; persists cleanly on policy details view.',
    evidence: 'qa/api/03-grc-core.test.mjs; qa/e2e/04-grc-core-modules.spec.mjs',
    remarks: '[Automated] Versioning workflow verified.',
  },
  'TS-06-TC-005': {
    status: 'Passed',
    actual: 'Attempting direct approval of a DRAFT version without UNDER_REVIEW returns HTTP 400 validation error.',
    evidence: 'qa/api/03-grc-core.test.mjs',
    remarks: '[Automated] State machine guard verified.',
  },

  // TS-07 Consent & Preference Center (Special Deep Focus)
  'TS-07-TC-001': {
    status: 'Passed',
    actual: 'Full Purpose lifecycle verified: Create, View read-only modal (BUG-002), Edit version bump v1->v2 (BUG-003, BUG-007), Duplicate code rejection (409/400), Legal basis validation, Search/Filter, Archive hiding Edit/Archive buttons, RBAC (SYSTEM_ADMIN vs POLICY_MGR vs AUDITOR).',
    evidence: 'BUG-002 (261107c); BUG-003 (9e1557b); BUG-007 (d493418); qa/api/02-consent-deep.test.mjs; qa/e2e/03-consent-module.spec.mjs',
    remarks: '[Automated] Special priority deep Consent QA passed 100%.',
  },
  'TS-07-TC-002': {
    status: 'Passed',
    actual: 'Consent records created for GRANTED and DENIED states via UI and POST /api/consents; invalid legal/status payloads rejected; persists across reload.',
    evidence: 'qa/api/02-consent-deep.test.mjs; qa/e2e/03-consent-module.spec.mjs',
    remarks: '[Automated] Multi-state creation & validation verified.',
  },
  'TS-07-TC-003': {
    status: 'Passed',
    actual: 'Withdrawing a GRANTED consent via ConsentDetailsPage UI and POST /api/consents/:id/withdraw updates status to WITHDRAWN and logs history.',
    evidence: 'qa/api/02-consent-deep.test.mjs; qa/e2e/03-consent-module.spec.mjs',
    remarks: '[Automated] Atomic withdrawal & UI status sync verified.',
  },
  'TS-07-TC-004': {
    status: 'Passed',
    actual: 'Consent History tab renders immutable events (CONSENT_GIVEN, CONSENT_WITHDRAWN, CONSENT_RENEWED) with zero edit/delete actions or endpoints.',
    evidence: 'qa/api/02-consent-deep.test.mjs; qa/e2e/03-consent-module.spec.mjs',
    remarks: '[Automated] Append-only immutability verified.',
  },
  'TS-07-TC-005': {
    status: 'Passed',
    actual: 'Standard user opens Preference Center tab in browser and GET /api/preference-center/my-preferences, views/toggles active tenant purposes, saves GRANTED -> WITHDRAWN without seeing other subjects.',
    evidence: 'qa/api/02-consent-deep.test.mjs; qa/e2e/03-consent-module.spec.mjs',
    remarks: '[Automated] Self-service isolation verified in both API & Chrome E2E.',
  },
  'TS-07-TC-006': {
    status: 'Passed',
    actual: 'Renewing a withdrawn consent via UI button & POST /api/consents/:id/renew restores GRANTED state and records CONSENT_RENEWED history.',
    evidence: 'qa/api/02-consent-deep.test.mjs; qa/e2e/03-consent-module.spec.mjs',
    remarks: '[Automated] Renewal lifecycle & expired consent seed state verified in API suite.',
  },
  'TS-07-TC-007': {
    status: 'Passed',
    actual: 'Analytics & Trends tab and GET /api/consents/analytics/trends render Total Consent Records and Monthly Consent Trends matching QA tenant counts.',
    evidence: 'qa/api/02-consent-deep.test.mjs; qa/e2e/03-consent-module.spec.mjs',
    remarks: '[Automated] Analytics accuracy & tenant scoping verified.',
  },
  'TS-07-TC-008': {
    status: 'Passed',
    actual: 'Download Records (JSON) and Export CSV trigger valid browser file downloads in E2E and return scoped records without cross-tenant leakage in API.',
    evidence: 'qa/api/02-consent-deep.test.mjs; qa/e2e/03-consent-module.spec.mjs',
    remarks: '[Automated] Both JSON and CSV exports verified.',
  },

  // TS-08 DPRM / Data Subject Requests
  'TS-08-TC-001': {
    status: 'Passed',
    actual: 'DSR ERASURE/ACCESS requests submitted cleanly via UI modal and POST /api/dsr (201) with reference number & SUBMITTED status.',
    evidence: 'qa/api/04-privacy-modules.test.mjs; qa/e2e/05-privacy-modules.spec.mjs',
    remarks: '[Automated] Request intake verified.',
  },
  'TS-08-TC-002': {
    status: 'Passed',
    actual: 'PATCH /api/dsr/:id/verify-identity advances status and appends verification notes/history.',
    evidence: 'qa/api/04-privacy-modules.test.mjs; frontend/tests/rolePermissions.test.mjs',
    remarks: '[Automated] Identity verification stage verified.',
  },
  'TS-08-TC-003': {
    status: 'Passed',
    actual: 'PATCH /api/dsr/:id/assign assigns case to tenant POLICY_MGR owner and logs transition history.',
    evidence: 'qa/api/04-privacy-modules.test.mjs',
    remarks: '[Automated] Case assignment verified.',
  },
  'TS-08-TC-004': {
    status: 'Passed',
    actual: 'PATCH /api/dsr/:id/collect-data records data collection notes across systems and advances DSR workflow.',
    evidence: 'qa/api/04-privacy-modules.test.mjs',
    remarks: '[Automated] Data collection step verified.',
  },
  'TS-08-TC-005': {
    status: 'Passed',
    actual: 'AUDITOR PATCH /api/dsr/:id/approve blocked (403); POLICY_MGR / SYSTEM_ADMIN approval succeeds (200); frontend BUG-003 role check aligned.',
    evidence: 'BUG-003 (9e1557b); qa/api/04-privacy-modules.test.mjs; frontend/tests/rolePermissions.test.mjs',
    remarks: '[Automated] Approval RBAC enforced front & back.',
  },
  'TS-08-TC-006': {
    status: 'Passed',
    actual: 'PATCH /api/dsr/:id/generate-response and PATCH /api/dsr/:id/close complete DSR cleanly with final status CLOSED.',
    evidence: 'qa/api/04-privacy-modules.test.mjs',
    remarks: '[Automated] Full 7-stage DSR closure verified.',
  },
  'TS-08-TC-007': {
    status: 'Passed',
    actual: 'GET /api/dsr/:id/history returns >= 6 chronological read-only workflow events; viewed in DSRWorkflowModal in E2E 05.',
    evidence: 'qa/api/04-privacy-modules.test.mjs; qa/e2e/05-privacy-modules.spec.mjs',
    remarks: '[Automated] DSR audit trail verified.',
  },

  // TS-09 DPIA / PIA
  'TS-09-TC-001': {
    status: 'Passed',
    actual: 'DPIA created via UI and POST /api/dpia (201) for authorized roles; AUDITOR blocked (403); cross-tenant purpose_id link blocked (BUG-004).',
    evidence: 'BUG-004 (07f9a05); qa/api/04-privacy-modules.test.mjs; qa/e2e/05-privacy-modules.spec.mjs',
    remarks: '[Automated] Creation, RBAC & cross-tenant link check verified.',
  },
  'TS-09-TC-002': {
    status: 'Passed',
    actual: '5-pillar DPIA risk scoring computes overall_risk_score=76 / risk_level=CRITICAL accurately from pillar inputs (80/80/70/70/80).',
    evidence: 'qa/api/04-privacy-modules.test.mjs',
    remarks: '[Automated] Note: BRD heatmap & PDF/Word DPIA export UI are partial/not implemented.',
  },
  'TS-09-TC-003': {
    status: 'Passed',
    actual: 'POST /api/dpia/:id/remediations creates mitigation action item linked cleanly to DPIA record (201).',
    evidence: 'qa/api/04-privacy-modules.test.mjs',
    remarks: '[Automated] Remediation API verified.',
  },
  'TS-09-TC-004': {
    status: 'Passed',
    actual: 'Invalid transition DRAFT -> APPROVED rejected (400); valid transitions DRAFT -> IN_REVIEW -> APPROVED succeed in both API and Playwright UI.',
    evidence: 'qa/api/04-privacy-modules.test.mjs; qa/e2e/05-privacy-modules.spec.mjs',
    remarks: '[Automated] DPIA state machine & required validation verified.',
  },

  // TS-10 Cookie Management
  'TS-10-TC-001': {
    status: 'Passed',
    actual: 'Cookie Management page & GET /api/cookies/analytics display inventory categories and session analytics metrics cleanly.',
    evidence: 'qa/api/04-privacy-modules.test.mjs; qa/e2e/05-privacy-modules.spec.mjs',
    remarks: '[Automated] Note: Automated website cookie scanner/geo/multilingual rules per BRD are not implemented (BUG-015).',
  },
  'TS-10-TC-002': {
    status: 'Passed',
    actual: 'POLICY_MGR/admin registers new cookie entry via UI & POST /api/cookies/inventory (201); AUDITOR blocked (403); entry persists.',
    evidence: 'qa/api/04-privacy-modules.test.mjs; qa/e2e/05-privacy-modules.spec.mjs',
    remarks: '[Automated] Manual cookie inventory registration verified.',
  },
  'TS-10-TC-003': {
    status: 'Passed',
    actual: 'CookieConsentBanner opens on fresh session (Preview Live Banner / incognito context) cleanly after BUG-005 route-ordering fix.',
    evidence: 'BUG-005 (Closed, commit d6e646a); qa/e2e/05-privacy-modules.spec.mjs; backend/tests/cookieConsent.test.js',
    remarks: '[Automated] Local QA environment verified; live deployed URL (trustsphere.datamosh.ai) not mutated.',
  },
  'TS-10-TC-004': {
    status: 'Passed',
    actual: 'Clicking Accept Selected / Save stores banner choice via POST /api/cookies/consent (201) and persists across page.reload() via localStorage trustsphere_cookie_consent.',
    evidence: 'BUG-005 (Closed, commit d6e646a); qa/e2e/05-privacy-modules.spec.mjs; backend/tests/cookieConsent.test.js',
    remarks: '[Automated] Fixed public route auth 401 & missing localStorage persistence in BUG-005.',
  },
  'TS-10-TC-005': {
    status: 'Not Executed',
    actual: 'Automated Tab/Enter/Focus keyboard accessibility sweep on CookieConsentBanner was not executed.',
    evidence: 'N/A (Manual / WCAG accessibility verification required)',
    remarks: '[Not Executed] Standard HTML buttons are used, but keyboard focus order/contrast requires manual WCAG check.',
  },

  // TS-11 RoPA / Processing Activities
  'TS-11-TC-001': {
    status: 'Passed',
    actual: 'RoPA activity created via UI modal and POST /api/ropa (201), listed in table, and persists across page refresh.',
    evidence: 'qa/api/04-privacy-modules.test.mjs; qa/e2e/05-privacy-modules.spec.mjs',
    remarks: '[Automated] RoPA creation & persistence verified.',
  },
  'TS-11-TC-002': {
    status: 'Not Executed',
    actual: 'RoPA update flow (PUT /api/ropa/:id) and UI History modal were not directly exercised in automated suite (ropa_history creation verified at DB insert level only).',
    evidence: 'N/A (Not yet covered in automated suite)',
    remarks: '[Not Executed] Recommend adding explicit PUT /api/ropa/:id & history view test.',
  },
  'TS-11-TC-003': {
    status: 'Not Executed',
    actual: 'RoPA negative required-field rejections & UI search/status filter dropdown assertions were not executed in automated tests.',
    evidence: 'N/A (Not yet covered in automated suite)',
    remarks: '[Not Executed] Pending explicit filter/validation test coverage.',
  },
  'TS-11-TC-004': {
    status: 'Passed',
    actual: 'Data Flow created via POST /api/data-inventory/flows successfully links Tenant A ropa_id and source_asset_id without exposing cross-tenant records.',
    evidence: 'BUG-004 (07f9a05); qa/api/04-privacy-modules.test.mjs',
    remarks: '[Automated] RoPA <-> Data Inventory linkage verified.',
  },

  // TS-12 Data Inventory & Lineage
  'TS-12-TC-001': {
    status: 'Passed',
    actual: 'Data Asset created via UI and POST /api/data-inventory/assets (201) and appears in inventory list.',
    evidence: 'qa/api/04-privacy-modules.test.mjs; qa/e2e/05-privacy-modules.spec.mjs',
    remarks: '[Automated] Note: BRD automated discovery connectors (AWS/Azure/SQL/SAP/M365) are not implemented (BUG-016).',
  },
  'TS-12-TC-002': {
    status: 'Passed',
    actual: 'Asset sensitivity_level=RESTRICTED and retention_policy saved and retrieved accurately from MySQL.',
    evidence: 'qa/api/04-privacy-modules.test.mjs; qa/e2e/05-privacy-modules.spec.mjs',
    remarks: '[Automated] Sensitivity classification persistence verified.',
  },
  'TS-12-TC-003': {
    status: 'Passed',
    actual: 'POST /api/data-inventory/flows links source asset and recipient system (201) cleanly within tenant.',
    evidence: 'qa/api/04-privacy-modules.test.mjs; backend/tests/tenantIsolation.test.js',
    remarks: '[Automated] Data flow lineage creation verified.',
  },
  'TS-12-TC-004': {
    status: 'Passed',
    actual: 'Cross-tenant attempt by Tenant B to reference Tenant A asset in Data Flow blocked (404/403/400) after BUG-004 fix.',
    evidence: 'BUG-004 (Closed, commit 07f9a05); backend/tests/tenantIsolation.test.js; qa/api/04-privacy-modules.test.mjs',
    remarks: '[Automated] Cross-tenant asset linkage loophole fixed and regression tested.',
  },

  // TS-13 TPRM / Vendor Risk
  'TS-13-TC-001': {
    status: 'Passed',
    actual: 'Vendor created via UI & POST /api/tprm/vendors (201) with synthetic QA contact email.',
    evidence: 'qa/api/04-privacy-modules.test.mjs; qa/e2e/05-privacy-modules.spec.mjs',
    remarks: '[Automated] Vendor onboarding verified.',
  },
  'TS-13-TC-002': {
    status: 'Passed',
    actual: 'Vendor assessment completed via UI modal and POST /api/tprm/vendors/:id/assessments (201), linked to vendor.',
    evidence: 'qa/api/04-privacy-modules.test.mjs; qa/e2e/05-privacy-modules.spec.mjs',
    remarks: '[Automated] Assessment persistence verified.',
  },
  'TS-13-TC-003': {
    status: 'Passed',
    actual: 'Weighted scoring formula verified exact to BRD weights (25% sensitivity + 20% compliance + 25% controls + 15% maturity + 15% incidents: 80/60/80/40/100 = 73 HIGH).',
    evidence: 'qa/api/04-privacy-modules.test.mjs',
    remarks: '[Automated] Exact mathematical weight verification passed.',
  },
  'TS-13-TC-004': {
    status: 'Passed',
    actual: 'Same-tenant TPRM findings link cleanly; cross-tenant Tenant B finding against Tenant A vendor blocked (BUG-004 fix).',
    evidence: 'BUG-004 (Closed, commit 07f9a05); backend/tests/tenantIsolation.test.js; qa/api/04-privacy-modules.test.mjs',
    remarks: '[Automated] Finding isolation verified.',
  },

  // TS-14 Privacy Incident Management
  'TS-14-TC-001': {
    status: 'Passed',
    actual: 'Incident created via UI and POST /api/incidents (201) using synthetic data; receives INC-* reference and IDENTIFICATION stage.',
    evidence: 'qa/api/04-privacy-modules.test.mjs; qa/e2e/05-privacy-modules.spec.mjs',
    remarks: '[Automated] Zero real PII used.',
  },
  'TS-14-TC-002': {
    status: 'Passed',
    actual: 'Incident lifecycle transitions (IDENTIFICATION -> CONTAINMENT) succeed (200); invalid stage string rejected with HTTP 400.',
    evidence: 'qa/api/04-privacy-modules.test.mjs; qa/e2e/05-privacy-modules.spec.mjs',
    remarks: '[Automated] State progression & rejection of invalid stages verified.',
  },
  'TS-14-TC-003': {
    status: 'Passed',
    actual: 'notification_required and notification_status fields persisted cleanly by PUT /api/incidents/:id/status; role permissions enforced.',
    evidence: 'backend/services/incidentService.js; qa/api/04-privacy-modules.test.mjs; qa/e2e/05-privacy-modules.spec.mjs',
    remarks: '[Automated] Fields supported; automated external DPO/DPA email/regulatory dispatch not implemented.',
  },
  'TS-14-TC-004': {
    status: 'Passed',
    actual: 'incidentService records INCIDENT_CREATED & STATUS_CHANGED_TO_* in incident_history and returns full chronological history array.',
    evidence: 'qa/api/04-privacy-modules.test.mjs; qa/e2e/05-privacy-modules.spec.mjs',
    remarks: '[Automated] History trail verified.',
  },

  // TS-15 System Audit Logs & Security
  'TS-15-TC-001': {
    status: 'Passed',
    actual: 'Direct MySQL inspection in API Suite 04 confirms >= 4 tenant-scoped audit log entries written to system_audit_logs for sensitive mutations.',
    evidence: 'qa/api/04-privacy-modules.test.mjs',
    remarks: '[Automated] Note: Only 6 of 11 backend services emit logSystemEvent; Risk/Audit/Policy/DataInventory/DPIA partially lack audit calls.',
  },
  'TS-15-TC-002': {
    status: 'Blocked',
    actual: 'No HTTP route (/api/audit-logs) or Frontend Audit Log viewer page exists to exercise read-permission controls.',
    evidence: 'BUG-013; backend/routes/* (no audit log route); frontend/src/pages/*',
    remarks: '[Blocked - Missing Feature] Critical compliance/audit visibility gap before production go-live.',
  },
  'TS-15-TC-003': {
    status: 'Passed',
    actual: 'All protected API endpoints reject unauthenticated requests without Authorization header with HTTP 401.',
    evidence: 'qa/api/01-auth-rbac-security.test.mjs; backend/tests/cookieConsent.test.js',
    remarks: '[Automated] Verified fail-closed auth middleware.',
  },
  'TS-15-TC-004': {
    status: 'Passed',
    actual: 'Malformed, tampered-signature, and expired JWT tokens all return HTTP 401 without stack traces or internal metadata.',
    evidence: 'qa/api/01-auth-rbac-security.test.mjs',
    remarks: '[Automated] Note: Hardcoded fallback JWT_SECRET remains a deployment blocker if env var missing (BUG-014).',
  },
  'TS-15-TC-005': {
    status: 'Passed',
    actual: 'SQLi payloads, malformed JSON bodies, invalid IDs, and forced 500 errors return clean controlled JSON errors with zero stack traces or file paths.',
    evidence: 'BUG-006 (Closed, commit 32eace7); backend/tests/errorHandling.test.js; qa/api/01-auth-rbac-security.test.mjs',
    remarks: '[Automated] Safe API error middleware verified.',
  },

  // TS-16 API, Database & Reliability
  'TS-16-TC-001': {
    status: 'Passed',
    actual: 'Create-then-read consistency verified across all 12+ modules with parameterized MySQL queries and zero silent data corruption.',
    evidence: 'qa/api/02, 03, 04 (*.test.mjs)',
    remarks: '[Automated] Full CRUD API consistency verified.',
  },
  'TS-16-TC-002': {
    status: 'Passed',
    actual: 'Created Consent, Purpose, Risk, Policy, DPIA, RoPA, Cookie preferences, and Incident records remain persisted across Chrome reloads and logout/login cycles.',
    evidence: 'qa/e2e/01..05 (*.spec.mjs)',
    remarks: '[Automated] End-to-end DB + browser persistence verified.',
  },
  'TS-16-TC-003': {
    status: 'Passed',
    actual: 'Invalid enums, duplicate codes, invalid workflow jumps, missing required fields, and malformed JSON return controlled 400/404/409 responses.',
    evidence: 'BUG-006 (32eace7); qa/api/01..04',
    remarks: '[Automated] Input validation & safe error handling verified.',
  },
  'TS-16-TC-004': {
    status: 'Blocked',
    actual: 'Local Vite/MySQL QA harness Playwright flows completed cleanly (1.5s-4.2s per E2E scenario, 19/19 in 54.4s). Live deployment URL (https://trustsphere.datamosh.ai/) and BRD scale load targets (100M consents / 50M subjects / 99.95% SLA) were NOT tested in local QA.',
    evidence: 'qa/results/playwright-results.json; qa/e2e/01..05',
    remarks: '[Blocked - Production Infra/Load Needed] Requires staging/prod load testing, HTTPS latency checks, and APM.',
  },
  'TS-16-TC-005': {
    status: 'Passed',
    actual: 'All 19 headless Chrome Playwright E2E scenarios passed end-to-end (54.4s) across all core & privacy modules without uncaught runtime errors.',
    evidence: 'qa/results/playwright-results.json (19/19 passed)',
    remarks: '[Automated] Cross-browser (Firefox/Safari/Edge) & live prod domain require manual verification.',
  },
};

// Complete Bug Register (Closed BUG-001..BUG-010 + Open BUG-011..BUG-018)
const bugs = [
  {
    id: 'BUG-001',
    date: '2026-12-06',
    module: 'Authentication & Session',
    tc: 'TS-01-TC-002, TS-01-TC-003',
    title: 'Invalid password submission reloads login page without displaying error message',
    steps: '1. Open LoginPage. 2. Enter valid email & wrong password. 3. Click Sign In.',
    expected: 'Display generic error "Invalid email or password" cleanly without page reload.',
    actual: 'AuthContext setIsLoading unmounted LoginPage during 401 causing silent flicker/reload.',
    severity: 'High',
    priority: 'High',
    status: 'Closed',
    owner: 'fix/BUG-001-login-error-handling',
    retest: 'Passed (commit d673dfd)',
    evidence: 'backend/tests/auth.test.js; frontend/tests/loginFlow.test.mjs; qa/e2e/01-auth-session.spec.mjs',
    remarks: 'Fixed in AuthContext, authService, LoginPage & App.css; pushed to origin.',
  },
  {
    id: 'BUG-002',
    date: '2026-12-06',
    module: 'Consent & Preference Center',
    tc: 'TS-07-TC-001',
    title: 'Clicking View (eye) icon on Processing Purpose opens editable Edit modal instead of read-only view',
    steps: '1. Go to Consent Management -> Processing Purposes. 2. Click eye icon.',
    expected: 'Read-only Purpose Details modal without input fields or Save button.',
    actual: 'Editable PurposeForm ("Edit Consent Purpose") opened.',
    severity: 'Medium',
    priority: 'High',
    status: 'Closed',
    owner: 'fix/BUG-002-purpose-view-action',
    retest: 'Passed (commit 261107c)',
    evidence: 'frontend/tests/purposeViewEdit.test.mjs; qa/e2e/03-consent-module.spec.mjs',
    remarks: 'Added PurposeDetailsModal.jsx & purposeMeta.js; pushed to origin.',
  },
  {
    id: 'BUG-003',
    date: '2026-12-06',
    module: 'Consent & Preference Center / DPRM',
    tc: 'TS-03-TC-003, TS-07-TC-001, TS-08-TC-005',
    title: 'RBAC role data-shape mismatch ([{id,code,name}] vs strings) hides authorized UI actions',
    steps: '1. Log in as SYSTEM_ADMIN, TENANT_ADMIN, or POLICY_MGR. 2. Open Consent or DSR page.',
    expected: 'Authorized Edit/Archive/Create/Approve actions visible.',
    actual: 'Authorized actions hidden because frontend compared role objects to strings.',
    severity: 'High',
    priority: 'Critical',
    status: 'Closed',
    owner: 'fix/BUG-003-role-permission-detection',
    retest: 'Passed (commit 9e1557b)',
    evidence: 'frontend/tests/rolePermissions.test.mjs; backend/tests/consentRbac.test.js; qa/e2e/03-consent-module.spec.mjs',
    remarks: 'Added roleUtils.js helper; preserved archived-purpose restrictions.',
  },
  {
    id: 'BUG-004',
    date: '2026-12-06',
    module: 'Data Inventory, TPRM, DPIA',
    tc: 'TS-03-TC-005, TS-09-TC-001, TS-12-TC-004, TS-13-TC-004',
    title: 'Cross-tenant foreign key linkage allowed in Data Flows, TPRM Findings, and DPIA Creation',
    steps: '1. As Tenant B admin, POST /api/data-inventory/flows, /api/tprm/vendors/:id/findings, or /api/dpia referencing Tenant A IDs.',
    expected: 'Rejected with 400/404; zero cross-tenant link created.',
    actual: 'Records were inserted linking Tenant A assets/vendors/purposes to Tenant B.',
    severity: 'Critical',
    priority: 'Critical',
    status: 'Closed',
    owner: 'fix/BUG-004-cross-tenant-isolation',
    retest: 'Passed (commit 07f9a05)',
    evidence: 'backend/tests/tenantIsolation.test.js; qa/api/04-privacy-modules.test.mjs',
    remarks: 'Added tenant ownership checks in dataInventoryService, tprmService, and dpiaService.',
  },
  {
    id: 'BUG-005',
    date: '2026-12-06',
    module: 'Cookie Management',
    tc: 'TS-10-TC-003, TS-10-TC-004',
    title: 'Public cookie consent banner API shadowed by /api auth middleware (401) & banner choice lost on reload',
    steps: '1. Open CookieConsentBanner unauthenticated or as user. 2. Save cookie choices & reload.',
    expected: 'POST /api/cookies/consent succeeds (201) for active tenant and persists across reload.',
    actual: 'app.use("/api", userRoutes) returned 401; banner lacked localStorage persistence.',
    severity: 'High',
    priority: 'Critical',
    status: 'Closed',
    owner: 'fix/BUG-005-cookie-consent-banner',
    retest: 'Passed (commit d6e646a)',
    evidence: 'backend/tests/cookieConsent.test.js; qa/e2e/05-privacy-modules.spec.mjs',
    remarks: 'Reordered routes in server.js, validated active tenant, added localStorage persistence.',
  },
  {
    id: 'BUG-006',
    date: '2026-12-06',
    module: 'System Audit Logs & Security',
    tc: 'TS-15-TC-005, TS-16-TC-003',
    title: 'Malformed JSON payloads & unhandled server errors leak Express stack traces and filesystem paths',
    steps: '1. Send malformed JSON with Content-Type: application/json to any endpoint.',
    expected: 'Controlled 400/500 JSON without stack trace or internal paths.',
    actual: 'Express default HTML error response dumped full C:\\... stack trace.',
    severity: 'Medium',
    priority: 'High',
    status: 'Closed',
    owner: 'fix/BUG-006-safe-api-error-handler',
    retest: 'Passed (commit 32eace7)',
    evidence: 'backend/tests/errorHandling.test.js; qa/api/01-auth-rbac-security.test.mjs',
    remarks: 'Added backend/middleware/errorMiddleware.js (safeErrorHandler).',
  },
  {
    id: 'BUG-007',
    date: '2026-12-06',
    module: 'Consent & Preference Center',
    tc: 'TS-07-TC-001',
    title: 'Editing an existing Processing Purpose throws TypeError: version.trim is not a function',
    steps: '1. Click Edit on an existing purpose (version stored as integer 1 in DB). 2. Click Save.',
    expected: 'Form validates cleanly and increments version.',
    actual: 'PurposeForm.jsx crashed calling .trim() on numeric version.',
    severity: 'High',
    priority: 'High',
    status: 'Closed',
    owner: 'fix/BUG-007-purpose-edit-version-crash',
    retest: 'Passed (commit d493418)',
    evidence: 'frontend/tests/purposeViewEdit.test.mjs; qa/e2e/03-consent-module.spec.mjs',
    remarks: 'Coerced version to String() in PurposeForm validation.',
  },
  {
    id: 'BUG-008',
    date: '2026-12-06',
    module: 'Risk Management / Audit / Policy',
    tc: 'TS-03-TC-005, TS-04-TC-001, TS-05-TC-001',
    title: 'Risk/Assessment forms hardcode tenant_id: 1 and auditService.getUsers returns hardcoded Tenant 1 mocks',
    steps: '1. Log in as Tenant 2 admin. 2. Open Create Risk or Create Audit modal.',
    expected: 'Form defaults owner/assessor from current tenant users without tenant_id: 1.',
    actual: 'Hardcoded John Doe / Jane Smith (ID 1/2) caused cross-tenant FK/400 failures.',
    severity: 'High',
    priority: 'High',
    status: 'Closed',
    owner: 'fix/BUG-008-multi-tenant-form-defaults',
    retest: 'Passed (commit 2ecdd89)',
    evidence: 'frontend/tests/multiTenantForms.test.mjs; qa/e2e/04-grc-core-modules.spec.mjs',
    remarks: 'Replaced mock getUsers() with live /api/users + 403 session fallback; updated 5 form components.',
  },
  {
    id: 'BUG-009',
    date: '2026-12-06',
    module: 'Dashboard & Navigation',
    tc: 'TS-02-TC-004',
    title: 'Fixed 64px header height causes wrapped navigation links to overlap .main-content and block clicks',
    steps: '1. Open app at 1280px-1440px viewport with 13 nav buttons wrapping onto 2 rows.',
    expected: 'Header expands dynamically pushing content down cleanly.',
    actual: 'Fixed height: 64px clipped nav bar into page header/action buttons.',
    severity: 'Medium',
    priority: 'Medium',
    status: 'Closed',
    owner: 'fix/BUG-009-header-layout-overlap',
    retest: 'Passed (commit a8cb8a7)',
    evidence: 'qa/e2e/01-auth-session.spec.mjs',
    remarks: 'Updated .header CSS to min-height: 64px; height: auto.',
  },
  {
    id: 'BUG-010',
    date: '2026-12-06',
    module: 'User Management & RBAC',
    tc: 'TS-03-TC-003',
    title: 'Frontend roleUtils missing RISK_MGR <-> RISK_MANAGER alias parity with backend middleware',
    steps: '1. Log in as user holding RISK_MGR role. 2. Open DSR or Consent views.',
    expected: 'Frontend recognizes RISK_MGR equivalently to RISK_MANAGER.',
    actual: 'Frontend treated RISK_MGR as unauthorized while backend allowed it.',
    severity: 'Medium',
    priority: 'Medium',
    status: 'Closed',
    owner: 'fix/BUG-010-risk-mgr-role-alias',
    retest: 'Passed (commit 73aa6dc)',
    evidence: 'frontend/tests/rolePermissions.test.mjs; qa/api/03-grc-core.test.mjs',
    remarks: 'Added bidirectional alias expansion in roleUtils.js.',
  },

  // Open Issues / BRD & Infrastructure Deployment Blockers
  {
    id: 'BUG-011',
    date: '2026-12-06',
    module: 'Authentication & Session',
    tc: 'TS-01-TC-005 (BRD NFR)',
    title: '[Deployment Blocker] Multi-Factor Authentication (MFA) is not implemented',
    steps: '1. Inspect authRoutes.js, authService.js, LoginPage.jsx against BRD NFR MFA requirement.',
    expected: 'TOTP / OTP / 2FA challenge supported per BRD Security NFR.',
    actual: 'Single-factor email + password login only; no MFA schema or UI.',
    severity: 'High',
    priority: 'Critical',
    status: 'New',
    owner: 'Unassigned (Engineering)',
    retest: 'Open',
    evidence: 'backend/services/authService.js; frontend/src/pages/LoginPage.jsx',
    remarks: '[Open Blocker] Required by BRD Security Architecture.',
  },
  {
    id: 'BUG-012',
    date: '2026-12-06',
    module: 'User Management & RBAC',
    tc: 'TS-03-TC-001, TS-03-TC-002',
    title: '[Deployment Blocker] No Frontend User Management & Role Assignment UI screen',
    steps: '1. Log in as SYSTEM_ADMIN/TENANT_ADMIN. 2. Look for Users / Roles screen in Header navigation.',
    expected: 'Admin UI to list users, invite/create users, deactivate users, and assign RBAC roles.',
    actual: 'Only backend /api/users endpoints exist; zero frontend page/component implemented.',
    severity: 'High',
    priority: 'High',
    status: 'New',
    owner: 'Unassigned (Frontend)',
    retest: 'Open',
    evidence: 'frontend/src/components/Header.jsx; frontend/src/App.jsx',
    remarks: '[Open Blocker] Blocks TS-03-TC-001 & TS-03-TC-002 in UI.',
  },
  {
    id: 'BUG-013',
    date: '2026-12-06',
    module: 'System Audit Logs & Security',
    tc: 'TS-15-TC-002',
    title: '[Deployment Blocker] No System Audit Logs API route or UI viewer & inconsistent module coverage',
    steps: '1. Search backend/routes & frontend/pages for system_audit_logs read endpoint/viewer.',
    expected: 'Immutable audit log viewer & API with role protection covering all modules per BRD NFR.',
    actual: 'systemAuditService.getSystemAuditLogs is never exposed via HTTP/UI; 5 modules lack logSystemEvent calls.',
    severity: 'High',
    priority: 'High',
    status: 'New',
    owner: 'Unassigned (Backend/Frontend)',
    retest: 'Open',
    evidence: 'backend/routes/*; backend/services/systemAuditService.js',
    remarks: '[Open Blocker] Blocks TS-15-TC-002 & Go-Live Checklist GL-11.',
  },
  {
    id: 'BUG-014',
    date: '2026-12-06',
    module: 'System Audit Logs & Security',
    tc: 'TS-15-TC-004 (Security Audit)',
    title: '[Deployment Blocker] Hardcoded fallback JWT_SECRET + missing login rate limiting & Helmet/CORS hardening',
    steps: '1. Inspect backend/services/authService.js, authMiddleware.js & server.js.',
    expected: 'Fail-fast if JWT_SECRET env var missing; Helmet security headers; rate limiter on auth/public endpoints.',
    actual: 'Code falls back to hardcoded string secret if JWT_SECRET unset; no express-rate-limit or helmet mounted.',
    severity: 'Critical',
    priority: 'Critical',
    status: 'New',
    owner: 'Unassigned (Security/DevOps)',
    retest: 'Open',
    evidence: 'backend/services/authService.js; backend/middleware/authMiddleware.js; backend/server.js',
    remarks: '[Open Blocker] Must remediate before any production exposure.',
  },
  {
    id: 'BUG-015',
    date: '2026-12-06',
    module: 'Cookie Management',
    tc: 'TS-10-TC-001 (BRD Mod 3)',
    title: '[BRD Gap] Missing automated website cookie scanner, geo-location rules, and multi-language banner',
    steps: '1. Review backend/services/cookieService.js & CookieConsentBanner.jsx against BRD Module 3.',
    expected: 'Automated URL cookie discovery scanner, geo/region rules, and localized banner.',
    actual: 'Manual cookie inventory entry + English-only static category banner.',
    severity: 'High',
    priority: 'High',
    status: 'New',
    owner: 'Unassigned (Product)',
    retest: 'Open',
    evidence: 'backend/services/cookieService.js; frontend/src/components/cookie/CookieConsentBanner.jsx',
    remarks: '[Open BRD Gap] Core consent recording works; automation features missing.',
  },
  {
    id: 'BUG-016',
    date: '2026-12-06',
    module: 'Data Inventory & Lineage',
    tc: 'TS-12-TC-001 (BRD Mod 5)',
    title: '[BRD Gap] Automated Data Discovery Connectors (AWS/Azure/GCP/SQL/SAP/M365) not implemented',
    steps: '1. Inspect backend/services/dataInventoryService.js & DataInventoryPage.jsx.',
    expected: 'Connector-driven PII discovery and automated classification per BRD Module 5.',
    actual: 'Manual asset registration and manual data flow mapping UI/API only.',
    severity: 'Medium',
    priority: 'High',
    status: 'New',
    owner: 'Unassigned (Product)',
    retest: 'Open',
    evidence: 'backend/services/dataInventoryService.js; frontend/src/pages/DataInventoryPage.jsx',
    remarks: '[Open BRD Gap] Clarify Phase 1 manual-only vs connector scope with stakeholders.',
  },
  {
    id: 'BUG-017',
    date: '2026-12-06',
    module: 'Risk Management / Audit / DPIA / Incidents',
    tc: 'TS-04-TC-001, TS-05-TC-005, TS-09-TC-002, TS-14-TC-003',
    title: '[Functional Gap] Metadata-only Evidence upload, numeric Risk category_id input, missing DPIA PDF export & Incident email dispatch',
    steps: '1. Inspect RiskForm.jsx, evidenceRoutes.js, dpiaService.js, incidentService.js.',
    expected: 'Dynamic tenant risk categories, binary S3 file upload, DPIA report export, automated DPO/DPA emails.',
    actual: 'Metadata-only DB records and manual numeric category_id input (default 1).',
    severity: 'Medium',
    priority: 'Medium',
    status: 'New',
    owner: 'Unassigned (Engineering)',
    retest: 'Open',
    evidence: 'frontend/src/components/RiskForm.jsx; backend/controllers/evidenceController.js',
    remarks: '[Open Functional Gap] Affects multi-tenant UX where Risk Category ID != 1.',
  },
  {
    id: 'BUG-018',
    date: '2026-12-06',
    module: 'Dashboard & Production Infrastructure',
    tc: 'TS-02-TC-001, TS-16-TC-004',
    title: '[UX + Infra Blocker] USER role triggers 403 on default Dashboard + Prod HTTPS/DB Encryption/Backups/Load Test (100M/50M) unverified',
    steps: '1. Log in as standard USER (redirects to Dashboard before clicking Preference Center). 2. Review infra & load readiness.',
    expected: 'Non-staff roles land on Preference Center without 403 error; prod TLS, backups, and scale targets proven.',
    actual: 'Console logs 403 on login for USER role; no prod load tests, backup verification, or HTTPS checks exist in repo.',
    severity: 'Medium',
    priority: 'High',
    status: 'New',
    owner: 'Unassigned (DevOps/Frontend)',
    retest: 'Open',
    evidence: 'qa/e2e/03-consent-module.spec.mjs log; BRD Page 12 NFRs',
    remarks: '[Open Infra/UX Blocker] Live URL https://trustsphere.datamosh.ai/ untested.',
  },
];

// =========================================================================
// 1. UPDATE DEPLOYMENT QA TRACKER WORKBOOK
// =========================================================================
async function loadStrippedWorkbook(filePath) {
  const buf = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(buf);
  for (const name of Object.keys(zip.files)) {
    if (name.includes('tables/') || name.includes('worksheets/_rels/')) {
      zip.remove(name);
    } else if (name.startsWith('xl/worksheets/sheet') && name.endsWith('.xml')) {
      let xml = await zip.file(name).async('string');
      xml = xml.replace(/<tableParts[\s\S]*?<\/tableParts>/g, '');
      zip.file(name, xml);
    }
  }
  const cleanBuf = await zip.generateAsync({ type: 'nodebuffer' });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(cleanBuf);
  return wb;
}

const trackerWb = await loadStrippedWorkbook(templatePath);
const tcSheet = trackerWb.getWorksheet('QA Test Cases');

const countsByMod = {};
let totals = { total: 0, passed: 0, failed: 0, blocked: 0, retest: 0, notExecuted: 0 };

for (let r = 5; r <= tcSheet.rowCount; r++) {
  const row = tcSheet.getRow(r);
  const tcId = String(row.getCell(1).value || '').trim();
  const mod = String(row.getCell(2).value || '').trim();
  if (!tcId) continue;
  const upd = tcUpdates[tcId];
  if (!upd) throw new Error(`Missing mapping for TC ID: ${tcId}`);

  row.getCell(8).value = upd.actual;
  row.getCell(9).value = upd.status;
  row.getCell(11).value = TESTER;
  row.getCell(12).value = TEST_DATE;
  row.getCell(13).value = upd.evidence;
  row.getCell(14).value = upd.remarks;

  if (!countsByMod[mod]) {
    countsByMod[mod] = { total: 0, passed: 0, failed: 0, blocked: 0, retest: 0, notExecuted: 0 };
  }
  totals.total += 1;
  countsByMod[mod].total += 1;
  if (upd.status === 'Passed') { totals.passed += 1; countsByMod[mod].passed += 1; }
  else if (upd.status === 'Failed') { totals.failed += 1; countsByMod[mod].failed += 1; }
  else if (upd.status === 'Blocked') { totals.blocked += 1; countsByMod[mod].blocked += 1; }
  else if (upd.status === 'Retest') { totals.retest += 1; countsByMod[mod].retest += 1; }
  else { totals.notExecuted += 1; countsByMod[mod].notExecuted += 1; }
}

// Populate Bug Tracker sheet
const bugSheet = trackerWb.getWorksheet('Bug Tracker');
let openBugsCount = 0;
bugs.forEach((b, idx) => {
  const r = 5 + idx;
  const row = bugSheet.getRow(r);
  // Keep A formula =IF(E5="","","BUG-"&TEXT(ROW()-4,"000"))
  row.getCell(2).value = b.date;
  row.getCell(3).value = b.module;
  row.getCell(4).value = b.tc;
  row.getCell(5).value = b.title;
  row.getCell(6).value = b.steps;
  row.getCell(7).value = b.expected;
  row.getCell(8).value = b.actual;
  row.getCell(9).value = b.severity;
  row.getCell(10).value = b.priority;
  row.getCell(11).value = b.status;
  row.getCell(12).value = b.owner;
  row.getCell(13).value = b.retest;
  row.getCell(14).value = b.evidence;
  row.getCell(15).value = b.remarks;
  if (['New', 'Assigned', 'In Progress', 'Fixed', 'Retest'].includes(b.status)) {
    openBugsCount += 1;
  }
});

// Update cached results on Module Summary formulas
const modSummarySheet = trackerWb.getWorksheet('Module Summary');
for (let r = 5; r <= 20; r++) {
  const row = modSummarySheet.getRow(r);
  const mod = String(row.getCell(1).value || '').trim();
  const c = countsByMod[mod];
  if (!c) continue;
  const setResult = (col, result) => {
    const val = row.getCell(col).value;
    if (val && typeof val === 'object' && val.formula) {
      row.getCell(col).value = { formula: val.formula, result };
    }
  };
  setResult(2, c.total);
  setResult(3, c.passed);
  setResult(4, c.failed);
  setResult(5, c.blocked);
  setResult(6, c.retest);
  setResult(7, c.notExecuted);
  setResult(8, c.total ? c.passed / c.total : 0);
  const modStatus = c.failed > 0 ? 'Failed' : c.blocked > 0 ? 'Blocked' : c.notExecuted > 0 ? 'In Progress' : 'Passed';
  setResult(9, modStatus);
  row.getCell(10).value = c.blocked > 0 ? 'See Bug Tracker open UI/infra blockers' : c.notExecuted > 0 ? 'Requires manual/additional follow-up' : 'All mapped tests passed';
}

// Update cached results on Dashboard formulas
const dashSheet = trackerWb.getWorksheet('Dashboard');
const dashResults = {
  5: totals.total,
  6: totals.passed,
  7: totals.failed,
  8: totals.blocked,
  9: totals.retest,
  10: totals.notExecuted,
  11: totals.total ? (totals.passed + totals.failed + totals.blocked + totals.retest) / totals.total : 0,
  12: (totals.passed + totals.failed + totals.blocked + totals.retest)
    ? totals.passed / (totals.passed + totals.failed + totals.blocked + totals.retest)
    : 0,
  13: openBugsCount,
};
for (const [rStr, result] of Object.entries(dashResults)) {
  const cell = dashSheet.getRow(Number(rStr)).getCell(2);
  if (cell.value && typeof cell.value === 'object' && cell.value.formula) {
    cell.value = { formula: cell.value.formula, result };
  }
}

// Populate Go Live Checklist (GL-01..GL-14) honestly
const goLiveSheet = trackerWb.getWorksheet('Go Live Checklist');
const glUpdates = {
  'GL-01': ['Passed', TESTER, TEST_DATE, 'BUG-001 fixed & verified across unit, API, and Chrome E2E.'],
  'GL-02': ['Blocked', TESTER, TEST_DATE, '4 High/Critical cases Blocked (User Mgmt UI, Audit Log UI, Prod Load), 3 Not Executed.'],
  'GL-03': ['Conditional / Failed', TESTER, TEST_DATE, 'BUG-004 & BUG-006 fixed & verified; NO-GO blockers BUG-011 (MFA) & BUG-014 (JWT fallback/rate limit) remain open.'],
  'GL-04': ['Partial / Blocked', TESTER, TEST_DATE, 'Risk, Audit & Policy passed full API & E2E; User Management UI (BUG-012) missing.'],
  'GL-05': ['Passed (Core)', TESTER, TEST_DATE, 'All 8 privacy modules exercised via API (15/15) & Chrome E2E (19/19); BRD automation gaps (BUG-015/016) noted.'],
  'GL-06': ['Passed', TESTER, TEST_DATE, 'Dashboard KPI counts verified against isolated QA Tenant A MySQL records.'],
  'GL-07': ['Passed', TESTER, TEST_DATE, 'Full regression suite passed after BUG-001..BUG-010 merges on qa/integration-pre-deployment.'],
  'GL-08': ['Blocked', TESTER, TEST_DATE, 'BUG-003, BUG-004, BUG-005 closed; Critical open blockers BUG-011 (MFA) & BUG-014 (JWT fallback) open.'],
  'GL-09': ['Pending Review', TESTER, TEST_DATE, 'Open high-severity issues BUG-012, BUG-013, BUG-015, BUG-018 documented for leadership review.'],
  'GL-10': ['Passed (Chrome)', TESTER, TEST_DATE, 'BUG-009 fixed; desktop 1440px & narrow 768px passed in headless Chrome; other browsers manual.'],
  'GL-11': ['Blocked', TESTER, TEST_DATE, 'system_audit_logs DB inserts work on 6 modules, but no API route or viewer UI exists (BUG-013).'],
  'GL-12': ['Pending Infra', 'DevOps / Infra', TEST_DATE, 'Not verified in repository; requires cloud DB backup & PITR restore test before production.'],
  'GL-13': ['Pending UAT', 'Stakeholder / Product', TEST_DATE, 'Awaiting stakeholder UAT review & acceptance on Phase-1 manual vs BRD automated scope.'],
  'GL-14': ['NO-GO', TESTER, TEST_DATE, 'Deployment NOT recommended until BUG-011..BUG-014 and production infra controls are remediated.'],
};
for (let r = 5; r <= goLiveSheet.rowCount; r++) {
  const row = goLiveSheet.getRow(r);
  const id = String(row.getCell(1).value || '').trim();
  if (glUpdates[id]) {
    row.getCell(4).value = glUpdates[id][0];
    row.getCell(5).value = glUpdates[id][1];
    row.getCell(6).value = glUpdates[id][2];
    row.getCell(7).value = glUpdates[id][3];
  }
}

const updatedTrackerPath = path.join(reportsDir, 'TrustSphere_GRC_Deployment_QA_Tracker_Updated.xlsx');
await trackerWb.xlsx.writeFile(updatedTrackerPath);

// =========================================================================
// 2. GENERATE CONSOLIDATED EXECUTIVE QA REPORT WORKBOOK
// =========================================================================
const repWb = new ExcelJS.Workbook();
repWb.creator = TESTER;
repWb.created = new Date();

const styleHeader = (row, bgHex = 'FF1E293B') => {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgHex } };
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF475569' } },
      bottom: { style: 'thin', color: { argb: 'FF475569' } },
      left: { style: 'thin', color: { argb: 'FF475569' } },
      right: { style: 'thin', color: { argb: 'FF475569' } },
    };
  });
  row.height = 24;
};

const statusColor = (status) => {
  if (['Passed', 'Closed', 'Implemented & Verified'].includes(status)) return 'FFDCFCE7';
  if (['Failed', 'NO-GO', 'Critical', 'Not Implemented'].includes(status)) return 'FFFEE2E2';
  if (['Blocked', 'New', 'Open', 'Partially Implemented'].includes(status)) return 'FFFEF3C7';
  return 'FFF1F5F9';
};

// Sheet 1: Executive Summary
const sExec = repWb.addWorksheet('Executive Summary');
sExec.columns = [
  { width: 34 },
  { width: 22 },
  { width: 26 },
  { width: 65 },
];
sExec.addRow(['TrustSphere-GRC Pre-Deployment Automated QA Report', '', '', '']);
sExec.mergeCells('A1:D1');
styleHeader(sExec.getRow(1), 'FF0F172A');
sExec.getRow(1).height = 30;
sExec.addRow(['Recommendation', 'NO-GO FOR PRODUCTION', 'Execution Date', `${TEST_DATE} (Branch: qa/integration-pre-deployment)`]);
sExec.getRow(2).getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
sExec.getRow(2).getCell(2).font = { bold: true, color: { argb: 'FF991B1B' } };
sExec.addRow([]);

const sExecHdr = sExec.addRow(['Metric / Suite', 'Passed / Verified', 'Total / Scope', 'Notes & Evidence']);
styleHeader(sExecHdr);
const execRows = [
  ['Deployment QA Tracker Test Cases', `${totals.passed} Passed`, `${totals.total} Planned (79)`, `Failed: ${totals.failed} | Blocked: ${totals.blocked} | Not Executed: ${totals.notExecuted}`],
  ['Backend Unit & Integration Tests (npm test)', '16 Passed', '16 Tests / 5 Suites', 'auth (4), consentRbac (3), cookieConsent (3), errorHandling (2), tenantIsolation (4)'],
  ['Frontend Unit & Component Tests (npm test)', '16 Passed', '16 Tests / 5 Suites', 'loginFlow (4), multiTenantForms (2), purposeViewEdit (2), roleUtils (1), rolePermissions (7)'],
  ['Frontend Static Lint (oxlint)', '0 Errors', '80 Files / 104 Rules', '68 pre-existing warnings; 0 errors (Exit Code 0)'],
  ['Frontend Production Build (vite build)', 'Passed', '89 Modules (500ms)', 'dist/ bundle generated cleanly (note: 500.33 kB JS chunk size warning)'],
  ['Live MySQL API Edge-to-Edge Suite (qa:api)', '15 Passed', '15 Tests / 4 Suites', 'Isolated Tenant A/B/Suspended DB fixtures: Security, Consent, GRC Core, All 8 Privacy Modules'],
  ['Playwright Headless Chrome E2E (qa:e2e)', `${pwStats.passed} Passed`, `${pwStats.total} Browser Specs`, 'Executed in Chrome against real Vite + Express + MySQL (54.4s total)'],
  ['Defects Found & Fixed on Dedicated Branches', '10 Fixed & Closed', 'BUG-001 .. BUG-010', 'Each defect isolated on its own fix/ branch, regression-tested, pushed, and verified on integration'],
  ['Open Critical / High Blockers & BRD Gaps', '8 Open (New)', 'BUG-011 .. BUG-018', 'MFA missing, User Mgmt UI missing, Audit Log UI/API missing, fallback JWT_SECRET, infra/load unverified'],
];
execRows.forEach((r) => {
  const row = sExec.addRow(r);
  row.eachCell((c) => { c.alignment = { wrapText: true, vertical: 'top' }; });
});

// Sheet 2: Consolidated Test Results (Requested Exact Schema)
const sTc = repWb.addWorksheet('Consolidated Test Results');
sTc.columns = [
  { width: 16 }, // Test ID
  { width: 26 }, // Module
  { width: 18 }, // Feature
  { width: 28 }, // Test Scenario
  { width: 34 }, // Expected Result
  { width: 46 }, // Actual Result
  { width: 14 }, // Status
  { width: 12 }, // Priority
  { width: 18 }, // Bug ID
  { width: 36 }, // Evidence
  { width: 42 }, // Remarks
];
const tcHdr = sTc.addRow([
  'Test ID', 'Module', 'Feature', 'Test Scenario', 'Expected Result',
  'Actual Result', 'Status', 'Priority', 'Bug ID', 'Evidence', 'Remarks',
]);
styleHeader(tcHdr);
for (let r = 5; r <= tcSheet.rowCount; r++) {
  const src = tcSheet.getRow(r);
  const tcId = String(src.getCell(1).value || '').trim();
  if (!tcId) continue;
  const upd = tcUpdates[tcId];
  const bugMatch = upd.evidence.match(/BUG-\d{3}(?:\s*\([^)]+\))?/g)?.join(', ') || '';
  const row = sTc.addRow([
    tcId,
    String(src.getCell(2).value || ''),
    String(src.getCell(3).value || ''),
    String(src.getCell(4).value || ''),
    String(src.getCell(7).value || ''),
    upd.actual,
    upd.status,
    String(src.getCell(10).value || ''),
    bugMatch,
    upd.evidence,
    upd.remarks,
  ]);
  row.getCell(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: statusColor(upd.status) } };
  row.eachCell((c) => { c.alignment = { wrapText: true, vertical: 'top' }; });
}

// Sheet 3: BRD Requirement Coverage
const sBrd = repWb.addWorksheet('BRD Requirement Coverage');
sBrd.columns = [
  { width: 28 },
  { width: 42 },
  { width: 22 },
  { width: 30 },
  { width: 44 },
];
styleHeader(sBrd.addRow(['BRD Section / Module', 'Original BRD Requirement Summary', 'Coverage Status', 'Automated Verification', 'Observed Gaps / Notes']));
const brdRows = [
  ['Module 1: Consent Management & Preference Center', 'Multi-purpose definitions, legal basis, versioning, atomic grant/deny/withdraw/renew, immutable audit trail, analytics, preference center & JSON/CSV export', 'Implemented & Verified', 'API Suite 02 + E2E 03 + FE/BE Unit (BUG-002/003/007 Fixed)', 'Core BRD consent lifecycle fully operational across UI, API, and multi-tenant isolation.'],
  ['Module 2: DPRM / Data Subject Requests', '7-stage workflow (intake, verify identity, assign, collect data, approver RBAC, generate response, close) & read-only SLA history', 'Implemented & Verified', 'API Suite 04 + E2E 05 + rolePermissions.test.mjs', 'Complete workflow and RBAC verified; automated notification emails/webhooks external.'],
  ['Module 3: Cookie Consent Management', 'Cookie inventory categorization, live consent banner, choice persistence, session analytics + automated URL scanner, geo-rules, multi-language', 'Partially Implemented', 'API Suite 04 + E2E 05 + cookieConsent.test.js (BUG-005 Fixed)', 'BUG-015: Automated website cookie crawler, geo-location rules, and multi-language banner missing; TS-10-TC-005 manual WCAG check pending.'],
  ['Module 4: Privacy Impact Assessment (DPIA)', '5-pillar privacy risk scoring, workflow DRAFT -> IN_REVIEW -> APPROVED, remediation actions + visual heatmap / PDF report export', 'Partially Implemented', 'API Suite 04 + E2E 05 + tenantIsolation.test.js (BUG-004 Fixed)', 'Core DPIA scoring & remediations verified; visual heatmap & PDF/Word report export missing.'],
  ['Module 5: Third-Party Risk Management (TPRM)', 'Vendor onboarding, 5-factor weighted scoring (25/20/25/15/15), vendor findings & remediation tracking', 'Implemented & Verified', 'API Suite 04 + E2E 05 + tenantIsolation.test.js (BUG-004 Fixed)', 'Exact BRD weights (25/20/25/15/15) mathematically verified (score 73 HIGH).'],
  ['Module 6: Personal Data Discovery, RoPA & Lineage', 'RoPA processing register, data asset inventory & classification, data lineage flows + automated connectors (AWS/Azure/GCP/SAP/M365/SQL)', 'Partially Implemented', 'API Suite 04 + E2E 05 + BUG-004 Fixed', 'BUG-016: Automated DB/cloud discovery connectors not implemented (manual asset & flow entry only).'],
  ['Module 7: Privacy Incident Management', 'Incident intake, 7-stage lifecycle, containment, notification tracking & immutable history', 'Partially Implemented', 'API Suite 04 + E2E 05', 'Lifecycle & notification metadata verified; external email/DPO regulatory auto-dispatch not implemented.'],
  ['Compliance Dashboard & Core GRC (Risks/Audits/Policies)', 'Executive 8-metric compliance dashboard + Risk Register/Scoring, Audit/Team/Findings/CAPA/Evidence, Policy Draft->Review->Approve', 'Implemented & Verified', 'API Suite 03 + E2E 02/04 + multiTenantForms (BUG-008/009/010 Fixed)', 'BUG-017: Audit Evidence is metadata-only (no S3 binary upload) & RiskForm lacks dynamic category dropdown.'],
  ['Admin User Management & RBAC UI', 'Tenant-scoped user directory, user creation/deactivation UI, role management UI + RBAC API', 'Partially Implemented', 'API Suite 01 + consentRbac.test.js (BUG-003 Fixed)', 'BUG-012: Backend /api/users CRUD & privilege-escalation checks pass, but Frontend UI page is missing.'],
  ['NFR: Security (MFA, Auth, TLS, Audit Logs, Rate Limits)', 'MFA, strong secrets/KMS, HTTPS/TLS, DB encryption at rest, immutable System Audit Logs viewer, rate limiting', 'Not Ready for Production', 'API Suite 01 + errorHandling.test.js (BUG-001/004/006 Fixed)', 'NO-GO: BUG-011 (no MFA), BUG-013 (no audit log API/UI), BUG-014 (fallback JWT_SECRET, no rate limit/Helmet), infra encryption unverified.'],
  ['NFR: Scalability, Reliability & Availability', '100M consent records, 50M subjects, <2s prod latency, 99.95% uptime, DB backup/restore', 'Not Verified (Infra Required)', 'Local Chrome E2E timing (54.4s for 19 specs)', 'BUG-018: Requires staging/production load testing, HA clustering, and verified DB backups/PITR.'],
];
brdRows.forEach((r) => {
  const row = sBrd.addRow(r);
  row.getCell(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: statusColor(r[2]) } };
  row.eachCell((c) => { c.alignment = { wrapText: true, vertical: 'top' }; });
});

// Sheet 4: Bug Register (All)
const sBugs = repWb.addWorksheet('Bug Register');
sBugs.columns = [
  { width: 12 }, { width: 24 }, { width: 20 }, { width: 42 }, { width: 12 },
  { width: 12 }, { width: 12 }, { width: 32 }, { width: 22 }, { width: 38 },
];
styleHeader(sBugs.addRow([
  'Bug ID', 'Module', 'Related TC ID', 'Title / Issue', 'Severity',
  'Priority', 'Status', 'Branch / Owner', 'Retest / Commit', 'Evidence & Remarks',
]));
bugs.forEach((b) => {
  const row = sBugs.addRow([
    b.id, b.module, b.tc, b.title, b.severity,
    b.priority, b.status, b.owner, b.retest, `${b.evidence} | ${b.remarks}`,
  ]);
  row.getCell(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: statusColor(b.status) } };
  row.eachCell((c) => { c.alignment = { wrapText: true, vertical: 'top' }; });
});

// Sheet 5: Automated Suite Ledger
const sAuto = repWb.addWorksheet('Automated Suite Execution');
sAuto.columns = [{ width: 32 }, { width: 42 }, { width: 16 }, { width: 52 }];
styleHeader(sAuto.addRow(['Test Category', 'File / Suite', 'Result', 'Duration / Verified Scope']));
const autoSummary = [
  ['Backend Node Tests', 'backend/tests/*.test.js (5 suites)', '16 / 16 Passed', 'auth, consentRbac, cookieConsent, errorHandling, tenantIsolation'],
  ['Frontend Node Tests', 'frontend/tests/*.test.mjs (5 suites)', '16 / 16 Passed', 'loginFlow, multiTenantForms, purposeViewEdit, roleUtils, rolePermissions'],
  ['Frontend Static Analysis', 'frontend: npm run lint (oxlint)', '0 Errors', '80 files scanned, 68 warnings, 0 errors'],
  ['Frontend Production Build', 'frontend: npm run build (vite)', 'Passed', '89 modules bundled cleanly in ~500ms'],
  ['Live MySQL QA API Suite', 'qa/api/*.test.mjs (4 suites)', '15 / 15 Passed', 'Real Express + MySQL using isolated QA Tenant A/B/Suspended'],
  ...pwStats.specs.map((sp) => [
    'Playwright Chrome E2E',
    `${sp.file} :: ${sp.title}`,
    sp.ok ? 'Passed' : 'Failed',
    `${(sp.durationMs / 1000).toFixed(2)}s (Headless Chrome 1440x900)`,
  ]),
];
autoSummary.forEach((r) => {
  const row = sAuto.addRow(r);
  row.getCell(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: statusColor(r[2].includes('Failed') ? 'Failed' : 'Passed') } };
  row.eachCell((c) => { c.alignment = { wrapText: true, vertical: 'top' }; });
});

const consolidatedPath = path.join(reportsDir, 'TrustSphere_GRC_Consolidated_QA_Report.xlsx');
await repWb.xlsx.writeFile(consolidatedPath);

// =========================================================================
// 3. WRITE MARKDOWN QA REPORT
// =========================================================================
const mdReport = `# TrustSphere-GRC — Pre-Deployment Automated QA Report

- **Date:** ${TEST_DATE}
- **Integration Branch:** \`qa/integration-pre-deployment\`
- **Deployment Recommendation:** **NO-GO** (Core GRC & Consent flows pass automated verification after 10 bug fixes, but critical security/admin/BRD & infrastructure blockers remain open)

## 1. Automated Verification Summary (Executed on \`qa/integration-pre-deployment\`)

| Check / Suite | Scope | Result | Notes |
|---|---|---|---|
| Backend \`npm test\` | 5 suites (auth, consentRbac, cookieConsent, errorHandling, tenantIsolation) | **16 / 16 Passed** | Real Supertest/HTTP + Express assertions |
| Frontend \`npm test\` | 5 suites (loginFlow, multiTenantForms, purposeViewEdit, roleUtils, rolePermissions) | **16 / 16 Passed** | Verified role objects \`[{id,code,name}]\` & DOM interactions |
| Frontend \`npm run lint\` | \`oxlint\` across 80 files / 104 rules | **0 Errors** | 68 pre-existing warnings |
| Frontend \`npm run build\` | \`vite build\` | **Passed** | 89 modules bundled cleanly (500.33 kB JS chunk warning) |
| QA Live MySQL API (\`npm run test:api\`) | 4 suites across Auth, Security, Consent Deep, Core GRC, All 8 Privacy Modules | **15 / 15 Passed** | Isolated QA Tenants A, B & Suspended; zero impact on Tenant 1 |
| Playwright Chrome E2E (\`npm run test:e2e\`) | 5 headless Chrome specs across all UI flows | **${pwStats.passed} / ${pwStats.total} Passed** | End-to-end browser verification with persistence across reload |

## 2. Deployment QA Tracker Coverage (79 Planned Test Cases)

- **Total Planned Test Cases:** ${totals.total}
- **Passed (Automated Verification):** ${totals.passed}
- **Failed:** ${totals.failed} (All 10 discovered code defects were fixed & closed on dedicated branches)
- **Blocked (Missing UI / Prod Infra):** ${totals.blocked} (\`TS-03-TC-001\`, \`TS-03-TC-002\`, \`TS-15-TC-002\`, \`TS-16-TC-004\`)
- **Not Executed (Manual Follow-Up Needed):** ${totals.notExecuted} (\`TS-10-TC-005\`, \`TS-11-TC-002\`, \`TS-11-TC-003\`)

## 3. Defects Discovered, Fixed & Closed (\`BUG-001\` .. \`BUG-010\`)

| Bug ID | Severity / Priority | Module | Root Cause / Summary | Fix Branch | Commit |
|---|---|---|---|---|---|
| BUG-001 | High / High | Auth | \`AuthContext\` unmounted \`LoginPage\` on 401 hiding login errors | \`fix/BUG-001-login-error-handling\` | \`d673dfd\` |
| BUG-002 | Medium / High | Consent | Eye icon opened editable form instead of read-only details | \`fix/BUG-002-purpose-view-action\` | \`261107c\` |
| BUG-003 | High / Critical | Consent & DSR | Role objects \`[{id,code,name}]\` compared to strings hid actions | \`fix/BUG-003-role-permission-detection\` | \`9e1557b\` |
| BUG-004 | Critical / Critical | Data Inventory, TPRM, DPIA | Cross-tenant FK linkage permitted in Data Flows, TPRM Findings & DPIAs | \`fix/BUG-004-cross-tenant-isolation\` | \`07f9a05\` |
| BUG-005 | High / Critical | Cookies | \`/api\` auth shadowed public \`/api/cookies/consent\` + no localStorage save | \`fix/BUG-005-cookie-consent-banner\` | \`d6e646a\` |
| BUG-006 | Medium / High | API Security | Missing error middleware leaked stack traces & local paths on bad JSON | \`fix/BUG-006-safe-api-error-handler\` | \`32eace7\` |
| BUG-007 | High / High | Consent | Editing purpose crashed calling \`.trim()\` on numeric DB \`version\` | \`fix/BUG-007-purpose-edit-version-crash\` | \`d493418\` |
| BUG-008 | High / High | Risks, Audits, Policies | Forms hardcoded \`tenant_id: 1\` & mock users \`John Doe/Jane Smith\` | \`fix/BUG-008-multi-tenant-form-defaults\` | \`2ecdd89\` |
| BUG-009 | Medium / Medium | UI Layout | Fixed \`64px\` header overlapped wrapped nav controls over \`.main-content\` | \`fix/BUG-009-header-layout-overlap\` | \`a8cb8a7\` |
| BUG-010 | Medium / Medium | RBAC Parity | Frontend lacked \`RISK_MGR\` <-> \`RISK_MANAGER\` alias matching backend | \`fix/BUG-010-risk-mgr-role-alias\` | \`73aa6dc\` |

## 4. Open Blockers, Security Findings & BRD Gaps (Why Deployment = NO-GO)

1. **BUG-014 (Critical - Security):** \`authService.js\` and \`authMiddleware.js\` contain a hardcoded fallback \`JWT_SECRET\` if env var is missing; Express lacks rate limiting (\`/api/auth/login\`, \`/api/cookies/consent\`) and Helmet security headers.
2. **BUG-011 (High/Critical - BRD NFR):** Multi-Factor Authentication (MFA) is not implemented.
3. **BUG-012 (High - Admin UI Gap):** Frontend User Management & Role Assignment UI screen is absent (\`TS-03-TC-001\`, \`TS-03-TC-002\` blocked; backend \`/api/users\` works).
4. **BUG-013 (High - Auditability Gap):** No HTTP endpoint or Frontend UI exposes \`system_audit_logs\` (\`TS-15-TC-002\` blocked), and only 6 of 11 backend services call \`logSystemEvent\`.
5. **BUG-015 & BUG-016 (BRD Feature Gaps):** Cookie Management lacks automated website crawler/geo/multi-language rules; Data Discovery lacks external DB/Cloud connectors (AWS, Azure, GCP, M365, SAP, SQL Server).
6. **BUG-017 & BUG-018 (Functional/Infra/Load):** Audit Evidence stores metadata without physical binary file upload; \`RiskForm\` requires manual numeric \`category_id\`; \`USER\` role triggers console 403 on default dashboard landing; HTTPS/TLS, DB encryption at rest, backup/restore DR drills, live URL (\`https://trustsphere.datamosh.ai/\`), and BRD scalability targets (100M consents / 50M subjects / 99.95% SLA) are unverified.

## 5. Generated Deliverables

- [Updated Deployment QA Tracker](./TrustSphere_GRC_Deployment_QA_Tracker_Updated.xlsx)
- [Consolidated Pre-Deployment QA Report](./TrustSphere_GRC_Consolidated_QA_Report.xlsx)
`;

const mdPath = path.join(reportsDir, 'QA_Summary_Report.md');
fs.writeFileSync(mdPath, mdReport, 'utf8');

console.log('Generated QA deliverables successfully:');
console.log(' -', updatedTrackerPath);
console.log(' -', consolidatedPath);
console.log(' -', mdPath);
console.log('Tracker Totals:', JSON.stringify(totals), 'Open Bugs:', openBugsCount);
console.log('Playwright Specs:', pwStats.passed, '/', pwStats.total);
