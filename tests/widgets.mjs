// Counts how often the browser looks at the elements of a page with many widgets, because a time would change with the computer:
//
//   node tests/widgets.mjs <program built from tests/tools/many.espuki>

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { openBrowser, runTests, start } from './tools/browser.mjs';
import { counts } from './files/nothing.js';

const program = process.argv[2];
assert(program, 'Write the path of the program.');

// The modules of a site are at its address, and here they are files.
const files = new URL('files/', import.meta.url);
registerHooks({ resolve: (name, context, next) => next(/^file:\/\/\/\w+\.js$/.test(name) ? new URL(name.slice('file:///'.length), files).href : name, context) });

const { line, stop } = await start(program, fileURLToPath(files));
const address = new URL(line.replace('Open ', ''));
const pause = (time) => new Promise((resolve) => { setTimeout(resolve, time); });

// The looks at elements that each step needs, in a page with some widgets.
async function looksWith(count, place = '') {
  const browser = openBrowser(address.origin);
  await browser.ask(address.pathname + address.search);
  let looks = 0;
  const prototype = Object.getPrototypeOf(globalThis.document?.body ?? (await browser.openTab('/0')).root);
  const { getAttribute } = prototype;
  const node = Object.getPrototypeOf(prototype);
  const { get } = Object.getOwnPropertyDescriptor(node, 'isConnected');
  prototype.getAttribute = function count(name) { looks += 1; return getAttribute.call(this, name); };
  // It asks the nodes around it, which are not more looks.
  let isInside = false;
  Object.defineProperty(node, 'isConnected', {
    configurable: true,
    get() {
      if (isInside) return get.call(this);
      looks += 1;
      isInside = true;
      try { return get.call(this); } finally { isInside = false; }
    },
  });
  Object.assign(counts, { drawn: 0, updated: 0, removed: 0 });
  const result = {};
  const step = async (name, act, isDone) => {
    looks = 0;
    await act();
    for (const end = Date.now() + 10_000; !isDone();) {
      assert(Date.now() < end, `This did not happen: ${name} with ${count} widgets.`);
      await pause(5);
    }
    // What comes right after it counts too.
    await pause(50);
    result[name] = looks;
  };
  let tab;
  const press = (id) => () => globalThis.document.getElementById(id).dispatch('click');
  let last = 0;
  const { ask, network } = browser;
  network.send = (path, options) => { if (options.body.includes('"drawn"')) last += 1; return ask(path, options); };
  await step('first', async () => { tab = await browser.openTab(`/${count}${place}`); }, () => counts.drawn === count);
  await step('change', press('change'), () => counts.updated === 1);
  const before = last;
  await step('look', press('look'), () => last > before);
  await step('shorten', press('shorten'), () => counts.removed === count - 1);
  assert.deepEqual([counts.drawn, counts.updated, tab.all('espuki-widget').length], [count, 1, place === '' ? 1 : 2]);
  Object.assign(prototype, { getAttribute });
  Object.defineProperty(node, 'isConnected', { configurable: true, get });
  browser.close();
  return result;
}

async function shouldGrowWithTheWidgets(place) {
  const [few, many] = [await looksWith(50, place), await looksWith(400, place)];
  const shown = JSON.stringify({ few, many });
  // Eight times the widgets, and not 64 times the work.
  assert(many.first < few.first * 9, shown);
  assert(many.shorten < few.shorten * 9, shown);
  // The other widgets have nothing to do with a change of one, or with an answer without any.
  assert(many.change < few.change + 10 && many.look < few.look + 10, shown);
}

const tests = {
  'should not look at all the widgets of a page for each one': () => shouldGrowWithTheWidgets(''),
  'should not look at all of them for each one inside of another widget': () => shouldGrowWithTheWidgets('/inside'),
};

const hasPassed = await runTests(tests);
stop();
process.exit(hasPassed ? 0 : 1);
