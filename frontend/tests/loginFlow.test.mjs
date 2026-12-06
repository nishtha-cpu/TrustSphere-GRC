import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');

function createStorageMock() {
  const store = new Map();
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, val) => store.set(String(key), String(val)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
  };
}

function installMinimalDom() {
  class EventObj {
    constructor(type, init = {}) {
      this.type = type;
      this.bubbles = Boolean(init.bubbles);
      this.cancelable = Boolean(init.cancelable);
      this.defaultPrevented = false;
      this.propagationStopped = false;
      this.immediatePropagationStopped = false;
      this.target = null;
      this.currentTarget = null;
    }
    preventDefault() {
      if (this.cancelable) this.defaultPrevented = true;
    }
    stopPropagation() {
      this.propagationStopped = true;
    }
    stopImmediatePropagation() {
      this.immediatePropagationStopped = true;
      this.propagationStopped = true;
    }
  }

  class NodeBase {
    constructor(nodeType, nodeName) {
      this.nodeType = nodeType;
      this.nodeName = nodeName;
      this.childNodes = [];
      this.parentNode = null;
      this.ownerDocument = null;
      this._listeners = new Map();
    }
    get firstChild() {
      return this.childNodes[0] || null;
    }
    get lastChild() {
      return this.childNodes[this.childNodes.length - 1] || null;
    }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentNode.childNodes.length
        ? this.parentNode.childNodes[idx + 1]
        : null;
    }
    get previousSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx > 0 ? this.parentNode.childNodes[idx - 1] : null;
    }
    appendChild(child) {
      return this.insertBefore(child, null);
    }
    insertBefore(child, refNode) {
      if (child.nodeType === 11) {
        const children = [...child.childNodes];
        for (const c of children) this.insertBefore(c, refNode);
        return child;
      }
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      child.ownerDocument = this.ownerDocument;
      if (refNode) {
        const idx = this.childNodes.indexOf(refNode);
        if (idx >= 0) {
          this.childNodes.splice(idx, 0, child);
          return child;
        }
      }
      this.childNodes.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx >= 0) {
        this.childNodes.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    dispatchEvent(event) {
      if (!event.target) event.target = this;
      let cur = this;
      while (cur) {
        event.currentTarget = cur;
        const handlers = [...(cur._listeners.get(event.type) || [])];
        for (const fn of handlers) {
          fn.call(cur, event);
          if (event.immediatePropagationStopped) break;
        }
        if (event.propagationStopped || !event.bubbles) break;
        cur = cur.parentNode;
      }
      return !event.defaultPrevented;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
  }

  class TextNode extends NodeBase {
    constructor(text, doc) {
      super(3, '#text');
      this.nodeValue = String(text);
      this.data = this.nodeValue;
      this.ownerDocument = doc;
    }
    get textContent() {
      return this.nodeValue;
    }
    set textContent(v) {
      this.nodeValue = String(v);
      this.data = this.nodeValue;
    }
  }

  class CommentNode extends NodeBase {
    constructor(text, doc) {
      super(8, '#comment');
      this.nodeValue = String(text);
      this.data = this.nodeValue;
      this.ownerDocument = doc;
    }
  }

  class FragmentNode extends NodeBase {
    constructor(doc) {
      super(11, '#document-fragment');
      this.ownerDocument = doc;
    }
  }

  class ElementNode extends NodeBase {
    constructor(tagName, doc) {
      super(1, tagName.toUpperCase());
      this.tagName = tagName.toUpperCase();
      this.namespaceURI = 'http://www.w3.org/1999/xhtml';
      this.attributes = new Map();
      this.style = {};
      this.ownerDocument = doc;
      this._value = '';
      this.checked = false;
      this.disabled = false;
      this.required = false;
      this.type = '';
      this.id = '';
      this.className = '';
      this.htmlFor = '';
      this.autocomplete = '';
    }
    get value() {
      return this._value;
    }
    set value(v) {
      this._value = v === null || v === undefined ? '' : String(v);
    }
    setAttribute(name, val) {
      const str = String(val);
      const lower = name.toLowerCase();
      this.attributes.set(lower, str);
      if (lower === 'id') this.id = str;
      if (lower === 'class') this.className = str;
      if (lower === 'type') this.type = str;
      if (lower === 'value') this.value = str;
      if (lower === 'autocomplete') this.autocomplete = str;
      if (lower === 'disabled') this.disabled = val !== false && val !== 'false';
      if (lower === 'for') this.htmlFor = str;
    }
    getAttribute(name) {
      const lower = name.toLowerCase();
      if (lower === 'id' && this.id) return this.id;
      if (lower === 'class' && this.className) return this.className;
      if (lower === 'autocomplete' && this.autocomplete) return this.autocomplete;
      return this.attributes.has(lower) ? this.attributes.get(lower) : null;
    }
    removeAttribute(name) {
      const lower = name.toLowerCase();
      this.attributes.delete(lower);
      if (lower === 'disabled') this.disabled = false;
    }
    hasAttribute(name) {
      return this.attributes.has(name.toLowerCase());
    }
    focus() {
      if (this.ownerDocument) this.ownerDocument.activeElement = this;
    }
    get textContent() {
      return this.childNodes.map((c) => c.textContent || '').join('');
    }
    set textContent(v) {
      this.childNodes = [];
      if (v !== '' && v !== null && v !== undefined) {
        this.appendChild(new TextNode(v, this.ownerDocument));
      }
    }
  }

  class DocumentNode extends NodeBase {
    constructor() {
      super(9, '#document');
      this.ownerDocument = this;
      this.oninput = null;
      this.onchange = null;
      this.documentElement = new ElementNode('html', this);
      this.head = new ElementNode('head', this);
      this.body = new ElementNode('body', this);
      this.documentElement.appendChild(this.head);
      this.documentElement.appendChild(this.body);
      this.appendChild(this.documentElement);
      this.activeElement = this.body;
    }
    createElement(tag) {
      return new ElementNode(tag, this);
    }
    createElementNS(_ns, tag) {
      return new ElementNode(tag, this);
    }
    createTextNode(text) {
      return new TextNode(text, this);
    }
    createComment(text) {
      return new CommentNode(text, this);
    }
    createDocumentFragment() {
      return new FragmentNode(this);
    }
    querySelectorAll(selector) {
      const results = [];
      const visit = (node) => {
        if (node.nodeType === 1) {
          if (matchesSelector(node, selector)) results.push(node);
        }
        for (const child of node.childNodes) visit(child);
      };
      visit(this.documentElement);
      return results;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    getElementById(id) {
      return this.querySelector(`#${id}`);
    }
  }

  function matchesSelector(node, selector) {
    if (selector.startsWith('#')) return node.id === selector.slice(1);
    if (selector.startsWith('.')) {
      const cls = selector.slice(1);
      return node.className.split(/\s+/).includes(cls);
    }
    if (selector.startsWith('[role="') && selector.endsWith('"]')) {
      const role = selector.slice(7, -2);
      return node.getAttribute('role') === role;
    }
    return node.tagName.toLowerCase() === selector.toLowerCase();
  }

  class HTMLIFrameElement extends ElementNode {}

  const doc = new DocumentNode();
  const winListeners = new Map();
  const win = {
    document: doc,
    navigator: { userAgent: 'node-test' },
    location: { href: 'http://localhost/' },
    sessionStorage: createStorageMock(),
    HTMLElement: ElementNode,
    HTMLIFrameElement,
    HTMLInputElement: ElementNode,
    HTMLFormElement: ElementNode,
    HTMLButtonElement: ElementNode,
    Element: ElementNode,
    Node: NodeBase,
    Text: TextNode,
    Comment: CommentNode,
    Event: EventObj,
    CustomEvent: globalThis.CustomEvent,
    addEventListener: (type, fn) => {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent: (ev) => {
      for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
      return true;
    },
  };
  doc.defaultView = win;

  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.window = win;
  globalThis.document = doc;
  globalThis.sessionStorage = win.sessionStorage;
  globalThis.HTMLElement = ElementNode;
  globalThis.HTMLIFrameElement = HTMLIFrameElement;
  globalThis.Element = ElementNode;
  globalThis.Node = NodeBase;
  globalThis.Text = TextNode;
  globalThis.Comment = CommentNode;
  globalThis.Event = EventObj;
  Object.defineProperty(globalThis, 'navigator', {
    value: win.navigator,
    configurable: true,
  });

  return { doc, win, EventObj };
}

describe('Frontend Login Flow (App + AuthProvider + LoginPage)', () => {
  let viteServer;
  let React;
  let createRoot;
  let App;
  let AuthProvider;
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
    ({ default: App } = await viteServer.ssrLoadModule('/src/App.jsx'));
  });

  after(async () => {
    if (viteServer) await viteServer.close();
  });

  beforeEach(async () => {
    globalThis.sessionStorage.clear();
    doc.body.childNodes = [];
    container = doc.createElement('div');
    doc.body.appendChild(container);
    root = createRoot(container);
  });

  async function renderApp() {
    await React.act(async () => {
      root.render(React.createElement(AuthProvider, null, React.createElement(App)));
    });
  }

  async function unmountApp() {
    await React.act(async () => {
      root.unmount();
    });
  }

  function setInputValue(inputEl, value) {
    const protoSetter = Object.getOwnPropertyDescriptor(globalThis.HTMLElement.prototype, 'value')?.set;
    if (protoSetter) {
      protoSetter.call(inputEl, value);
    } else {
      inputEl.value = value;
    }
    inputEl.dispatchEvent(new EventObj('input', { bubbles: true }));
  }

  it('keeps LoginPage mounted and displays error on invalid password without creating session', async () => {
    globalThis.fetch = async (url) => {
      assert.equal(url, '/api/auth/login');
      return new Response(JSON.stringify({ error: 'Invalid email or password' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    await renderApp();

    const emailInput = doc.getElementById('email');
    const passwordInput = doc.getElementById('password');
    const form = doc.querySelector('form');

    assert.ok(emailInput, 'LoginPage should render email input');
    assert.equal(emailInput.getAttribute('autocomplete'), 'off');
    assert.equal(passwordInput.getAttribute('autocomplete'), 'new-password');

    await React.act(async () => {
      setInputValue(emailInput, 'qa.user@trustsphere.test');
      setInputValue(passwordInput, 'WrongPassword!');
    });

    await React.act(async () => {
      form.dispatchEvent(new EventObj('submit', { bubbles: true, cancelable: true }));
    });

    const alertEl = doc.querySelector('[role="alert"]');
    assert.ok(alertEl, 'Error alert should be rendered on LoginPage without reload');
    assert.equal(alertEl.textContent, 'Invalid email or password');

    assert.equal(doc.getElementById('email'), emailInput, 'LoginPage should stay mounted (same DOM node)');
    assert.equal(emailInput.value, 'qa.user@trustsphere.test');
    assert.equal(globalThis.sessionStorage.getItem('trustsphere_token'), null);
    assert.equal(globalThis.sessionStorage.getItem('trustsphere_user'), null);

    await unmountApp();
  });

  it('displays identical generic error on unknown email without revealing email existence', async () => {
    globalThis.fetch = async (url) => {
      assert.equal(url, '/api/auth/login');
      return new Response(JSON.stringify({ error: 'Invalid email or password' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    await renderApp();

    const emailInput = doc.getElementById('email');
    const passwordInput = doc.getElementById('password');
    const form = doc.querySelector('form');

    await React.act(async () => {
      setInputValue(emailInput, 'unknown@trustsphere.test');
      setInputValue(passwordInput, 'AnyPassword!123');
    });

    await React.act(async () => {
      form.dispatchEvent(new EventObj('submit', { bubbles: true, cancelable: true }));
    });

    const alertEl = doc.querySelector('[role="alert"]');
    assert.ok(alertEl, 'Error alert should be visible');
    assert.equal(alertEl.textContent, 'Invalid email or password');
    assert.equal(globalThis.sessionStorage.getItem('trustsphere_token'), null);

    await unmountApp();
  });

  it('prevents duplicate submissions while login request is in flight', async () => {
    let fetchCount = 0;
    let resolveFetch;
    globalThis.fetch = async () => {
      fetchCount++;
      return new Promise((resolve) => {
        resolveFetch = resolve;
      });
    };

    await renderApp();

    const emailInput = doc.getElementById('email');
    const passwordInput = doc.getElementById('password');
    const submitBtn = doc.querySelector('button');
    const form = doc.querySelector('form');

    await React.act(async () => {
      setInputValue(emailInput, 'qa.user@trustsphere.test');
      setInputValue(passwordInput, 'WrongPassword!');
    });

    await React.act(async () => {
      form.dispatchEvent(new EventObj('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new EventObj('submit', { bubbles: true, cancelable: true }));
    });

    assert.equal(fetchCount, 1, 'Only one /api/auth/login request should be sent while processing');
    assert.equal(submitBtn.disabled, true);

    await React.act(async () => {
      resolveFetch(
        new Response(JSON.stringify({ error: 'Invalid email or password' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      );
    });

    assert.equal(submitBtn.disabled, false);
    assert.equal(doc.querySelector('[role="alert"]')?.textContent, 'Invalid email or password');

    await unmountApp();
  });

  it('authenticates valid credentials, stores session, and transitions away from LoginPage', async () => {
    globalThis.fetch = async (url) => {
      if (url === '/api/auth/login') {
        return new Response(
          JSON.stringify({
            message: 'Login successful',
            data: {
              token: 'jwt-valid-token-123',
              user: {
                id: 42,
                tenant_id: 1,
                email: 'qa.user@trustsphere.test',
                first_name: 'QA',
                last_name: 'User',
                roles: [{ id: 1, code: 'ADMIN', name: 'Administrator' }],
              },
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

    await renderApp();

    await React.act(async () => {
      setInputValue(doc.getElementById('email'), 'qa.user@trustsphere.test');
      setInputValue(doc.getElementById('password'), 'CorrectPass!2026');
    });

    await React.act(async () => {
      doc.querySelector('form').dispatchEvent(new EventObj('submit', { bubbles: true, cancelable: true }));
    });

    assert.equal(globalThis.sessionStorage.getItem('trustsphere_token'), 'jwt-valid-token-123');
    assert.ok(globalThis.sessionStorage.getItem('trustsphere_user')?.includes('qa.user@trustsphere.test'));
    assert.equal(doc.getElementById('email'), null, 'App should leave LoginPage after successful login');

    await unmountApp();
  });
});
