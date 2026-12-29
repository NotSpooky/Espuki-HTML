// Uses pages in a real Chromium, because the DOM of the other tests has no places, no top layer, no focus of its own and no
// reader of HTML that puts elements where they can be: menus with the styles of docs/components.md, and what a person does before the
// script of a page runs. The variable `CHROMIUM` of the environment has the path of the browser:
//
//   CHROMIUM=/usr/bin/chromium node tests/chromium.mjs <programs built from menus, first, versions, accounts, waits
//     and plots.espuki of tests/tools>
//
// The folder of the last one also has the programs for a page `garden.wasm`, `clock.wasm` and `echo.wasm`, built from
// `examples/garden.espuki`, `tests/tools/clock.espuki` and `tests/tools/echo.espuki`, with their scripts.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runTests, start } from './tools/browser.mjs';
import { openBrowser } from './tools/chromium.mjs';

const [menus, first, versions, accounts, waits, plots] = process.argv.slice(2);
assert(plots, 'Write the paths of the six programs.');

const [, menu] = /^```css\n(.*?)^```$/ms.exec(readFileSync(new URL('../docs/components.md', import.meta.url), 'utf8'));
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
copyFileSync(new URL('files/frame.js', import.meta.url), join(folder, 'frame.js'));
// A picture of one pixel.
writeFileSync(join(folder, 'dot.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
// Another site, where a person pays, which takes a while to answer.
const payments = [];
const otherSite = createServer((request, answer) => {
  if (request.url === '/pay') payments.push(request.url);
  setTimeout(() => answer.setHeader('content-type', 'text/html').end('<title>Payment</title><h1>Payment</h1>'), 1500);
}).listen(0, '127.0.0.1');
await once(otherSite, 'listening');
// The folder of the gardens, and one whose program no browser can run, as one with a part that the browser does not know.
const [plotFiles, oldFiles] = ['plots', 'old'].map((name) => join(folder, name));
for (const files of [plotFiles, oldFiles]) {
  mkdirSync(files);
  for (const name of ['garden.js', 'garden.wasm', 'clock.js', 'clock.wasm', 'echo.js', 'echo.wasm']) copyFileSync(join(dirname(plots), name), join(files, name));
}
writeFileSync(join(oldFiles, 'garden.wasm'), readFileSync(join(plotFiles, 'garden.wasm')).fill(0xff, 200, 300));
const [menuSite, firstSite, accountSite, shopSite, plotSite, oldSite] = await Promise.all([
  start(menus, folder), start(first, folder), start(accounts), start(waits, `http://127.0.0.1:${otherSite.address().port}/pay`),
  start(plots, plotFiles), start(plots, oldFiles),
]);
const browser = await openBrowser();
const page = await browser.page(menuSite.line.replace('Open ', ''), { width: 800, height: 600 });
await page.until("document.querySelector('[data-joined]')", 'the page opens');

const place = (what) => page.run(`(() => { const { left, top, right, bottom } = document.querySelector(${JSON.stringify(what)}).getBoundingClientRect(); return { left, top, right, bottom }; })()`);
const isOpen = (name, turn) => page.until(`document.querySelector('.menu[open] p')?.textContent === '${name} ${turn}'`, `the menu ${name} ${turn} opens`);
const isClosed = () => page.until("!document.querySelector('.menu') && !document.querySelector('[data-opener]')", 'the menu closes');
// The site has no icon.
const problemsOf = (tab) => tab.problems.filter((problem) => !problem.includes('/favicon.ico'));
const focused = () => page.run('document.activeElement.textContent');

// Makes a page go to another document, after the answer to this.
const leave = (tab, code) => tab.run(`setTimeout(() => { ${code}; }), undefined`);

// A page of the site of the first answers, whose script waits until `release`, or what it asks the server for.
async function early(address, held = '*/client.js*') {
  const tab = await browser.page(firstSite.line.replace('Open ', ''), { width: 800, height: 600, held });
  await tab.until("document.querySelector('main')", 'the first answer');
  if (address) {
    await leave(tab, `location.href = ${JSON.stringify(address)}`);
    await tab.until(`location.pathname === ${JSON.stringify(address)} && document.querySelector('main') && document.readyState !== 'loading'`, `the document of ${address}`);
  }
  const has = (id, words) => tab.until(`document.getElementById('${id}').textContent.includes(${JSON.stringify(words)})`, `${id} has ${words}`);
  return { ...tab, has, async join() { await tab.release(); await has('said', 'joined'); } };
}
const labelled = (name) => `document.querySelector('[aria-label="${name}"]')`;

// What a person sees in a page, in the document of the browser. The attributes that say the first value of a field do not count.
const seen = `(function seen(node) {
  if (node.nodeType === 3) return JSON.stringify(node.data);
  const names = node.getAttributeNames().filter((name) => !(node.localName === 'input' && ['value', 'checked'].includes(name)) && !(name === 'style' && !node.style.cssText)).sort();
  const fields = node.localName === 'input' ? JSON.stringify([node.value, node.checked]) : '';
  return '<' + node.localName + ' ' + names.map((name) => name + '=' + JSON.stringify(name === 'style' ? node.style.cssText : node.getAttribute(name))).join(' ') + fields + '>' + [...node.childNodes].map(seen).join('') + '</>';
})`;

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

  async 'should hear that an element got the focus and lost it'() {
    const isSaid = (words) => page.until(`document.querySelector('output').textContent === '${words}'`, `the program hears of ${words}`);
    await page.run("document.querySelector('output').focus()");
    await isSaid('the focus');
    await page.run("document.querySelector('#ask').focus()");
    await isSaid('no focus');
  },

  async 'should let the styles of a site say what a part of a widget is'() {
    const display = "(() => { const part = document.createElement('espuki-part'); document.body.append(part); const box = getComputedStyle(part).display; part.className = 'in-line'; const line = getComputedStyle(part).display; part.hidden = true; part.className = ''; const none = getComputedStyle(part).display; part.remove(); return [box, line, none]; })()";
    assert.deepEqual(await page.run(display), ['block', 'inline', 'none']);
  },

  async 'should show the first answer without its script, and keep what the person did there'() {
    const tab = await early();
    await tab.until(`${labelled('Name')} === document.activeElement`, 'the browser gives the focus to the name');
    await tab.run("document.querySelectorAll('form, input, textarea, select').forEach((node) => { node.isFirst = true; }); getSelection();");
    // The name has the focus. A form does nothing before the script runs, so its fields never get to the address.
    await tab.run(`${labelled('Name')}.select()`);
    await tab.type('Eva');
    await tab.press('Enter');
    await tab.click('css=[aria-label="Ready"]');
    await tab.click('css=[value="large"]');
    await tab.click('css=[aria-label="Free"]');
    await tab.type('mine');
    await tab.run(`${labelled('Color')}.focus()`);
    await tab.press('ArrowDown');
    await tab.click('css=[aria-label="Note"]');
    await tab.type('a not');
    assert.equal(await tab.run('location.pathname + location.search'), '/');
    await tab.join();
    await tab.has('texts', 'Hello, Eva');
    await tab.type('e');
    const state = `JSON.stringify([${labelled('Name')}.value, ${labelled('Ready')}.checked, document.querySelector('[value="large"]').checked, ${labelled('Color')}.value, ${labelled('Free')}.value, ${labelled('Any')}.value, ${labelled('Note')}.value, ${labelled('Note')} === document.activeElement])`;
    const expected = '["Eva",true,true,"green","mine","one","a note",true]';
    assert.equal(await tab.run(state), expected);
    // The program knows all of it: the next version changes nothing.
    await tab.click('Count');
    await tab.has('counts', 'joined');
    await tab.pause(200);
    assert.equal(await tab.run(state), expected.replace('true]', 'false]'));
    assert.equal(await tab.run("[...document.querySelectorAll('form, input, textarea, select')].every((node) => node.isFirst)"), true);
    assert.deepEqual(problemsOf(tab), []);
    await tab.close();
  },

  async 'should answer later to what the person presses while the script waits for the program'() {
    const tab = await early('/', '*/changes*');
    // The script runs, and the program has not said anything.
    await tab.until("document.adoptedStyleSheets.length > 0", 'the script');
    await tab.run(`${labelled('Name')}.select()`);
    await tab.type('Eva');
    await tab.press('Enter');
    await tab.click('Dark');
    assert.equal(await tab.run("document.documentElement.dataset.theme + document.getElementById('espuki-page').hasAttribute('data-joined')"), 'lightfalse');
    await tab.join();
    await tab.has('said', 'sent');
    await tab.has('texts', 'Hello, Eva');
    await tab.until("document.documentElement.dataset.theme === 'dark'", 'the theme');
    assert.equal(await tab.run('location.pathname + location.search'), '/');
    assert.equal(await tab.run("document.getElementById('said').textContent.split('sent').length"), 2);
    await tab.close();
  },

  async 'should have the theme and the title of the page before the script runs, and change them later'() {
    const tab = await early('/titled');
    const around = "JSON.stringify([document.title, document.documentElement.lang, getComputedStyle(document.documentElement).colorScheme, document.querySelector('[name=theme-color]').content, document.head.children.length])";
    assert.equal(await tab.run(around), '["Ana <here>","es","light","#ffffff",8]');
    await tab.run("document.querySelector('[name=theme-color]').isFirst = true");
    await tab.join();
    assert.equal(await tab.run(around), '["Ana <here>","es","light","#ffffff",8]');
    await tab.click('Dark');
    await tab.until("getComputedStyle(document.documentElement).colorScheme === 'dark'", 'the other theme');
    await tab.click('css=[aria-label="Name"]');
    await tab.type('s');
    await tab.until("document.title.includes('s <here>')", 'the title with the name');
    assert.equal(await tab.run("document.querySelector('[name=theme-color]').isFirst && document.querySelector('[name=theme-color]').content"), '#000000');
    assert.equal(await tab.run('document.head.children.length'), 8);
    assert.deepEqual(problemsOf(tab), []);
    await tab.close();
  },

  async 'should count until a moment also before the script runs, with the clock of the server'() {
    const tab = await early('/timed');
    const soon = "document.getElementById('soon').textContent";
    assert.match(await tab.run(soon), /^0:0[12]$/);
    // The computer of the person has another time.
    await tab.run('Date.now = () => 0');
    await tab.release();
    await tab.has('said', 'soon is over');
    assert.equal(await tab.run(soon), '0:00');
    assert.equal(await tab.run("document.getElementById('late').textContent"), '3 h 20 min');
    assert.deepEqual(problemsOf(tab), []);
    await tab.close();
  },

  async 'should show a date in the time zone of the person, also in the name of a button'() {
    const tab = await early('/dated');
    await tab.send('Emulation.setTimezoneOverride', { timezoneId: 'America/Costa_Rica' });
    // The browser can write another space before PM.
    const times = () => tab.run("[...document.querySelectorAll('time')].map((node) => node.textContent.replaceAll('\\u202f', ' ')).join(' | ')");
    const name = async () => {
      const { nodes } = await tab.send('Accessibility.getFullAXTree');
      return nodes.find((node) => node.role?.value === 'button' && node.name.value !== 'Dark' && node.name.value !== 'Count').name.value;
    };
    assert.equal(await times(), '2026-03-30 UTC | 2026-03-30 02:30 UTC | 2026-03-30 UTC | 2026-03-30 02:30 UTC | 2026-03-30 02:30:05 UTC | 2026-03-30 UTC');
    assert.equal(await name(), 'The attempt of 2026-03-30 UTC');
    await tab.join();
    assert.equal(await times(), 'Mar 29, 2026 | Mar 29, 2026, 08:30 PM | Mar 29 | Mar 29, 2026, 8:30 PM | 3/29/2026, 8:30:05 PM | March 29');
    assert.equal(await name(), 'The attempt of March 29');
    // The page is in another language from now on.
    await tab.click('css=[aria-labelledby="name"]');
    await tab.until("document.querySelector('time').textContent === '29 mar 2026'", 'the other language');
    assert.equal(await name(), 'The attempt of 29 de marzo');
    assert.deepEqual(problemsOf(tab), []);
    await tab.close();
  },

  async 'should select the text of a field that had the focus before, and hear about an image that was there'() {
    const tab = await early();
    await tab.join();
    await tab.has('said', 'loaded');
    assert.equal(await tab.run('getSelection().toString()'), 'Ana');
    await tab.close();
  },

  async 'should open a dialog of the first version over the page'() {
    const tab = await early('/dialog');
    assert.equal(await tab.run("document.querySelector('dialog').open"), false);
    await tab.release();
    await tab.until("document.querySelector('dialog').matches(':modal')", 'the dialog opens');
    await tab.press('Escape');
    await tab.until("!document.querySelector('dialog')", 'the program hears that it closed');
    await tab.close();
  },

  async 'should give a widget the parts of the first answer, with what the person wrote in them'() {
    const tab = await early('/widget');
    await tab.click('css=[aria-label="Inside"]');
    await tab.run(`${labelled('Inside')}.isFirst = true; ${labelled('Inside')}.select()`);
    await tab.type('Eva');
    await tab.join();
    await tab.until(`document.querySelector('article section espuki-part > [aria-label="Inside"]')?.isFirst`, 'the module has the part');
    await tab.has('texts', 'Hello, Eva');
    await tab.type('s');
    await tab.has('texts', 'Hello, Evas');
    assert.equal(await tab.run("document.querySelectorAll('espuki-part').length"), 1);
    await tab.close();
  },

  async 'should let a site hide the parts of a widget until its module places them'() {
    const tab = await early('/widget', '*/frame.js');
    await tab.until("document.querySelector('[data-joined] espuki-widget[data-loading] > espuki-part input')", 'the widget waits for its module');
    await tab.run(`(() => {
      document.head.append(Object.assign(document.createElement('style'), { textContent: 'espuki-widget[data-loading] { visibility: hidden; }' }));
      globalThis.seen = [];
      const look = () => {
        const part = document.querySelector('espuki-part');
        const { visibility } = getComputedStyle(part);
        seen.push([visibility, part.closest('article') === null ? 'waiting' : 'placed'].join(' '));
        requestAnimationFrame(look);
      };
      look();
    })()`);
    await tab.pause(200);
    await tab.release();
    await tab.until("seen.at(-1) === 'visible placed'", 'the module places the part');
    assert.deepEqual(await tab.run('[...new Set(seen)]'), ['hidden waiting', 'visible placed']);
    assert.equal(await tab.run("document.querySelector('espuki-widget').hasAttribute('data-loading')"), false);
    await tab.close();
  },

  async 'should put back the elements that the browser moved in the first answer'() {
    const tab = await early('/moved');
    const children = "JSON.stringify([...document.getElementById('around').childNodes].map((node) => node.textContent))";
    assert.equal(await tab.run(children), '["before"]');
    await tab.join();
    assert.equal(await tab.run(children), '["before","","after"]');
    assert.equal(await tab.run(`document.querySelectorAll('[aria-label="Inside"]').length`), 1);
    await tab.close();
  },

  async 'should give random pages the same form from their HTML as without it'() {
    const lines = execFileSync(versions, [String(Date.now() % 1_000_000)], { encoding: 'utf8', maxBuffer: 1e9 }).trim();
    const different = await page.run(`(async () => {
      const { openPage } = await import('/client.js');
      const lines = ${JSON.stringify(lines)}.split('\\n').map((line) => JSON.parse(line));
      const drawn = (html, ...versions) => {
        // Whole documents have other rules than parts of one.
        const root = document.adoptNode(new DOMParser().parseFromString('<!doctype html><body><div>' + html + '</div></body>', 'text/html').querySelector('div'));
        document.body.append(root);
        const page = openPage(root, () => {});
        versions.forEach((children, place) => page.receive({ version: place + 1, answered: 0, ...children && { children } }));
        const result = ${seen}(root);
        page.close();
        root.remove();
        return result;
      };
      const different = [];
      for (let at = 0; at < lines.length; at += 4) {
        const [first, changes, second, html] = lines.slice(at, at + 4);
        if (drawn(html, first, changes) !== drawn('', second)) different.push(at / 4);
      }
      return different;
    })()`);
    assert.deepEqual(different, []);
  },

  async 'should ask the server again when the person goes back to a page or loads it again'() {
    const tab = await browser.page(firstSite.line.replace('Open ', ''), { width: 800, height: 600 });
    const joined = () => tab.until("document.getElementById('said')?.textContent.includes('joined')", 'the page');
    await joined();
    const session = "document.getElementById('espuki-page').dataset.session";
    const sessions = [await tab.run(session)];
    await leave(tab, "location.href = '/arrived'");
    await tab.until("document.querySelector('em')?.textContent === 'arrived'", 'the other document');
    await joined();
    for (const action of ['history.back()', 'location.reload()']) {
      sessions.push(await tab.run(session));
      await leave(tab, action);
      await tab.until(`location.pathname === '/' && ${session} !== ${JSON.stringify(sessions.at(-1))}`, 'a new answer');
      await joined();
    }
    sessions.push(await tab.run(session));
    assert.equal(new Set(sessions).size, 4);
    await tab.close();
  },

  async 'should show who entered in every tab, and nobody after the person leaves'() {
    const site = accountSite.line.replace('Open ', '');
    const tab = await browser.page(site);
    const nameIn = (page, name, path) => page.until(`document.querySelector('[data-joined] h1')?.textContent === '${name}' && location.pathname === '${path}'`, `${name} at ${path}`);
    await nameIn(tab, 'Nobody', '/');
    const other = await browser.page(new URL('/other', site).href, { cookies: tab.cookies });
    await nameIn(other, 'Nobody', '/other');
    for (const button of ['Enter', 'Enter later']) {
      await tab.click(button);
      await nameIn(tab, 'Ana', '/account');
      await nameIn(other, 'Ana', '/other');
      assert.equal(await tab.run('document.cookie'), '');
      await tab.click('Leave');
      await nameIn(tab, 'Nobody', '/');
      await nameIn(other, 'Nobody', '/other');
      await leave(tab, "location.href = '/account'");
      await nameIn(tab, 'Nobody', '/account');
    }
    // The address of the page is the one that the program gives, with another place.
    await tab.click('Enter later');
    await tab.until("document.querySelector('[data-joined] h1')?.textContent === 'Ana' && location.hash === '#top'", 'the same address as the new visitor');
    await leave(tab, "location.href = '/again'");
    await nameIn(tab, 'Ana again', '/again');
    await nameIn(other, 'Ana again', '/other');
    await tab.click('Leave');
    await nameIn(tab, 'Nobody', '/');
    await nameIn(other, 'Nobody', '/other');
    await leave(tab, 'history.back()');
    await tab.until("location.pathname !== '/'", 'the document before');
    await tab.until("document.querySelector('[data-joined] h1')?.textContent === 'Nobody'", 'nobody in the document before');
    assert.deepEqual([...problemsOf(tab), ...problemsOf(other)], []);
    await Promise.all([tab.close(), other.close()]);
  },

  async 'should keep an account while the person uses the page, and show nobody once the browser forgot the cookie'() {
    const tab = await browser.page(accountSite.line.replace('Open ', ''));
    const cookie = async () => (await tab.send('Network.getCookies')).cookies.find(({ name }) => name.startsWith('espuki-visitor-'));
    const shows = (name, presses) => tab.until(`document.querySelector('[data-joined] h1')?.textContent === '${name}' && document.querySelector('button').textContent === '${presses}'`, `${name} with ${presses}`);
    await shows('Nobody', 0);
    assert.equal((await cookie()).session, true);
    await tab.click('Enter briefly');
    await shows('Ana', 0);
    assert.equal((await cookie()).session, false);
    for (let turn = 0; turn < 5; turn += 1) {
      await tab.pause(1000);
      await tab.click(String(turn));
      await shows('Ana', turn + 1);
    }
    await tab.pause(3500);
    assert.equal(await cookie(), undefined);
    await tab.click('5');
    await shows('Nobody', 0);
    assert.equal(await tab.run('location.pathname'), '/account');
    assert.equal((await cookie()).session, true);
    await tab.click('0');
    await shows('Nobody', 1);
    assert.deepEqual(problemsOf(tab).filter((problem) => !problem.includes('410')), []);
    await tab.close();
  },

  async 'should take one press of what waits for an answer, and show and say that it is on its way'() {
    const tab = await browser.page(shopSite.line.replace('Open ', ''));
    await tab.until("document.querySelector('[data-joined]')", 'the page opens');
    const has = (id, text) => tab.until(`document.getElementById('${id}').textContent === ${JSON.stringify(text)}`, `${id} has ${text}`);
    const seeds = () => tab.run("document.querySelector('h1').textContent");
    // Two presses of a person in a hurry.
    const pressTwice = async (id) => {
      const { x, y } = await tab.where(`css=#${id}`);
      for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await tab.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount });
    };
    // What the browser gives to a screen reader. It leaves out what is behind a dialog.
    const says = async (words) => {
      for (const end = Date.now() + 2000; Date.now() < end;) {
        const { nodes } = await tab.send('Accessibility.getFullAXTree');
        const status = nodes.find(({ ignored, role }) => !ignored && role?.value === 'status');
        const inside = (node) => [node.name?.value, ...(node.childIds ?? []).flatMap((id) => inside(nodes.find(({ nodeId }) => nodeId === id)))];
        if (status && inside(status).includes(words)) return;
      }
      assert.fail(`A screen reader does not hear: ${words}`);
    };
    await pressTwice('buy');
    await has('buy', 'Buying...');
    assert.deepEqual(await tab.run("(({ opacity, cursor }) => [opacity, cursor])(getComputedStyle(document.getElementById('buy')))"), ['0.6', 'progress']);
    await says('Buying...');
    await has('buy', 'Buy 0');
    assert.equal(await tab.run('document.activeElement.id'), 'buy');
    // A key that stays down presses the button again and again.
    for (let turn = 0; turn < 5; turn += 1) await tab.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', autoRepeat: turn > 0 });
    await tab.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await has('buy', 'Buying...');
    await has('buy', 'Buy 0');
    await tab.pause(400);
    assert.equal(await seeds(), 'Seeds 2');

    // The person sees it before anything goes through the network.
    const network = (offline) => tab.send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await tab.send('Network.enable');
    await network(true);
    await tab.click('css=#buy');
    await has('buy', 'Buying...');
    await tab.pause(600);
    await has('buy', 'Buying...');
    await network(false);
    await has('buy', 'Buy 0');
    assert.equal(await seeds(), 'Seeds 3');

    // The browser says which button sent the form, also with the key.
    const notes = () => tab.run("[...document.querySelectorAll('li')].map((note) => note.textContent).join(' ')");
    await pressTwice('send');
    await has('send', 'Sending...');
    await has('send', 'Send');
    await tab.click('Note');
    await tab.type('a');
    await tab.press('Enter');
    await has('send', 'Sending...');
    await tab.press('Enter');
    await has('send', 'Send');
    await tab.until("document.querySelectorAll('li').length >= 3", 'the notes');
    await tab.pause(400);
    assert.equal(await notes(), 'sent a sent');

    await tab.click('css=#ask');
    await tab.until("document.querySelector('dialog')?.open", 'the dialog');
    await pressTwice('delete');
    await says('Deleting...');
    await tab.until("!document.querySelector('dialog')", 'the dialog goes away');
    assert.equal(await tab.run("document.querySelectorAll('[role=status]').length"), 0);

    // The program answers after 300 milliseconds, and the other site 1,500 later. The browser takes no orders of this test meanwhile.
    await tab.run("for (const time of [100, 600, 1000]) setTimeout(() => document.getElementById('pay').click(), time)");
    await tab.click('css=#pay');
    await tab.until("document.title === 'Payment'", 'the other site');
    assert.equal(payments.length, 1);
    assert.deepEqual(problemsOf(tab).filter((problem) => !/ERR_INTERNET_DISCONNECTED/.test(problem)), []);
    await tab.close();
  },

  async 'should give nothing to a program in Espuki and take nothing from it'() {
    const tab = await browser.page(plotSite.line.replace('Open ', ''));
    await tab.until("document.querySelector('#echo').innerText.trim() === 'nothing'", 'the page hears nothing from the program');
    assert.deepEqual(problemsOf(tab), []);
  },

  async 'should run a program in Espuki in each of two widgets, and end it with its widget'() {
    const tab = await browser.page(plotSite.line.replace('Open ', ''), { width: 800, height: 800 });
    const flowers = (words) => tab.until(`[...document.querySelectorAll('section > p')].map((p) => p.textContent).join() === '${words}'`, words);
    await tab.until("document.querySelectorAll('canvas').length === 2", 'the gardens');
    assert.deepEqual(await tab.run("[...document.querySelectorAll('espuki-part')].map((part) => [part.getAttribute('name'), part.nextSibling.localName].join(' '))"), ['colors canvas', 'colors canvas']);
    // How many pictures the programs ask for, and the color in the middle of a garden, where the presses go.
    await tab.run('globalThis.asked = 0; const { requestAnimationFrame: ask } = globalThis; globalThis.requestAnimationFrame = (call) => { asked += 1; return ask(call); }; undefined');
    const color = (id) => `[...document.querySelector('#${id} canvas').getContext('2d').getImageData(160, 100, 1, 1).data].join()`;
    const isStill = async () => { const before = await tab.run('asked'); await tab.pause(300); assert.equal(await tab.run('asked'), before); return before; };
    await tab.click('css=#left canvas');
    await tab.click('css=#left canvas');
    await tab.click('css=#right canvas');
    await flowers('left 2,right 1');
    await tab.until(`${color('left')} === '255,126,182,255' && ${color('right')} === '255,126,182,255'`, 'the flowers');
    await tab.pause(1200);
    assert(await isStill() > 10);
    // The page changes the value of one of them.
    await tab.run("(() => { const list = document.querySelector('#left select'); list.value = '#4dabf7'; list.dispatchEvent(new Event('change', { bubbles: true })); })()");
    await tab.until(`${color('left')} === '77,171,247,255'`, 'the other color');
    assert.equal(await tab.run(color('right')), '255,126,182,255');
    // One goes away while its flower grows, and hears nothing more.
    await tab.run("globalThis.old = document.querySelector('#left canvas'); undefined");
    await tab.click('css=#left canvas');
    await flowers('left 3,right 1');
    await tab.click('Close');
    await tab.until("!document.querySelector('canvas')", 'the gardens go away');
    await isStill();
    await tab.run("old.dispatchEvent(new PointerEvent('pointerdown')); undefined");
    await isStill();
    await tab.click('Open');
    await flowers('left 3,right 1');
    await tab.until("document.querySelectorAll('canvas').length === 2", 'new gardens');
    // This test reads the pictures more often than a person would.
    assert.deepEqual(problemsOf(tab).filter((problem) => !problem.includes('getImageData')), []);
    await tab.close();
  },

  async 'should end a program that goes on by itself with its widget, and show what the page has when it fails'() {
    const tab = await browser.page(plotSite.line.replace('Open ', ''));
    const ticks = "Number(document.querySelector('#clock output')?.textContent)";
    await tab.until(`${ticks} > 5 && document.querySelectorAll('canvas').length === 2`, 'the clock goes on');
    assert.equal(await tab.run("document.querySelector('#clock span').textContent"), 'time');
    // The two gardens share one program, which the browser loads once.
    const loads = "performance.getEntriesByType('resource').filter(({ name }) => name.endsWith('/garden.wasm')).length";
    assert.equal(await tab.run(loads), 1);
    const hasStopped = async () => { const before = await tab.run('Number(old.textContent)'); await tab.pause(300); assert.equal(await tab.run('Number(old.textContent)'), before); };
    await tab.run("globalThis.old = document.querySelector('#clock output'); undefined");
    await tab.click('Close');
    await tab.until("!document.querySelector('espuki-widget')", 'the widgets go away');
    await hasStopped();
    await tab.click('Open');
    await tab.until(`${ticks} > 5 && document.querySelectorAll('canvas').length === 2`, 'a new clock');
    assert.equal(await tab.run(loads), 1);
    assert.deepEqual(problemsOf(tab), []);
    await tab.run("globalThis.old = document.querySelector('#clock output'); undefined");
    await tab.click('Break');
    await tab.until("document.querySelector('#clock espuki-widget').hasAttribute('data-failed')", 'the clock fails');
    assert.match(await tab.run("document.querySelector('#clock').innerText"), /The clock stands still\.$/);
    await hasStopped();
    assert.match(problemsOf(tab).join('\n'), /An assertion failed: The clock broke\.[^]*The widget \/clock\.js failed\. ProgramFailure/);
    // The other programs go on, and so does the page.
    await tab.click('css=#left canvas');
    await tab.until("document.querySelector('#left > p').textContent === 'left 1'", 'the garden goes on');
    assert.equal(await tab.run("document.querySelectorAll('[data-failed]').length"), 1);
    await tab.close();
  },

  async 'should end a program whose widget went away while it was loading'() {
    const tab = await browser.page(plotSite.line.replace('Open ', ''), { held: '*/garden.wasm' });
    await tab.until("document.querySelector('[data-joined] #left espuki-widget:not([data-loading]):empty')", 'the program is loading');
    await tab.run("globalThis.asked = 0; globalThis.requestAnimationFrame = () => { asked += 1; }; undefined");
    await tab.click('Close');
    await tab.until("!document.querySelector('espuki-widget')", 'the widgets go away');
    await tab.release();
    await tab.pause(500);
    const before = await tab.run('asked');
    await tab.pause(300);
    assert.equal(await tab.run('asked'), before);
    await tab.click('Open');
    await tab.until("document.querySelectorAll('canvas').length === 2", 'the gardens');
    assert.deepEqual(problemsOf(tab), []);
    await tab.close();
  },

  async 'should show what the page has for a browser that cannot run the program'() {
    const tab = await browser.page(oldSite.line.replace('Open ', ''));
    await tab.until("document.querySelectorAll('espuki-widget[data-failed]:not([data-loading])').length === 2", 'the programs fail');
    assert.match(await tab.run("document.querySelector('#left').innerText"), /^left 0\n[^]*Your browser cannot show the garden\./);
    assert.match(problemsOf(tab).join(), /The widget \/garden\.js failed\. CompileError/);
    await tab.click('Close');
    await tab.until("!document.querySelector('espuki-widget')", 'the page goes on');
    await tab.close();
  },

  async 'should find no problem in the page'() {
    assert.deepEqual(problemsOf(page), []);
  },
};

const hasPassed = await runTests(tests);
await browser.close();
menuSite.stop();
firstSite.stop();
accountSite.stop();
for (const site of [shopSite, plotSite, oldSite]) site.stop();
otherSite.close();
rmSync(folder, { recursive: true });
process.exit(hasPassed ? 0 : 1);
