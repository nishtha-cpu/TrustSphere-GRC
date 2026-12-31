# TrustSphere-GRC — Complete Manual UAT Execution Report

- **Project Path:** `C:\Users\CloudWire\Desktop\TrustSphere-GRC`
- **Git Branch Verified:** `qa/integration-pre-deployment` (`7f655fa`)
- **Frontend Tested:** `http://localhost:5173/` (Vite React app on port `5173`)
- **Backend Tested:** `http://127.0.0.1:5000/` (Express + MySQL 8 on port `5000`)
- **Browser Engine:** Google Chrome via DevTools/Playwright interactive session
- **Execution Date:** 2026-12-31
- **Test Data Policy:** Isolated QA tenants (`Tenant A #673`, `Tenant B #674`, `Suspended Tenant #675`) provisioned cleanly and torn down post-UAT; **zero** production systems modified and **zero** existing Tenant 1 business records altered.

---

## 1. Executive Summary

| Metric | Value |
|---|---|
| **Total UAT Scenarios Executed** | **38** |
| **Passed** | **37** |
| **Failed** | **1** (`UAT-02.02` — Standard `USER` dashboard landing `403` / unfiltered sidebar links) |
| **Blocked** | **0** |
| **Critical Bugs** | **0** |
| **High Bugs** | **0** |
| **Medium Bugs** | **2** (`BUG-UAT-01`, `BUG-UAT-02`) |
| **Low Bugs** | **1** (`BUG-UAT-03`) |
| **Final UAT Decision** | **UAT ACCEPTED WITH MINOR ISSUES** |

---

## 2. Role-Wise Access Verification Summary

| Role Verified | Login & Session | Authorized Workflows Verified | Restricted Actions Verified |
|---|---|---|---|
| `SYSTEM_ADMIN` | PASS (0 `403`/console errors) | Full access across all 14 modules, Policy Approve/Publish, Compliance Init/Evaluate/Vault, TPRM V2.0 Evaluator & Finalization, Audit/Risk/Privacy CRUD | Cross-tenant (`Tenant B` isolation enforced) |
| `TENANT_ADMIN` | PASS (0 `403`/console errors) | Tenant-scoped admin views, Purpose Edit & Archive | Isolated from other tenants |
| `POLICY_MGR` | PASS (0 `403`/console errors) | Consent Purpose Create & Edit, Policy governance workflows | **Archive Purpose** hidden in UI & blocked (`403`) on backend |
| `RISK_MANAGER` | PASS (0 `403`/console errors) | Risk Register, Dashboard, Compliance controls, TPRM evaluation | Purpose Archive restricted |
| `AUDITOR` | PASS (0 `403`/console errors) | Read-only views across Consent Purposes, Policies, and TPRM V2.0 assessments (`200`) | Cannot see Create/Edit/Archive on Purposes, Policy mutate controls, or evaluate/finalize TPRM V2.0 (`403` enforced) |
| `USER` (Standard / Vendor / Data Principal) | PASS login; **FAIL default route UX (`BUG-UAT-01`)** | Self-service Privacy Preference Center (grant/withdraw/save/history), assigned TPRM V2.0 Vendor Portal (109Q draft/upload/submit) | Blocked (`403`) from `/api/dashboard/compliance-overview` and `/api/tprm/assessments/:id/evaluate`; evaluator Risk Rating/Conclusion controls hidden from DOM |

---

## 3. Complete UAT Execution Matrix (Phases 1–9)

### Phase 1 — Environment & Login

