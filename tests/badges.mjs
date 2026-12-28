// Uses a page in a real Chromium where one program in Espuki draws many widgets:
//
//   CHROMIUM=<path> node tests/badges.mjs <program built from tests/tools/badges.espuki>
//
// The folder of the program also has `badge.wasm` and `echo.wasm`, built from the files with these names in `tests/tools`, with their scripts.

import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runTests, start } from './tools/browser.mjs';
import { openBrowser } from './tools/chromium.mjs';

const program = process.argv[2];
assert(program, 'Write the path of the program.');
const folder = mkdtempSync(join(tmpdir(), 'espuki-html-'));
// In the second folder, the module of the badges is a program for only one widget.
const sites = await Promise.all(['badge', 'echo'].map((name) => {
  const files = join(folder, name);
  mkdirSync(files);
  copyFileSync(join(dirname(program), `${name}.js`), join(files, 'badge.js'));
  copyFileSync(join(dirname(program), `${name}.wasm`), join(files, `${name}.wasm`));
  return start(program, files);
}));
const browser = await openBrowser();

// A page that counts the programs that start, and the ones whose memory is not in use any more.
async function open({ line }, options = {}) {
  const page = await browser.page('about:blank', options);
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    globalThis.started = 0;
    globalThis.memories = [];
    const { instantiate } = WebAssembly;
    WebAssembly.instantiate = async (...given) => { started += 1; const made = await instantiate(...given); memories.push(new WeakRef(made)); return made; };` });
  await page.send('Page.navigate', { url: line.replace('Open ', '') });
  await page.until('document.querySelector("[data-joined]") !== null', 'the page');
  return page;
}
const write = (page, words) => page.run(`{ const field = document.querySelector('input'); field.value = ${JSON.stringify(words)}; field.dispatchEvent(new Event('input', { bubbles: true })); }`);
// What each badge shows, with `!` after the ones that failed.
const shown = '[...document.querySelectorAll("espuki-widget")].map((badge) => badge.innerText.replaceAll("\\n", " ") + (badge.hasAttribute("data-failed") ? "!" : "")).join(", ")';
const shows = (page, words) => page.until(`${shown} === ${JSON.stringify(words)}`, `the badges are ${words}`);
const started = (page) => page.run('started');
const problemsOf = ({ problems }) => problems.filter((problem) => !problem.includes('/favicon.ico')).join('\n');

const tests = {
  async 'should draw many widgets with one program, each one with its value, its part and its events'() {
    const page = await open(sites[0]);
    await write(page, '1:red 2:blue 3:green');
    await shows(page, 'hat red, hat blue, hat green');
    await page.run('globalThis.first = document.querySelector("espuki-widget button"); 0');
    await page.click('blue');
    await page.until('document.querySelector("#presses").textContent === "1"', 'the page hears the press');
    await write(page, '1:pink 3:green 4:white');
    await shows(page, 'hat pink, hat green, hat white');
    // All the badges change places with other ones at once, and the program goes on.
    await write(page, '5:gold 6:gray');
    await shows(page, 'hat gold, hat gray');
    assert.deepEqual([await started(page), await page.run('first.isConnected'), problemsOf(page)], [1, false, '']);
    // The listener of a badge that went away does nothing.
    await page.run('first.click()');
    await page.pause(300);
    assert.equal(await page.run('document.querySelector("#presses").textContent'), '1');
    await page.close();
  },

  async 'should only leave the widget that fails'() {
    const page = await open(sites[0]);
    await write(page, '1:red 2:broken 3:green 4:late');
    await shows(page, 'hat red, hat!, hat green, hat late!');
    // Each widget opens by itself, so either one can fail first.
    for (const problem of ['The badge is broken.', 'The badge came too late.']) assert(problemsOf(page).includes(problem), problemsOf(page));
    await write(page, '1:pink 2:blue 3:broken 5:gold');
    await shows(page, 'hat pink, hat!, hat green!, hat gold');
    await page.click('pink');
    await page.until('document.querySelector("#presses").textContent === "1"', 'the others go on');
    assert.equal(await started(page), 1);
    await page.close();
  },

  async 'should end the program with its last widget, and start another one after that or after it stopped'() {
    const page = await open(sites[0]);
    await write(page, '1:red 2:blue');
    await shows(page, 'hat red, hat blue');
    await write(page, '');
    await shows(page, '');
    await page.pause(200);
    await page.send('HeapProfiler.collectGarbage');
    await page.pause(200);
    assert.equal(await page.run('memories.filter((made) => made.deref()).length'), 0);
    await write(page, '3:gold 4:gray');
    await shows(page, 'hat gold, hat gray');
    assert.equal(problemsOf(page), '');
    await write(page, '3:gold 4:gray 5:fatal');
    await page.until('document.querySelectorAll("[data-failed]").length === 3', 'every badge of the program fails');
    assert.match(problemsOf(page), /An assertion failed: The badges broke\./);
    assert.equal(await started(page), 2);
    await write(page, '3:gold 6:white');
    await shows(page, 'hat gold!, hat white');
    assert.equal(await started(page), 3);
    await page.close();
  },

  async 'should tell the program nothing about a widget that went away while it was loading'() {
    const page = await open(sites[0], { held: '*/badge.wasm' });
    await write(page, '1:red 2:broken 3:green');
    await page.until('document.querySelectorAll("espuki-widget:not([data-loading])").length === 3', 'the program is loading');
    await write(page, '3:gold');
    await page.until('document.querySelectorAll("espuki-widget").length === 1', 'two badges go away');
    await page.release();
    await shows(page, 'hat gold');
    assert.deepEqual([await started(page), problemsOf(page)], [1, '']);
    await page.close();
  },

  async 'should say that a program only draws one widget'() {
    const page = await open(sites[1]);
    await write(page, '1:red 2:blue');
    await shows(page, 'hat!, hat!');
    assert.match(problemsOf(page), /\/badge\.js did not start for several widgets\. Its program needs `answer the widgets showing _ with \{\.\.\.\}`/);
    await page.close();
  },
};

const hasPassed = await runTests(tests);
await browser.close();
for (const site of sites) site.stop();
rmSync(folder, { recursive: true });
process.exit(hasPassed ? 0 : 1);
