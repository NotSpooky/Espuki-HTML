// Opens pages in a real Chromium through a network that goes silent: it takes everything and gives nothing back, as a phone with a weak
// signal has it. A proxy with HTTPS and HTTP/2 is behind the network, as on the internet. All the tests run at the same time:
//
//   CHROMIUM=<path> node tests/silence.mjs <program built from tests/tools/silence.espuki>

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import http2 from 'node:http2';
import https from 'node:https';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runTests, start } from './tools/browser.mjs';
import { openBrowser } from './tools/chromium.mjs';

const program = process.argv[2];
assert(program, 'Write the path of the program.');
const pause = (time) => new Promise((resolve) => { setTimeout(resolve, time); });
const listen = (server) => new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve(server.address().port)); });

const folder = mkdtempSync(join(tmpdir(), 'espuki-html-'));
const [key, cert] = [join(folder, 'key.pem'), join(folder, 'cert.pem')];
execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=example.com', '-addext', 'subjectAltName=DNS:*.example.com'], { stdio: 'pipe' });
const secrets = { key: readFileSync(key), cert: readFileSync(cert) };

// The network between the browsers and a proxy. What it holds while it is silent arrives later, as the packets that a computer sends
// again. `state` has what it does now: whether it holds the requests and the answers, and how long everything takes. It also counts the
// times that something came from the server. The network goes silent by itself after a connection took more than `most` bytes.
async function openNetwork(target) {
  const state = { holdsRequests: false, holdsAnswers: false, delay: 0, answers: 0, most: Infinity };
  const connections = new Set();
  const server = net.createServer((near) => {
    const connection = { near, far: net.connect(target, '127.0.0.1'), held: [], isDead: false, taken: 0 };
    connections.add(connection);
    for (const [from, to, holds] of [[near, connection.far, 'holdsRequests'], [connection.far, near, 'holdsAnswers']]) {
      const pass = (act) => setTimeout(() => { if (connection.isDead) return; if (state[holds] || connection.held.some(([other]) => other === to)) connection.held.push([to, act]); else act(); }, state.delay);
      from.on('data', (bytes) => {
        if (to === near) state.answers += 1;
        else connection.taken += bytes.length;
        pass(() => to.write(bytes));
        // After what is on its way already, which still arrives.
        if (connection.taken > state.most) setTimeout(() => Object.assign(state, { holdsRequests: true, holdsAnswers: true }), state.delay);
      });
      from.on('end', () => pass(() => to.end()));
      from.on('error', () => {});
    }
  });
  return {
    port: await listen(server),
    state,
    silence() { Object.assign(state, { holdsRequests: true, holdsAnswers: true }); },
    speak() {
      Object.assign(state, { holdsRequests: false, holdsAnswers: false });
      for (const { held } of connections) for (const [, act] of held.splice(0)) act();
    },
    // The connections of now give nothing any more, not even when the network speaks again. The server can hear that they ended.
    kill(isKnown) { for (const connection of connections) { connection.isDead = true; if (isKnown) connection.far.destroy(); } },
    close() { for (const { near, far } of connections) { near.destroy(); far.destroy(); } server.close(); },
  };
}

// The site with a proxy in front of it, which writes down the requests that arrive.
async function openSite(origin, isOld, patience) {
  const arrived = join(folder, new URL(origin).hostname);
  mkdirSync(arrived);
  const { line, stop } = await start(program, origin, arrived, String(patience));
  const target = Number(/:(\d+)$/.exec(line)[1]);
  const requests = [];
  const pass = (request, answer) => {
    const headers = Object.fromEntries(Object.entries(request.headers).filter(([name]) => !name.startsWith(':')));
    requests.push(`${request.method} ${request.url}`);
    const asked = http.request({ host: '127.0.0.1', port: target, path: request.url, method: request.method, headers: { ...headers, host: new URL(origin).host }, agent: false }, (given) => {
      const { connection, 'transfer-encoding': coding, ...kept } = given.headers;
      answer.writeHead(given.statusCode, kept);
      given.pipe(answer);
      given.on('error', () => answer.destroy());
    });
    asked.on('error', () => answer.destroy());
    answer.on('close', () => asked.destroy());
    request.pipe(asked);
  };
  const proxy = isOld ? https.createServer(secrets, pass) : http2.createSecureServer(secrets, pass);
  proxy.on('sessionError', () => {});
  return { port: await listen(proxy), requests, close() { proxy.close(); stop(); } };
}

