// Uses the example of tasks through its server as a browser does, with `client.js` and a DOM without a browser:
//
//   node tests/server.mjs <program built from tests/tools/site.espuki>
//
// The program runs in the folder of the library, where the files of the example are.

import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { connect as connectSocket } from 'node:net';
import { basename } from 'node:path';
import { openBrowser, runTests, start } from './tools/browser.mjs';

const program = process.argv[2];
assert(program, 'Write the path of the program.');

const { line, stop } = await start(program);
const address = new URL(line.replace('Open ', ''));
const { origin } = address;
const browser = openBrowser(origin);
const { ask, openTab, outside, streams } = browser;

assert.equal((await ask('/')).status, 403);
const entered = await ask(address.pathname + address.search);
const strangers = { cookie: 'a=b' };
await ask('/');
const titles = (tab) => tab.all('label').map((label) => label.textContent);

const tests = {
  async 'should refuse what does not have the key'() {
    assert.equal((await ask('/', { headers: strangers })).status, 403);
    assert.equal((await ask('/?key=00000000000000000000000000000000', { headers: strangers })).status, 403);
    assert.equal((await ask('/changes', { headers: strangers })).status, 403);
    assert.equal((await ask('/tasks.css', { headers: { cookie: `${entered.headers['set-cookie'][0].split(';')[0]}0` } })).status, 403);
  },

  async 'should refuse messages of other pages'() {
    const body = '{"drawn":1}';
    assert.equal((await ask('/events/a', { method: 'POST', body })).status, 403);
    assert.equal((await ask('/events/a', { method: 'POST', body, headers: { origin: 'http://127.0.0.1:1' } })).status, 403);
    assert.equal((await ask('/events/a', { method: 'POST', body, headers: { origin } })).status, 410);
    assert.equal((await ask('/events/a', { method: 'POST', body: '{"drawn":-1}', headers: { origin } })).status, 400);
  },

  async 'should show only the files of its folder'() {
    assert.equal(entered.status, 303);
    const page = await ask('/');
    assert.match(page.text, /<script type="module" src="\/client\.js\?[0-9a-f]+">/);
    assert(!page.text.includes(address.searchParams.get('key')));
    const styles = await ask('/tasks.css');
    assert.equal(styles.headers['content-type'], 'text/css; charset=utf-8');
    assert.match(styles.text, /^:root/);
    for (const path of ['/../server.espuki', '/../files/tasks.css', '/%2e%2e/files/tasks.css', '//etc/passwd', '/.hidden.css', '/none.css', '/tasks', '/done/1', '/']) {
      assert.equal((await ask(path)).status, path === '/' ? 200 : 404, path);
    }
  },

  async 'should give each kind of file that a page uses with its type'() {
    const kinds = { 'photo.webp': 'image/webp', 'coin.wav': 'audio/wav', 'page.ogg': 'audio/ogg', 'song.mp3': 'audio/mpeg', 'book.mjs': 'text/javascript; charset=utf-8', 'game.wasm': 'application/wasm', 'words.woff2': 'font/woff2' };
    const folder = `examples/files/kinds-${process.pid}`;
    mkdirSync(folder);
    try {
      for (const [name, type] of Object.entries(kinds)) {
        writeFileSync(`${folder}/${name}`, 'the content');
        const file = await ask(`/${basename(folder)}/${name}`);
        assert.deepEqual([file.status, file.headers['content-type'], file.text], [200, type, 'the content'], name);
      }
      writeFileSync(`${folder}/notes.odd`, 'the content');
      assert.equal((await ask(`/${basename(folder)}/notes.odd`)).status, 404);
    } finally {
      rmSync(folder, { recursive: true });
    }
  },

  async 'should refuse what is not a request, or has two lengths, and go on'() {
    const answerTo = (written) => new Promise((resolve, reject) => {
      const socket = connectSocket(address.port, '127.0.0.1', () => socket.write(written));
      let text = '';
      socket.on('data', (part) => { text += part; });
      socket.on('end', () => resolve(text));
      socket.on('error', reject);
    });
    assert.match(await answerTo('hello\r\n\r\n'), /^HTTP\/1\.1 400 /);
    assert.match(await answerTo('POST /events/a HTTP/1.1\r\nContent-Length: 0\r\ncontent-length: 5\r\n\r\n'), /^HTTP\/1\.1 400 /);
    assert.equal((await ask('/')).status, 200);
  },

  async 'should add, change, finish, filter and remove tasks'() {
    const tab = await openTab();
    await tab.until(() => titles(tab).length === 2, 'the first tasks');
    tab.type(tab.all('input')[0], 'Café & <té>');
    await tab.until(() => !tab.all('button')[0].hasAttribute('disabled'), 'the button to add');
    tab.all('form')[0].dispatch('submit');
    await tab.until(() => titles(tab).length === 3, 'the new task');
    assert.equal(titles(tab)[2], 'Café & <té>');
    assert.equal(tab.all('input')[0].value, '');

    tab.all('li')[2].childNodes[1].dispatch('click');
    await tab.until(() => tab.all('form').length === 2, 'the field of the task');
    const field = tab.all('input').find((input) => input.value === 'Café & <té>');
    assert.equal(globalThis.document.activeElement, field);
    tab.type(field, 'Tea');
    tab.all('form')[1].dispatch('submit');
    await tab.until(() => titles(tab)[2] === 'Tea', 'the new title');

    const check = tab.all('li')[2].childNodes[0].childNodes[0];
    check.checked = true;
    check.dispatch('change');
    await tab.until(() => tab.all('span')[0].textContent === '1 to do', 'the task that is done');
    tab.press('To do');
    await tab.until(() => titles(tab).length === 1, 'the tasks to do');
    tab.press('Remove the ones done');
    await tab.until(() => globalThis.location.pathname === '/', 'the address of all the tasks, where the program goes');
    assert.deepEqual(titles(tab), ['Show it in a browser']);
  },

  async 'should show the part of an address and follow links without loading the page'() {
    const document = await ask('/done?from=a%20b');
    assert.match(document.text, /<title>What to do - Tasks<\/title>/);
    assert.match(document.text, /<label><input checked type="checkbox">Write the first component<\/label>/);
    assert(!document.text.includes('Show it in a browser'));
    assert.equal((await ask('/changes?at=%2F%25zz')).status, 400);
    const tab = await openTab('/done');
    await tab.until(() => titles(tab).length > 0, 'the first tasks');
    assert.deepEqual(titles(tab), ['Write the first component']);
    assert.equal(tab.press('To do').defaultPrevented, true);
    await tab.until(() => titles(tab)[0] === 'Show it in a browser', 'the tasks to do');
    assert.equal(globalThis.location.pathname, '/open');
    assert.equal(globalThis.document.title, 'What to do - Tasks');
    tab.back();
    await tab.until(() => titles(tab)[0] === 'Write the first component', 'the tasks done');
    assert.equal(tab.all('a').find((link) => link.hasAttribute('aria-current')).textContent, 'Done');
    assert.equal(tab.all('a')[0].dispatch('click', { ctrlKey: true }).defaultPrevented, false);
    globalThis.history.pushState(null, '', `${origin}/none`);
    browser.goBack();
    await tab.until(() => outside.includes(`${origin}/none`), 'the browser loads an address that the page does not have');
  },

  async 'should give each tab a state of its own and go on when one closes'() {
    const first = await openTab();
    await first.until(() => titles(first).length === 2, 'the first tab');
    const second = await openTab();
    await second.until(() => titles(second).length === 2, 'the second tab');
    first.press('Remove');
    await first.until(() => titles(first).length === 1, 'the task that went away');
    streams.at(-2).close();
    second.press('Done');
    await second.until(() => titles(second).length === 1, 'the tasks done');
    assert.deepEqual(titles(second), ['Write the first component']);
  },
};

const passed = await runTests(tests);
browser.close();
stop();
// The pages that are open keep trying to reach the program, as they do in a browser.
process.exit(passed ? 0 : 1);