| Test ID | Module | Test Scenario | Role | Actual Steps Performed | Expected Result | Actual Result | Status | Bug ID & Severity | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| `UAT-01.01` | Authentication | Branding, empty fields, anti-autofill attributes & mobile responsiveness | Anonymous | Opened `http://localhost:5173/`, inspected `#email`/`#password` values & `autocomplete` attrs, checked `390x844` overflow | TrustSphere branding visible, empty credentials, `autocomplete="off"` / `"new-password"`, no mobile overflow | Branding present, email `""`, pass `""`, `autocomplete=(off, new-password)`, `mobileOverflow=false` | **PASS** | — | [phase1-login-desktop.png](screenshots/phase1-login-desktop.png), [phase1-login-mobile.png](screenshots/phase1-login-mobile.png) |
| `UAT-01.02` | Authentication | Empty email & password submission validation | Anonymous | Clicked Sign In with empty email and password fields | Client validation blocks form submission without sending API error | `stillOnLogin=true`, `0` `/api/auth/login` requests fired | **PASS** | — | [phase1-login-desktop.png](screenshots/phase1-login-desktop.png) |
| `UAT-01.03` | Authentication | Invalid password returns safe generic error without page reload | `SYSTEM_ADMIN` | Submitted valid QA email with wrong password (`WrongPass#999!`), checked `window.__uatBeforeReload` and web storage | HTTP `401`, generic `"Invalid email or password"`, no page reload, no stored JWT | HTTP `401`, `noReload=true`, error `"Invalid email or password"`, token `null` | **PASS** | — | [phase1-invalid-password.png](screenshots/phase1-invalid-password.png) |
| `UAT-01.04` | Authentication | Unknown email & inactive account enumeration protection | Anonymous / Inactive | Submitted unknown email and inactive QA account separately | Both return identical HTTP `401` generic error without disclosing existence/status | Both returned HTTP `401` with identical `"Invalid email or password"` | **PASS** | — | [phase1-invalid-password.png](screenshots/phase1-invalid-password.png) |
| `UAT-01.05` | Authentication & Session | Valid login, hard-refresh persistence & logout | `SYSTEM_ADMIN` | Logged in via UI, executed `page.reload()`, verified authenticated shell via `/api/auth/me`, clicked Logout | Session restores on reload; Logout clears `sessionStorage` token and returns to Login | Dashboard persisted across reload; Logout cleared token and rendered login screen | **PASS** | — | [phase1-login-desktop.png](screenshots/phase1-login-desktop.png) |
| `UAT-01.06` | Auth & Access Guard | Unauthenticated direct URL & protected API guard | Unauthenticated | Navigated directly to `/policies` while logged out; sent unauthenticated `GET /api/policies` | UI renders Login form; `/api/policies` rejects with HTTP `401` | UI blocked on Login form; `GET /api/policies` returned `401` | **PASS** | — | [phase1-login-desktop.png](screenshots/phase1-login-desktop.png) |
| `UAT-01.07` | Multi-Role Auth | Independent authentication for 6 roles | Multi-Role | Independently logged in and logged out with `SYSTEM_ADMIN`, `TENANT_ADMIN`, `POLICY_MGR`, `RISK_MANAGER`, `AUDITOR`, and `USER` | Each role authenticates cleanly into its session | All 6 roles authenticated cleanly; privileged roles saw `0` errors; `USER` hit `403` on default dashboard (see `UAT-02.02`) | **PASS** | — | [phase2-dashboard-sysadmin.png](screenshots/phase2-dashboard-sysadmin.png), [phase2-dashboard-auditor.png](screenshots/phase2-dashboard-auditor.png) |

### Phase 2 — Dashboard & Navigation

| Test ID | Module | Test Scenario | Role | Actual Steps Performed | Expected Result | Actual Result | Status | Bug ID & Severity | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| `UAT-02.01` | Dashboard & Navigation | Open all 14 sidebar modules, active menu states, cards/tables, empty states & telemetry | `SYSTEM_ADMIN` | Clicked through every sidebar link (`Dashboard` -> `Incidents`), verified active CSS class, headings, cards/tables, empty states, console/network errors | All 14 modules load with active highlight and `0` console/page/HTTP errors | Visited `14/14` modules cleanly; `0` pageErrors, `0` consoleErrors, `0` HTTP `>=400`. (Note: empty tenant baseline KPI observation logged as `BUG-UAT-02`) | **PASS** | `BUG-UAT-02` (Medium) | [phase2-dashboard-empty-tenant-kpi.png](screenshots/phase2-dashboard-empty-tenant-kpi.png), [phase2-all-modules-complete.png](screenshots/phase2-all-modules-complete.png) |
| `UAT-02.02` | Dashboard & RBAC Nav | Standard `USER` landing dashboard `403` investigation & unauthorized sidebar visibility | `USER` | Logged in as `USER`, inspected visible sidebar links, network responses, console errors, and visible UI alert banner | `USER` lands on an authorized view (e.g. Preference Center / TPRM) without firing unauthorized dashboard requests or red error alert; unauthorized links hidden | All 14 sidebar items shown (`Header.jsx`); default dashboard fires 2 `GET /api/dashboard/compliance-overview` (`403 Forbidden`), logs 4 console errors, and displays red error alert `"Forbidden: Insufficient role permissions"` | **FAIL** | `BUG-UAT-01` (Medium) | [phase2-dashboard-user-403.png](screenshots/phase2-dashboard-user-403.png) |

