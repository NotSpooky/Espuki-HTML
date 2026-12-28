// Uses the site of `tests/tools/internet.espuki` through a proxy with HTTPS, as a person on the internet does, with
// connections that fail and files:
//
//   node tests/internet.mjs <program built from tests/tools/internet.espuki> [name of a test]
//
// The proxy has the same rules for the encryption as the one of `docs/internet.md`.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openBrowser, runApart, runTests, start } from './tools/browser.mjs';

const program = process.argv[2];
assert(program, 'Write the path of the program.');
const chosen = process.argv[3];
const pause = (time) => new Promise((resolve) => { setTimeout(resolve, time); });
const presses = (tab) => tab.all('button')[0]?.textContent;
const files = (tab) => tab.all('li').map((item) => item.textContent);
const file = (name, size, letter = 'a') => new File([letter.repeat(size)], name, { type: 'text/plain' });
function choose(tab, ...chosen) {
  const field = tab.all('input')[0];
  field.files = chosen;
  field.dispatch('change');
}
async function openTab(browser) {
  const tab = await browser.openTab('/');
  await tab.until(() => presses(tab) === '0', 'the first page');
  return tab;
}
// A page whose button the person pressed once. `session` gives the name of the page in its last message to the server.
async function openPressed() {
  const browser = openBrowser(origin, secure);
  const tab = await openTab(browser);
  let session = '';
  const { send } = browser.network;
  browser.network.send = (path, options) => { session = path.split(/[/?]/)[2]; return send(path, options); };
  tab.press('0');
  await tab.until(() => presses(tab) === '1', 'the press');
  return { browser, tab, session: () => session };
}
const waits = () => !globalThis.document.documentElement.hasAttribute('data-disconnected');

