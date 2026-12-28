// Shows in a browser a page that an Espuki program draws, and tells the program what happens there. `pages.espuki` has
// the other side of the messages (`@contract page-messages`). `client.espuki` holds this file as a text, which
// `tests/run.sh` checks.

const HTML = 'http://www.w3.org/1999/xhtml';

// The elements inside of these ones are of the same language.
const NAMESPACES = { svg: 'http://www.w3.org/2000/svg', math: 'http://www.w3.org/1998/Math/MathML' };

// The events that say the same again and again: the page only sends the newest one, once the program saw the one before.
const REPEATED = new Set(['pointermove', 'scroll', 'timeupdate', 'wheel']);

// The events whose usual effect in the browser goes away when the program answers to them.
const REPLACED = new Set(['contextmenu', 'dragover', 'drop', 'submit']);

// The events of something that a person drags over an element: when it gets there, and while it stays.
const DRAGS = ['dragenter', 'dragover'];

// The events that happen once by themselves, maybe before this script runs. An element of the document that answers to one of
// them is made again, so that it happens again.
const PASSING = new Set(['animationend', 'ended', 'error', 'load', 'play']);

// The events with which a person uses a control, so a dialog that opens then belongs to it.
const PRESSES = new Set(['click', 'contextmenu', 'dblclick', 'keydown']);

// What a person can do before the first version of the program arrives, besides what they write. The page answers to it then.
const EARLY = ['click', 'submit'];

// How many characters of messages go in a request, unless one alone has more, and how many bytes the program takes.
const MESSAGES_SIZE = 200_000;
const REQUEST_SIZE = 1_048_576;

// A network can take everything and never give anything back, as one of a phone with a weak signal, and the browser only gives up after
// minutes. All of these are milliseconds. In the request that stays open, the server says the time every 5 seconds to a page that
// somebody looks at, and every 25 seconds to the others (`beat time` in `server.espuki`). A page that somebody looks at and that heard
// nothing for `QUIET` asks the server whether it is there. An answer can take `PATIENCE`, or up to `LONGEST` in a slow network. An
// answer can come while a large message is on its way, for which the server waits 30 seconds, so the open request is only gone when it
// says nothing for `SILENCE`. That counts for all the pages.
const QUIET = 8_000;
const PATIENCE = 5_000;
const LONGEST = 15_000;
const SILENCE = 60_000;
// How many bytes of a request a slow network takes in a millisecond, and how long the server waits for more of a file (`server.espuki`).
const SPEED = 10;
const FILE_TIME = 30_000;

// The elements that a JavaScript module draws (`widgets.espuki`). Their attributes are the address of the module and the
// value that it shows, as JSON. Their children are the parts of the page that the module places, each one with a name.
const WIDGET = 'espuki-widget';
const PART = 'espuki-part';

// The part of a page that says what is around it. Its attributes are for the element of the whole document, and its children for
// the head, except the title. The server writes them there. In the attribute `data-page`, the document has the names of its
// attributes that came from the page, and what is in the head for the page has it too, so the next page knows what to take away.
const AROUND = 'html';
const FROM_PAGE = 'data-page';

// How many milliseconds an element goes on waiting when the answer sends the person to another address, unless the page changes
// before. The browser can also stay where it is, as when the address is a file to keep.
const WAY = 5000;

// How many milliseconds after an answer such an address still belongs to it, and how many a screen reader needs to know a new part
// of the page before its words arrive.
const RIGHT_AFTER = 1000;
const NOTICED = 100;

// The shortest time between two changes of the countdowns, in milliseconds, so that many of them do not keep the browser busy.
const TICK = 100;

