import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { installMinimalDom } from './helpers/domShim.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');

function collectText(node) {
  if (!node) return '';
  if (typeof node.textContent === 'string' && (!node.childNodes || node.childNodes.length === 0)) {
    return node.textContent;
  }
  return (node.childNodes || []).map(collectText).join(' ');
}

function findAll(node, predicate, out = []) {
  if (!node) return out;
  if (predicate(node)) out.push(node);
  for (const child of node.childNodes || []) {
    findAll(child, predicate, out);
  }
  return out;
}

describe('Phase 4 & 5 UI Components: PurposeForm, PolicyDetailsPage, ComplianceAutomationPage', () => {
  let viteServer;
  let React;
  let createRoot;
  let AuthProvider;
  let PurposeForm;
  let PolicyDetailsPage;
  let ComplianceAutomationPage;
  let doc;
  let EventObj;
  let container;
  let root;

  before(async () => {
    const dom = installMinimalDom();
    doc = dom.doc;
    EventObj = dom.EventObj;

    viteServer = await createServer({
      root: frontendRoot,
      server: { middlewareMode: true },
      appType: 'custom',
      logLevel: 'silent',
    });

    React = (await import('react')).default;
    ({ createRoot } = await import('react-dom/client'));
    ({ AuthProvider } = await viteServer.ssrLoadModule('/src/context/AuthContext.jsx'));
    ({ default: PurposeForm } = await viteServer.ssrLoadModule('/src/components/consent/PurposeForm.jsx'));
    ({ default: PolicyDetailsPage } = await viteServer.ssrLoadModule('/src/pages/PolicyDetailsPage.jsx'));
    ({ default: ComplianceAutomationPage } = await viteServer.ssrLoadModule('/src/pages/ComplianceAutomationPage.jsx'));
  });

  after(async () => {
    if (viteServer) await viteServer.close();
  });

  beforeEach(() => {
    globalThis.sessionStorage.clear();
    doc.body.childNodes = [];
    container = doc.createElement('div');
    doc.body.appendChild(container);
    root = createRoot(container);
  });

  function setInputValue(el, value) {
    const protoSetter = Object.getOwnPropertyDescriptor(globalThis.HTMLElement.prototype, 'value').set;
    protoSetter.call(el, value);
    el.dispatchEvent(new EventObj('input', { bubbles: true }));
    el.dispatchEvent(new EventObj('change', { bubbles: true }));
  }

  it('PurposeForm validates purpose_code format and includes selected Data Category chips in submission', async () => {
    let submittedPayload = null;

    await React.act(async () => {
      root.render(
        React.createElement(PurposeForm, {
          initialData: null,
          onClose: () => {},
          onSuccess: () => {},
          onSubmitForm: async (payload) => {
            submittedPayload = payload;
          },
        })
      );
      await new Promise((r) => setTimeout(r, 40));
    });

    const inputs = findAll(container, (n) => n.tagName === 'INPUT');
    assert.equal(inputs.length, 2); // Create mode maintains exact nth(0) & nth(1) contract

    // Invalid purpose code validation
    setInputValue(inputs[0], 'X');
    setInputValue(inputs[1], 'Marketing Emails');
    const form = findAll(container, (n) => n.tagName === 'FORM')[0];
    await React.act(async () => {
      form.dispatchEvent(new EventObj('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 30));
    });
    assert.equal(submittedPayload, null);
    assert.ok(collectText(container).includes('Please fix the highlighted validation fields'));

    // Select category chip and submit valid data
    const chips = findAll(container, (n) => n.tagName === 'BUTTON' && (n.className || '').includes('category-chip'));
    assert.ok(chips.length >= 5);
    await React.act(async () => {
      chips[0].dispatchEvent(new EventObj('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 20));
    });

    setInputValue(inputs[0], 'MKT-CHIPS-01');
    setInputValue(inputs[1], 'Product Updates Notice');
    const textarea = findAll(container, (n) => n.tagName === 'TEXTAREA')[0];
    setInputValue(textarea, 'Email campaign notifications.');

    await React.act(async () => {
      form.dispatchEvent(new EventObj('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 40));
    });

    assert.ok(submittedPayload);
    assert.equal(submittedPayload.purpose_code, 'MKT-CHIPS-01');
    assert.ok(submittedPayload.description.includes('Data Categories: Identity & Identifiers'));
  });

  it('PolicyDetailsPage enforces AUDITOR read-only visibility while rendering workflow stepper and tabs', async () => {
    globalThis.sessionStorage.setItem('trustsphere_token', 'jwt-auditor');
    globalThis.sessionStorage.setItem(
      'trustsphere_user',
      JSON.stringify({ id: 40, userId: 40, tenantId: 1, tenant_id: 1, email: 'auditor@t1.invalid', roles: [{ code: 'AUDITOR' }] })
    );

    globalThis.fetch = async (url) => {
      if (url.includes('/api/auth/me')) {
        return new Response(
          JSON.stringify({ data: { user: { id: 40, userId: 40, tenantId: 1, tenant_id: 1, roles: [{ code: 'AUDITOR' }] } } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/policies/12/versions')) {
        return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/api/policies/12/documents')) {
        return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/api/policies/12/audit-history')) {
        return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/api/policies/12')) {
        return new Response(
          JSON.stringify({
            data: {
              id: 12,
              policy_code: 'POL-AUD-12',
              title: 'Auditor Visible Policy',
              policy_type: 'PRIVACY',
              status: 'SUBMITTED_FOR_REVIEW',
              owner_name: 'Policy Owner',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ unread_count: 0, data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    await React.act(async () => {
      root.render(
        React.createElement(
          AuthProvider,
          null,
          React.createElement(PolicyDetailsPage, { policyId: 12, onNavigate: () => {}, onBack: () => {} })
        )
      );
      await new Promise((r) => setTimeout(r, 200));
    });

    const text = collectText(container);
    assert.ok(text.includes('POL-AUD-12: Auditor Visible Policy'));
    assert.ok(text.includes('Approval Lifecycle'));
    const buttonsText = findAll(container, (n) => n.tagName === 'BUTTON').map((b) => collectText(b));
    assert.equal(buttonsText.some((t) => t.includes('Approve Policy')), false);
    assert.equal(buttonsText.some((t) => t.includes('Reject Policy')), false);
    assert.equal(buttonsText.some((t) => t.includes('Start Review')), false);
  });

  it('ComplianceAutomationPage renders DPDP Pillars for AUDITOR without mutating actions', async () => {
    globalThis.sessionStorage.setItem('trustsphere_token', 'jwt-auditor');
    globalThis.sessionStorage.setItem(
      'trustsphere_user',
      JSON.stringify({ id: 40, userId: 40, tenantId: 1, tenant_id: 1, email: 'auditor@t1.invalid', roles: [{ code: 'AUDITOR' }] })
    );

    globalThis.fetch = async (url) => {
      if (url.includes('/api/auth/me')) {
        return new Response(
          JSON.stringify({ data: { user: { id: 40, userId: 40, tenantId: 1, tenant_id: 1, roles: [{ code: 'AUDITOR' }] } } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/compliance/overview')) {
        return new Response(
          JSON.stringify({
            data: {
              controls: { total: 2, compliant: 2, at_risk: 0, non_compliant: 0, readiness_score: 100 },
              evidence: { total: 1, valid: 1, expiring_soon: 0, expired: 0, revoked: 0 },
              tasks: { total: 1, open: 0, in_progress: 0, completed: 1, overdue: 0 },
              dpdp: {
                readiness_score: 86,
                compliant_pillars: 6,
                total_pillars: 7,
                pillars: [{ key: 'notice_policy', label: 'Notice & Policy Governance', status: 'COMPLIANT', metric: '1/1 Published' }],
                consent_totals: { total: 2, granted: 2, withdrawn: 0 },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ data: [], unread_count: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    await React.act(async () => {
      root.render(
        React.createElement(
          AuthProvider,
          null,
          React.createElement(ComplianceAutomationPage, { onNavigate: () => {} })
        )
      );
      await new Promise((r) => setTimeout(r, 200));
    });

    const text = collectText(container);
    assert.ok(text.includes('Automated Compliance & DPDP Readiness'));
    assert.ok(text.includes('Notice & Policy Governance'));
    const buttonsText = findAll(container, (n) => n.tagName === 'BUTTON').map((b) => collectText(b));
    assert.equal(buttonsText.some((t) => t.includes('Evaluate All Controls')), false);
    assert.equal(buttonsText.some((t) => t.includes('Initialize DPDP Controls')), false);
    assert.equal(buttonsText.some((t) => t.includes('Export CSV Report')), true);
  });
});
