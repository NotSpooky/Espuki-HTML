// Uses the example of tasks through its server as a browser does, with `client.js` and a DOM without a browser:
//
//   node tests/server.mjs <program built from tests/tools/site.espuki>
//
// The program runs in the folder of the library, where the files of the example are.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { connect as connectSocket } from 'node:net';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { connect } from '../client.js';
import { find, openDocument, seen } from './tools/dom.mjs';

const program = process.argv[2];
assert(program, 'Write the path of the program.');

const child = spawn(program, { cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: ['ignore', 'pipe', 'inherit'] });
const address = await new Promise((resolve, reject) => {
  createInterface({ input: child.stdout }).once('line', (line) => resolve(new URL(line.replace('Open ', ''))));
  child.once('exit', (status) => reject(new Error(`The program ended with ${status}.`)));
});
const { origin } = address;

// The path goes as it is, because a URL would lose its `..`.
function ask(path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port: address.port, path, method, headers, agent: false }, (answer) => {
      let text = '';
      answer.setEncoding('utf8');
      answer.on('data', (part) => { text += part; });
      answer.on('end', () => resolve({ status: answer.statusCode, headers: answer.headers, text }));
    });
    request.on('error', reject);
    request.end(body);
  });
}

const entered = await ask(address.pathname + address.search);
const cookie = entered.headers['set-cookie'][0].split(';')[0];
const known = { cookie };

// What a browser gives to `client.js`: the stream of changes and the requests, with the cookie of the page.
const streams = [];
globalThis.EventSource = class {
  #heard = {};

  constructor(path) {
    streams.push(this);
    this.request = http.get(origin + path, { headers: known, agent: false }, (answer) => {
      let rest = '';
      answer.setEncoding('utf8');
      answer.on('data', (part) => {
        const events = (rest + part).split('\n\n');
        rest = events.pop();
        for (const event of events) {
          const fields = Object.fromEntries(event.split('\n').map((line) => /^(\w+): (.*)$/.exec(line).slice(1)));
          this.#heard[fields.event ?? 'message']({ data: fields.data });
        }
      });
    });
    this.request.on('error', () => {});
  }

  addEventListener(name, hear) { this.#heard[name] = hear; }

  close() { this.request.destroy(); }
};
globalThis.fetch = (path, { method, body }) => ask(path, { method, body, headers: { ...known, origin } });

// A tab with the page.
function openTab() {
  const root = openDocument();
  connect(root);
  const all = (name) => {
    const found = [];
    find(root, (node) => { if (node.localName === name) found.push(node); return false; });
    return found;
  };
  return {
    all,
    press(text) { all('button').find((button) => button.textContent === text).dispatch('click'); },
    type(field, text) { field.value = text; field.dispatch('input'); },
    async until(isTrue, what) {
      for (let turn = 0; turn < 400; turn += 1) {
        if (isTrue()) return;
        await new Promise((resolve) => { setTimeout(resolve, 5); });
      }
      assert.fail(`This did not happen: ${what}. The page: ${seen(root)}`);
    },
  };
}
const titles = (tab) => tab.all('label').map((label) => label.textContent);

const tests = {
  async 'should refuse what does not have the key'() {
    assert.equal((await ask('/')).status, 403);
    assert.equal((await ask('/?key=00000000000000000000000000000000')).status, 403);
    assert.equal((await ask('/changes')).status, 403);
    assert.equal((await ask('/tasks.css', { headers: { cookie: `${cookie}0` } })).status, 403);
  },

  async 'should refuse messages of other pages'() {
    const body = '{"drawn":1}';
    assert.equal((await ask('/events/a', { method: 'POST', body, headers: known })).status, 403);
    assert.equal((await ask('/events/a', { method: 'POST', body, headers: { ...known, origin: 'http://127.0.0.1:1' } })).status, 403);
    assert.equal((await ask('/events/a', { method: 'POST', body, headers: { ...known, origin } })).status, 204);
    assert.equal((await ask('/events/a', { method: 'POST', body: '{"drawn":-1}', headers: { ...known, origin } })).status, 400);
  },

  async 'should show only the files of its folder'() {
    assert.equal(entered.status, 303);
    const page = await ask('/', { headers: known });
    assert.match(page.text, /<script type="module" src="\/client\.js">/);
    assert(!page.text.includes(address.searchParams.get('key')));
    const styles = await ask('/tasks.css', { headers: known });
    assert.equal(styles.headers['content-type'], 'text/css; charset=utf-8');
    assert.match(styles.text, /^:root/);
    for (const path of ['/../server.espuki', '/../files/tasks.css', '/%2e%2e/files/tasks.css', '//etc/passwd', '/.hidden.css', '/none.css', '/tasks', '/']) {
      assert.equal((await ask(path, { headers: known })).status, path === '/' ? 200 : 404, path);
    }
  },

  async 'should refuse a request that is not HTTP and answer the next one'() {
    const answer = await new Promise((resolve, reject) => {
      const socket = connectSocket(address.port, '127.0.0.1', () => socket.write('hello\r\n\r\n'));
      let text = '';
      socket.on('data', (part) => { text += part; });
      socket.on('end', () => resolve(text));
      socket.on('error', reject);
    });
    assert.match(answer, /^HTTP\/1\.1 400 /);
    assert.equal((await ask('/', { headers: known })).status, 200);
  },

  async 'should add, change, finish, filter and remove tasks'() {
    const tab = openTab();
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
    tab.press('All');
    await tab.until(() => tab.all('button').find((button) => button.textContent === 'All').attributes.get('aria-pressed') === 'true', 'every task');
    assert.deepEqual(titles(tab), ['Show it in a browser']);
  },

  async 'should give each tab a state of its own and go on when one closes'() {
    const first = openTab();
    await first.until(() => titles(first).length === 2, 'the first tab');
    const second = openTab();
    await second.until(() => titles(second).length === 2, 'the second tab');
    first.press('Remove');
    await first.until(() => titles(first).length === 1, 'the task that went away');
    streams.at(-2).close();
    second.press('Done');
    await second.until(() => titles(second).length === 1, 'the tasks done');
    assert.deepEqual(titles(second), ['Write the first component']);
  },
};

let failed = 0;
for (const [name, test] of Object.entries(tests)) {
  try {
    await test();
    console.log(`passed ${name}`);
  } catch (problem) {
    failed += 1;
    console.log(`failed ${name}\n${problem.stack}`);
  }
}
for (const stream of streams) stream.close();
child.removeAllListeners('exit');
child.kill();
process.exitCode = failed === 0 ? 0 : 1;
