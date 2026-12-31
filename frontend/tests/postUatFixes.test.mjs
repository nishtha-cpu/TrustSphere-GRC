import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { installMinimalDom } from './helpers/domShim.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');

describe('Post-UAT Defect Remediations (BUG-UAT-01, BUG-UAT-02, BUG-UAT-03)', () => {
  let viteServer;
  let React;
  let createRoot;
  let App;
  let AuthProvider;
  let ComplianceDashboardPage;
  let ConsentTable;
  let TPRMQuestionnaireWorkspace;
  let canAccessView;
  let getDefaultViewForUser;
  let doc;
  let container;
  let root;

  before(async () => {
    const dom = installMinimalDom();
    doc = dom.doc;

    viteServer = await createServer({
      root: frontendRoot,
      server: { middlewareMode: true },
      appType: 'custom',
      logLevel: 'silent',
    });

    React = (await import('react')).default;
    ({ createRoot } = await import('react-dom/client'));
    ({ AuthProvider } = await viteServer.ssrLoadModule('/src/context/AuthContext.jsx'));
    ({ default: App } = await viteServer.ssrLoadModule('/src/App.jsx'));
    ({ default: ComplianceDashboardPage } = await viteServer.ssrLoadModule('/src/pages/ComplianceDashboardPage.jsx'));
    ({ default: ConsentTable } = await viteServer.ssrLoadModule('/src/components/consent/ConsentTable.jsx'));
    ({ default: TPRMQuestionnaireWorkspace } = await viteServer.ssrLoadModule('/src/components/tprm/TPRMQuestionnaireWorkspace.jsx'));
    ({ canAccessView, getDefaultViewForUser } = await viteServer.ssrLoadModule('/src/utils/roleUtils.js'));
  });

  after(async () => {
    if (viteServer) await viteServer.close();
  });

  beforeEach(() => {
    globalThis.sessionStorage.clear();
    if (container && container.parentNode) {
      container.parentNode.removeChild(container);
    }
    container = doc.createElement('div');
    doc.body.appendChild(container);
    root = createRoot(container);
  });

  async function unmountCurrent() {
    if (root) {
      await React.act(async () => {
        root.unmount();
      });
    }
  }

  it('BUG-UAT-01: roleUtils restricts standard USER from governance views and routes to Preference Center', () => {
    const standardUser = { id: 9, email: 'user@qa.invalid', roles: [] };
    const sysAdmin = { id: 1, email: 'admin@qa.invalid', roles: [{ id: 1, code: 'SYSTEM_ADMIN' }] };

    assert.equal(getDefaultViewForUser(standardUser), 'preferences');
    assert.equal(canAccessView(standardUser, 'dashboard'), false);
    assert.equal(canAccessView(standardUser, 'policies'), false);
    assert.equal(canAccessView(standardUser, 'preferences'), true);
    assert.equal(canAccessView(standardUser, 'tprm'), true);

    assert.equal(getDefaultViewForUser(sysAdmin), 'dashboard');
    assert.equal(canAccessView(sysAdmin, 'dashboard'), true);
    assert.equal(canAccessView(sysAdmin, 'policies'), true);
  });

  it('BUG-UAT-01: standard USER login renders Preference Center, hides unauthorized nav, and makes zero dashboard requests', async () => {
    const requestedUrls = [];
    globalThis.sessionStorage.setItem('trustsphere_token', 'uat-user-jwt');
    globalThis.sessionStorage.setItem(
      'trustsphere_user',
      JSON.stringify({ id: 25, tenant_id: 1, email: 'standard.user@qa.invalid', roles: [] })
    );

    globalThis.fetch = async (url) => {
      requestedUrls.push(String(url));
      if (String(url).includes('/api/auth/me')) {
        return new Response(
          JSON.stringify({
            data: { user: { id: 25, tenant_id: 1, email: 'standard.user@qa.invalid', roles: [] } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (String(url).includes('/api/compliance/notifications')) {
        return new Response(JSON.stringify({ data: { notifications: [], unread_count: 0 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    await React.act(async () => {
      root.render(React.createElement(AuthProvider, null, React.createElement(App)));
    });
    await React.act(async () => {});

    const navLabels = Array.from(container.querySelectorAll('aside nav button')).map((b) =>
      b.textContent.replace(/\s+/g, ' ').trim()
    );
    assert.deepEqual(navLabels, ['Preference Center', 'TPRM']);
    assert.ok(container.textContent.includes('Privacy Preference Center'));
    assert.equal(
      requestedUrls.some((u) => u.includes('/api/dashboard/compliance-overview')),
      false,
      'Unauthorized /api/dashboard/compliance-overview request must not be triggered for standard USER'
    );

    await unmountCurrent();
  });

  it('BUG-UAT-02: ComplianceDashboardPage renders explicit "No data" state when KPI scores are null', async () => {
    globalThis.sessionStorage.setItem('trustsphere_token', 'uat-admin-jwt');
    globalThis.sessionStorage.setItem(
      'trustsphere_user',
      JSON.stringify({ id: 1, tenant_id: 10, roles: [{ code: 'SYSTEM_ADMIN' }] })
    );

    globalThis.fetch = async (url) => {
      if (String(url).includes('/api/dashboard/compliance-overview')) {
        return new Response(
          JSON.stringify({
            data: {
              kpi: {
                privacy_compliance_score: null,
                dpdp_compliance_score: null,
                vendor_risk_score: null,
                active_incidents: 0,
              },
              consents: { active: 0, withdrawn: 0, expired: 0 },
              dsrs: { total: 0, pending: 0, completed: 0 },
              dpias: { total: 0, open: 0, high_risk: 0 },
              policies: { published: 0, pending_approvals: 0 },
              compliance_automation: { compliant_controls: 0, total_controls: 0 },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ data: { notifications: [], unread_count: 0 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    await React.act(async () => {
      root.render(React.createElement(AuthProvider, null, React.createElement(ComplianceDashboardPage, { onNavigate: () => {} })));
    });
    await React.act(async () => {});

    const pText = container.querySelector('[data-testid="kpi-privacy-score"]')?.textContent || '';
    const dText = container.querySelector('[data-testid="kpi-dpdp-score"]')?.textContent || '';
    const vText = container.querySelector('[data-testid="kpi-vendor-score"]')?.textContent || '';

    assert.match(pText, /No data available/);
    assert.match(dText, /No data available/);
    assert.match(vText, /No data available/);
    assert.equal(/\b85%|\b90%|80 \/ 100/.test(container.textContent), false);

    await unmountCurrent();
  });

  it('BUG-UAT-03: ConsentTable renders App User for APPLICATION_USER and TPRM Workspace uses tprm-meta-grid wrapping', async () => {
    await React.act(async () => {
      root.render(
        React.createElement(ConsentTable, {
          consents: [
            {
              id: 1,
              data_subject_identifier: 'app.user@qa.invalid',
              data_subject_type: 'APPLICATION_USER',
              user_id: 42,
              purpose_id: 1,
              purpose_name: 'Notices',
              purpose_code: 'N-1',
              status: 'GRANTED',
              consent_version: '1.0',
              source: 'WEB_FORM',
            },
            {
              id: 2,
              data_subject_identifier: 'ext@qa.invalid',
              data_subject_type: 'EXTERNAL_DATA_SUBJECT',
              user_id: null,
              purpose_id: 1,
              purpose_name: 'Notices',
              purpose_code: 'N-1',
              status: 'DENIED',
              consent_version: '1.0',
              source: 'WEB_FORM',
            },
          ],
          onView: () => {},
          onWithdraw: () => {},
        })
      );
    });

    const rows = container.querySelectorAll('tbody tr');
    assert.match(rows[0].textContent, /App User \(ID #42\)/);
    assert.match(rows[1].textContent, /External Subject/);

    await unmountCurrent();

    // Check TPRMQuestionnaireWorkspace wraps metadata in .tprm-meta-grid / .tprm-meta-item
    globalThis.fetch = async (url) => {
      if (String(url).includes('/api/tprm/assessments/9')) {
        return new Response(
          JSON.stringify({
            data: {
              assessment: {
                id: 9,
                assessment_number: 'TPRA-9',
                vendor_name: 'Vendor X',
                application_name: 'Portal',
                status: 'IN_PROGRESS',
                vendor_respondent_name: 'Very Long Respondent',
                vendor_respondent_email: 'qa.user.very_long_uat_identifier_email_address_1798710000000@qa.invalid',
                evaluator_spoc_name: 'Evaluator',
                evaluator_spoc_department: 'GRC / Information Security',
              },
              version: { title: 'TPRA', version_label: '2.0' },
              sections: [],
              items: [],
              history: [],
              permissions: { is_evaluator: false, can_edit_vendor_responses: true, can_edit_evaluator_fields: false },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ data: {} }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const wsContainer = doc.createElement('div');
    doc.body.appendChild(wsContainer);
    root = createRoot(wsContainer);

    await React.act(async () => {
      root.render(React.createElement(TPRMQuestionnaireWorkspace, { assessmentId: 9, onBack: () => {} }));
    });
    await React.act(async () => {});

    assert.ok(wsContainer.querySelector('.tprm-meta-grid'), 'Metadata grid should use .tprm-meta-grid class');
    assert.equal(wsContainer.querySelectorAll('.tprm-meta-item').length, 4);

    await unmountCurrent();
  });
});
