// Uses the page of `tests/tools/lines.espuki` as a person does, with `client.js` and a DOM without a browser:
//
//   node tests/client.mjs <program built from tests/tools/lines.espuki>

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { openPage } from '../client.js';
import { all, find, findAll, openDocument, until as waitUntil } from './tools/dom.mjs';

const program = process.argv[2];
assert(program, 'Write the path of the program.');

// A page with its program. The messages can wait on both ways, as in a slow connection.
function open() {
  const root = openDocument();
  const child = spawn(program, { stdio: ['pipe', 'pipe', 'inherit'] });
  const status = new Promise((resolve) => { child.on('exit', resolve); });
  const given = [];
  const arrived = [];
  let held = false;
  let last = 0;
  let answered = 0;
  const page = openPage(root, (message) => {
    if (message.event) last = message.event.number;
    given.push(message);
    child.stdin.write(`${JSON.stringify(message)}\n`);
  });
  const receive = (message) => { answered = message.answered ?? answered; page.receive(message); };
  createInterface({ input: child.stdout }).on('line', (line) => {
    if (held) arrived.push(JSON.parse(line));
    else receive(JSON.parse(line));
  });
  const until = (isTrue, what) => waitUntil(root, isTrue, what);
  const named = (name, place = 0) => all(root, name)[place];
  return {
    root,
    given,
    named,
    until,
    settled: () => until(() => root.childNodes.length > 0 && answered === last, 'the program answers'),
    hold: () => { held = true; },
    free: () => { held = false; for (const message of arrived.splice(0)) receive(message); },
    type(text) { const field = named('input'); field.focus(); field.value = text; return field.dispatch('input'); },
    escape: () => named('input').dispatch('keydown', { key: 'Escape', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false }),
    async end() { child.stdin.end(); assert.equal(await status, 0); },
  };
}

