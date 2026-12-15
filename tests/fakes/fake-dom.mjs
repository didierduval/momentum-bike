// A small DOM for Node (4.6, the search's tests): elements, text, classes, data-…, events that bubble, the focus, and the
// selectors the app's views ask for (.class, tag, [attr], [attr="value"], :scope > x, lists and descendants). Layout, styles
// and the parsing of HTML are not there: an svg drawn from a template is one empty <svg>.

const camel = (name) => name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

class FakeText {
  constructor(data) {
    this.nodeType = 3;
    this.data = String(data);
    this.parentNode = null;
  }

  get textContent() { return this.data; }

  set textContent(v) { this.data = String(v); }

  remove() { this.parentNode?._drop(this); }
}

export class FakeEl {
  constructor(tag, doc) {
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    this.ownerDocument = doc;
    this.childNodes = [];
    this.parentNode = null;
    this.attrs = new Map();
    this.dataset = {};
    this.listeners = new Map();
    this.root = false;
    this.value = '';
    this.style = { setProperty() {}, removeProperty() {} };
    const cls = new Set();
    this.cls = cls;
    this.classList = {
      add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)),
      contains: (c) => cls.has(c), toggle: (c, on = !cls.has(c)) => { if (on) cls.add(c); else cls.delete(c); return on; },
    };
  }

  setAttribute(k, v) {
    this.attrs.set(k, String(v));
    if (k === 'class') {
      this.cls.clear();
      for (const c of String(v).split(/\s+/).filter(Boolean)) this.cls.add(c);
    }
    if (k === 'value') this.value = String(v);
  }

  getAttribute(k) { return k.startsWith('data-') ? this.dataset[camel(k.slice(5))] ?? null : this.attrs.get(k) ?? null; }

  hasAttribute(k) { return this.getAttribute(k) !== null; }

  removeAttribute(k) { this.attrs.delete(k); }

  toggleAttribute(k, on = !this.attrs.has(k)) { if (on) this.attrs.set(k, ''); else this.attrs.delete(k); return on; }

  get id() { return this.getAttribute('id') ?? ''; }

  get className() { return [...this.cls].join(' '); }

  set className(v) { this.setAttribute('class', v); }

  get hidden() { return this.attrs.has('hidden'); }

  set hidden(v) { this.toggleAttribute('hidden', !!v); }

  get disabled() { return this.attrs.has('disabled'); }

  set disabled(v) { this.toggleAttribute('disabled', !!v); }

  set tabIndex(v) { this.attrs.set('tabindex', String(v)); }

  get parentElement() { return this.parentNode; }

  get isConnected() {
    for (let n = this; n; n = n.parentNode) if (n.root) return true;
    return false;
  }

  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }

  get childElementCount() { return this.children.length; }

  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }

  set textContent(v) { this.replaceChildren(...(v === '' ? [] : [new FakeText(v)])); }

  set innerHTML(v) { this.replaceChildren(...(/<svg/.test(v) ? [new FakeEl('svg', this.ownerDocument)] : [])); }

  /** A template's own. */
  get content() { return this; }

  get firstElementChild() { return this.children[0] ?? null; }

  get lastElementChild() { return this.children.at(-1) ?? null; }

  get firstChild() { return this.childNodes[0] ?? null; }

  get lastChild() { return this.childNodes.at(-1) ?? null; }

  _drop(n) {
    const i = this.childNodes.indexOf(n);
    if (i >= 0) this.childNodes.splice(i, 1);
    n.parentNode = null;
  }

  _insert(i, nodes) {
    const list = nodes.map((n) => (typeof n === 'string' ? new FakeText(n) : n));
    for (const n of list) n.parentNode?._drop(n);
    this.childNodes.splice(i, 0, ...list);
    for (const n of list) n.parentNode = this;
  }

  appendChild(n) { this._insert(this.childNodes.length, [n]); return n; }

  append(...nodes) { this._insert(this.childNodes.length, nodes); }

  prepend(...nodes) { this._insert(0, nodes); }

  before(...nodes) { this.parentNode._insert(this.parentNode.childNodes.indexOf(this), nodes); }

  after(...nodes) { this.parentNode._insert(this.parentNode.childNodes.indexOf(this) + 1, nodes); }

  replaceWith(...nodes) {
    const p = this.parentNode;
    const i = p.childNodes.indexOf(this);
    p._drop(this);
    p._insert(i, nodes);
  }

  replaceChildren(...nodes) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    this._insert(0, nodes);
  }

  remove() { this.parentNode?._drop(this); }

  contains(n) {
    for (let x = n; x; x = x.parentNode) if (x === this) return true;
    return false;
  }

  /** One simple selector: tag, .class, [attr], [attr="v"], joined. */
  _one(sel) {
    const parts = sel.match(/^[a-z][\w-]*|\.[\w-]+|\[[^\]]+\]/gi);
    if (!parts || parts.join('') !== sel) throw new Error(`fake-dom: unknown selector ${sel}`);
    return parts.every((p) => {
      if (p.startsWith('.')) return this.cls.has(p.slice(1));
      if (!p.startsWith('[')) return this.tagName === p.toUpperCase();
      const [, k, v] = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(p);
      return v === undefined ? this.hasAttribute(k) : this.getAttribute(k) === v;
    });
  }

  matches(list) {
    return list.split(',').some((sel) => {
      const steps = sel.trim().split(/\s+/);
      if (!this._one(steps.pop())) return false;
      let at = this.parentNode;
      while (steps.length) {
        while (at && !at._one(steps.at(-1))) at = at.parentNode;
        if (!at) return false;
        steps.pop();
        at = at.parentNode;
      }
      return true;
    });
  }

  querySelectorAll(sel) {
    const scoped = /^:scope > (.+)$/.exec(sel);
    if (scoped) return this.children.filter((c) => c.matches(scoped[1]));
    return this.children.flatMap((c) => [...(c.matches(sel) ? [c] : []), ...c.querySelectorAll(sel)]);
  }

  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }

  closest(sel) {
    for (let n = this; n; n = n.parentNode) if (n.matches(sel)) return n;
    return null;
  }

  addEventListener(type, fn) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }

  removeEventListener(type, fn) { this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn)); }

  /** An event that bubbles. @returns {object} the event */
  fire(type, props = {}) {
    let stopped = false;
    const ev = { type, target: this, isPrimary: true, defaultPrevented: false, ...props,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() { stopped = true; } };
    for (let n = this; n && !stopped; n = n.parentNode) {
      ev.currentTarget = n;
      for (const fn of n.listeners.get(type) ?? []) fn(ev);
    }
    return ev;
  }

  click() { if (!this.disabled) this.fire('click'); }

  focus() { this.ownerDocument.activeElement = this; }

  blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body; }

  select() {}

  scrollTo() {}

  scrollIntoView() { this.ownerDocument.scrolledTo = this; }

  getBoundingClientRect() { return { top: 0, left: 0, width: 0, height: 0, bottom: 0, right: 0 }; }
}

