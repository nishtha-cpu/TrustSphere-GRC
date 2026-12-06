import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { installMinimalDom } from './helpers/domShim.mjs';
import { extractRoleCodes, hasAnyRole } from '../src/utils/roleUtils.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');

const ACTIVE_PURPOSE = {
  id: 11,
  purpose_code: 'PURP-ACTIVE',
  name: 'Active Marketing Consent',
  legal_basis: 'CONSENT',
  version: '1.0',
  status: 'ACTIVE',
  description: 'Email communications.',
};

const ARCHIVED_PURPOSE = {
  id: 12,
  purpose_code: 'PURP-ARCHIVED',
  name: 'Legacy Analytics Consent',
  legal_basis: 'LEGITIMATE_INTERESTS',
  version: '3.0',
  status: 'ARCHIVED',
  description: 'Deprecated analytics.',
};

const SAMPLE_CONSENT = {
  id: 21,
  purpose_id: 11,
  purpose_code: 'PURP-ACTIVE',
  purpose_name: 'Active Marketing Consent',
  data_subject_identifier: 'subject@trustsphere.test',
  status: 'GRANTED',
  consent_version: '1.0',
  source: 'WEB_PORTAL',
  collected_at: '2026-10-01T10:00:00.000Z',
};

const SAMPLE_DSR = {
  id: 31,
  request_code: 'DSR-031',
  request_type: 'ACCESS',
  data_subject_name: 'Alice Example',
  data_subject_identifier: 'alice@trustsphere.test',
  status: 'SUBMITTED',
  verification_status: 'PENDING',
  due_date: '2026-12-31T00:00:00.000Z',
};

describe('roleUtils normalization helper', () => {
  it('extracts role codes from backend role objects [{ id, code, name }] and string roles', () => {
    assert.deepEqual(
      extractRoleCodes({ roles: [{ id: 1, code: 'SYSTEM_ADMIN', name: 'System Administrator' }] }),
      ['SYSTEM_ADMIN']
    );
    assert.deepEqual(extractRoleCodes({ roles: ['POLICY_MGR', 'AUDITOR'] }), [
      'POLICY_MGR',
      'AUDITOR',
    ]);
    assert.deepEqual(
      extractRoleCodes({ roles: [{ id: 2, code: 'TENANT_ADMIN' }, 'POLICY_MGR'] }),
      ['TENANT_ADMIN', 'POLICY_MGR']
    );
    assert.deepEqual(extractRoleCodes({ role: { id: 3, code: 'AUDITOR' } }), ['AUDITOR']);
    assert.deepEqual(extractRoleCodes({ role: 'RISK_MANAGER' }), ['RISK_MANAGER']);
    assert.deepEqual(extractRoleCodes(null), []);

    assert.equal(
      hasAnyRole(
        { roles: [{ id: 1, code: 'SYSTEM_ADMIN', name: 'System Administrator' }] },
        ['POLICY_MGR', 'TENANT_ADMIN', 'SYSTEM_ADMIN']
      ),
      true
    );
    assert.equal(
      hasAnyRole(
        { roles: [{ id: 4, code: 'AUDITOR', name: 'Auditor' }] },
        ['POLICY_MGR', 'TENANT_ADMIN', 'SYSTEM_ADMIN']
      ),
      false
    );
    assert.equal(
      hasAnyRole(
        { roles: [{ id: 5, code: 'RISK_MGR', name: 'Risk Manager' }] },
        ['RISK_MANAGER']
      ),
      true
    );
  });
});