const tests = {
  async 'should give each browser a cookie that proves who it is, and its name to the program'() {
    const browser = openBrowser(origin, secure);
    const lost = await browser.ask('/changes?at=%2F');
    assert.deepEqual([lost.headers['content-type'], lost.text, lost.headers['set-cookie']], ['text/event-stream; charset=utf-8', 'data: {"stranger":true}\n\n', undefined]);
    const { headers } = await browser.ask('/');
    assert.match(headers['set-cookie'][0], /^__Host-espuki-visitor=[0-9a-f]{32}; HttpOnly; SameSite=Lax; Path=\/; Secure$/);
    assert.equal((await browser.ask('/')).headers['set-cookie'], undefined);
    const tab = await openTab(browser);
    const name = tab.all('p')[0].textContent;
    assert.match(name, /^[0-9a-f]{64}$/);
    assert(![...browser.cookies.values()].includes(name));
    const again = await openTab(browser);
    assert.equal(again.all('p')[0].textContent, name);
    const other = openBrowser(origin, secure);
    const stranger = await openTab(other);
    assert.notEqual(stranger.all('p')[0].textContent, name);
    browser.close();
    other.close();
  },

  async 'should agree on keys that protect against quantum computers, or refuse the connection'() {
    const agreed = (options) => new Promise((resolve) => {
      const request = https.get(origin, { ...secure, agent: false, ...options }, (answer) => {
        const { socket } = answer;
        resolve([socket.getProtocol(), socket.getCipher().name, socket.getEphemeralKeyInfo().name].join(' '));
        answer.resume();
      });
      request.on('error', () => resolve('refused'));
    });
    assert.equal(await agreed({}), 'TLSv1.3 TLS_AES_256_GCM_SHA384 X25519MLKEM768');
    assert.equal(await agreed({ ecdhCurve: 'X25519MLKEM768:X25519:MLKEM1024' }), 'TLSv1.3 TLS_AES_256_GCM_SHA384 MLKEM1024');
    assert.equal(await agreed({ ecdhCurve: 'X25519:P-256:P-384' }), 'refused');
    assert.equal(await agreed({ ciphers: 'TLS_AES_128_GCM_SHA256' }), 'refused');
    assert.equal(await agreed({ maxVersion: 'TLSv1.2' }), 'refused');
  },

  async 'should only take messages and files from its own page'() {
    const browser = openBrowser(origin, secure);
    await browser.ask('/');
    for (const path of ['/events/a', '/files/a']) {
      const body = '{"drawn":1}';
      assert.equal((await browser.ask(path, { method: 'POST', body })).status, 403);
      assert.equal((await browser.ask(path, { method: 'POST', body, headers: { origin: 'https://example.com' } })).status, 403);
      assert.equal((await browser.ask(path, { method: 'POST', body, headers: { origin: `http://127.0.0.1:${target}` } })).status, 403);
    }
    const large = await browser.ask('/events/a', { method: 'POST', body: 'a'.repeat(1_048_577), headers: { origin } }).catch(() => ({ status: 413 }));
    assert.equal(large.status, 413);
  },

  async 'should open a new page when the person writes more than a request can have'() {
    const { browser, tab } = await openPressed();
    const { error } = console;
    const problems = [];
    console.error = (problem) => problems.push(problem);
    tab.type(tab.all('textarea')[0], 'é'.repeat(600_000));
    await tab.until(() => presses(tab) === '0', 'a new page');
    console.error = error;
    assert.match(problems[0], /with the status 413/);
    tab.type(tab.all('textarea')[0], 'é'.repeat(500_000));
    tab.press('0');
    await tab.until(() => presses(tab) === '1', 'the press after a long text');
    browser.close();
  },

  async 'should not let another browser use a page, even with its name'() {
    const { browser, tab, session } = await openPressed();
    const thief = openBrowser(origin, secure);
    await thief.ask('/');
    const press = JSON.stringify({ event: { number: 9, version: 2, path: [0, 1], name: 'click', detail: 'nothing' } });
    assert.equal((await thief.ask(`/events/${session()}`, { method: 'POST', body: press, headers: { origin } })).status, 410);
    assert.equal((await thief.ask(`/files/${session()}`, { method: 'POST', body: 'a', headers: { origin } })).status, 413);
    await pause(50);
    assert.equal(presses(tab), '1');
    browser.close();
  },

  async 'should refuse messages that somebody made to do harm, and go on'() {
    const { browser, tab, session } = await openPressed();
    const event = { number: 2, version: 2, path: [0, 1], name: 'click', detail: 'nothing' };
    const huge = '18446744073709551615';
    const answers = async (bodies) => Promise.all(bodies.map(async (body) => (await browser.ask(`/events/${session()}`, { method: 'POST', body, headers: { origin } })).status));
    const wrong = [
      '{', '[]', 'null', '"drawn"', '{"drawn":-1}', '{"drawn":1.5}', `{"drawn":${huge}0}`, '{"drawn":1,"visited":"/"}', '{"visited":"/%ff"}',
      `${'['.repeat(100_000)}${']'.repeat(100_000)}`, '{"event":null}', '\u0000',
      ...[{ number: -1 }, { version: '2' }, { path: 'a' }, { path: [-1] }, { name: 1 }, { detail: {} }, { detail: { text: 1 } }, { detail: { text: 'a', checked: true } },
        { detail: { key: { name: 'a' } } }, { detail: { pointer: { x: 'a' } } }, { detail: { files: [{ arrived: { id: '../../etc/passwd', name: 'a', type: 'b' } }] } },
        { detail: { files: [{ refused: { name: 'a', problem: 'other' } }] } }].map((change) => JSON.stringify({ event: { ...event, ...change } })),
    ];
    const given = await answers(wrong);
    assert.deepEqual(wrong.filter((_, place) => given[place] !== 400), []);
    // These have the right form and name things that are not there.
    const strange = [{ path: [] }, { path: [Number.MAX_SAFE_INTEGER] }, { path: Array(50_000).fill(0) }, { name: 'nothing' }, { version: 999 }, { detail: { value: { a: [1] } } }, { detail: { text: 'a' } }]
      .map((change) => JSON.stringify({ event: { ...event, ...change } }));
    assert.deepEqual([...new Set(await answers([...strange, `{"drawn":${huge}}`, JSON.stringify({ event }).replace('"number":2', `"number":${huge}`)]))], [204]);
    const other = await openTab(openBrowser(origin, secure));
    other.press('0');
    await other.until(() => presses(other) === '1', 'the press of another person');
    browser.close();
  },

  async 'should go on with the same page after the connection ends'() {
    const { browser, tab } = await openPressed();
    const button = tab.all('button')[0];
    browser.streams[0].cut();
    assert(!waits());
    tab.press('1');
    await tab.until(() => waits() && presses(tab) === '2', 'the press without a connection');
    assert.equal(tab.all('button')[0], button);
    browser.close();
  },

  async 'should give again a change that the network lost'() {
    const browser = openBrowser(origin, secure);
    const tab = await openTab(browser);
    browser.streams[0].isDeaf = true;
    tab.press('0');
    tab.type(tab.all('textarea')[0], 'a note');
    await pause(100);
    assert.equal(presses(tab), '0');
    browser.streams[0].cut();
    await tab.until(() => presses(tab) === '1', 'the change');
    tab.press('1');
    await tab.until(() => presses(tab) === '2', 'the next change');
    assert.equal(tab.all('textarea')[0].value, 'a note');
    browser.close();
  },

  async 'should do each thing once when the answer to a request gets lost'() {
    const browser = openBrowser(origin, secure);
    const tab = await openTab(browser);
    const { send } = browser.network;
    let lost = 0;
    browser.network.send = async (...given) => {
      const answer = await send(...given);
      if (lost < 2) { lost += 1; throw new Error('The network failed.'); }
      return answer;
    };
    for (let press = 0; press < 5; press += 1) tab.press(presses(tab));
    await tab.until(() => presses(tab) === '5' && lost === 2, 'the presses');
    await pause(1100);
    assert.equal(presses(tab), '5');
    browser.close();
  },

  async 'should take each message of a page once, also when its request comes again after the next one'() {
    const { browser, tab, session } = await openPressed();
    const say = async (after, ...messages) => (await browser.ask(`/events/${session()}?after=${after}`, { method: 'POST', body: messages.map((message) => JSON.stringify(message)).join('\n'), headers: { origin } })).status;
    const press = (number, version) => ({ event: { number, version, path: [0, 1], name: 'click', detail: 'nothing' } });
    await pause(200);
    // The page has drawn two versions and sent a press before. Each of these presses has a number that the program did not see yet.
    assert.equal(await say(3, press(10, 2), { drawn: 3 }, press(11, 3), { drawn: 4 }), 204);
    assert.equal(await say(3, press(20, 4), { drawn: 5 }, press(21, 5), { drawn: 6 }), 204);
    assert.equal(await say(5, press(30, 4), { drawn: 5 }, press(31, 4), { drawn: 5 }), 204);
    await tab.until(() => presses(tab) === '4', 'the presses');
    for (const after of ['', '-1', '1.5', '18446744073709551615', '18446744073709551616']) assert.equal(await say(after), 204);
    await pause(100);
    assert.equal(presses(tab), '4');
    assert.equal((await browser.ask(`/events/${'0'.repeat(32)}?after=0`, { method: 'POST', body: '', headers: { origin } })).status, 410);
    browser.close();
  },

  async 'should open a new page when the program started again or forgot the page'() {
    const { browser, tab } = await openPressed();
    running.stop();
    await tab.until(() => !waits(), 'the page without a program');
    running = await open();
    await tab.until(() => waits() && presses(tab) === '0', 'a new page');
    tab.press('0');
    await tab.until(() => presses(tab) === '1', 'a press in the new page');
    browser.close();
  },

  async 'should tell the program the address of the visitor in the network, which nobody can invent'() {
    const browser = openBrowser(origin, secure);
    const network = (tab) => tab.all('p')[1].textContent;
    assert.match(network(await openTab(browser)), /^(::ffff:)?127\.0\.0\.1$|^::1$/);
    const invented = await browser.ask('/', { headers: { 'x-forwarded-for': '203.0.113.7' } });
    assert(!invented.text.includes('203.0.113.7'));
    // What the program gets from a proxy that adds the address to the ones that the visitor wrote, and other texts.
    const direct = openBrowser(`http://127.0.0.1:${target}`);
    const said = async (forwarded) => /<p>([^<]*)<\/p><\/main>/.exec((await direct.ask('/', { headers: { 'x-forwarded-for': forwarded } })).text)[1];
    assert.equal(await said('203.0.113.7, 198.51.100.4'), '198.51.100.4');
    assert.equal(await said('2001:db8::1'), '2001:db8::1');
    for (const wrong of ['<b>', '', '1.2.3.4,', 'unknown', '1'.repeat(46)]) assert.equal(await said(wrong), 'unknown', wrong);
    browser.close();
  },

  async 'should give the answers of the program that are not pages'() {
    const browser = openBrowser(origin, secure);
    const health = await browser.ask('/health');
    assert.deepEqual([health.status, health.text, health.headers['content-type'], health.headers['cache-control']], [200, 'ok', 'text/plain; charset=utf-8', 'no-store']);
    // A computer that only asks whether the program lives is no visitor.
    assert.equal(health.headers['set-cookie'], undefined);
    const drawing = await browser.ask('/drawing');
    assert.deepEqual([drawing.headers['content-type'], drawing.headers['cache-control']], ['image/svg+xml', 'public, max-age=60']);
    assert.match(drawing.headers['content-security-policy'], /sandbox/);
    assert.equal((await browser.ask('/broken')).status, 500);
    assert.equal((await browser.ask('/health')).status, 200);
    browser.close();
  },

  async 'should give a file only to the visitor who may see it'() {
    const browser = openBrowser(origin, secure);
    const tab = await openTab(browser);
    const address = `/kept/${tab.all('p')[0].textContent}`;
    // The program has no file yet.
    assert.equal((await browser.ask(address)).status, 404);
    writeFileSync(join(kept, 'first'), 'only for me');
    const mine = await browser.ask(address);
    assert.deepEqual([mine.status, mine.text, mine.headers['cache-control']], [200, 'only for me', 'private, max-age=86400']);
    const other = openBrowser(origin, secure);
    await other.ask('/');
    for (const stranger of [other, openBrowser(origin, secure)]) {
      const theirs = await stranger.ask(address);
      assert.deepEqual([theirs.status, theirs.text, theirs.headers['cache-control']], [404, 'There is no such file.', 'no-store']);
    }
    browser.close();
  },

  async 'should take the files that the person chooses or leaves on an element'() {
    const browser = openBrowser(origin, secure);
    const tab = await openTab(browser);
    choose(tab, file('a b.txt', 1000), file('../é.txt', 0));
    assert(tab.all('input')[0].hasAttribute('data-uploading'));
    await tab.until(() => files(tab).length === 2, 'the files');
    assert.deepEqual(files(tab), ['a b.txt text/plain 1000', '../é.txt text/plain 0']);
    assert(!tab.all('input')[0].hasAttribute('data-uploading'));
    const names = readdirSync(arrived);
    assert.deepEqual(names.map((name) => /^[0-9a-f]{32}-(\d+)$/.exec(name)[1]).sort(), ['0', '1000']);
    assert.equal(readFileSync(join(arrived, names.find((name) => name.endsWith('-1000'))), 'utf8'), 'a'.repeat(1000));

    const place = tab.all('div').find((node) => node.getAttribute('class') === 'place');
    for (const drag of ['dragenter', 'dragover']) assert.equal(place.dispatch(drag).defaultPrevented, true);
    assert.equal(place.dispatch('drop', { dataTransfer: { files: [file('c.txt', 5)] } }).defaultPrevented, true);
    await tab.until(() => files(tab)[0] === 'c.txt text/plain 5', 'the file on the element');
    assert.equal(place.dispatch('drop', { dataTransfer: { files: [] } }).defaultPrevented, true);
    assert(!place.hasAttribute('data-uploading'));
    browser.close();
  },

  async 'should refuse the files that are too large, one by one and together'() {
    const browser = openBrowser(origin, secure);
    const tab = await openTab(browser);
    choose(tab, file('a', 3001), file('b', 2000), file('c', 2000), file('d', 1000));
    await tab.until(() => files(tab).length === 4, 'the files');
    assert.deepEqual(files(tab), ['a is too large', 'b text/plain 2000', 'c is too large', 'd text/plain 1000']);
    browser.close();
  },

  async 'should give back the place of a file that did not arrive'() {
    const browser = openBrowser(origin, secure);
    const tab = await openTab(browser);
    const { send } = browser.network;
    browser.network.send = (path, options) => {
      if (!path.startsWith('/files/')) return send(path, options);
      browser.network.send = send;
      return new Promise((resolve, reject) => {
        const request = https.request(origin + path, { method: 'POST', headers: { ...options.headers, cookie: [...browser.cookies][0].join('=') }, agent: false, ...secure });
        request.on('error', reject);
        request.write('a'.repeat(100));
        setTimeout(() => request.destroy(new Error('The network failed.')), 50);
      });
    };
    choose(tab, file('a', 3000));
    await tab.until(() => files(tab)[0] === 'a failed', 'the file that failed');
    choose(tab, file('b', 3000));
    await tab.until(() => files(tab)[0] === 'b text/plain 3000', 'the next file');
    browser.close();
  },

  async 'should not take the path of another file as an uploaded one'() {
    const { browser, tab, session } = await openPressed();
    const ids = ['../../etc/passwd', '/etc/passwd', `${'a'.repeat(32)}-1/../x`, `${'a'.repeat(32)}-01`];
    for (const [place, id] of ids.entries()) {
      const body = JSON.stringify({ event: { number: place + 2, version: 2, path: [0, 2], name: 'change', detail: { files: [{ arrived: { name: 'a', type: 'b', id } }] } } });
      assert.equal((await browser.network.send(`/events/${session()}`, { method: 'POST', body, headers: { origin } })).status, 400);
    }
    await pause(100);
    assert.deepEqual(files(tab), []);
    browser.close();
  },

  async 'should delete the files of a page that nobody sees, except the ones that the program keeps'() {
    const browser = openBrowser(origin, secure);
    const tab = await openTab(browser);
    choose(tab, file('a', 10, 'k'));
    await tab.until(() => files(tab).length === 1, 'the file');
    tab.press('Keep');
    await tab.until(() => readdirSync(kept).length === 1, 'the file that the program keeps');
    browser.close();
    await tab.until(() => readdirSync(arrived).length === 0, 'the server deletes the files');
    assert.equal(readFileSync(join(kept, 'first'), 'utf8'), 'k'.repeat(10));
  },
};

