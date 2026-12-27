// Presses what waits for the answer to a press, as somebody in a hurry does, also with a network that fails:
//
//   node tests/waits.mjs <program built from tests/tools/waits.espuki>

import assert from 'node:assert/strict';
import { openBrowser, runApart, runTests, start } from './tools/browser.mjs';
import { findAll } from './tools/dom.mjs';

const [program, chosen] = process.argv.slice(2);
assert(program, 'Write the path of the program.');

const pause = (time) => new Promise((resolve) => { setTimeout(resolve, time); });
let origin;
let entrance;

async function openShop(meanwhile) {
  const browser = openBrowser(origin);
  await browser.ask(entrance);
  const tab = await browser.openTab('/', meanwhile);
  const { document } = globalThis;
  const named = (id) => document.getElementById(id);
  return {
    ...tab,
    browser,
    named,
    seeds: () => tab.all('h1')[0].textContent,
    waits: (id) => named(id).hasAttribute('data-waiting'),
    // What a screen reader hears.
    said: () => findAll(document.body, (node) => node.getAttribute?.('role') === 'status').map((node) => node.textContent),
    free: (id) => tab.until(() => !named(id).hasAttribute('data-waiting'), `the answer to ${id}`),
  };
}

const tests = {
  async 'should take one press until the program worked through it, show it and say it'() {
    const shop = await openShop();
    const buy = shop.named('buy');
    const content = [...buy.childNodes];
    buy.focus();
    for (let press = 0; press < 3; press += 1) assert.equal(buy.childNodes[0].parentNode.dispatch('click').defaultPrevented, press > 0);
    assert.deepEqual([buy.textContent, shop.waits('buy'), buy.getAttribute('aria-disabled')], ['Buying...', true, 'true']);
    assert.deepEqual(shop.said(), ['']);
    await shop.until(() => shop.said()[0] === 'Buying...', 'a screen reader hears the words');
    assert.equal(globalThis.document.activeElement, buy);
    assert.equal(shop.seeds(), 'Seeds 0');
    await shop.free('buy');
    assert.deepEqual([shop.seeds(), buy.textContent, buy.getAttribute('aria-disabled')], ['Seeds 1', 'Buy 0', null]);
    assert.deepEqual([buy.childNodes, shop.said()], [content, []]);
    await pause(400);
    assert.equal(shop.seeds(), 'Seeds 1');
    buy.dispatch('click');
    await shop.free('buy');
    assert.equal(shop.seeds(), 'Seeds 2');
  },

  async 'should end when nothing on the page changed, and say nothing without words'() {
    const shop = await openShop();
    const look = shop.named('look');
    look.dispatch('click');
    assert.deepEqual([look.textContent, look.getAttribute('aria-disabled'), shop.said()], ['Look', 'true', []]);
    await shop.free('look');
    assert.equal(look.getAttribute('aria-disabled'), 'false');
  },

  async 'should keep the drawing of a button without words'() {
    const shop = await openShop();
    const icon = shop.named('icon');
    icon.dispatch('click');
    assert.deepEqual([shop.waits('icon'), icon.childNodes[0].localName], [true, 'svg']);
    await shop.until(() => shop.said()[0] === 'Turning the page...', 'a screen reader hears the words');
    await shop.free('icon');
  },

  async 'should take every press of what does not wait, and change what waits meanwhile'() {
    const shop = await openShop();
    const [buy, step] = [shop.named('buy'), shop.named('step')];
    // The answer to the first one arrives while the button waits.
    for (let press = 0; press < 3; press += 1) step.dispatch('click');
    buy.dispatch('click');
    step.dispatch('click');
    buy.dispatch('click');
    await shop.until(() => step.textContent !== '0', 'the first press');
    assert.deepEqual([shop.waits('buy'), buy.textContent], [true, 'Buying...']);
    await shop.free('buy');
    await shop.until(() => step.textContent === '4', 'the last press');
    assert.deepEqual([shop.seeds(), buy.textContent, buy.childNodes[0].localName], ['Seeds 1', 'Buy 4', 'strong']);
  },

  async 'should hold back a link and a form, which shows the words in the button that sent it'() {
    const shop = await openShop();
    const follow = shop.named('follow');
    for (let press = 0; press < 2; press += 1) assert.equal(follow.dispatch('click').defaultPrevented, true);
    assert.deepEqual([follow.textContent, shop.browser.outside, shop.entries()], ['Following...', [], ['/']]);
    await shop.free('follow');
    assert.equal(shop.named('place').textContent, 'followed');
    const [form] = shop.all('form');
    const send = shop.named('send');
    const notes = () => shop.all('li').map((note) => note.textContent);
    for (let press = 0; press < 2; press += 1) assert.equal(form.dispatch('submit', { submitter: send }).defaultPrevented, true);
    assert.deepEqual([send.textContent, shop.waits('send'), form.hasAttribute('data-waiting'), form.hasAttribute('aria-disabled')], ['Sending...', true, true, false]);
    // The person can write meanwhile.
    shop.type(shop.all('input')[0], 'a');
    await shop.free('send');
    await shop.until(() => notes().length === 2, 'what the person wrote');
    assert.deepEqual([notes(), send.textContent, form.hasAttribute('data-waiting')], [['sent', 'a'], 'Send', false]);
    // The key Enter in a form without a button sends it too.
    form.dispatch('submit');
    assert.deepEqual([send.textContent, form.hasAttribute('data-waiting')], ['Send', true]);
    await shop.until(() => !form.hasAttribute('data-waiting'), 'the answer to the form');
  },

  async 'should end once when the network loses the press or the answer'() {
    const shop = await openShop();
    const { ask, network, streams } = shop.browser;
    let lost = 0;
    network.send = async (path, options) => {
      lost += 1;
      if (lost === 1) throw new TypeError('The press got lost.');
      const answer = await ask(path, options);
      if (lost === 2) throw new TypeError('The answer to the message got lost.');
      return answer;
    };
    const buy = shop.named('buy');
    buy.dispatch('click');
    await pause(700);
    assert.deepEqual([shop.waits('buy'), shop.seeds()], [true, 'Seeds 0']);
    await shop.until(() => lost === 2, 'the second time');
    // The connection with the new page ends before that arrives.
    streams.at(-1).cut();
    buy.dispatch('click');
    await shop.free('buy');
    await pause(1200);
    assert.equal(shop.seeds(), 'Seeds 1');
  },

  async 'should not stay blocked when the page ends meanwhile'() {
    const shop = await openShop();
    shop.named('fail').dispatch('click');
    await shop.until(() => shop.said()[0] === 'Failing...', 'a screen reader hears the words');
    const before = shop.browser.streams.length;
    await shop.until(() => shop.browser.streams.length > before && shop.browser.streams.at(-1).hasPage, 'a new page');
    assert.deepEqual([shop.waits('fail'), shop.said()], [false, []]);
    shop.named('buy').dispatch('click');
    await shop.free('buy');
    assert.equal(shop.seeds(), 'Seeds 1');
  },

  async 'should go on waiting while the browser goes to the address of the answer'() {
    const shop = await openShop();
    const leave = shop.named('leave');
    const { ask, network } = shop.browser;
    let arrive;
    const visited = new Promise((resolve) => { arrive = resolve; });
    let go;
    const held = new Promise((resolve) => { go = resolve; });
    network.send = async (path, options) => {
      if (options.body.includes('"visited"')) { arrive(); await held; }
      return ask(path, options);
    };
    leave.dispatch('click');
    await visited;
    assert.deepEqual([shop.waits('leave'), shop.entries(), shop.named('place').textContent], [true, ['/', '/left'], '']);
    go();
    await shop.free('leave');
    assert.equal(shop.named('place').textContent, 'left');
    // Another site takes a while to answer, and the browser can also stay.
    const pay = shop.named('pay');
    pay.dispatch('click');
    await shop.until(() => shop.browser.outside.length === 1, 'the browser goes to the other site');
    const since = performance.now();
    await pause(500);
    pay.dispatch('click');
    assert.deepEqual([shop.waits('pay'), pay.textContent], [true, 'Paying...']);
    for (const end = since + 8000; shop.waits('pay') && performance.now() < end;) await pause(50);
    assert(performance.now() - since > 4500 && performance.now() - since < 6000);
    assert.deepEqual([pay.textContent, shop.browser.outside], ['Pay', ['https://pay.example.com/']]);
  },

  async 'should say the words inside the dialog that is open'() {
    const shop = await openShop();
    shop.named('ask').dispatch('click');
    await shop.until(() => shop.all('dialog').length === 1, 'the dialog');
    shop.named('delete').dispatch('click');
    assert.equal(shop.all('dialog')[0].childNodes.at(-1).getAttribute('role'), 'status');
    await shop.until(() => shop.all('dialog').length === 0, 'the dialog goes away');
    assert.deepEqual(shop.said(), []);
  },

  async 'should take one of the presses from before the script had the page'() {
    const press = async ({ root }) => { setTimeout(() => { for (let turn = 0; turn < 2; turn += 1) globalThis.document.getElementById('buy').dispatch('click'); }, 0); };
    const shop = await openShop(press);
    await shop.until(() => shop.seeds() === 'Seeds 1' && !shop.waits('buy'), 'the answer');
    await pause(400);
    assert.equal(shop.seeds(), 'Seeds 1');
  },
};

// Each test has a browser of its own, because only the last one has the address and the history.
if (chosen) {
  const { line, stop } = await start(program, 'https://pay.example.com/');
  const address = new URL(line.replace('Open ', ''));
  origin = address.origin;
  entrance = address.pathname + address.search;
  const hasPassed = await runTests({ [chosen]: tests[chosen] });
  stop();
  process.exit(hasPassed ? 0 : 1);
}
process.exit(await runApart(tests) ? 0 : 1);