/** A document, not yet the global one. @returns {{ body: FakeEl, createElement: Function, activeElement: FakeEl }} */
export function fakeDocument() {
  const doc = {
    createElement: (tag) => new FakeEl(tag, doc),
    createElementNS: (ns, tag) => new FakeEl(tag, doc),
    createTextNode: (s) => new FakeText(s),
    createDocumentFragment: () => new FakeEl('fragment', doc),
    getElementById: (id) => doc.body.querySelector(`[id="${id}"]`),
    querySelector: (sel) => doc.body.querySelector(sel),
    querySelectorAll: (sel) => doc.body.querySelectorAll(sel),
    addEventListener() {}, removeEventListener() {},
    scrolledTo: null,
  };
  doc.body = new FakeEl('body', doc);
  doc.body.root = true;
  doc.documentElement = new FakeEl('html', doc);
  doc.activeElement = doc.body;
  return doc;
}

/** Type a text into a field, as a keyboard does. @param {FakeEl} input @param {string} text */
export function typeInto(input, text) {
  input.focus();
  input.value = text;
  input.fire('input');
}

/** A localStorage. @param {Record<string, string>} [start] */
export function fakeStorage(start = {}) {
  const map = new Map(Object.entries(start));
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { map.set(k, String(v)); }, removeItem: (k) => { map.delete(k); } };
}

/** An emitter as the app's. */
export function fakeEvents() {
  const map = new Map();
  return {
    on(type, fn) {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
      return () => map.get(type)?.delete(fn);
    },
    emit(type, payload) { for (const fn of [...(map.get(type) ?? [])]) fn(payload); },
  };
}

export const tick = (ms = 5) => new Promise((resolve) => { setTimeout(resolve, ms); });
