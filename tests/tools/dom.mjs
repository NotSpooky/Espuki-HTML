// A small copy of the parts of the DOM that `client.js` uses, for tests without a browser. It follows the rules of a
// browser for moves of nodes, for the way of an event and for fields: what a person types changes the `value` of a field
// and not its attribute. It reads HTML as the library writes it, and only a real browser shows what happens with other HTML.

import assert from 'node:assert/strict';

const HTML = 'http://www.w3.org/1999/xhtml';
const NAMESPACES = { svg: 'http://www.w3.org/2000/svg', math: 'http://www.w3.org/1998/Math/MathML' };
const WITHOUT_END = new Set(['area', 'br', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const SIGNS = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"' };
const read = (text) => text.replace(/&\w+;/g, (sign) => SIGNS[sign]);
const written = (text) => text.replace(/[&<>"]/g, (letter) => Object.keys(SIGNS).find((sign) => SIGNS[sign] === letter));

function setAttributes(node, attributes) {
  for (const [, name, value] of attributes.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) node.setAttribute(name, read(value ?? ''));
}

// Puts what some HTML describes in a node.
function parse(html, root) {
  let parent = root;
  for (const [, end, tag, attributes, text] of html.matchAll(/<!doctype[^>]*>|<\/([\w-]+)>|<([\w-]+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*>|([^<]+)/gi)) {
    if (end) {
      assert.equal(parent.localName, end);
      parent = parent.parentNode;
    } else if (tag) {
      const node = new Element(tag, NAMESPACES[tag] ?? (parent.localName === 'foreignObject' ? HTML : parent.namespaceURI));
      setAttributes(node, attributes);
      parent.insertBefore(node, null);
      if (!WITHOUT_END.has(tag)) parent = node;
    } else if (text) {
      // A browser leaves out the first line break after these starts.
      const isFirst = ['pre', 'textarea'].includes(parent.localName) && parent.childNodes.length === 0;
      const data = read(isFirst ? text.replace(/^\n/, '') : text);
      if (data) parent.insertBefore(new Text(data), null);
    }
  }
  assert.equal(parent, root);
}

class Node {
  static TEXT_NODE = 3;

  parentNode = null;

  childNodes = [];

  get isConnected() { return this === document.documentElement || this.parentNode?.isConnected === true; }

  get firstChild() { return this.childNodes[0] ?? null; }

  get nextSibling() { return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null; }

  get textContent() { return this.childNodes.map((child) => child.textContent).join(''); }

  set textContent(data) {
    this.replaceChildren();
    if (data) this.insertBefore(new Text(data), null);
  }

  contains(node) { return node === this || (node?.parentNode ? this.contains(node.parentNode) : false); }

  remove() {
    if (this.parentNode === null) return;
    if (this.contains(globalThis.document.activeElement)) globalThis.document.activeElement = globalThis.document.body;
    this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1);
    this.parentNode = null;
  }

  insertBefore(node, place) {
    if (place !== null && place.parentNode !== this) throw new Error('The place is not a child of the node.');
    if (node === place) return;
    node.remove();
    this.childNodes.splice(place === null ? this.childNodes.length : this.childNodes.indexOf(place), 0, node);
    node.parentNode = this;
  }

  replaceChildren(...nodes) {
    for (const child of [...this.childNodes]) child.remove();
    for (const node of nodes) this.insertBefore(node, null);
  }
}

class Text extends Node {
  constructor(data) { super(); this.data = data; }

  nodeType = Node.TEXT_NODE;

  get textContent() { return this.data; }

  get outerHTML() { return written(this.data); }

  splitText(place) {
    const rest = new Text(this.data.slice(place));
    this.data = this.data.slice(0, place);
    this.parentNode.insertBefore(rest, this.nextSibling);
    return rest;
  }
}

class Element extends Node {
  nodeType = 1;

  attributes = new Map();

  // What the person or a script gave to a field, which hides what its HTML says.
  #given = {};

  // The attribute `style` as an object.
  style = Object.defineProperty({ setProperty(name, value) { this[name] = value; }, removeProperty(name) { delete this[name]; } }, 'cssText', {
    get: () => this.getAttribute('style') ?? '', set: (value) => { this.setAttribute('style', value); },
  });

  #heard = [];

  constructor(localName, namespaceURI, isContent = false) {
    super();
    Object.assign(this, { localName, namespaceURI });
    const field = (name, standard) => Object.defineProperty(this, name, {
      enumerable: true, get: () => this.#given[name] ?? standard(), set: (value) => { this.#given[name] = value; },
    });
    if (localName === 'input') {
      field('value', () => this.getAttribute('value') ?? '');
      field('checked', () => this.hasAttribute('checked'));
      field('type', () => this.getAttribute('type') ?? 'text');
    }
    if (localName === 'textarea') field('value', () => this.textContent);
    if (localName === 'select') field('value', () => (this.options.find((option) => option.hasAttribute('selected')) ?? this.options[0])?.value ?? '');
    if (localName === 'option') {
      field('value', () => this.getAttribute('value') ?? this.textContent);
      field('selected', () => this.closest('select')?.value === this.value);
    }
    if (localName === 'template' && !isContent) this.content = new Element(localName, HTML, true);
    if (localName === 'dialog') this.open = false;
  }

  get options() { return all(this, 'option'); }

  get innerHTML() { return this.childNodes.map((child) => child.outerHTML).join(''); }

  set innerHTML(html) {
    const root = this.content ?? this;
    root.replaceChildren();
    parse(html, root);
  }

  // Without what the person or a script gave to a field, as in a browser.
  get outerHTML() {
    const attributes = [...this.attributes].map(([name, value]) => ` ${name}="${written(value)}"`).join('');
    return `<${this.localName}${attributes}>${WITHOUT_END.has(this.localName) ? '' : `${this.innerHTML}</${this.localName}>`}`;
  }

  setAttribute(name, value) {
    if (typeof value !== 'string') throw new Error(`The attribute ${name} is not a text.`);
    this.attributes.set(name, value);
  }

  removeAttribute(name) { this.attributes.delete(name); }

  hasAttribute(name) { return this.attributes.has(name); }

  getAttributeNames() { return [...this.attributes.keys()]; }

  getAttribute(name) { return this.attributes.get(name) ?? null; }

  get href() { return new URL(this.getAttribute('href'), globalThis.location.href).href; }

  get target() { return this.getAttribute('target') ?? ''; }

  // Only the selectors that `client.js` has.
  closest(selector) {
    const [name, attribute] = { 'a[href]': ['a', 'href'], select: ['select'], dialog: ['dialog'], '[lang]': [null, 'lang'] }[selector];
    return (name === null || this.localName === name) && (!attribute || this.hasAttribute(attribute)) ? this : this.parentNode?.closest?.(selector) ?? null;
  }

  querySelector(name) { return find(this, (node) => node !== this && node.localName === name); }

  // Only for an attribute, as in `[data-page]` or `time[moment]`.
  querySelectorAll(selector) {
    const [, name, attribute] = /^(\w*)\[([\w-]+)\]$/.exec(selector);
    return findAll(this, (node) => node !== this && node.hasAttribute?.(attribute) && (!name || node.localName === name));
  }

  append(node) { this.insertBefore(node, null); }

  addEventListener(name, hear, { capture = false, signal } = {}) {
    const listener = [name, hear, capture];
    this.#heard.push(listener);
    signal?.addEventListener('abort', () => { this.#heard.splice(this.#heard.indexOf(listener), 1); });
  }

  showModal() { this.open = true; }

  close() { this.open = false; }

  focus() { globalThis.document.activeElement = this; }

  select() { this.selected = this.value; }

  getBoundingClientRect() { return { left: 10, top: 20 }; }

  dispatchEvent({ type }) { return this.dispatch(type); }

  hear(event, isGoingDown) { for (const [name, hear, capture] of this.#heard) if (name === event.type && capture === isGoingDown) hear(event); }

  // An event that happens here, as a browser gives it to the elements around it on its way down and then up.
  dispatch(type, details = {}) {
    const event = { type, target: this, bubbles: true, defaultPrevented: false, button: 0, ...details };
    event.preventDefault = () => { event.defaultPrevented = true; };
    const around = [];
    for (let node = this; node; node = node.parentNode) around.unshift(node);
    for (const node of around) node.hear?.(event, true);
    for (const node of around.reverse()) node.hear?.(event, false);
    return event;
  }
}

// A document with some HTML in its body, or an empty element, and in its head, and with the attributes of the whole document as
// HTML writes them. It gives the first element of the body.
export function openDocument(content = '<div></div>', inHead = '', attributes = '') {
  const [documentElement, head, body] = ['html', 'head', 'body'].map((name) => new Element(name, HTML));
  globalThis.Node = Node;
  globalThis.CSSStyleSheet = class { replaceSync() {} };
  globalThis.document = {
    adoptedStyleSheets: [],
    hidden: false,
    documentElement,
    head,
    title: '',
    baseURI: new URL('../files/', import.meta.url).href,
    getElementById: (id) => find(body, (node) => node.getAttribute?.('id') === id),
    body,
    activeElement: body,
    createElement: (name) => new Element(name, HTML),
    createElementNS: (namespace, name) => new Element(name, namespace),
    createTextNode: (data) => new Text(data),
    addEventListener() {},
  };
  setAttributes(documentElement, attributes);
  documentElement.append(head);
  documentElement.append(body);
  parse(inHead, head);
  document.title = head.querySelector('title')?.textContent ?? '';
  parse(content, body);
  return body.firstChild;
}

// What a person sees in a node, as a text to compare: its elements, their attributes, the values of their fields and
// their texts.
export function seen(node) {
  if (node instanceof Text) return JSON.stringify(node.data);
  const given = new Map(node.attributes);
  if (given.get('style') === '') given.delete('style');
  // The HTML of a field has its first value.
  if (['input', 'textarea'].includes(node.localName)) for (const name of ['value', 'checked']) given.delete(name);
  const attributes = [...given].sort(([first], [second]) => (first < second ? -1 : 1)).map(([name, value]) => `${name}=${JSON.stringify(value)}`);
  for (const name of ['value', 'checked', 'open']) if (name in node && node[name]) attributes.push(`.${name}=${JSON.stringify(node[name])}`);
  return `<${[node.localName, ...attributes].join(' ')}>${node.childNodes.map(seen).join('')}</${node.localName}>`;
}

// Waits until a check gives true, or says after some seconds what did not happen and what the page shows then.
export async function until(root, isTrue, what) {
  for (let turn = 0; turn < 800; turn += 1) {
    if (isTrue()) return;
    await new Promise((resolve) => { setTimeout(resolve, 5); });
  }
  assert.fail(`This did not happen: ${what}. The page: ${seen(root)}`);
}

// All the nodes inside another one, and itself, for which a check gives true.
export function findAll(node, check) {
  return [...check(node) ? [node] : [], ...[...node.childNodes].flatMap((child) => findAll(child, check))];
}

// The elements with a name, such as `button`, inside a node.
export function all(root, name) {
  return findAll(root, (node) => node.localName === name);
}

// The first node inside another one, or itself, for which a check gives true.
export function find(node, check) {
  if (check(node)) return node;
  for (const child of node.childNodes) {
    const found = find(child, check);
    if (found) return found;
  }
  return null;
}