### Phase 3 — Processing Purpose

| Test ID | Module | Test Scenario | Role | Actual Steps Performed | Expected Result | Actual Result | Status | Bug ID & Severity | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| `UAT-03.01` | Processing Purpose | Mandatory validation, Legal Basis, Data Category chips, Create & reload persistence | `SYSTEM_ADMIN` | Opened `+ Create Purpose`, submitted empty form, toggled `Contact Details` & `Financial` chips, filled code/name/`CONSENT`/description, saved & hard-reloaded | Empty form blocked; purpose created and persists across reload | `stayedOpenEmpty=true`; created purpose `UAT-PURP-540566`; `persistedAfterReload=true` | **PASS** | — | [phase3-purpose-create-modal.png](screenshots/phase3-purpose-create-modal.png) |
| `UAT-03.02` | Processing Purpose | Duplicate purpose code rejection | `SYSTEM_ADMIN` | Submitted `+ Create Purpose` with existing `UAT-PURP-540566` code | Backend rejects duplicate with clear validation message | Rejected with `"Purpose code already exists in tenant"` | **PASS** | — | [phase3-purpose-create-modal.png](screenshots/phase3-purpose-create-modal.png) |
| `UAT-03.03` | Processing Purpose | Read-only View (`BUG-002`) vs Edit (`BUG-003`) + persistence | `SYSTEM_ADMIN` | Clicked View eye icon (`0` inputs, `0` Save buttons), then clicked Edit, updated name/description, saved, and reloaded page | View modal is strictly read-only; Edit updates and persists | `editableInputsInView=0`, `saveBtnInView=0`; Edit saved `"UAT Marketing Purpose Updated"` across reload | **PASS** | — | [phase3-purpose-view-readonly.png](screenshots/phase3-purpose-view-readonly.png), [phase3-purpose-edited.png](screenshots/phase3-purpose-edited.png) |
| `UAT-03.04` | Processing Purpose RBAC | Role-restricted buttons for `AUDITOR` & `POLICY_MGR` | `AUDITOR` / `POLICY_MGR` | Logged in as both roles and inspected Purpose table & header actions | `AUDITOR`: no Create/Edit/Archive; `POLICY_MGR`: Create & Edit, no Archive | Verified exact match (`AUDITOR: 0/0/0`; `POLICY_MGR: Create=true, Edit=true, Archive=false`) | **PASS** | — | [phase3-purpose-rbac-auditor.png](screenshots/phase3-purpose-rbac-auditor.png), [phase3-purpose-rbac-policy_mgr.png](screenshots/phase3-purpose-rbac-policy_mgr.png) |

### Phase 4 — Consent & Preference Center

