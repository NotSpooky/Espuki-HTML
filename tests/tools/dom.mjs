// A small copy of the parts of the DOM that `client.js` uses, for tests without a browser. It follows the rules of a
// browser for moves of nodes, for the way of an event and for fields: what a person types changes the `value` of a field
// and not its attribute.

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

  style = { cssText: '' };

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

  addEventListener(name, hear) { this.#heard.push([name, hear]); }

  showModal() { this.open = true; }

  close() { this.open = false; }

  focus() { globalThis.document.activeElement = this; }

  getBoundingClientRect() { return { left: 10, top: 20 }; }

  hear(event) { for (const [name, hear] of this.#heard) if (name === event.type) hear(event); }

  // An event that happens here, as a browser gives it to the elements around it that hear it on its way down.
  dispatch(type, details = {}) {
    const event = { type, target: this, bubbles: true, prevented: false, ...details };
    event.preventDefault = () => { event.prevented = true; };
    const around = [];
    for (let node = this; node; node = node.parentNode) around.unshift(node);
    for (const node of around) node.hear?.(event);
    return event;
  }
}

export function openDocument() {
  const html = 'http://www.w3.org/1999/xhtml';
  const body = new Element('body', html);
  globalThis.document = {
    documentElement: new Element('html', html),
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

// The first node inside another one, or itself, for which a check gives true.
export function find(node, check) {
  if (check(node)) return node;
  for (const child of node.childNodes) {
    const found = find(child, check);
    if (found) return found;
  }
  return null;
}
