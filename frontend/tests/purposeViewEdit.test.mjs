import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { installMinimalDom } from './helpers/domShim.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');

const SAMPLE_PURPOSE = {
  id: 7,
  purpose_code: 'PURP-MARKETING',
  name: 'Email Marketing Communications',
  legal_basis: 'CONSENT',
  version: '2.1',
  status: 'ACTIVE',
  description: 'Contact emails and preference flags used for product newsletters.',
};

describe('Consent Management -> Processing Purposes View vs Edit Actions (BUG-002)', () => {
  let viteServer;
  let React;
  let createRoot;
  let AuthProvider;
  let ConsentManagementPage;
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
  });

  after(async () => {
    if (viteServer) await viteServer.close();
  });

  beforeEach(() => {
    globalThis.sessionStorage.clear();
    globalThis.sessionStorage.setItem('trustsphere_token', 'test-jwt-token');
    doc.body.childNodes = [];
    container = doc.createElement('div');
    doc.body.appendChild(container);
    root = createRoot(container);
  });

  function setInputValue(el, value) {
    const protoSetter = Object.getOwnPropertyDescriptor(globalThis.HTMLElement.prototype, 'value')?.set;
    if (protoSetter) {
      protoSetter.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new EventObj('input', { bubbles: true }));
  }

  async function renderConsentPage() {
    await React.act(async () => {
      root.render(
        React.createElement(
          AuthProvider,
          null,
          React.createElement(ConsentManagementPage, { onNavigate: () => {} })
        )
      );
    });
    // Wait past the 300ms debounced purpose fetch in ConsentManagementPage
    await React.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350));
    });
  }

  async function unmountPage() {
    await React.act(async () => {
      root.unmount();
    });
  }

  it('opens a read-only Purpose Details modal on View (eye icon) with all fields and no editable inputs or Save Changes', async () => {
    const updateCalls = [];
    globalThis.fetch = async (url, options = {}) => {
      if (url === '/api/auth/me') {
        return new Response(
          JSON.stringify({
            data: { user: { id: 1, email: 'admin@trustsphere.test', roles: ['TENANT_ADMIN'] } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.startsWith('/api/consent-purposes') && (!options.method || options.method === 'GET')) {
        return new Response(JSON.stringify({ data: [SAMPLE_PURPOSE] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (options.method === 'PUT') {
        updateCalls.push(url);
      }
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    await renderConsentPage();

    const viewBtn = doc.querySelector('[title="View Purpose Details"]');
    assert.ok(viewBtn, 'Eye icon View Purpose Details button should be rendered');

    await React.act(async () => {
      viewBtn.dispatchEvent(new EventObj('click', { bubbles: true }));
    });

    const modal = doc.querySelector('[role="dialog"]');
    assert.ok(modal, 'Read-only Purpose Details modal should open');
    const modalText = modal.textContent;

    assert.ok(modalText.includes('Purpose Details'), 'Modal title should be Purpose Details');
    assert.ok(!modalText.includes('Edit Consent Purpose'), 'Must not open Edit Consent Purpose modal');
    assert.ok(!modalText.includes('Save Changes'), 'Must not render Save Changes button');
    assert.equal(
      modal.querySelectorAll('input, select, textarea, form').length,
      0,
      'Read-only details modal must not contain editable inputs or a form'
    );

    // Verify all required purpose details are displayed
    assert.ok(modalText.includes(SAMPLE_PURPOSE.purpose_code), 'Displays purpose code');
    assert.ok(modalText.includes(SAMPLE_PURPOSE.name), 'Displays purpose name');
    assert.ok(modalText.includes('Consent (Art. 6(1)(a))'), 'Displays legal basis');
    assert.ok(modalText.includes(`v${SAMPLE_PURPOSE.version}`), 'Displays version');
    assert.ok(modalText.includes('Active'), 'Displays status');
    assert.ok(modalText.includes(SAMPLE_PURPOSE.description), 'Displays description/data types');

    // Close modal
    const closeBtn = modal.querySelector('.btn-secondary');
    assert.equal(closeBtn?.textContent, 'Close');
    await React.act(async () => {
      closeBtn.dispatchEvent(new EventObj('click', { bubbles: true }));
    });
    assert.equal(doc.querySelector('[role="dialog"]'), null, 'Modal should close when clicking Close');
    assert.equal(updateCalls.length, 0, 'Viewing purpose must not trigger any update calls');

    await unmountPage();
  });

  it('preserves editing functionality via the explicit Edit button without breaking View', async () => {
    const putPayloads = [];
    globalThis.fetch = async (url, options = {}) => {
      if (url === '/api/auth/me') {
        return new Response(
          JSON.stringify({
            data: { user: { id: 1, email: 'admin@trustsphere.test', roles: ['TENANT_ADMIN'] } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.startsWith('/api/consent-purposes') && (!options.method || options.method === 'GET')) {
        return new Response(JSON.stringify({ data: [SAMPLE_PURPOSE] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === `/api/consent-purposes/${SAMPLE_PURPOSE.id}` && options.method === 'PUT') {
        putPayloads.push(JSON.parse(options.body));
        return new Response(
          JSON.stringify({ data: { ...SAMPLE_PURPOSE, ...JSON.parse(options.body) } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    await renderConsentPage();

    const editBtn = doc.querySelector('[title="Edit Purpose"]');
    assert.ok(editBtn, 'Explicit Edit Purpose button should be rendered for authorized role');

    await React.act(async () => {
      editBtn.dispatchEvent(new EventObj('click', { bubbles: true }));
    });

    const editModal = doc.querySelector('.modal-backdrop');
    assert.ok(editModal, 'Edit Consent Purpose modal should open');
    assert.ok(editModal.textContent.includes('Edit Consent Purpose'));
    assert.ok(editModal.textContent.includes('Save Changes'));

    const inputs = editModal.querySelectorAll('input');
    const nameInput = inputs[1];
    assert.equal(nameInput.value, SAMPLE_PURPOSE.name);

    await React.act(async () => {
      setInputValue(nameInput, 'Updated Marketing Communications');
    });

    const form = editModal.querySelector('form');
    await React.act(async () => {
      form.dispatchEvent(new EventObj('submit', { bubbles: true, cancelable: true }));
    });

    assert.equal(putPayloads.length, 1);
    assert.equal(putPayloads[0].name, 'Updated Marketing Communications');

    await unmountPage();
  });
});