| Test ID | Module | Test Scenario | Role | Actual Steps Performed | Expected Result | Actual Result | Status | Bug ID & Severity | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| `UAT-04.01` | Consent Management | Create `GRANTED` & `DENIED` records, Withdraw -> Renew & immutable audit history | `SYSTEM_ADMIN` | Recorded `GRANTED` (`standardUser`) & `DENIED` consents, opened Consent Details, withdrew (`WITHDRAWN`), renewed (`GRANTED`) | State transitions update cleanly with `CONSENT_GIVEN`, `CONSENT_WITHDRAWN`, `CONSENT_RENEWED` audit entries | All state transitions and audit history entries verified (`BUG-UAT-03b` note on `"External Subject"` display label logged separately) | **PASS** | `BUG-UAT-03` (Low) | [phase4-consent-details-history.png](screenshots/phase4-consent-details-history.png) |
| `UAT-04.02` | Preference Center | Self-service preference view, toggle, save, persistence & history | `USER` | Navigated to Preference Center as `standardUser`, toggled consent preference, clicked `Save Preferences`, reloaded & checked `My Consent History` | Preference updates persist and audit history logs self-service update | Success banner `"✓ Your privacy preferences have been updated successfully!"`, updated status & 14 history events persisted | **PASS** | — | [phase4-preference-center.png](screenshots/phase4-preference-center.png) |
| `UAT-04.03` | Tenant Isolation | Tenant B cannot view Tenant A's purposes, consents, or controls | `Tenant B` `SYSTEM_ADMIN` | Logged in as Tenant B admin, inspected Consent Management and Compliance Controls | Zero Tenant A records visible | `tenantAPurposeLeaked=false`, `tenantAControlLeaked=false` | **PASS** | — | [phase4-tenant-b-isolation.png](screenshots/phase4-tenant-b-isolation.png) |

### Phase 5 — Compliance Automation & DPDP

| Test ID | Module | Test Scenario | Role | Actual Steps Performed | Expected Result | Actual Result | Status | Bug ID & Severity | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| `UAT-05.01` | Compliance Automation | Initialize 8 starter DPDP controls, evaluate controls & create custom control | `SYSTEM_ADMIN` | Clicked `Initialize DPDP Controls`, checked `Controls & Mapping`, clicked `Evaluate All Controls`, created custom control via `+ Add Control` | All 8 DPDP controls (`DPDP-POL-01`..`DPDP-TPRM-08`) seeded & evaluated; custom control created | 8 DPDP controls + custom control (`DPDP-UAT-*`) created, evaluated against DB, and pillar readiness updated dynamically | **PASS** | — | [phase5-compliance-8-controls.png](screenshots/phase5-compliance-8-controls.png) |
| `UAT-05.02` | Compliance Evidence Vault | Reject invalid/spoofed/oversized uploads; accept valid PDF with SHA-256, Download, Renew & Revoke | `SYSTEM_ADMIN` | Uploaded `malware.exe`, text spoofed as `.pdf`, `10.5 MB` `.pdf`; uploaded valid `.pdf` with expiry + control mapping; clicked Download, `Renew +90d`, `Revoke` | Invalid uploads rejected cleanly; valid PDF returns `%PDF-1.4` bytes with SHA-256, renews & revokes (`Pillar Readiness` updates live `71% -> 57%`) | `.exe`, spoofed `.pdf` (magic-byte check), and `>10MB` rejected; valid PDF SHA-256 shown (`f204a4...`), downloaded `%PDF-1.4`, renewed to `3/31/2027`, revoked & reflected live | **PASS** | — | [phase5-evidence-vault.png](screenshots/phase5-evidence-vault.png) |
| `UAT-05.03` | Compliance Mapping, Tasks & Exports | Evidence mapping modal, remediation tasks, CSV/JSON reports & reload persistence | `SYSTEM_ADMIN` | Opened control `Evidence` modal, switched to `Tasks & Audit History`, created & completed task, downloaded CSV & JSON exports, hard-reloaded | Mapping modal lists evidence; task transitions to `COMPLETED`; CSV/JSON download validly; controls persist on reload | `mapModalHasEvidence=true`; task marked `COMPLETED`; CSV (`22` lines) & valid JSON exported; custom control persisted after reload | **PASS** | — | [phase5-tasks-audit-trail.png](screenshots/phase5-tasks-audit-trail.png) |

### Phase 6 — Policy Management