const count = (page) => page.run('document.getElementById("press")?.textContent');
const isLost = 'document.documentElement.hasAttribute("data-disconnected")';
// Waits until the page knows that the connection is gone, and gives the seconds that it took.
async function lost(page, limit) {
  const start = performance.now();
  await page.until(isLost, 'the page knows that the connection is gone', limit);
  return (performance.now() - start) / 1000;
}
const isBack = (page) => page.until(`!${isLost}`, 'the page is back', 40_000);
// How often the connection of a page was gone or back until now.
const watch = (page) => page.run('globalThis.changes = 0; new MutationObserver((seen) => { changes += seen.length; }).observe(document.documentElement, { attributeFilter: ["data-disconnected"] }); globalThis.isSame = true; 0');
const repeated = (site) => site.requests.length - new Set(site.requests).size;

const tests = {
  async 'should notice a network that goes silent while nothing happens, and go on with the same page'({ open, network }) {
    const page = await open();
    await page.click('css=#press');
    network.silence();
    const seconds = await lost(page, 20_000);
    assert(seconds > 5 && seconds < 15, `after ${seconds} seconds`);
    await pause(3000);
    network.speak();
    await isBack(page);
    await page.click('css=#press');
    await page.until('document.getElementById("press")?.textContent === "2"', 'the next press');
    assert.equal(await page.run('isSame && document.documentElement.hasAttribute("data-unanswered")'), false);
  },

  async 'should do what the person pressed once when the network took it and gives it later'({ open, network, site }) {
    const page = await open();
    network.silence();
    await page.click('css=#press');
    const seconds = await lost(page, 10_000);
    assert(seconds < 7, `after ${seconds} seconds`);
    await page.click('css=#press');
    await pause(4000);
    network.speak();
    await isBack(page);
    await page.until('document.getElementById("press")?.textContent === "2"', 'both presses');
    await pause(2000);
    assert.equal(await count(page), '2');
    assert(repeated(site) > 0, 'a request that the network took goes again');
  },

  async 'should do what the person did once when only the answers got lost, also for the addresses'({ open, network, site }) {
    const page = await open();
    network.state.holdsAnswers = true;
    await page.click('css=#one');
    await lost(page, 10_000);
    await page.click('css=#press');
    await page.click('css=#two');
    network.kill();
    network.speak();
    await isBack(page);
    await page.until('document.getElementById("places")?.textContent === "start one two"', 'both addresses');
    await pause(1000);
    assert.deepEqual([await count(page), await page.run('location.pathname + " " + document.getElementById("places")?.textContent')], ['1', '/two start one two']);
    assert(repeated(site) > 0, 'a request whose answer got lost goes again');
  },

  async 'should not take a slow answer of the program for a lost connection'({ open }) {
    const page = await open();
    await watch(page);
    await page.click('css=#work');
    await page.until('document.getElementById("work")?.textContent === "1"', 'the work', 25_000);
    assert.equal(await page.run('changes'), 0);
  },

  async 'should get used to a network that is only slow'({ open, network }) {
    const page = await open();
    await watch(page);
    network.state.delay = 3000;
    await pause(35_000);
    assert(await page.run('changes') <= 2, 'the page takes the network for a lost one at most once');
    await page.click('css=#press');
    await page.until('document.getElementById("press")?.textContent === "1"', 'the press', 15_000);
    assert(await page.run(`changes <= 2 && !${isLost}`));
  },

  async 'should ask for nothing while nobody looks at the page, and look at once when somebody does'({ open, network, site }) {
    const page = await open();
    const show = (isHidden) => page.run(`Object.defineProperty(document, 'hidden', { configurable: true, value: ${isHidden} }); document.dispatchEvent(new Event('visibilitychange')); 0`);
    await page.click('css=#press');
    await pause(500);
    await show(true);
    await pause(500);
    const [requests, answers] = [site.requests.length, network.state.answers];
    assert.match(site.requests.at(-1), /^POST .*&hidden=true$/);
    await pause(27_000);
    // The server says something often enough for the proxies, and not as often as to a page in sight.
    assert(network.state.answers - answers <= 3, `${network.state.answers - answers} times`);
    network.silence();
    await pause(1000);
    assert.equal(site.requests.length, requests);
    assert.equal(await page.run(isLost), false);
    await show(false);
    const seconds = await lost(page, 10_000);
    assert(seconds < 7, `after ${seconds} seconds`);
    network.speak();
    await isBack(page);
    assert.equal(await page.run('isSame && document.getElementById("press")?.textContent'), '1');
  },

  async 'should say that nobody knows what became of a press when a new page took the place of the old one'({ open, network }) {
    const [pressed, idle] = [await open(), await open()];
    await idle.click('css=#press');
    await pause(500);
    network.silence();
    await pressed.click('css=#press');
    await Promise.all([lost(pressed, 10_000), lost(idle, 20_000)]);
    // The proxy gives up, and then the program forgets the page.
    network.kill(true);
    await pause(5000);
    network.speak();
    for (const page of [pressed, idle]) {
      await isBack(page);
      await page.until('document.getElementById("press")?.textContent === "0"', 'a new page');
    }
    const isUnanswered = 'document.documentElement.hasAttribute("data-unanswered")';
    assert.deepEqual([await pressed.run(isUnanswered), await idle.run(isUnanswered)], [true, false]);
    await pressed.click('css=#press');
    await pressed.until(`document.getElementById("press")?.textContent === "1" && !${isUnanswered}`, 'the program answers the next press');
  },

  async 'should say that a file did not arrive when the network was silent for long'({ open, network, site }) {
    const page = await open();
    const path = join(folder, 'large.bin');
    writeFileSync(path, Buffer.alloc(40_000_000));
    const { root } = await page.send('DOM.getDocument');
    const { nodeId } = await page.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input' });
    // A file that did not start yet could still arrive through another connection.
    network.state.most = 1_000_000;
    await page.send('DOM.setFileInputFiles', { nodeId, files: [path] });
    await lost(page, 20_000);
    assert(site.requests.some((request) => request.startsWith('POST /files/')), 'the file is on its way');
    await pause(32_000);
    network.kill();
    network.state.most = Infinity;
    network.speak();
    await isBack(page);
    await page.until('document.getElementById("files")?.textContent === "refused"', 'the page says that the file did not arrive', 30_000);
  },
};