// The text of a countdown, as `time text of _ seconds in _` of `times.espuki` writes it: a clock, or the largest units with the
// words for one day, several days, hours, minutes and seconds.
export function timeText(seconds, units) {
  const digits = (number) => String(number).padStart(2, '0');
  if (units === null) {
    const minutes = Math.floor(seconds / 60);
    return [...minutes < 60 ? [minutes] : [Math.floor(minutes / 60), digits(minutes % 60)], digits(seconds % 60)].join(':');
  }
  const [day, days, hour, minute, second] = units.split(' ');
  if (seconds < 60) return `${seconds} ${second}`;
  const minutes = Math.ceil(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const wholeDays = Math.floor(hours / 24);
  const amounts = wholeDays > 0 ? [[wholeDays, wholeDays === 1 ? day : days], [hours % 24, hour]] : [[hours, hour], [minutes % 60, minute]];
  return amounts.filter(([count]) => count > 0).map((amount) => amount.join(' ')).join(' ');
}

// The text of a moment in the time zone of the person, in a language. The format has the parts to show, as the attribute `format`
// has them: `month:short;day:numeric`. An empty language, or one that is not written well, is the one of the browser.
export function momentText(moment, format, language) {
  const options = format === null ? { dateStyle: 'medium', timeStyle: 'short' } : Object.fromEntries(format.split(';').map((part) => part.split(':')));
  let languages = [];
  try {
    languages = language ? Intl.getCanonicalLocales(language) : [];
  } catch {
    console.warn(`The page has no language with the name ${language}.`);
  }
  return new Intl.DateTimeFormat(languages, options).format(moment);
}

// Whether a person reads a text in a node. The ones of a drawing are its description or a part of it.
function hasWords(node) {
  if (node.nodeType === Node.TEXT_NODE) return node.data.trim() !== '';
  return node.localName !== 'svg' && [...node.childNodes].some(hasWords);
}

// Compares two paths by the place of their elements in the page.
function comparePaths(first, second) {
  const at = first.findIndex((place, level) => place !== second[level]);
  return first[at] - (second[at] ?? -1);
}

// Whether the person changed a field since the server wrote it, or the browser did, as when it fills a password. A new element
// with the same HTML has the value that the browser made of what the server wrote.
function isTouched(field) {
  const box = globalThis.document.createElement('template');
  box.innerHTML = field.outerHTML;
  const fresh = box.content.firstChild;
  if (field.localName === 'select') return [...field.options].some(({ selected }, place) => selected !== fresh.options[place].selected);
  if (field.type === 'radio') return field.checked && !fresh.checked;
  return field.value !== fresh.value || field.checked !== fresh.checked;
}

// Keeps the content of `root` as the program says. The first version takes the elements that `root` has already, because the
// server wrote them in the document, so what the person did with them stays. `send` takes each message for the program, and
// `receive` gets the ones that come from it. `upload` sends a file to the program: it gives what the program needs to know about
// it, and says which part of the file has arrived, from 0 to 1.
export function openPage(root, send, upload = async () => ({ refused: 'failed' })) {
  const { document } = globalThis;
  // What the page knows about each node: its parent, its children, what it answers to and the values of its fields.
  const known = new WeakMap([[root, { children: [], listeners: [], fields: {} }]]);
  const heard = new Set();
  // The fields that the person or the program changed since they last had the values that the program wants.
  const unsettled = new Set();
  // The field where the person is writing something that the program only hears about once they leave it.
  let typing = null;
  // The fields that the server wrote, where the person could type before this script ran.
  const written = new Set();
  // How many groups of files each element is sending.
  const uploading = new WeakMap();
  // The widget of each element that has one: its module, the value that it shows and what the module gave.
  const widgets = new Map();
  // The widgets that changed and the ones that went away since the page last settled them, and the ones whose module it did not open.
  const touched = new Set();
  const gone = new Set();
  const unopened = new Set();
  let opensSoon = false;
  // The programs that draw several widgets, by the address of their module, and the last name of such a widget.
  const programs = new Map();
  let lastShared = 0;
  // The dialogs that are open, each one with the element whose event opened it, if there is one. That element has the
  // attribute `data-opener` meanwhile, so CSS can put the dialog beside it.
  const openers = new Map();
  // The parts around the page, what they have in the head of the document, and the attributes that they gave to it.
  const around = new Set();
  let inHead = [];
  let given = new Map();
  const { documentElement } = document;
  const language = root.getAttribute('data-language') ?? documentElement.getAttribute('lang');
  // The elements that say how much time is left, each one with the moment that has already passed there, if the page heard of it.
  const countdowns = new Map();
  let ticking = 0;
  // The elements with a moment whose text the page has to write.
  const undated = new Set();
  // How far the clock that counts since the page opened is behind the time of the server. Until the server says it, the clock
  // of this computer counts, which is the same one for an app in a window.
  let behind = Date.now() - performance.now();
  // What the server or the page before wrote in the head, until the first version takes it.
  const headWritten = [...document.head.querySelectorAll(`[${FROM_PAGE}]`)];
  const open = new AbortController();
  // Widgets and their parts are boxes, and what waits for an answer looks like it, unless a style of the site says something else.
  const boxes = new CSSStyleSheet();
  boxes.replaceSync(`:where(${WIDGET}, ${PART}):where(:not([hidden])) { display: block; }
:where(a, button):where([data-waiting]) { cursor: progress; opacity: 0.6; }`);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, boxes];
  // The events from before the first version.
  const early = [];
  let version = 0;
  let sent = 0;
  let answered = 0;
  // The number of the last event that did not happen by itself.
  let meant = 0;
  let waiting = null;
  // The elements with the attribute `waits` whose last press the program has not worked through, each one with the number of that
  // event, the button that shows it, if there is one, and what gives everything back. Then the ones that the last answer ended, the
  // moment of that answer, and whether the browser goes to another document.
  const waits = new Map();
  let over = [];
  let overAt = 0;
  let leaves = false;
  let composing = false;
  let moving = false;
  // The element that has just got the attribute `autofocus`.
  let chosen = null;
  // The element that a person used since the page last had everything that the program wants.
  let pressed = null;
  // The title that the page gives to the tab, if it has one.
  let title = null;

  function create(description, parent) {
    if (typeof description === 'string') {
      const text = document.createTextNode(description);
      known.set(text, { parent });
      return text;
    }
    const { tag } = description;
    const namespace = NAMESPACES[tag] ?? (parent.localName === 'foreignObject' ? HTML : parent.namespaceURI);
    const node = document.createElementNS(namespace, tag);
    fill(node, description, parent);
    settleField(node);
    return node;
  }

  // Makes an element what a description says. It is a new one, or one that the server wrote, which has most of it.
  function fill(node, { tag, attributes, listeners, children, html }, parent) {
    known.set(node, { parent, children: [], listeners: [], fields: {} });
    if (tag === WIDGET) addWidget(node);
    if (tag === AROUND) around.add(node);
    listen(node, listeners);
    for (const name of node.getAttributeNames()) {
      // The server writes the value of a list in the option that it selects.
      if (!(name in attributes) && !(tag === 'option' && name === 'selected')) node.removeAttribute(name);
    }
    for (const [name, value] of Object.entries(attributes)) setAttribute(node, name, value);
    if (html === undefined) known.get(node).children = takeChildren(node, children);
    else if (node.innerHTML !== html) node.innerHTML = html;
    // The server also writes this attribute (`writing.espuki`), so a style can hide the parts until the module runs.
    if (tag === WIDGET) node.setAttribute('data-loading', '');
  }

  // Whether a node that the server wrote is the one of a description. The browser joins the texts that follow each other.
  function suitsNode(node, description) {
    if (typeof description === 'string') return node.nodeType === Node.TEXT_NODE && node.data.startsWith(description);
    return node.localName === description.tag && !description.listeners.some(([name]) => PASSING.has(name));
  }

  // The element that the server wrote in the head for a description, or a new one.
  function takeFromHead(description, parent) {
    const { tag, attributes } = description;
    const names = Object.keys(attributes);
    const at = headWritten.findIndex((node) => node.localName === tag && node.getAttributeNames().length === names.length + 1
      && names.every((name) => node.getAttribute(name) === attributes[name]));
    if (at < 0) return create(description, parent);
    const [node] = headWritten.splice(at, 1);
    fill(node, description, parent);
    return node;
  }

  // The children of a new element, or of one that the server wrote, whose nodes it takes. It makes the ones that are missing,
  // such as the ones that a browser puts somewhere else, and removes the ones that nobody described.
  function takeChildren(parent, descriptions) {
    // The text of this field is its value.
    if (parent.localName === 'textarea') return [];
    if (parent.localName === AROUND) return descriptions.map((description) => takeFromHead(description, parent));
    let next = parent.firstChild;
    const children = descriptions.map((description) => {
      let found = description === '' ? null : next;
      while (found && !suitsNode(found, description)) found = found.nextSibling;
      if (!found) {
        const node = create(description, parent);
        if (hasPlace(node, parent)) parent.insertBefore(node, next);
        return node;
      }
      while (next !== found) next = removed(next);
      if (typeof description !== 'string') {
        fill(found, description, parent);
        if (['input', 'select', 'textarea'].includes(description.tag)) written.add(found);
      } else {
        if (found.data.length > description.length) found.splitText(description.length);
        known.set(found, { parent });
      }
      next = found.nextSibling;
      return found;
    });
    while (next) next = removed(next);
    return children;
  }

  // Whether an element is where the page has it. The module of a widget decides where its parts are.
  function hasPlace(node, parent) {
    return node.localName !== AROUND && parent.localName !== AROUND && parent.localName !== WIDGET;
  }

  // Removes a node and gives the one after it.
  function removed(node) {
    const next = node.nextSibling;
    node.remove();
    return next;
  }

  function setAttribute(node, name, value) {
    const { fields } = known.get(node);
    if (node.localName === WIDGET) touched.add(node);
    if (name === 'moment' || name === 'format') undated.add(node);
    if (name === 'lang') for (const time of [node, ...node.querySelectorAll('time[moment]')]) undated.add(time);
    if (name === 'until' && value !== null) countdowns.set(node, countdowns.get(node) ?? null);
    else if (name === 'until') countdowns.delete(node);
    // The text of a time goes with it.
    if ((name === 'until' || name === 'moment') && value === null) node.replaceChildren();
    const isField = (name === 'value' && ['input', 'select', 'textarea'].includes(node.localName))
      || (name === 'checked' && node.localName === 'input')
      || (name === 'open' && node.localName === 'dialog');
    if (isField) {
      fields[name] = name === 'value' ? value ?? '' : value !== null;
      unsettled.add(node);
    } else if (name === 'style') {
      // A policy of the page can refuse the attribute, and never this.
      if (node.getAttribute(name) !== value) node.style.cssText = value ?? '';
    } else if (value === null) {
      node.removeAttribute(name);
    } else if (node.getAttribute(name) !== value) {
      node.setAttribute(name, value);
      if (name === 'autofocus') chosen = node;
    }
  }

  function allowDrop(event) {
    for (let node = event.target; node && node !== root; node = node.parentNode) {
      if (known.get(node)?.listeners?.some(([name]) => name === 'drop')) event.preventDefault();
    }
  }

  function listen(node, listeners) {
    known.get(node).listeners = listeners;
    for (const [name] of listeners) hearAll(name);
  }

  function hearAll(name) {
    if (heard.has(name)) return;
    heard.add(name);
    root.addEventListener(name, hear, { capture: true, passive: false, signal: open.signal });
    // The browser refuses a drop on an element that did not answer to the last one of these.
    if (name === 'drop') for (const drag of DRAGS) root.addEventListener(drag, allowDrop, open);
  }

  // Gives a node the children that some changes make of its last ones.
  function setChildren(parent, changes, last) {
    const children = changes.flatMap((change) => {
      if ('same' in change) return last.slice(change.same[0], change.same[0] + change.same[1]);
      if ('added' in change) return [create(change.added, parent)];
      const node = last[change.from];
      if ('text' in change) {
        node.data = change.text;
      } else {
        if (change.listeners !== undefined) listen(node, change.listeners);
        for (const [name, value] of Object.entries(change.attributes)) setAttribute(node, name, value);
        if (change.children !== undefined) setChildren(node, change.children, known.get(node).children);
      }
      return [node];
    });
    if (children.length === last.length && children.every((node, place) => node === last[place])) return;
    known.get(parent).children = children;
    if (parent.localName === WIDGET) touched.add(parent);
    const kept = new Set(children);
    for (const node of last) {
      if (kept.has(node)) continue;
      node.remove();
      if (widgets.size > 0) forgetWidgets(node);
    }
    const placed = children.filter((node) => hasPlace(node, parent));
    let place = last.find((node) => kept.has(node) && hasPlace(node, parent)) ?? null;
    for (const node of placed) {
      if (node === place) place = node.nextSibling;
      else put(node, parent, place);
    }
  }

  function put(node, parent, place) {
    // It keeps the focus and what a frame shows.
    if (node.isConnected && parent.isConnected && parent.moveBefore) parent.moveBefore(node, place);
    else parent.insertBefore(node, place);
  }

  // Whether an element is in the page of the program. A part that its module has not placed yet is, and has no place in
  // the document.
  function isKept(node) {
    for (let at = node; at !== root; at = known.get(at).parent) {
      if (!known.get(known.get(at).parent).children.includes(at)) return false;
    }
    return true;
  }

  function settleField(node) {
    const { fields } = known.get(node);
    if ('value' in fields && node.value !== fields.value) node.value = fields.value;
    if ('checked' in fields) node.checked = fields.checked;
  }

  // Gives the fields the values that the program wants, once it has seen everything that the person did.
  function settle() {
    if (composing || answered < sent) return;
    for (const node of unsettled) if (node !== typing) settleField(node);
    settleDialogs();
    unsettled.clear();
    if (typing) unsettled.add(typing);
    pressed = null;
  }

  // Closes dialogs before it opens others, because one that closes gives the focus back.
  function settleDialogs() {
    // The last one goes first. A dialog that opens in the place of another one belongs to the element that opened that one.
    for (const [dialog, opener] of [...openers].reverse()) {
      if (dialog.isConnected && known.get(dialog).fields.open) continue;
      if (dialog.isConnected && dialog.open) dialog.close();
      if (dialog.contains(pressed)) pressed = opener;
      opener?.removeAttribute('data-opener');
      openers.delete(dialog);
    }
    for (const node of unsettled) {
      if (!known.get(node).fields.open || node.open || !node.isConnected) continue;
      if (!openers.has(node)) openers.set(node, pressed);
      node.showModal();
    }
    for (const opener of openers.values()) opener?.setAttribute('data-opener', '');
  }

  // Tells the program what the person did in the fields before this script ran.
  function tellTouched() {
    for (const field of written) {
      if (!isTouched(field)) continue;
      const isChoice = field.localName === 'select' || ['checkbox', 'file', 'radio'].includes(field.type);
      field.dispatchEvent(new Event('input', { bubbles: true }));
      // The browser says it for a text when the person leaves the field.
      if (isChoice || field !== document.activeElement) field.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  function pathOf(node) {
    const path = [];
    for (let at = node; at !== root; at = known.get(at).parent) path.unshift(known.get(known.get(at).parent).children.indexOf(at));
    return path;
  }

  // The name of the keys that are down, as `Shift+Enter`. A character has no `Shift`, because it is what the keys write.
  function pressedKeys(event) {
    const others = [['Alt', event.altKey], ['Control', event.ctrlKey], ['Meta', event.metaKey], ['Shift', event.shiftKey && [...event.key].length > 1]];
    return [...others.flatMap(([name, isDown]) => (isDown ? [name] : [])), event.key].join('+');
  }

  // Whether an element with some listeners answers to an event. The keys that an input method uses are not for the program.
  function suits(event, [name, reads]) {
    if (name !== event.type) return false;
    if (reads === 'keys') return !event.isComposing;
    return typeof reads !== 'object' || (!event.isComposing && reads.key === pressedKeys(event));
  }

  // What an element reads from an event: `nothing`, or an object with one member. The files are sent before the event is.
  function detail(event, node, reads) {
    const { target } = event;
    if (reads === 'text') return { text: 'value' in target ? target.value : target.textContent };
    if (reads === 'checked') return { checked: target.checked === true };
    if (reads === 'pointer') {
      const box = node.getBoundingClientRect();
      return { pointer: { x: event.clientX - box.left, y: event.clientY - box.top, windowX: event.clientX, windowY: event.clientY, button: event.button } };
    }
    if (reads === 'nothing') return reads;
    if (typeof reads === 'object') return { pressed: reads.key };
    if (reads === 'files') return { files: [...(event.dataTransfer ?? event.clipboardData ?? target).files ?? []] };
    return { key: { name: event.key, alt: event.altKey, control: event.ctrlKey, meta: event.metaKey, shift: event.shiftKey } };
  }

  function tell(happened) {
    if (REPEATED.has(happened.name) && answered < sent) {
      waiting = happened;
      return;
    }
    waiting = null;
    sent += 1;
    if (!REPEATED.has(happened.name) && !PASSING.has(happened.name)) meant = sent;
    send({ event: { number: sent, version, ...happened } });
  }

  // From here until the program has worked through an event, its element takes no other press. A button or a link shows the words of
  // the attribute `waits`, and a form shows them in the button that sent it.
  function startWait(node, button, number, hush = () => {}) {
    const wait = { number, button, hush };
    waits.set(node, wait);
    showWait(node, wait);
  }

  // The words go in the place of the content of the button, unless it has none, as one with only a drawing. The button does not get
  // the attribute `disabled`, which would take the focus away.
  function showWait(node, wait) {
    const { button } = wait;
    const words = node.getAttribute('waits');
    const content = words && button && hasWords(button) ? [...button.childNodes] : null;
    const isDisabled = button?.getAttribute('aria-disabled') ?? null;
    node.setAttribute('data-waiting', '');
    button?.setAttribute('data-waiting', '');
    button?.setAttribute('aria-disabled', 'true');
    if (content) button.replaceChildren(document.createTextNode(words));
    wait.hide = () => {
      node.removeAttribute('data-waiting');
      button?.removeAttribute('data-waiting');
      if (isDisabled === null) button?.removeAttribute('aria-disabled');
      else button.setAttribute('aria-disabled', isDisabled);
      if (content) button.replaceChildren(...content);
    };
  }

  // Gives the elements that wait what the program wrote in them, so that it can change. A button can wait for itself and its form.
  function hideWaits() {
    for (const { hide } of [...waits.values()].reverse()) hide();
  }

  // Ends the waits that are over and shows the others again.
  function showWaits() {
    const ended = [];
    for (const [node, wait] of waits) {
      if (isKept(node) && (leaves || wait.number > answered)) {
        showWait(node, wait);
      } else {
        waits.delete(node);
        wait.hush();
        ended.push([node, wait.button]);
      }
    }
    return ended;
  }

  // Says some words to a screen reader, if there are any, and gives what stops it. While a dialog is open, a screen reader hears
  // nothing outside of it.
  function say(words, node) {
    if (words === '') return undefined;
    const status = document.createElement('div');
    status.setAttribute('role', 'status');
    status.style.cssText = 'position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap';
    (node.closest('dialog') ?? document.body).append(status);
    const start = setTimeout(() => { status.textContent = words; }, NOTICED);
    return () => {
      clearTimeout(start);
      status.remove();
    };
  }

  // Sends some files and then tells the program about them. Meanwhile the element has the attribute `data-uploading`, and
  // its CSS variable `--uploaded` goes from 0 to 1.
  async function tellFiles(node, name, files) {
    const parts = files.map(() => 0);
    const total = files.reduce((sum, { size }) => sum + size, 0) || 1;
    const show = () => {
      const arrived = files.reduce((sum, { size }, place) => sum + size * parts[place], 0);
      node.style.setProperty('--uploaded', String(arrived / total));
    };
    uploading.set(node, (uploading.get(node) ?? 0) + 1);
    node.setAttribute('data-uploading', '');
    show();
    const given = [];
    // One after another, so that each one gets the whole connection.
    for (const [place, file] of files.entries()) {
      const told = (part) => { parts[place] = part; show(); };
      const { id, refused } = await upload(file, told);
      given.push(refused ? { refused: { name: file.name, problem: refused } } : { arrived: { id, name: file.name, type: file.type } });
      told(1);
    }
    uploading.set(node, uploading.get(node) - 1);
    if (uploading.get(node) === 0) {
      node.removeAttribute('data-uploading');
      node.style.removeProperty('--uploaded');
    }
    if (node.isConnected && !open.signal.aborted) tell({ path: pathOf(node), name, detail: { files: given } });
    else console.warn('The element that asked for some files is not there any more.');
  }

  // The innermost element that answers to an event is the only one that gets it.
  function hear(event) {
    if (moving) return;
    if (version === 0) {
      if (event.type === 'submit') event.preventDefault();
      if (EARLY.includes(event.type)) early.push(event);
      return;
    }
    // A widget has fields of its own, which are not for the program.
    const isField = known.get(event.target)?.fields !== undefined;
    if (isField) unsettled.add(event.target);
    if (event.type === 'change' && event.target === typing) typing = null;
    for (let node = event.target; node && node !== root; node = event.bubbles ? node.parentNode : null) {
      const [, reads] = known.get(node)?.listeners.find((listener) => suits(event, listener)) ?? [];
      if (reads === undefined) continue;
      const opensLink = event.type === 'click' && node.localName === 'a';
      // With these keys, a click on a link opens it in another place.
      if (opensLink && (event.ctrlKey || event.metaKey || event.shiftKey)) return;
      const given = detail(event, node, reads);
      // A paste of something else does what it does in any page, and a drop would open it instead of the page.
      const hasNothing = given.files?.length === 0;
      if (hasNothing && event.type !== 'drop') return;
      if (opensLink || REPLACED.has(event.type) || typeof reads === 'object' || (given.files && event.type === 'paste')) event.preventDefault();
      if (hasNothing) return;
      const isForm = node.localName === 'form';
      const mustWait = event.type === (isForm ? 'submit' : 'click') && node.hasAttribute('waits');
      if (mustWait && waits.has(node)) {
        event.preventDefault();
        return;
      }
      if (PRESSES.has(event.type)) pressed = node;
      // Firefox only starts a drag that has some data.
      if (event.type === 'dragstart' && event.dataTransfer?.types.length === 0) event.dataTransfer.setData('text/plain', '');
      if (given.files) tellFiles(node, event.type, given.files);
      else tell({ path: pathOf(node), name: event.type, detail: given });
      if (mustWait) startWait(node, isForm ? event.submitter ?? null : node, sent, say(node.getAttribute('waits'), node));
      return;
    }
    if (isField && event.type === 'input' && event.target === document.activeElement) typing = event.target;
    // The program does not take what the person wrote.
    if (event.type === 'change') settle();
  }

  // What a widget shows: its value, and the names of its parts.
  const shownBy = (node) => JSON.stringify([node.getAttribute('value'), known.get(node).children.map((part) => part.getAttribute('name'))]);

  // The parts of a widget by their names. A new version that adds or removes some of them gives the widget another list.
  function partsOf(node, widget) {
    const { children } = known.get(node);
    if (widget.children !== children) Object.assign(widget, { children, named: new Map(children.map((part) => [part.getAttribute('name'), part])) });
    return widget.named;
  }

  // Opens the module of a widget in its element, and gives it the values that arrived until it was ready.
  async function openWidget(node, widget) {
    // Puts the part with a name inside an element of the module, before another one or at the end. It says whether the
    // widget has that part.
    const placePart = (name, parent, next = null) => {
      const part = widgets.get(node) === widget && partsOf(node, widget).get(name);
      if (!part) return false;
      if (part.parentNode !== parent || part.nextSibling !== next) {
        put(part, parent, next);
        openWidgetsSoon();
      }
      return true;
    };
    const send = (value) => {
      if (widgets.get(node) === widget) tell({ path: pathOf(node), name: 'message', detail: { value: value ?? null } });
    };
    // It counts for its program from now on, which goes on when this widget comes in the place of its last one.
    const shared = node.hasAttribute('shared') ? shareProgram(node, widget, send, placePart) : null;
    try {
      const { default: draw } = await import(new URL(widget.module, document.baseURI));
      if (widgets.get(node) !== widget) {
        shared?.leave();
        return;
      }
      const focused = document.activeElement;
      // The server wrote the parts where the module draws.
      for (const part of known.get(node).children) if (part.parentNode === node) part.remove();
      widget.shown = shownBy(node);
      node.removeAttribute('data-loading');
      // The last function says that the module broke later, for example in an event.
      widget.parts = await (shared ? shared.open(draw) : draw(node, JSON.parse(node.getAttribute('value')), send, placePart, (problem) => failWidget(node, widget, problem))) ?? {};
      if (node.contains(focused) && document.activeElement === document.body) focused.focus();
      if (widgets.get(node) === widget) updateWidget(node, widget);
      else widget.parts.remove?.();
      openWidgetsSoon();
    } catch (problem) {
      shared?.leave();
      failWidget(node, widget, problem);
    }
  }

  // The program of the widgets that share one, with the ones that it draws by their names. It asks for something with one function: what
  // it wants, the name of a widget, and some values (`@contract shared-widgets`). A program can hear of a widget when it is gone already.
  // Then it gets an element that nobody sees, and what it does has no effect.
  function programOf(module) {
    const shown = new Map();
    const program = { module, shown, parts: null, isOver: false };
    const wanted = {
      isOpen: (name) => shown.has(name),
      element: (name) => shown.get(name)?.node ?? document.createElement(WIDGET),
      value: (name) => shown.get(name).node.getAttribute('value'),
      send: (name, text) => { shown.get(name)?.send(JSON.parse(text)); },
      place: (name, ...given) => (shown.has(name) ? shown.get(name).placePart(...given) : true),
      fail: (name, words) => { shown.get(name)?.fail(new Error(words)); },
    };
    // Nothing works in a program that stopped, so the next widget starts another one.
    const stop = (problem) => {
      program.isOver = true;
      if (programs.get(module) === program) programs.delete(module);
      for (const { fail } of shown.values()) fail(problem);
      shown.clear();
    };
    program.start = async (draw) => {
      const problem = `${module} did not start for several widgets. Its program needs \`answer the widgets showing _ with {...}\` for \`in one program\`.`;
      let parts;
      try {
        parts = await draw(null, null, (what, ...given) => wanted[what](...given), () => false, stop);
      } catch (cause) {
        throw new Error(problem, { cause });
      }
      if (!parts?.openWidget) throw new Error(problem);
      return parts;
    };
    return program;
  }

  // Gives a widget to the program that draws all the ones of the page with its module.
  function shareProgram(node, widget, send, placePart) {
    const { module } = widget;
    if (!programs.has(module)) programs.set(module, programOf(module));
    const program = programs.get(module);
    const { shown } = program;
    lastShared += 1;
    const name = String(lastShared);
    let hasFailed = false;
    const fail = (problem) => {
      hasFailed = true;
      failWidget(node, widget, problem);
    };
    shown.set(name, { node, send, placePart, fail });
    const leave = () => {
      shown.delete(name);
      // A new widget can take the place of the last one in the same change of the page.
      queueMicrotask(() => endProgram(program));
    };
    return {
      leave,
      async open(draw) {
        program.parts ??= program.start(draw);
        const { openWidget: begin, changeWidget, closeWidget } = await program.parts;
        if (widgets.get(node) === widget && !program.isOver) {
          widget.shown = shownBy(node);
          begin(name);
          if (!hasFailed) return { update: () => changeWidget(name), remove: () => { leave(); closeWidget(name); } };
        }
        leave();
        return {};
      },
    };
  }

  // Ends a program that draws nothing any more.
  function endProgram(program) {
    if (program.shown.size > 0 || programs.get(program.module) !== program) return;
    programs.delete(program.module);
    program.parts?.then((parts) => parts.remove?.(), () => {});
  }

  // A widget that fails stays as it is, with the attribute `data-failed`, and the rest of the page goes on, also the parts
  // that it had to place.
  function failWidget(node, widget, problem) {
    console.error(`The widget ${widget.module} failed.`, problem);
    if (widgets.get(node) !== widget) return;
    node.removeAttribute('data-loading');
    node.setAttribute('data-failed', '');
    for (const part of known.get(node).children) if (!part.isConnected) node.insertBefore(part, null);
  }

  function updateWidget(node, widget) {
    const shown = shownBy(node);
    if (widget.shown === shown) return;
    widget.shown = shown;
    widget.parts.update?.(JSON.parse(node.getAttribute('value')));
  }

  // Removes and updates the widgets that a change of the page took away or changed, and opens the new ones. A page can have
  // thousands of widgets, so nothing here goes through all of them.
  function settleWidgets() {
    for (const node of gone) {
      gone.delete(node);
      endWidget(node);
    }
    for (const node of touched) {
      touched.delete(node);
      const widget = widgets.get(node);
      if (widget?.module === undefined) continue;
      if (widget.module !== node.getAttribute('module')) {
        endWidget(node);
        node.replaceChildren();
        node.removeAttribute('data-failed');
        node.setAttribute('data-loading', '');
        addWidget(node);
      } else if (widget.parts) {
        attempt(node, widget, () => updateWidget(node, widget));
      }
    }
    openWidgets();
  }

  function addWidget(node) {
    widgets.set(node, {});
    unopened.add(node);
  }

  function endWidget(node) {
    const widget = widgets.get(node);
    if (!widget) return;
    widgets.delete(node);
    unopened.delete(node);
    attempt(node, widget, () => widget.parts?.remove?.());
  }

  function attempt(node, widget, task) {
    try {
      task();
    } catch (problem) {
      failWidget(node, widget, problem);
    }
  }

  // Opens the widgets that have a place in the document. The module of another widget can give it to them later, with their part.
  function openWidgets() {
    for (const node of unopened) {
      if (!node.isConnected) continue;
      unopened.delete(node);
      const widget = widgets.get(node);
      widget.module = node.getAttribute('module');
      openWidget(node, widget);
    }
  }

  // Does it once for all the modules that place something at the same time.
  function openWidgetsSoon() {
    if (opensSoon || unopened.size === 0) return;
    opensSoon = true;
    queueMicrotask(() => {
      opensSoon = false;
      openWidgets();
    });
  }

  // The widgets in a node that the page does not have any more.
  function forgetWidgets(node) {
    if (widgets.has(node)) gone.add(node);
    for (const child of known.get(node).children ?? []) forgetWidgets(child);
  }

  // What the person writes, also in a field that answers to nothing.
  for (const name of ['input', 'change', ...EARLY]) hearAll(name);
  // Puts what the parts around the page say in the document. The last one counts for the title and for each attribute.
  function settleAround() {
    for (const part of around) if (!isKept(part)) around.delete(part);
    const parts = [...around].map((part) => [pathOf(part), part]).sort(([first], [second]) => comparePaths(first, second)).map(([, part]) => part);
    const children = parts.flatMap((part) => known.get(part).children);
    title = children.findLast((node) => node.localName === 'title')?.textContent ?? null;
    if (title !== null) document.title = title;

    const wanted = children.filter((node) => node.localName !== 'title');
    for (const node of [...inHead, ...headWritten.splice(0)]) if (!wanted.includes(node)) node.remove();
    for (const node of wanted) if (!node.isConnected) document.head.append(node);
    inHead = wanted;

    const own = new Map(parts.flatMap((part) => part.getAttributeNames().map((name) => [name, part.getAttribute(name)])));
    // It is for the first answer of the server.
    own.delete('status');
    const attributes = new Map([...language === null ? [] : [['lang', language]], ...own]);
    const before = documentElement.getAttribute(FROM_PAGE)?.split(' ') ?? [];
    for (const name of before) if (!attributes.has(name)) documentElement.removeAttribute(name);
    for (const [name, value] of attributes) {
      if ((given.get(name) ?? documentElement.getAttribute(name)) === value) continue;
      if (name === 'style') documentElement.style.cssText = value;
      else documentElement.setAttribute(name, value);
    }
    if (attributes.get('lang') !== given.get('lang')) for (const node of root.querySelectorAll('time[moment]')) undated.add(node);
    given = attributes;
    const names = [...own.keys()].join(' ');
    if (names !== before.join(' ')) documentElement.setAttribute(FROM_PAGE, names);
  }

  // Writes the moments that are new.
  function writeMoments() {
    for (const node of undated) {
      const moment = node.getAttribute('moment');
      if (moment !== null) node.textContent = momentText(Number(moment), node.getAttribute('format'), node.closest('[lang]')?.getAttribute('lang') ?? given.get('lang'));
    }
    undated.clear();
  }

  // Writes the time that is left in each countdown, tells the page about the ones that ended, and waits for the next change.
  function tick() {
    clearTimeout(ticking);
    const now = performance.now() + behind;
    const over = [];
    let next = Infinity;
    for (const [node, passed] of countdowns) {
      if (!isKept(node)) {
        countdowns.delete(node);
        continue;
      }
      const until = Number(node.getAttribute('until'));
      const left = Math.max(until - now, 0);
      const text = timeText(Math.ceil(left / 1000), node.getAttribute('units'));
      if (node.textContent !== text) node.textContent = text;
      if (left > 0) next = Math.min(next, left % 1000 || 1000);
      else if (passed !== until && node.isConnected) over.push([node, until]);
    }
    if (next < Infinity) ticking = setTimeout(tick, Math.max(next, TICK));
    for (const [node, until] of over) {
      countdowns.set(node, until);
      node.dispatchEvent(new Event('ended'));
    }
  }

  root.addEventListener('compositionstart', () => { composing = true; }, open);
  root.addEventListener('compositionend', () => { composing = false; settle(); }, open);

  return {
    // The last version that the page got.
    get version() { return version; },

    // The number of the last event that the program worked through, and the one of the last event that did not happen by itself.
    get answered() { return answered; },
    get meant() { return meant; },

    // The title that the page gives to the tab, or null.
    get title() { return title; },

    receive(message) {
      if (message.unanswered !== undefined) {
        console.warn(`The program has no answer to the event ${message.unanswered}: the page changed before, or a widget sent a value of another type.`);
        return;
      }
      // The program sends a version again when it does not know whether it arrived. A message about an address has none.
      if (!(message.version > version)) return;
      const isFirst = version === 0;
      const focused = document.activeElement;
      hideWaits();
      if (message.children !== undefined) {
        moving = true;
        try {
          if (isFirst) known.get(root).children = takeChildren(root, message.children.map(({ added }) => added));
          else setChildren(root, message.children, known.get(root).children);
          settleAround();
          writeMoments();
          if (chosen === null && focused !== root && root.contains(focused)) chosen = focused;
          if (chosen !== document.activeElement) chosen?.focus();
          chosen = null;
        } finally {
          moving = false;
        }
      }
      version = message.version;
      answered = message.answered;
      over = showWaits();
      overAt = performance.now();
      if (isFirst) {
        tellTouched();
        for (const event of early.splice(0)) hear(event);
        // The styles and the tests of a site can know that the page answers now.
        root.setAttribute('data-joined', '');
      }
      settle();
      // The field got the focus from the page or from a dialog that opened, or from the browser before this script ran.
      const active = document.activeElement;
      if (active?.hasAttribute('autoselect') && (active !== focused || (written.has(active) && !isTouched(active)))) active.select();
      written.clear();
      send({ drawn: version });
      if (countdowns.size > 0) tick();
      if (waiting !== null && answered === sent) tell(waiting);
      settleWidgets();
    },

    // Says how far `performance.now()` is behind the time of the server.
    setClock(milliseconds) {
      behind = milliseconds;
      tick();
    },

    // The program sends the person to another address, which can be the answer to a press. What waited for it goes on waiting until
    // the page of that address is there, so nobody presses it again on the way.
    goOnWaiting(isToDocument) {
      leaves ||= isToDocument;
      if (performance.now() - overAt < RIGHT_AFTER) for (const [node, button] of over) if (!waits.has(node)) startWait(node, button, answered);
      over = [];
      setTimeout(() => {
        leaves = false;
        hideWaits();
        showWaits();
      }, WAY);
    },

    // Leaves `root` empty, for another page.
    close() {
      open.abort();
      for (const { hush } of waits.values()) hush();
      waits.clear();
      clearTimeout(ticking);
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== boxes);
      root.replaceChildren();
      forgetWidgets(root);
      known.get(root).children = [];
      settleWidgets();
      // What is around the page stays until the next one says something else.
      for (const node of inHead) node.setAttribute(FROM_PAGE, '');
    },
  };
}

// Connects a page with the program that serves it (`server.espuki`). When the connection ends or gives nothing any more, the element of
// the whole document has the attribute `data-disconnected` until the page is back. The program keeps the page for some minutes, and
// after that, or when the program started again, a new page opens at the same address. The attribute `data-unanswered` says then that
// nobody knows whether the program did the last thing that the person asked for, until it answers something in the new page.
export function connect(root) {
  const { document, history, location } = globalThis;
  const siteTitle = root.getAttribute('data-title');
  const limit = Number(root.getAttribute('data-uploads'));
  const here = () => location.pathname + location.search;
  let source = null;
  let retry = 0;
  // The page that the program started for the document.
  let session = root.getAttribute('data-session') ?? '';
  // The number of the last address where the program sent the person.
  let destination = 0;
  // The messages that the program may not have, and how many it had before them.
  let messages = [];
  let delivered = 0;
  let sending = false;
  // Whether the server believes that nobody looks at the page.
  let isHidden = false;
  // Whether there is no connection, and since when.
  let isLost = false;
  let lostAt = 0;
  // How long an answer can take now, and the waits for the next word of the server, and for the next one in the open request.
  let patience = PATIENCE;
  let quiet = 0;
  let silence = 0;
  // The files on their way.
  const uploads = new Set();
  let shown = here();
  // The address whose page the person has not seen yet: a new one shows its start.
  let opening = null;
  // Whether the browser started to load another document in the place of this one.
  let isLeaving = false;
  // It keeps what the person does until the first version arrives.
  let page = openPage(root, send, upload);

  // The connection is gone, or looks like it. The page tries another one until the program is back. One that nobody looks at only has
  // to be back before the program forgets it.
  function lose() {
    if (!isLost) lostAt = performance.now();
    isLost = true;
    document.documentElement.setAttribute('data-disconnected', '');
    leave();
    // Not all the browsers at the same time, after the program starts again.
    retry = setTimeout(open, (document.hidden ? QUIET : 500) + Math.random() * 1000);
  }

  // Ends the request that stays open, with everything that waits for it.
  function leave() {
    source?.close();
    for (const wait of [retry, quiet, silence]) clearTimeout(wait);
  }

  // The server gave a sign of life. Somebody who looks at the page wants to know when there is no other one.
  function hear() {
    clearTimeout(quiet);
    if (!isLost && !document.hidden) quiet = setTimeout(deliver, QUIET, true);
  }

  // The same for the request that stays open.
  function hearChanges() {
    clearTimeout(silence);
    silence = setTimeout(lose, SILENCE);
    hear();
  }

  // The next answer can take a few times as long as the last one, and longer when that one did not come: a slow network looks the same.
  function expect(time) {
    patience = Math.min(Math.max(PATIENCE, time), LONGEST);
  }

  // Sends something to the server and gives the status of the answer, or 0 when none came in time.
  async function post(path, body) {
    const { size } = new Blob([body]);
    // The program ends the connection of a larger one, which looks like a network that fails.
    if (size > REQUEST_SIZE) return 413;
    const extra = size / SPEED;
    const signal = AbortSignal.timeout(Math.ceil(patience + extra));
    const start = performance.now();
    try {
      const { status } = await fetch(path, { method: 'POST', body, signal });
      expect(3 * (performance.now() - start - extra));
      return status;
    } catch ({ name }) {
      // The network ends requests at any time.
      if (name === 'TimeoutError') expect(2 * patience);
      return 0;
    }
  }

  // One request at a time, so that the messages arrive in their order. A request that failed goes again once there is a connection: the
  // program knows how many messages it has, so it does not matter whether the first one arrived. Without a message, a request can still
  // ask whether the page is there, or say whether somebody looks at it.
  async function deliver(isQuestion = false) {
    const { hidden } = document;
    if (sending || isLost || session === '' || (messages.length === 0 && hidden === isHidden && !isQuestion)) return;
    sending = true;
    const [to, connection] = [session, source];
    const lines = [];
    for (let size = 0; lines.length < messages.length && size < MESSAGES_SIZE; size += lines.at(-1).length) lines.push(JSON.stringify(messages[lines.length]));
    const count = lines.length;
    const status = await post(`/events/${to}?after=${delivered}&hidden=${hidden}`, lines.join('\n'));
    sending = false;
    if (to === session) {
      // The program says 408 when only a part of the request came in time.
      if (status === 0 || status === 408 || status >= 500) {
        // The page can have another connection already, and the request was still in the one before.
        if (connection !== source) deliver();
        else if (!isLost) lose();
        return;
      }
      hear();
      messages.splice(0, count);
      delivered += count;
      isHidden = hidden;
      if (status >= 400) {
        // The program does not know something that the person did, so what the page shows can be wrong. The page can also have
        // ended (410), as when the browser became another visitor in another tab or lost its cookie.
        if (status !== 410) console.error(`The program refused what the page said, with the status ${status}. A new page opens.`);
        startAgain();
      }
    }
    deliver();
  }

  function send(message) {
    messages.push(message);
    deliver();
  }

  // Somebody looks at the page again or stops, or the browser found a network or lost it.
  function look() {
    if (isLost && !document.hidden) open();
    else deliver(!document.hidden);
  }

  function upload(file, told) {
    if (file.size > limit) return { refused: limit === 0 ? 'failed' : 'large' };
    return new Promise((resolve) => {
      const request = new XMLHttpRequest();
      request.open('POST', `/files/${session}`);
      request.upload.addEventListener('progress', ({ loaded }) => told(file.size === 0 ? 1 : loaded / file.size));
      request.addEventListener('loadend', () => {
        uploads.delete(request);
        if (request.status === 200) resolve({ id: request.responseText });
        else resolve({ refused: request.status === 413 ? 'large' : 'failed' });
      });
      uploads.add(request);
      request.send(file);
    });
  }

  // Tells the program the address when it is another one. A change of what follows `#` is of the browser only.
  function visit() {
    if (here() === shown) return;
    shown = here();
    send({ visited: shown });
  }

  // Loads an address as the new visitor that the program made of this browser. Its cookie comes with the answer to a request, which
  // goes again until there is one, because the page has nothing more to do.
  async function becomeNewVisitor(address, of = session) {
    const status = await post(`/visitor/${of}`, '');
    if (status === 0 || status >= 500) {
      setTimeout(() => becomeNewVisitor(address, of), 1000);
      return;
    }
    const url = new URL(address, location.href);
    const [wanted, current] = [url.href, location.href].map((href) => href.split('#')[0]);
    if (wanted !== current) {
      location.replace(url.href);
    } else {
      // Another place of the same address would not load it.
      history.replaceState(null, '', url.href);
      location.reload();
    }
  }

  // Goes to an address: inside the page when it is one of the site, or as any link otherwise. It can take the place of the
  // current one in the history.
  function goTo(address, replaces = false, isAnswer = false) {
    const url = new URL(address, location.href);
    if (url.origin !== location.origin) {
      if (isAnswer) page.goOnWaiting(true);
      location[replaces ? 'replace' : 'assign'](url.href);
    } else if (url.href !== location.href) {
      history[replaces ? 'replaceState' : 'pushState'](null, '', url.href);
      opening = url;
      if (isAnswer && here() !== shown) page.goOnWaiting(false);
      visit();
    }
  }

  function followLink(event) {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.('a[href]');
    if (!link || link.target || link.hasAttribute('download')) return;
    const url = new URL(link.href, location.href);
    // The browser opens files, other sites and other places of this page.
    if (url.origin !== location.origin || /\.[^/]*$/.test(url.pathname) || (url.pathname + url.search === here() && url.hash)) return;
    event.preventDefault();
    goTo(url.href);
  }

  // The document can be about to go away for another one, as for an address that makes a new visitor of the browser, and loading
  // this one again would stop that.
  function loadAgain() {
    setTimeout(() => location.reload(), isLeaving ? 10_000 : 0);
  }

  function receive(message) {
    if (message.address !== undefined) {
      // The program sends it again when the browser comes back.
      const isNew = message.number > destination;
      destination = Math.max(destination, message.number);
      if (isNew && message.way === 'newVisitor') {
        page.goOnWaiting(true);
        becomeNewVisitor(message.address);
      } else if (isNew) goTo(message.address, message.way === 'replacement', true);
      return;
    }
    if (message.missing) {
      // The server says what it has there.
      loadAgain();
      return;
    }
    if (message.stranger) {
      // The cookie of the page ended or the person deleted it, and a document brings another one. A browser that takes no cookies
      // never joined a page, and would load documents for ever.
      leave();
      if (root.hasAttribute('data-joined')) {
        loadAgain();
      } else {
        document.documentElement.setAttribute('data-disconnected', '');
        console.error('The page needs the cookie of its site, and the browser did not keep it.');
      }
      return;
    }
    page.receive(message);
    if (page.meant > 0 && page.answered >= page.meant) document.documentElement.removeAttribute('data-unanswered');
    if (page.title === null) {
      const heading = root.querySelector('h1')?.textContent;
      document.title = heading && heading !== siteTitle ? `${heading} - ${siteTitle}` : siteTitle;
    }
    if (opening !== null && message.children !== undefined) {
      const place = opening.hash && document.getElementById(decodeURIComponent(opening.hash.slice(1)));
      if (place) place.scrollIntoView();
      else globalThis.scrollTo(0, 0);
      opening = null;
    }
  }

  // The browser would open the same address again after an interruption, and the version is another one then.
  function open() {
    leave();
    const start = performance.now();
    silence = setTimeout(() => { expect(2 * patience); lose(); }, patience);
    const at = here();
    if (page.version === 0) shown = at;
    const place = new URLSearchParams({ at, session, version: page.version });
    source = new EventSource(`/changes?${place}`);
    // What the server says about the time takes a while to arrive, so the largest difference of a connection is the best one. The
    // countdowns are never ahead of the server.
    let behind = -Infinity;
    source.addEventListener('time', ({ data }) => {
      behind = Math.max(behind, Number(data) - performance.now());
      page.setClock(behind);
      hearChanges();
    });
    source.addEventListener('session', ({ data }) => {
      expect(3 * (performance.now() - start));
      // The server gave up on a file that stopped for so long, and the browser can wait for its answer much longer.
      if (isLost && performance.now() - lostAt > FILE_TIME) for (const request of uploads) request.abort();
      isLost = false;
      // The server takes a new connection for one of a page that somebody looks at.
      isHidden = false;
      if (data !== session) {
        if (page.answered < page.meant) document.documentElement.setAttribute('data-unanswered', '');
        session = data;
        messages = [];
        delivered = 0;
        destination = 0;
        shown = at;
        // One that shows nothing yet can go on with another page of the program.
        if (page.version > 0) {
          page.close();
          page = openPage(root, send, upload);
        }
      }
      // The person can have followed a link meanwhile.
      visit();
      document.documentElement.removeAttribute('data-disconnected');
      hearChanges();
      deliver();
    });
    source.addEventListener('message', ({ data }) => { hearChanges(); receive(JSON.parse(data)); });
    source.addEventListener('error', lose);
  }

  function startAgain() {
    session = '';
    messages = [];
    open();
  }

  root.addEventListener('click', followLink);
  globalThis.addEventListener('popstate', visit);
  document.addEventListener('visibilitychange', look);
  for (const name of ['online', 'offline']) globalThis.addEventListener(name, look);
  globalThis.addEventListener('beforeunload', () => { isLeaving = true; });
  // The browser can keep a whole page and show it again with the button to go back, also after the person left their account.
  globalThis.addEventListener('pageshow', ({ persisted }) => { if (persisted) location.reload(); });
  open();
}

const page = globalThis.document?.getElementById('espuki-page');
if (page) connect(page);