| Test ID | Module | Test Scenario | Role | Actual Steps Performed | Expected Result | Actual Result | Status | Bug ID & Severity | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| `UAT-06.01` | Policy Versioning & Docs | Create policy, v1/v2 version diff, reject invalid doc, upload & download PDF with SHA-256 | `SYSTEM_ADMIN` | Created `POL-UAT-643778`, added v1 & v2, compared diff viewer, tested `.exe` rejection, uploaded & downloaded PDF | Diff shows additions/deletions; invalid file rejected; PDF downloads with matching bytes & SHA-256 metadata | Diff viewer rendered line diffs; `.exe` rejected; PDF (`uat-privacy-policy-v2.pdf`, `43 B`, `SHA-256: 9b699ef243dc...`) downloaded `%PDF-1.4` | **PASS** | — | [phase6-policy-version-diff.png](screenshots/phase6-policy-version-diff.png), [phase6-policy-dashboard.png](screenshots/phase6-policy-dashboard.png) |
| `UAT-06.02` | Policy Approval Lifecycle | Submit -> Review -> Reject (reason required) & Approve -> Publish -> Immutability + Audit Trail & Notifications | `SYSTEM_ADMIN` | Assigned reviewer/approver, submitted policy 1, tested empty rejection block, rejected with reason; created policy 2 -> `Submit -> Start Review -> Approve -> Publish`, checked version lock, Audit History & Header Bell | Empty rejection blocked; rejection stores reason & allows resubmission; published version locked; Audit Trail & Notifications show all events | `blockedEmptyReject=true`; rejection banner displayed; published policy locked (`0` editable buttons on published version); Audit History + 3 Topbar Bell Notifications verified | **PASS** | — | [phase6-policy-rejected.png](screenshots/phase6-policy-rejected.png), [phase6-policy-published-history.png](screenshots/phase6-policy-published-history.png), [phase6-header-notifications-bell.png](screenshots/phase6-header-notifications-bell.png) |
| `UAT-06.03` | Policy RBAC | Read-only `AUDITOR` restrictions on Policies | `AUDITOR` | Opened Policies & Policy Details as `AUDITOR` | Create, Add Version, Submit, Approve, and Publish controls hidden | `hasCreate=false`, `hasMutateBtns=false` | **PASS** | — | [phase6-policy-auditor-readonly.png](screenshots/phase6-policy-auditor-readonly.png) |

### Phase 7 — Official PrayogBharti TPRM V2.0