if (chosen === undefined) process.exit(await runApart(tests) ? 0 : 1);

const folder = mkdtempSync(join(tmpdir(), 'espuki-html-'));
const [arrived, kept] = [join(folder, 'arrived'), join(folder, 'kept')];
mkdirSync(kept);

const [key, cert] = [join(folder, 'key.pem'), join(folder, 'cert.pem')];
execFileSync('openssl', ['req', '-x509', '-newkey', 'ML-DSA-87', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'], { stdio: 'pipe' });
const rules = { minVersion: 'TLSv1.3', ecdhCurve: 'MLKEM1024 / X25519MLKEM768', ciphers: 'TLS_AES_256_GCM_SHA384' };
let target = 0;
const proxy = https.createServer({ key: readFileSync(key), cert: readFileSync(cert), ...rules }, (request, answer) => {
  const asked = http.request({ host: '127.0.0.1', port: target, path: request.url, method: request.method, headers: { ...request.headers, 'x-forwarded-for': request.socket.remoteAddress }, agent: false }, (given) => {
    answer.writeHead(given.statusCode, given.headers);
    given.pipe(answer);
    given.on('error', () => answer.destroy());
  });
  asked.on('error', () => answer.destroy());
  answer.on('close', () => asked.destroy());
  request.pipe(asked);
});
await new Promise((resolve) => { proxy.listen(0, resolve); });
const origin = `https://localhost:${proxy.address().port}`;

const open = async () => {
  const running = await start(program, origin, arrived, kept);
  target = Number(/:(\d+)$/.exec(running.line)[1]);
  return running;
};
let running = await open();
// What the browsers of today offer.
const secure = { ca: readFileSync(cert), ecdhCurve: 'X25519MLKEM768:X25519:P-256:P-384' };
const passed = await runTests({ [chosen]: tests[chosen] });
running.stop();
proxy.closeAllConnections();
proxy.close();
rmSync(folder, { recursive: true });
// The pages that are open keep trying to reach the program, as they do in a browser.
process.exit(passed ? 0 : 1);
