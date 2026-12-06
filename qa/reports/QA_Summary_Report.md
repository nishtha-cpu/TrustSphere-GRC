# TrustSphere-GRC — Pre-Deployment Automated QA Report

- **Date:** 2026-12-06
- **Integration Branch:** `qa/integration-pre-deployment`
- **Deployment Recommendation:** **NO-GO** (Core GRC & Consent flows pass automated verification after 10 bug fixes, but critical security/admin/BRD & infrastructure blockers remain open)

## 1. Automated Verification Summary (Executed on `qa/integration-pre-deployment`)

| Check / Suite | Scope | Result | Notes |
|---|---|---|---|
| Backend `npm test` | 5 suites (auth, consentRbac, cookieConsent, errorHandling, tenantIsolation) | **16 / 16 Passed** | Real Supertest/HTTP + Express assertions |
| Frontend `npm test` | 5 suites (loginFlow, multiTenantForms, purposeViewEdit, roleUtils, rolePermissions) | **16 / 16 Passed** | Verified role objects `[{id,code,name}]` & DOM interactions |
| Frontend `npm run lint` | `oxlint` across 80 files / 104 rules | **0 Errors** | 68 pre-existing warnings |
| Frontend `npm run build` | `vite build` | **Passed** | 89 modules bundled cleanly (500.33 kB JS chunk warning) |
| QA Live MySQL API (`npm run test:api`) | 4 suites across Auth, Security, Consent Deep, Core GRC, All 8 Privacy Modules | **15 / 15 Passed** | Isolated QA Tenants A, B & Suspended; zero impact on Tenant 1 |
| Playwright Chrome E2E (`npm run test:e2e`) | 5 headless Chrome specs across all UI flows | **19 / 19 Passed** | End-to-end browser verification with persistence across reload |

## 2. Deployment QA Tracker Coverage (79 Planned Test Cases)

- **Total Planned Test Cases:** 79
- **Passed (Automated Verification):** 72
- **Failed:** 0 (All 10 discovered code defects were fixed & closed on dedicated branches)
- **Blocked (Missing UI / Prod Infra):** 4 (`TS-03-TC-001`, `TS-03-TC-002`, `TS-15-TC-002`, `TS-16-TC-004`)
- **Not Executed (Manual Follow-Up Needed):** 3 (`TS-10-TC-005`, `TS-11-TC-002`, `TS-11-TC-003`)

## 3. Defects Discovered, Fixed & Closed (`BUG-001` .. `BUG-010`)

| Bug ID | Severity / Priority | Module | Root Cause / Summary | Fix Branch | Commit |
|---|---|---|---|---|---|
| BUG-001 | High / High | Auth | `AuthContext` unmounted `LoginPage` on 401 hiding login errors | `fix/BUG-001-login-error-handling` | `d673dfd` |
| BUG-002 | Medium / High | Consent | Eye icon opened editable form instead of read-only details | `fix/BUG-002-purpose-view-action` | `261107c` |
| BUG-003 | High / Critical | Consent & DSR | Role objects `[{id,code,name}]` compared to strings hid actions | `fix/BUG-003-role-permission-detection` | `9e1557b` |
| BUG-004 | Critical / Critical | Data Inventory, TPRM, DPIA | Cross-tenant FK linkage permitted in Data Flows, TPRM Findings & DPIAs | `fix/BUG-004-cross-tenant-isolation` | `07f9a05` |
| BUG-005 | High / Critical | Cookies | `/api` auth shadowed public `/api/cookies/consent` + no localStorage save | `fix/BUG-005-cookie-consent-banner` | `d6e646a` |
| BUG-006 | Medium / High | API Security | Missing error middleware leaked stack traces & local paths on bad JSON | `fix/BUG-006-safe-api-error-handler` | `32eace7` |
| BUG-007 | High / High | Consent | Editing purpose crashed calling `.trim()` on numeric DB `version` | `fix/BUG-007-purpose-edit-version-crash` | `d493418` |
| BUG-008 | High / High | Risks, Audits, Policies | Forms hardcoded `tenant_id: 1` & mock users `John Doe/Jane Smith` | `fix/BUG-008-multi-tenant-form-defaults` | `2ecdd89` |
| BUG-009 | Medium / Medium | UI Layout | Fixed `64px` header overlapped wrapped nav controls over `.main-content` | `fix/BUG-009-header-layout-overlap` | `a8cb8a7` |
| BUG-010 | Medium / Medium | RBAC Parity | Frontend lacked `RISK_MGR` <-> `RISK_MANAGER` alias matching backend | `fix/BUG-010-risk-mgr-role-alias` | `73aa6dc` |

## 4. Open Blockers, Security Findings & BRD Gaps (Why Deployment = NO-GO)

1. **BUG-014 (Critical - Security):** `authService.js` and `authMiddleware.js` contain a hardcoded fallback `JWT_SECRET` if env var is missing; Express lacks rate limiting (`/api/auth/login`, `/api/cookies/consent`) and Helmet security headers.
2. **BUG-011 (High/Critical - BRD NFR):** Multi-Factor Authentication (MFA) is not implemented.
3. **BUG-012 (High - Admin UI Gap):** Frontend User Management & Role Assignment UI screen is absent (`TS-03-TC-001`, `TS-03-TC-002` blocked; backend `/api/users` works).
4. **BUG-013 (High - Auditability Gap):** No HTTP endpoint or Frontend UI exposes `system_audit_logs` (`TS-15-TC-002` blocked), and only 6 of 11 backend services call `logSystemEvent`.
5. **BUG-015 & BUG-016 (BRD Feature Gaps):** Cookie Management lacks automated website crawler/geo/multi-language rules; Data Discovery lacks external DB/Cloud connectors (AWS, Azure, GCP, M365, SAP, SQL Server).
6. **BUG-017 & BUG-018 (Functional/Infra/Load):** Audit Evidence stores metadata without physical binary file upload; `RiskForm` requires manual numeric `category_id`; `USER` role triggers console 403 on default dashboard landing; HTTPS/TLS, DB encryption at rest, backup/restore DR drills, live URL (`https://trustsphere.datamosh.ai/`), and BRD scalability targets (100M consents / 50M subjects / 99.95% SLA) are unverified.

## 5. Generated Deliverables

- [Updated Deployment QA Tracker](./TrustSphere_GRC_Deployment_QA_Tracker_Updated.xlsx)
- [Consolidated Pre-Deployment QA Report](./TrustSphere_GRC_Consolidated_QA_Report.xlsx)