| Test ID | Module | Test Scenario | Role | Actual Steps Performed | Expected Result | Actual Result | Status | Bug ID & Severity | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| `UAT-07.01` | TPRM V2.0 Question Bank | Verify locked V2.0, exact **109 numbered questions** across **18 sections**, original wording & Evidence Expected | `SYSTEM_ADMIN` | Opened `TPRM` -> `Question Bank & Versions`, verified Locked Baseline V2.0 row, counted rows `1`–`109`, verified 18 section filter options and Evidence Expected text | Exact 109 questions, 18 sections, locked official baseline | `Locked Baseline`, exact `rowCount: 109` (`#1`..`#109`), `uniqueSectionCount: 18`, Q1 Evidence Expected `"Copy of issued certificate(s) / roadmap"` | **PASS** | — | [phase7-tprm-question-bank-109.png](screenshots/phase7-tprm-question-bank-109.png) |
| `UAT-07.02` | TPRM V2.0 Assessment Setup | Register vendor, launch TPRA V2.0, assign Vendor Respondent & SPOC, Share | `SYSTEM_ADMIN` | Registered `UAT PrayogBharti Vendor Corp`, launched `TPRA-1798710692054` assigned to `standardUser` & `sysAdmin` SPOC, shared | Assessment transitions to `SHARED_WITH_VENDOR` | `TPRA-1798710692054` created & shared cleanly | **PASS** | — | [phase7-tprm-question-bank-109.png](screenshots/phase7-tprm-question-bank-109.png) |
| `UAT-07.03` | TPRM V2.0 Vendor Portal | Vendor fills `Yes`/`No`/`Partial`/`Not Applicable`, saves draft + persists reload, uploads Q1 `.pdf`, rejects `.exe`, evaluator fields hidden, submits `109/109` | `USER` (Vendor Respondent) | Logged in as `standardUser`, confirmed 0 evaluator rating inputs, filled Q1–Q4 (`Yes`, `No`, `Partial`, `Not Applicable`), saved draft, uploaded `.pdf` & tested `.exe`, hard-reloaded, completed `109/109`, confirmed submit | Vendor cannot edit Risk Rating/Conclusion/Outcome; draft & evidence persist on reload; `.exe` blocked; `109/109` submits cleanly | `evalControlsHidden=true`; `.exe` rejected; `[Yes,No,Partial,Not Applicable]` + `iso27001-uat-cert.pdf` persisted across reload; submitted `109/109` | **PASS** | — | [phase7-tprm-vendor-submitted-viewport.png](screenshots/phase7-tprm-vendor-submitted-viewport.png) |
| `UAT-07.04` | TPRM V2.0 Evaluator Review | Start review, assign manual per-question Risk Ratings & Conclusions, finalize outcome & verify history/persistence | `SYSTEM_ADMIN` | Opened submitted `TPRA-1798710692054`, started review, rated Q1 (`No Risk`) & Q2 (`Low`) + conclusions, saved ratings, finalized with `Low` outcome, expanded Audit History, hard-reloaded | Workflow reaches `FINALIZED` with `Outcome: Low`, history recorded, persists on reload | `FINALIZED`, `Outcome: Low`, Audit History (`9` events) recorded, persisted across reload | **PASS** | — | [phase7-tprm-evaluator-finalized-viewport.png](screenshots/phase7-tprm-evaluator-finalized-viewport.png) |
| `UAT-07.05` | TPRM V2.0 Security & Isolation | Role mutation guards & cross-tenant access checks | `AUDITOR` / `USER` / `Tenant B` | Checked `AUDITOR` on `/evaluate` & `/finalize`, `Vendor Respondent` on `/evaluate`, and `Tenant B` UI & `GET /api/tprm/assessments/35` | `AUDITOR` & `Vendor` blocked (`403`); `Tenant B` blocked (`404` & hidden in UI) | `audEvalStatus=403`, `audFinStatus=403`, `vendorEvalBlockStatus=403`, `crossTenantGetStatus=404`, `tenantBLeaked=false` | **PASS** | — | [phase7-tprm-evaluator-finalized-viewport.png](screenshots/phase7-tprm-evaluator-finalized-viewport.png) |

### Phase 8 — Legacy TPRM & Other GRC/Privacy Modules

