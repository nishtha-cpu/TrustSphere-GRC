import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { installMinimalDom } from './helpers/domShim.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');

describe('Multi-Tenant Form Defaults & Tenant User Fetching (BUG-008)', () => {
  let viteServer;
  let React;
  let createRoot;
  let AuthProvider;
  let RiskForm;
  let getUsers;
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
    ({ default: RiskForm } = await viteServer.ssrLoadModule('/src/components/RiskForm.jsx'));
    ({ getUsers } = await viteServer.ssrLoadModule('/src/services/auditService.js'));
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
  }

  it('fetches real tenant users from /api/users and falls back to session user on 403', async () => {
    globalThis.sessionStorage.setItem('trustsphere_token', 'jwt-tenant-42');
    globalThis.sessionStorage.setItem(
      'trustsphere_user',
      JSON.stringify({ id: 420, tenant_id: 42, email: 'mgr@t42.invalid', first_name: 'Tenant42', last_name: 'Mgr' })
    );

    globalThis.fetch = async (url) => {
      assert.equal(url, '/api/users');
      return new Response(
        JSON.stringify({
          data: [{ id: 421, email: 'admin@t42.invalid', first_name: 'Tenant42', last_name: 'Admin' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };
    const users = await getUsers();
    assert.equal(users.length, 1);
    assert.equal(users[0].id, 421);
    assert.equal(users[0].name, 'Tenant42 Admin');

    // Non-admin 403 fallback uses authenticated user, never hardcoded John Doe
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    const fallbackUsers = await getUsers();
    assert.equal(fallbackUsers.length, 1);
    assert.equal(fallbackUsers[0].id, 420);
    assert.equal(fallbackUsers[0].email, 'mgr@t42.invalid');
  });

  it('RiskForm omits hardcoded tenant_id: 1 and defaults owner_id from authenticated user', async () => {
    globalThis.sessionStorage.setItem('trustsphere_token', 'jwt-tenant-42');
    globalThis.fetch = async (url) => {
      if (url === '/api/auth/me') {
        return new Response(
          JSON.stringify({
            data: { user: { userId: 420, tenantId: 42, email: 'mgr@t42.invalid', roles: [{ code: 'RISK_MANAGER' }] } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    };

    const submittedPayloads = [];
    await React.act(async () => {
      root.render(
        React.createElement(
          AuthProvider,
          null,
          React.createElement(RiskForm, {
            onClose: () => {},
            onSuccess: () => {},
            onSubmitForm: async (payload) => {
              submittedPayloads.push(payload);
            },
          })
        )
      );
    });
    await React.act(async () => {});

    await React.act(async () => {
      setInputValue(doc.getElementById('risk_code'), 'RSK-T42-01');
      setInputValue(doc.getElementById('title'), 'Tenant 42 Risk');
      setInputValue(doc.getElementById('description'), 'No tenant_id hardcode');
      setInputValue(doc.getElementById('category_id'), '77');
    });

    await React.act(async () => {
      doc.querySelector('form').dispatchEvent(new EventObj('submit', { bubbles: true, cancelable: true }));
    });

    assert.equal(submittedPayloads.length, 1);
    assert.equal(submittedPayloads[0].tenant_id, undefined, 'RiskForm must not send hardcoded tenant_id: 1');
    assert.equal(submittedPayloads[0].owner_id, 420);
    assert.equal(submittedPayloads[0].category_id, 77);

    await React.act(async () => {
      root.unmount();
    });
  });
});