const tests = {
  async 'should show the page and answer to clicks'() {
    const page = open();
    await page.settled();
    assert.equal(page.named('span').textContent, 'Write <b>');
    assert.equal(page.named('h1').textContent, 'Tasks: 2');
    assert.equal(page.named('input', 1).checked, true);
    page.named('button', 1).dispatch('click');
    await page.settled();
    assert.equal(page.named('h1').textContent, 'Tasks: 1');
    assert.equal(page.named('span').textContent, 'Read');
    page.named('button', 1).childNodes[0].parentNode.dispatch('click');
    await page.settled();
    assert.equal(page.named('ul'), undefined);
    assert.equal(page.named('p').textContent, 'Nothing to do.');
    await page.end();
  },

  async 'should keep the elements of a list and the focus when its items move'() {
    const page = open();
    await page.settled();
    const [first, second] = [page.named('li', 0), page.named('li', 1)];
    const up = page.named('button', 2);
    up.focus();
    up.dispatch('click');
    await page.settled();
    assert.equal(page.named('li', 0), second);
    assert.equal(page.named('li', 1), first);
    assert.equal(document.activeElement, up);
    await page.end();
  },

  async 'should not change what a person types when an answer comes late'() {
    const page = open();
    await page.settled();
    page.hold();
    page.type('Pai');
    page.type('Paint');
    page.free();
    assert.equal(page.named('input').value, 'Paint');
    await page.settled();
    assert.equal(page.named('input').value, 'Paint');
    await page.end();
  },

  async 'should take back a text that the program does not accept'() {
    const page = open();
    await page.settled();
    page.type('0123456789');
    await page.settled();
    page.type('0123456789a');
    await page.settled();
    assert.equal(page.named('input').value, '0123456789');
    await page.end();
  },

  async 'should add a task and empty the field when the form is sent'() {
    const page = open();
    await page.settled();
    page.type('Paint');
    assert.equal(page.named('form').dispatch('submit').defaultPrevented, true);
    await page.settled();
    assert.equal(page.named('h1').textContent, 'Tasks: 3');
    assert.equal(page.named('span', 2).textContent, 'Paint');
    assert.equal(page.named('input').value, '');
    await page.end();
  },

  async 'should set the box as the program says when the person changes it'() {
    const page = open();
    await page.settled();
    const box = page.named('input', 2);
    box.checked = true;
    box.dispatch('change');
    await page.settled();
    assert.equal(page.named('li', 1).attributes.get('class'), 'task done');
    assert.equal(box.checked, true);
    await page.end();
  },

  async 'should make the parts of drawings and formulas in their namespaces'() {
    const page = open();
    await page.settled();
    page.escape();
    await page.settled();
    assert.equal(page.named('circle').namespaceURI, 'http://www.w3.org/2000/svg');
    assert.equal(page.named('circle').attributes.get('stroke-width'), '2');
    assert.equal(page.named('mi').namespaceURI, 'http://www.w3.org/1998/Math/MathML');
    assert.equal(page.named('form').namespaceURI, 'http://www.w3.org/1999/xhtml');
    await page.end();
  },

  async 'should give the program the value of the option that a person chooses'() {
    const page = open();
    await page.settled();
    const select = page.named('select');
    assert.deepEqual(select.childNodes.map((option) => option.textContent), ['Write <b>', 'Read']);
    select.value = '1';
    select.dispatch('change');
    await page.settled();
    assert.equal(page.named('span').textContent, 'Read');
    // An option that the list does not have.
    const { warn } = console;
    const said = [];
    console.warn = (problem) => said.push(problem);
    page.named('select').value = '7';
    page.named('select').dispatch('change');
    await page.until(() => said.length === 1, 'the program refuses the option');
    console.warn = warn;
    assert.equal(page.named('span').textContent, 'Read');
    await page.end();
  },

  async 'should mark the element that opened a dialog until the last dialog in its place closes'() {
    const page = open();
    await page.settled();
    const withId = (id) => find(page.root, (node) => node.attributes?.get('id') === id);
    const marked = () => findAll(page.root, (node) => node.attributes?.has('data-opener'));
    const show = withId('show');
    show.dispatch('click');
    await page.settled();
    assert.equal(page.named('dialog').open, true);
    assert.deepEqual(marked(), [show]);
    withId('next').dispatch('click');
    await page.settled();
    assert.equal(page.named('dialog').textContent, 'Dialog 2');
    assert.deepEqual(marked(), [show]);
    // The key Escape: the browser closes the dialog and says so.
    page.named('dialog').close();
    page.named('dialog').dispatch('close', { bubbles: false });
    await page.settled();
    assert.equal(page.named('dialog'), undefined);
    assert.deepEqual(marked(), []);
    await page.end();
  },

  async 'should show what the program does later by itself'() {
    const page = open();
    await page.settled();
    find(page.root, (node) => node.attributes?.get('id') === 'later').dispatch('click');
    await page.until(() => page.named('h1').textContent === 'Tasks: 3', 'the later task');
    await page.end();
  },

  async 'should get only the newest version when the browser is slow'() {
    const page = open();
    await page.settled();
    page.hold();
    for (const text of ['a', 'ab', 'abc', 'abcd']) page.type(text);
    page.named('form').dispatch('submit');
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    page.free();
    await page.settled();
    assert.equal(page.named('h1').textContent, 'Tasks: 3');
    assert.equal(page.named('span', 2).textContent, 'abcd');
    assert(page.given.filter(({ drawn }) => drawn).length <= 4, 'it drew the versions between');
    await page.end();
  },

  // A person who does anything at any time, also before the program answers.
  async 'should show every task once after many events in any order'() {
    const seed = Number(process.env.SEED ?? Date.now() % 1_000_000);
    let state = seed;
    const random = (limit) => { state = (state * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((state / 2_147_483_648) * limit); };
    const page = open();
    await page.settled();
    for (let turn = 0; turn < 300; turn += 1) {
      const buttons = all(page.root, 'button');
      const choice = random(10);
      if (choice < 4) {
        page.type(['a', 'b c', '<i>', 'á', ''][random(5)]);
        page.named('form').dispatch('submit');
      } else if (choice < 5) {
        page.escape();
      } else {
        buttons[random(buttons.length)].dispatch('click');
      }
      if (random(3) === 0) await page.settled();
    }
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    await page.settled();
    const drawn = page.given.filter(({ drawn: version }) => version).at(-1).drawn;
    assert(drawn > 20);
    assert.equal(page.named('h1').textContent, `Tasks: ${all(page.root, 'span').length}`, `seed ${seed}`);
    await page.end();
  },

  async 'should give a widget the values of the program and take the ones that it sends'() {
    const { calls } = await import('./files/list.js');
    calls.length = 0;
    const page = open();
    await page.settled();
    page.escape();
    await page.until(() => calls.length === 1, 'the module draws');
    assert.deepEqual(calls[0], ['draw', [{ id: 0, title: 'Write <b>', done: true }, { id: 1, title: 'Read', done: false }]]);
    const { send } = page.named('espuki-widget');
    send({ id: 1 });
    await page.until(() => calls.length === 2, 'the module gets the next value');
    assert.equal(calls[1][0], 'update');
    assert.equal(calls[1][1][1].done, true);
    page.escape();
    await page.until(() => calls.length === 3, 'the module goes away');
    assert.deepEqual(calls[2], ['remove']);
    send({ id: 1 });
    await page.settled();
    assert.equal(page.named('input', 2).checked, true);
    await page.end();
  },

  async 'should go on giving a widget its values while the person writes in a field that its module made'() {
    const { calls } = await import('./files/list.js');
    calls.length = 0;
    const page = open();
    await page.settled();
    page.escape();
    await page.until(() => calls.length === 1, 'the module draws');
    const widget = page.named('espuki-widget');
    const field = document.createElement('input');
    widget.insertBefore(field, null);
    field.focus();
    for (const id of [0, 1]) {
      field.value += 'a';
      field.dispatch('input');
      widget.send({ id });
      await page.until(() => calls.length === 2 + id, 'the module gets the next value');
    }
    assert.equal(field.value, 'aa');
    await page.end();
  },

  async 'should let a widget place parts of the page, which the program goes on changing'() {
    const { calls } = await import('./files/list.js');
    calls.length = 0;
    const page = open();
    await page.settled();
    page.type('frame');
    await page.until(() => page.named('article')?.childNodes.length === 3, 'the module places the parts');
    const boxes = () => (page.named('article')?.childNodes ?? []).map((box) => [box.getAttribute('data-has-part'), box.textContent]);
    assert.deepEqual(boxes(), [['true', 'Card Read'], ['true', 'Card Write <b> done'], ['false', '']]);
    // The widget inside a part opens once the part has a place.
    await page.until(() => calls.length === 1, 'the widget inside a part draws');
    assert.deepEqual(calls[0], ['draw', 'Write <b>']);

    const [read] = page.named('article').childNodes;
    const card = read.childNodes[0];
    all(card, 'button')[0].dispatch('click');
    await page.until(() => boxes()[0][1] === 'Card Read done', 'the program answers to an event inside a part');
    assert.equal(page.named('article').childNodes[0].childNodes[0], card);
    await page.until(() => calls.length === 2, 'the widget of the changed part draws');

    page.named('form').dispatch('submit');
    await page.until(() => page.named('article') === undefined, 'the widget goes away with its parts');
    assert.deepEqual(calls.slice(2).sort(), [['remove'], ['remove']]);
    page.type('frame');
    await page.until(() => boxes().length === 4, 'the new part arrives');
    assert.deepEqual(boxes()[0], ['true', 'Card frame']);
    // A part that arrives or goes while the widget is there.
    page.named('button', 1).dispatch('click');
    await page.until(() => boxes().length === 3, 'a part goes away');
    await page.end();
  },

  async 'should say that a widget waits for its module until that runs or fails'() {
    const page = open();
    await page.settled();
    // The modules are there at once, so this looks at the moment when the attribute goes away. A part has another widget inside.
    const { prototype } = page.root.constructor;
    const { removeAttribute } = prototype;
    const { error } = console;
    let taken = 0;
    prototype.removeAttribute = function remove(name) {
      if (name === 'data-loading' && this.hasAttribute(name) && this === page.named('espuki-widget')) taken += 1;
      removeAttribute.call(this, name);
    };
    console.error = () => {};
    // The last two fail: one when it draws, and one that is not there.
    for (const [place, [text, isOver]] of [
      ['frame', () => page.named('article')],
      ['fail', () => page.named('espuki-widget')?.hasAttribute('data-failed')],
      ['broken', () => page.named('espuki-widget')?.hasAttribute('data-failed')],
    ].entries()) {
      page.type(text);
      await page.until(isOver, `the module of ${text} is over`);
      assert.deepEqual([taken, page.named('espuki-widget').hasAttribute('data-loading')], [place + 1, false]);
      page.type('');
      await page.until(() => page.named('espuki-widget') === undefined, 'the widget goes away');
    }
    Object.assign(prototype, { removeAttribute });
    console.error = error;
    await page.end();
  },

  async 'should show the parts of a widget whose module fails'() {
    const { error } = console;
    console.error = () => {};
    const page = open();
    await page.settled();
    page.type('fail');
    await page.until(() => page.named('espuki-widget')?.hasAttribute('data-failed'), 'the module fails');
    console.error = error;
    assert.equal(page.named('espuki-widget').textContent, 'Card Write <b> doneCard Read');
    all(page.named('espuki-widget').childNodes[1], 'button')[0].dispatch('click');
    await page.until(() => page.named('espuki-widget').textContent === 'Card Write <b> doneCard Read done', 'the program answers');
    await page.end();
  },

  async 'should show the parts that a module did not place when it breaks later, and go on'() {
    const { error } = console;
    const problems = [];
    console.error = (...said) => problems.push(said);
    const page = open();
    await page.settled();
    page.type('late');
    await page.until(() => page.named('article'), 'the module places a part');
    const widget = page.named('espuki-widget');
    const problem = new Error('The module broke.');
    assert.equal(all(widget, 'p').length, 1);
    widget.fail(problem);
    assert.deepEqual([widget.hasAttribute('data-failed'), all(widget, 'p').length, problems], [true, 2, [['The widget frame.js failed.', problem]]]);
    all(all(widget, 'p')[1], 'button')[0].dispatch('click');
    await page.until(() => !widget.textContent.includes('done'), 'the program answers to the part');
    page.type('');
    await page.until(() => page.named('espuki-widget') === undefined, 'the widget goes away');
    // It says nothing about a widget that is not there any more.
    const before = page.root.childNodes[0].childNodes.length;
    widget.fail(problem);
    assert.equal(page.root.childNodes[0].childNodes.length, before);
    console.error = error;
    await page.end();
  },

  async 'should say what is wrong with a widget and go on'() {
    const problems = [];
    const { error, warn } = console;
    console.error = (problem) => problems.push(problem);
    console.warn = (problem) => problems.push(problem);
    const page = open();
    await page.settled();
    page.type('broken');
    await page.until(() => page.named('espuki-widget')?.hasAttribute('data-failed'), 'the widget without a module fails');
    page.escape();
    await page.until(() => page.named('espuki-widget')?.send, 'the other widget');
    page.named('espuki-widget').send({ id: '1' });
    await page.until(() => problems.length === 2, 'the browser says that the value is wrong');
    Object.assign(console, { error, warn });
    assert.match(problems[0], /The widget none\.js failed/);
    assert.match(problems[1], /no answer to the event message/);
    await page.settled();
    assert.equal(page.named('input', 2).checked, false);
    await page.end();
  },
};

// Each test has the document of the whole program, so they go one after the other.
for (const [name, run] of Object.entries(tests)) {
  await run();
  console.log(`passed ${name}`);
}