| Test ID | Module | Test Scenario | Role | Actual Steps Performed | Expected Result | Actual Result | Status | Bug ID & Severity | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| `UAT-08.01` | Legacy TPRM | Register vendor & submit `25/20/25/15/15` weighted assessment | `SYSTEM_ADMIN` | Created `UAT Legacy Vendor`, clicked `Assess`, ran weighted calculation | Risk classification & weighted assessment saved cleanly | Row updated with `HIGH` classification | **PASS** | — | [phase8-legacy-tprm.png](screenshots/phase8-legacy-tprm.png) |
| `UAT-08.02` | Risk Register | Create risk & verify persistence after reload | `SYSTEM_ADMIN` | Created `RSK-UAT-*`, hard-reloaded & navigated back | Risk persists in table | `riskPersisted=true` | **PASS** | — | [phase8-risk-register.png](screenshots/phase8-risk-register.png) |
| `UAT-08.03` | Audit Management | Create audit with empty optional dates/scope/objectives & view details | `SYSTEM_ADMIN` | Created audit with blank optional dates & optional text fields, opened Audit Details | `0` SQL errors (`ER_TRUNCATED_WRONG_VALUE`), details open cleanly | `detailsLoaded=true`, `sqlErrors=0` | **PASS** | — | [phase8-audit-details.png](screenshots/phase8-audit-details.png) |
| `UAT-08.04` | DPRM / DSR | Log DPRM request & open multi-stage workflow modal | `SYSTEM_ADMIN` | Logged request, clicked workflow button | Modal renders workflow stages (`Identity Verify`, etc.) | `workflowModalHasIdentityVerify=true` | **PASS** | — | [phase8-dprm.png](screenshots/phase8-dprm.png) |
| `UAT-08.05` | PIA / DPIA | Create DPIA, Submit Review & Approve | `SYSTEM_ADMIN` | Initiated DPIA, clicked `Submit Review` -> `Approve` | Status reaches `APPROVED` | `approved=true` | **PASS** | — | [phase8-dprm.png](screenshots/phase8-dprm.png) |
| `UAT-08.06` | Cookie Management | Register cookie & submit Consent Banner `Accept All` | `SYSTEM_ADMIN` | Registered cookie, clicked `Accept All` on banner | `POST /api/cookies/consent` returns `201` & saved banner shown | `bannerHTTP=201`, `savedBannerVisible=true` | **PASS** | — | [phase8-cookie-management.png](screenshots/phase8-cookie-management.png) |
| `UAT-08.07` | RoPA | Create processing activity (`POST /api/ropa`) & verify reload persistence | `SYSTEM_ADMIN` | Opened `+ New Processing Activity`, submitted form, awaited `POST /api/ropa`, reloaded page | Record created & persists in RoPA table across reload | `ropaPersisted=true` (`ROPA-*`, `730 Days`, `ACTIVE`) | **PASS** | — | [phase8-ropa.png](screenshots/phase8-ropa.png) |
| `UAT-08.08` | Data Mapping | Register personal data asset | `SYSTEM_ADMIN` | Created `UAT Customer Lake` asset in Inventory | Asset renders in Data Mapping table | `assetVisible=true` | **PASS** | — | [phase8-cookie-management.png](screenshots/phase8-cookie-management.png) |
| `UAT-08.09` | Privacy Incidents | Report incident & advance stage | `SYSTEM_ADMIN` | Reported incident, clicked advance stage | Moves beyond `IDENTIFICATION` | `advancedBeyondIdentification=true` | **PASS** | — | [phase8-incidents.png](screenshots/phase8-incidents.png) |
| `UAT-08.10` | Data Integrity | Existing Tenant 1 business data & V2.0 bank untouched after UAT | DB Verification | Inspected Tenant 1 record counts & Question Bank v2.0 post-teardown | Tenant 1 records & 109 official questions intact; 0 QA tenants left | Tenant 1: `20` risks, `30` audits, `13` policies, `30` purposes; `109` V2.0 questions intact; `0` QA tenants left | **PASS** | — | — |

### Phase 9 — Responsive & Browser Checks

| Test ID | Module | Test Scenario | Role | Actual Steps Performed | Expected Result | Actual Result | Status | Bug ID & Severity | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| `UAT-09.01` | Responsive Layout | Verify `1440x900`, `1366x768`, `768x1024`, `390x844`: overflow, drawer toggle, modal fit & long email wrapping | `SYSTEM_ADMIN` | Loaded Dashboard, Policy modal fit, TPRM V2.0 Workspace across all 4 viewports; opened/closed mobile drawer (`390x844`); checked bounding rects | Zero horizontal overflow, drawer toggles on `<1024px`, modals fit viewport, no overlapping elements | `0` horizontal overflow on all 4 viewports; modals fit (`true`); drawer opens/closes cleanly; zero rect overlaps (`BUG-UAT-03` tight clipping inside `1366`/`768` metadata cell noted) | **PASS** | `BUG-UAT-03` (Low) | [phase9-responsive-tablet-768x1024.png](screenshots/phase9-responsive-tablet-768x1024.png), [phase9-responsive-mobile-390x844.png](screenshots/phase9-responsive-mobile-390x844.png), [phase9-mobile-drawer-390x844.png](screenshots/phase9-mobile-drawer-390x844.png) |

---

## 4. Defect Register (Recorded During Manual UAT — Not Modified During UAT)