describe('RBAC Role Detection Across Consent & DSR Pages (BUG-003)', () => {
  let viteServer;
  let React;
  let createRoot;
  let AuthProvider;
  let ConsentManagementPage;
  let ConsentDetailsPage;
  let DSRManagementPage;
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
    ({ default: ConsentManagementPage } = await viteServer.ssrLoadModule(
      '/src/pages/ConsentManagementPage.jsx'
    ));
    ({ default: ConsentDetailsPage } = await viteServer.ssrLoadModule(
      '/src/pages/ConsentDetailsPage.jsx'
    ));
    ({ default: DSRManagementPage } = await viteServer.ssrLoadModule(
      '/src/pages/DSRManagementPage.jsx'
    ));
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

  function installAuthAndDataMock(userFromMe, loginPayloadUser = null) {
    globalThis.sessionStorage.setItem('trustsphere_token', 'jwt-token-test');
    globalThis.fetch = async (url, options = {}) => {
      if (url === '/api/auth/login') {
        return new Response(
          JSON.stringify({
            message: 'Login successful',
            data: { token: 'jwt-token-login', user: loginPayloadUser || userFromMe },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ data: { user: userFromMe } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('/api/consent-purposes') && (!options.method || options.method === 'GET')) {
        return new Response(JSON.stringify({ data: [ACTIVE_PURPOSE, ARCHIVED_PURPOSE] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === `/api/consents/${SAMPLE_CONSENT.id}`) {
        return new Response(JSON.stringify({ data: SAMPLE_CONSENT }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === `/api/consents/${SAMPLE_CONSENT.id}/history`) {
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('/api/dsr')) {
        return new Response(JSON.stringify({ data: [SAMPLE_DSR] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/privacy/stats') {
        return new Response(JSON.stringify({ data: { total: 1, open: 1 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
  }

  async function mountWithAuth(Component, props = {}, waitMs = 350) {
    await React.act(async () => {
      root.render(
        React.createElement(AuthProvider, null, React.createElement(Component, props))
      );
    });
    if (waitMs > 0) {
      await React.act(async () => {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      });
    }
  }

  async function unmount() {
    await React.act(async () => {
      root.unmount();
    });
  }

  it('shows Create, Edit, and Archive for SYSTEM_ADMIN role object on active purposes, while hiding Edit/Archive on archived purposes', async () => {
    installAuthAndDataMock({
      userId: 1,
      tenantId: 1,
      email: 'sysadmin@trustsphere.test',
      roles: [{ id: 1, code: 'SYSTEM_ADMIN', name: 'System Administrator' }],
    });

    await mountWithAuth(ConsentManagementPage, { onNavigate: () => {} });

    const createBtn = doc
      .querySelectorAll('button')
      .find((b) => b.textContent.includes('Create Purpose'));
    assert.ok(createBtn, 'SYSTEM_ADMIN must see + Create Purpose button');

    const rows = doc.querySelectorAll('tbody tr');
    assert.equal(rows.length, 2, 'Should render active and archived purpose rows');

    const activeRow = rows[0];
    assert.ok(activeRow.querySelector('[title="View Purpose Details"]'));
    assert.ok(activeRow.querySelector('[title="Edit Purpose"]'), 'SYSTEM_ADMIN must see Edit on ACTIVE purpose');
    assert.ok(activeRow.querySelector('[title="Archive Purpose"]'), 'SYSTEM_ADMIN must see Archive on ACTIVE purpose');

    const archivedRow = rows[1];
    assert.ok(archivedRow.querySelector('[title="View Purpose Details"]'));
    assert.equal(archivedRow.querySelector('[title="Edit Purpose"]'), null, 'Archived purpose must hide Edit');
    assert.equal(archivedRow.querySelector('[title="Archive Purpose"]'), null, 'Archived purpose must hide Archive');

    await unmount();
  });

  it('grants TENANT_ADMIN and POLICY_MGR only their authorized purpose actions using role objects', async () => {
    // TENANT_ADMIN: Create + Edit + Archive
    installAuthAndDataMock({
      userId: 2,
      tenantId: 1,
      email: 'tenant.admin@trustsphere.test',
      roles: [{ id: 2, code: 'TENANT_ADMIN', name: 'Tenant Administrator' }],
    });
    await mountWithAuth(ConsentManagementPage, { onNavigate: () => {} });
    let activeRow = doc.querySelectorAll('tbody tr')[0];
    assert.ok(activeRow.querySelector('[title="Edit Purpose"]'), 'TENANT_ADMIN sees Edit');
    assert.ok(activeRow.querySelector('[title="Archive Purpose"]'), 'TENANT_ADMIN sees Archive');
    await unmount();

    // POLICY_MGR: Create + Edit, NO Archive
    doc.body.childNodes = [];
    container = doc.createElement('div');
    doc.body.appendChild(container);
    root = createRoot(container);

    installAuthAndDataMock({
      userId: 3,
      tenantId: 1,
      email: 'policy.mgr@trustsphere.test',
      roles: [{ id: 3, code: 'POLICY_MGR', name: 'Policy Manager' }],
    });
    await mountWithAuth(ConsentManagementPage, { onNavigate: () => {} });
    const createBtn = doc
      .querySelectorAll('button')
      .find((b) => b.textContent.includes('Create Purpose'));
    assert.ok(createBtn, 'POLICY_MGR sees Create Purpose');
    activeRow = doc.querySelectorAll('tbody tr')[0];
    assert.ok(activeRow.querySelector('[title="Edit Purpose"]'), 'POLICY_MGR sees Edit');
    assert.equal(activeRow.querySelector('[title="Archive Purpose"]'), null, 'POLICY_MGR must NOT see Archive');
    await unmount();
  });

  it('hides Create, Edit, and Archive actions for read-only AUDITOR role object on Processing Purposes', async () => {
    installAuthAndDataMock({
      userId: 4,
      tenantId: 1,
      email: 'auditor@trustsphere.test',
      roles: [{ id: 4, code: 'AUDITOR', name: 'Auditor' }],
    });

    await mountWithAuth(ConsentManagementPage, { onNavigate: () => {} });

    const createBtn = doc
      .querySelectorAll('button')
      .find((b) => b.textContent.includes('Create Purpose'));
    assert.equal(createBtn, undefined, 'AUDITOR must NOT see + Create Purpose button');

    const activeRow = doc.querySelectorAll('tbody tr')[0];
    assert.ok(activeRow.querySelector('[title="View Purpose Details"]'), 'AUDITOR sees View');
    assert.equal(activeRow.querySelector('[title="Edit Purpose"]'), null, 'AUDITOR must NOT see Edit');
    assert.equal(activeRow.querySelector('[title="Archive Purpose"]'), null, 'AUDITOR must NOT see Archive');

    await unmount();
  });

  it('continues supporting string role arrays alongside role objects', async () => {
    installAuthAndDataMock({
      userId: 5,
      tenantId: 1,
      email: 'string.role@trustsphere.test',
      roles: ['SYSTEM_ADMIN'],
    });

    await mountWithAuth(ConsentManagementPage, { onNavigate: () => {} });
    const activeRow = doc.querySelectorAll('tbody tr')[0];
    assert.ok(activeRow.querySelector('[title="Edit Purpose"]'));
    assert.ok(activeRow.querySelector('[title="Archive Purpose"]'));
    await unmount();
  });

  it('evaluates ConsentDetailsPage permissions accurately for role objects vs unauthorized roles', async () => {
    installAuthAndDataMock({
      userId: 1,
      tenantId: 1,
      email: 'sysadmin@trustsphere.test',
      roles: [{ id: 1, code: 'SYSTEM_ADMIN', name: 'System Administrator' }],
    });

    await mountWithAuth(
      ConsentDetailsPage,
      { consentId: SAMPLE_CONSENT.id, onNavigate: () => {}, onBack: () => {} },
      50
    );
    const withdrawBtn = doc
      .querySelectorAll('button')
      .find((b) => b.textContent.includes('Withdraw Consent'));
    assert.ok(withdrawBtn, 'SYSTEM_ADMIN role object must see Withdraw Consent on GRANTED record');
    await unmount();

    // Non-privacy user role must NOT see Withdraw Consent
    doc.body.childNodes = [];
    container = doc.createElement('div');
    doc.body.appendChild(container);
    root = createRoot(container);

    installAuthAndDataMock({
      userId: 9,
      tenantId: 1,
      email: 'enduser@trustsphere.test',
      roles: [{ id: 9, code: 'USER', name: 'Standard User' }],
    });

    await mountWithAuth(
      ConsentDetailsPage,
      { consentId: SAMPLE_CONSENT.id, onNavigate: () => {}, onBack: () => {} },
      50
    );
    const hiddenWithdrawBtn = doc
      .querySelectorAll('button')
      .find((b) => b.textContent.includes('Withdraw Consent'));
    assert.equal(hiddenWithdrawBtn, undefined, 'Non-privacy role must NOT see Withdraw Consent');
    await unmount();
  });

  it('evaluates DSRManagementPage permissions accurately for SYSTEM_ADMIN vs AUDITOR vs USER role objects', async () => {
    // SYSTEM_ADMIN: canManageDSR = true, canDeleteDSR = true
    installAuthAndDataMock({
      userId: 1,
      tenantId: 1,
      email: 'sysadmin@trustsphere.test',
      roles: [{ id: 1, code: 'SYSTEM_ADMIN', name: 'System Administrator' }],
    });
    await mountWithAuth(DSRManagementPage, { onNavigate: () => {} });
    assert.ok(
      doc.querySelectorAll('button').find((b) => b.textContent.includes('Log DPRM Request')),
      'SYSTEM_ADMIN sees Log DPRM Request'
    );
    assert.ok(doc.querySelector('[title="Delete Request"]'), 'SYSTEM_ADMIN sees Delete Request');
    await unmount();

    // AUDITOR: canManageDSR = true, canDeleteDSR = false
    doc.body.childNodes = [];
    container = doc.createElement('div');
    doc.body.appendChild(container);
    root = createRoot(container);

    installAuthAndDataMock({
      userId: 4,
      tenantId: 1,
      email: 'auditor@trustsphere.test',
      roles: [{ id: 4, code: 'AUDITOR', name: 'Auditor' }],
    });
    await mountWithAuth(DSRManagementPage, { onNavigate: () => {} });
    assert.ok(
      doc.querySelectorAll('button').find((b) => b.textContent.includes('Log DPRM Request')),
      'AUDITOR sees Log DPRM Request per existing matrix'
    );
    assert.equal(doc.querySelector('[title="Delete Request"]'), null, 'AUDITOR must NOT see Delete Request');
    await unmount();

    // Standard USER: neither manage nor delete
    doc.body.childNodes = [];
    container = doc.createElement('div');
    doc.body.appendChild(container);
    root = createRoot(container);

    installAuthAndDataMock({
      userId: 9,
      tenantId: 1,
      email: 'enduser@trustsphere.test',
      roles: [{ id: 9, code: 'USER', name: 'Standard User' }],
    });
    await mountWithAuth(DSRManagementPage, { onNavigate: () => {} });
    assert.equal(
      doc.querySelectorAll('button').find((b) => b.textContent.includes('Log DPRM Request')),
      undefined,
      'Standard USER must NOT see Log DPRM Request'
    );
    assert.equal(doc.querySelector('[title="Delete Request"]'), null, 'Standard USER must NOT see Delete Request');
    await unmount();
  });

  it('works end-to-end when LoginPage authenticates with backend role-object response shape', async () => {
    const { default: App } = await viteServer.ssrLoadModule('/src/App.jsx');
    globalThis.sessionStorage.clear();

    const sysAdminUser = {
      id: 1,
      tenant_id: 1,
      email: 'sysadmin@trustsphere.test',
      first_name: 'System',
      last_name: 'Admin',
      roles: [{ id: 1, code: 'SYSTEM_ADMIN', name: 'System Administrator' }],
    };

    installAuthAndDataMock(sysAdminUser, sysAdminUser);
    globalThis.sessionStorage.clear();
    await mountWithAuth(App, {}, 0);

    const emailInput = doc.getElementById('email');
    const passwordInput = doc.getElementById('password');
    const protoSetter = Object.getOwnPropertyDescriptor(globalThis.HTMLElement.prototype, 'value').set;
    await React.act(async () => {
      protoSetter.call(emailInput, 'sysadmin@trustsphere.test');
      emailInput.dispatchEvent(new EventObj('input', { bubbles: true }));
      protoSetter.call(passwordInput, 'ValidPass!2026');
      passwordInput.dispatchEvent(new EventObj('input', { bubbles: true }));
    });
    await React.act(async () => {
      doc.querySelector('form').dispatchEvent(new EventObj('submit', { bubbles: true, cancelable: true }));
    });

    // Navigate to ConsentManagementPage via Dashboard header nav button ("Consent")
    const consentNavBtn = doc
      .querySelectorAll('button')
      .find((b) => b.textContent.trim() === 'Consent');
    assert.ok(consentNavBtn, 'Authenticated dashboard header should render Consent navigation button');
    await React.act(async () => {
      consentNavBtn.dispatchEvent(new EventObj('click', { bubbles: true }));
    });
    await React.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350));
    });

    const activeRow = doc.querySelectorAll('tbody tr')[0];
    assert.ok(activeRow, 'ConsentManagementPage should render purposes after login');
    assert.ok(
      activeRow.querySelector('[title="Edit Purpose"]'),
      'Logged-in SYSTEM_ADMIN with role objects must see Edit Purpose action'
    );

    await unmount();
  });
});
