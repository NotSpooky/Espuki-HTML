// Uses menus in a real Chromium, with the styles of the README, because the DOM of the other tests has no places, no top
// layer and no focus of its own. The variable `CHROMIUM` of the environment has the path of the browser:
//
//   CHROMIUM=/usr/bin/chromium node tests/chromium.mjs <program built from tests/tools/menus.espuki>

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runTests, start } from './tools/browser.mjs';
import { openBrowser } from './tools/chromium.mjs';

const program = process.argv[2];
assert(program, 'Write the path of the program.');

const [, menu] = /^```css\n(.*?)^```$/ms.exec(readFileSync(new URL('../README.md', import.meta.url), 'utf8'));
const folder = mkdtempSync(join(tmpdir(), 'espuki-html-'));
writeFileSync(join(folder, 'menus.css'), `${menu}
.corner { position: fixed; }
.top-left, .top-right { top: 20px; }
.bottom-left, .bottom-right { bottom: 20px; }
.top-left, .bottom-left { left: 20px; }
.top-right, .bottom-right { right: 20px; }
.menu { box-sizing: border-box; width: 300px; height: 200px; }
.in-line { display: inline; }
`);
const { line, stop } = await start(program, folder);
const browser = await openBrowser();
const page = await browser.page(line.replace('Open ', ''), { width: 800, height: 600 });
await page.until("document.querySelector('.corner')", 'the page opens');

const place = (what) => page.run(`(() => { const { left, top, right, bottom } = document.querySelector(${JSON.stringify(what)}).getBoundingClientRect(); return { left, top, right, bottom }; })()`);
const isOpen = (name, turn) => page.until(`document.querySelector('.menu[open] p')?.textContent === '${name} ${turn}'`, `the menu ${name} ${turn} opens`);
const isClosed = () => page.until("!document.querySelector('.menu') && !document.querySelector('[data-opener]')", 'the menu closes');
const focused = () => page.run('document.activeElement.textContent');

const tests = {
  async 'should put a menu beside the button that opened it, inside the window'() {
    for (const name of ['top-left', 'top-right', 'bottom-left', 'bottom-right']) {
      await page.click(name);
      await isOpen(name, 0);
      const [button, menuPlace] = [await place(`.${name}`), await place('.menu')];
      const [side, other] = name.startsWith('top') ? ['bottom', 'top'] : ['top', 'bottom'];
      const edge = name.endsWith('left') ? 'left' : 'right';
      assert.equal(menuPlace[other], button[side], name);
      assert.equal(menuPlace[edge], button[edge], name);
      await page.press('Escape');
      await isClosed();
      assert.equal(await focused(), name);
    }
  },

  async 'should keep the place and give the focus to the menu that opens in the place of another one'() {
    await page.click('top-right');
    await isOpen('top-right', 0);
    const first = await place('.menu');
    await page.click('Next');
    await isOpen('top-right', 1);
    assert.deepEqual(await place('.menu'), first);
    assert.equal(await focused(), 'Next');
    await page.press('Enter');
    await isOpen('top-right', 2);
    assert.deepEqual(await place('.menu'), first);
    // A press outside of the menu.
    await page.click({ x: 400, y: 500 });
    await isClosed();
  },

  async 'should select the text of a field that gets the focus, and tell a key from a combination with it'() {
    await page.click('Rename');
    await page.until("document.activeElement.localName === 'input'", 'the field gets the focus');
    await page.type('New');
    const isSaid = (key) => page.until(`document.querySelector('output').textContent === '${key}'`, `the program gets ${key}`);
    assert.equal(await page.run("document.querySelector('input').value"), 'New');
    await page.press('Enter', { shift: true });
    await isSaid('Shift and Enter');
    await page.press('Enter');
    await isSaid('Enter');
    await page.press('Escape');
    await page.until("!document.querySelector('dialog')", 'the dialog closes');
  },

  async 'should let the styles of a site say what a part of a widget is'() {
    const display = "(() => { const part = document.createElement('espuki-part'); document.body.append(part); const box = getComputedStyle(part).display; part.className = 'in-line'; const line = getComputedStyle(part).display; part.hidden = true; part.className = ''; const none = getComputedStyle(part).display; part.remove(); return [box, line, none]; })()";
    assert.deepEqual(await page.run(display), ['block', 'inline', 'none']);
  },

  async 'should find no problem in the page'() {
    assert.deepEqual(page.problems.filter((problem) => !problem.includes('/favicon.ico')), []);
  },
};

const hasPassed = await runTests(tests);
await browser.close();
stop();
rmSync(folder, { recursive: true });
process.exit(hasPassed ? 0 : 1);