| Bug ID | Severity | Module | Summary | Root Cause / Technical Evidence | Impact |
|---|---|---|---|---|---|
| **`BUG-UAT-01`** | **Medium** | Dashboard / Navigation (`App.jsx`, `Header.jsx`) | Standard `USER` lands on Executive Dashboard (`403` + red error banner + 4 console errors) and sees all 14 navigation links in sidebar | `App.jsx` defaults initial route to `'dashboard'` for all roles, triggering `GET /api/dashboard/compliance-overview` (`403` for `USER`). `Header.jsx` renders static `NAV_GROUPS` without role filtering | Poor UX & noisy console/network `403`s for vendor respondents and data principals (no security leak since backend returns `403`) |
| **`BUG-UAT-02`** | **Medium** | Executive Dashboard (`backend/services/dashboardService.js`) | Empty new tenant displays `Privacy Compliance Score: 85%`, `DPDP Compliance Readiness: 90%`, `Vendor Risk Rating: 80/100` instead of `0%` / `"N/A"` | `dashboardService.js` initializes base score constants (`85`, `90`, `80`) before subtracting incidents/DPIA/vendor adjustments when row counts equal `0` | Misleading executive readiness numbers for newly onboarded or unpopulated tenants (scores do recalculate dynamically once records exist) |
| **`BUG-UAT-03`** | **Low** | TPRM Workspace (`TPRMQuestionnaireWorkspace.jsx`) & Consent UI | (a) Long auto-generated vendor emails slightly clip horizontally inside metadata grid cells at `1366x768` & `768x1024`; (b) Consent created with `APPLICATION_USER` displayed `"External Subject"` in `ConsentTable` row text during `UAT-04.01` | (a) Missing `overflow-wrap: anywhere` on TPRM metadata grid cells; (b) `ConsentForm` / backend payload mapping on `APPLICATION_USER` selection worth inspecting in a follow-up fix branch | Minor cosmetic clipping on intermediate breakpoints; Preference Center still matched email accurately |

---

## 5. Browser Console, Network & Persistence Findings

- **Uncaught Runtime / Page Errors (`pageerror`):** **`0`** across all 38 UAT scenarios and all 14 modules (confirming `BUG-011` `AuthContext` HMR singleton fix resolved dev-mode instability cleanly).
- **Network Errors:** Only expected negative-test security validations (`401` invalid login/unauthenticated check, `400` malformed/invalid upload checks, `403` cross-role checks) PLUS the 2 unintended `403` calls from `BUG-UAT-01` when `USER` landed on Dashboard. Zero `500` server errors occurred during the entire manual UAT.
- **Data Persistence:** Confirmed via hard browser reloads (`page.reload()`) across Sessions, Processing Purposes, Consent & Preference Center, Compliance Controls/Evidence/Tasks, Policy Versions/Workflow/Documents, PrayogBharti TPRM V2.0 (109Q drafts, evidence, evaluator ratings & final outcome), Risk Register, Audits, Cookies, and RoPA.

---

## 6. Production-Readiness Observations & Final Recommendation

1. **Before Staging Promotion / Pre-Production:**
   - Fix `BUG-UAT-01` (route `USER`/vendor respondents to `Preference Center` or `TPRM` on login, and hide/disable unauthorized sidebar links per role while keeping backend RBAC authoritative) on a dedicated branch.
   - Address `BUG-UAT-02` so empty tenants show `"Not Assessed"` / `0%` instead of `85%`/`90%`/`80` baseline scores.
   - Replace local disk file storage (`backend/storage/`) with durable encrypted object storage (S3/Azure Blob/GCS) + malware scanning before production rollout.
   - Confirm automated TPRM V2.0 scoring rules (if desired later) with stakeholders, as PrayogBharti V2.0 currently relies strictly on manual evaluator ratings/conclusions.
   - Execute infrastructure verification in staging (HTTPS/TLS, managed KMS/secrets vault, automated DB backup/restore drills, outbound notification email service, and load/stress testing).

### Final UAT Verdict: **UAT ACCEPTED WITH MINOR ISSUES**

All business-critical GRC, Privacy/DPDP, Policy Lifecycle Governance, Automated Compliance & Evidence Vault, and Official 109-question PrayogBharti TPRM V2.0 workflows executed cleanly end-to-end against live Chrome, backend APIs, and MySQL with zero blockers or critical/high defects.