const names = Object.keys(tests);
// The browser finds out by itself that a connection of HTTP/2 is dead, and waits for the answer to a file for ever without it.
const isOld = (name) => name.includes('a file');
const patienceOf = (name) => (name.includes('a new page') ? 3000 : 60_000);
const origins = names.map((_, place) => `https://site${place}.example.com`);
const sites = await Promise.all(names.map((name, place) => openSite(origins[place], isOld(name), patienceOf(name))));
const networks = await Promise.all(sites.map(({ port }) => openNetwork(port)));
const rules = networks.map(({ port }, place) => `MAP site${place}.example.com 127.0.0.1:${port}`);
const browser = await openBrowser([`--host-resolver-rules=${rules.join(', ')}, MAP * ~NOTFOUND`, '--ignore-certificate-errors']);
const passed = await Promise.all(names.map((name, place) => runTests({
  [name]: () => tests[name]({
    network: networks[place],
    site: sites[place],
    async open() {
      const page = await browser.page(`${origins[place]}/`);
      await page.until('document.querySelector("[data-joined]") !== null', 'the page', 15_000);
      await page.run('globalThis.isSame = true');
      // What the page says about its first version.
      await pause(500);
      return page;
    },
  }),
})));
await browser.close();
for (const opened of [...networks, ...sites]) opened.close();
rmSync(folder, { recursive: true });
process.exit(passed.every((hasPassed) => hasPassed) ? 0 : 1);
