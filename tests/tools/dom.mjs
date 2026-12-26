// A small copy of the parts of the DOM that `client.js` uses, for tests without a browser. It follows the rules of a
// browser for moves of nodes, for the way of an event and for fields: what a person types changes the `value` of a field
// and not its attribute.

import assert from 'node:assert/strict';

class Node {
  parentNode = null;

  childNodes = [];

  get isConnected() { return this === globalThis.document.body || this.parentNode?.isConnected === true; }

  get nextSibling() { return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null; }

  get textContent() { return this.childNodes.map((child) => child.textContent).join(''); }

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

  replaceChildren() { for (const child of [...this.childNodes]) child.remove(); }
}

class Text extends Node {
  constructor(data) { super(); this.data = data; }

  get textContent() { return this.data; }
}

class Element extends Node {
  attributes = new Map();

  style = { cssText: '', setProperty(name, value) { this[name] = value; }, removeProperty(name) { delete this[name]; } };

  #heard = [];

  constructor(localName, namespaceURI) {
    super();
    Object.assign(this, { localName, namespaceURI });
    if (['input', 'textarea', 'select'].includes(localName)) this.value = '';
    if (localName === 'input') this.checked = false;
    if (localName === 'dialog') this.open = false;
  }

  setAttribute(name, value) {
    if (typeof value !== 'string') throw new Error(`The attribute ${name} is not a text.`);
    this.attributes.set(name, value);
  }

  removeAttribute(name) { this.attributes.delete(name); }

  hasAttribute(name) { return this.attributes.has(name); }

  getAttribute(name) { return this.attributes.get(name) ?? null; }

  get href() { return new URL(this.getAttribute('href'), globalThis.location.href).href; }

  get target() { return this.getAttribute('target') ?? ''; }

  // Only the selectors that `client.js` has.
  closest(selector) {
    assert.equal(selector, 'a[href]');
    return this.localName === 'a' && this.hasAttribute('href') ? this : this.parentNode?.closest?.(selector) ?? null;
  }

  querySelector(name) { return find(this, (node) => node !== this && node.localName === name); }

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

export function openDocument() {
  const html = 'http://www.w3.org/1999/xhtml';
  const body = new Element('body', html);
  globalThis.CSSStyleSheet = class { replaceSync() {} };
  globalThis.document = {
    adoptedStyleSheets: [],
    documentElement: new Element('html', html),
    title: 'Tasks',
    baseURI: new URL('../files/', import.meta.url).href,
    getElementById: (id) => find(body, (node) => node.getAttribute?.('id') === id),
    body,
    activeElement: body,
    createElement: (name) => new Element(name, html),
    createElementNS: (namespace, name) => new Element(name, namespace),
    createTextNode: (data) => new Text(data),
  };
  const root = document.createElement('div');
  body.insertBefore(root, null);
  return root;
}

// What a person sees in a node, as a text to compare: its elements, their attributes, the values of their fields and
// their texts.
export function seen(node) {
  if (node instanceof Text) return JSON.stringify(node.data);
  const attributes = [...node.attributes].sort(([first], [second]) => (first < second ? -1 : 1)).map(([name, value]) => `${name}=${JSON.stringify(value)}`);
  if (node.style.cssText) attributes.push(`style=${JSON.stringify(node.style.cssText)}`);
  for (const name of ['value', 'checked', 'open']) if (name in node && node[name]) attributes.push(`.${name}=${JSON.stringify(node[name])}`);
  if (node.innerHTML !== undefined) attributes.push(`.html=${JSON.stringify(node.innerHTML)}`);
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
