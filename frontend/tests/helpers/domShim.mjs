export function createStorageMock() {
  const store = new Map();
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, val) => store.set(String(key), String(val)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
  };
}

export function installMinimalDom() {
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

  function matchSingle(node, selector) {
    if (selector.startsWith('#')) return node.id === selector.slice(1);
    if (selector.startsWith('.')) {
      const cls = selector.slice(1);
      return node.className.split(/\s+/).includes(cls);
    }
    const attrMatch = selector.match(/^\[([a-zA-Z0-9_-]+)="([^"]*)"\]$/);
    if (attrMatch) {
      return node.getAttribute(attrMatch[1]) === attrMatch[2];
    }
    return node.tagName.toLowerCase() === selector.toLowerCase();
  }

  function matchesChain(node, parts) {
    if (!matchSingle(node, parts[parts.length - 1])) return false;
    if (parts.length === 1) return true;
    let partIdx = parts.length - 2;
    let cur = node.parentNode;
    while (cur && cur.nodeType === 1 && partIdx >= 0) {
      if (matchSingle(cur, parts[partIdx])) {
        partIdx--;
      }
      cur = cur.parentNode;
    }
    return partIdx < 0;
  }

  function tokenizeChain(rawSelector) {
    return rawSelector.match(/(?:\[[^\]]*\]|[^\s])+/g) || [];
  }

  function queryAllIn(root, selector) {
    const selectors = selector
      .split(',')
      .map((s) => tokenizeChain(s.trim()))
      .filter((parts) => parts.length > 0);
    const results = [];
    const visit = (node) => {
      if (node.nodeType === 1) {
        if (selectors.some((parts) => matchesChain(node, parts))) results.push(node);
      }
      for (const child of node.childNodes) visit(child);
    };
    visit(root);
    return results;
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
      this.name = '';
      this.id = '';
      this.className = '';
      this.htmlFor = '';
      this.title = '';
      this.autocomplete = '';
    }
    get value() {
      return this._value;
    }
    set value(v) {
      this._value = v === null || v === undefined ? '' : String(v);
    }
    get options() {
      return queryAllIn(this, 'option');
    }
    setAttribute(name, val) {
      const str = String(val);
      const lower = name.toLowerCase();
      this.attributes.set(lower, str);
      if (lower === 'id') this.id = str;
      if (lower === 'name') this.name = str;
      if (lower === 'class') this.className = str;
      if (lower === 'type') this.type = str;
      if (lower === 'value') this.value = str;
      if (lower === 'title') this.title = str;
      if (lower === 'autocomplete') this.autocomplete = str;
      if (lower === 'disabled') this.disabled = val !== false && val !== 'false';
      if (lower === 'for') this.htmlFor = str;
    }
    getAttribute(name) {
      const lower = name.toLowerCase();
      if (lower === 'id' && this.id) return this.id;
      if (lower === 'class' && this.className) return this.className;
      if (lower === 'title' && this.title) return this.title;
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
    querySelectorAll(selector) {
      return queryAllIn(this, selector);
    }
    querySelector(selector) {
      return queryAllIn(this, selector)[0] || null;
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
      return queryAllIn(this.documentElement, selector);
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    getElementById(id) {
      return this.querySelector(`#${id}`);
    }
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
    HTMLTextAreaElement: ElementNode,
    HTMLSelectElement: ElementNode,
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
