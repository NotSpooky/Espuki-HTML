// Opens pages with pictures of other sites in a real Chromium, and looks at every request that reaches those sites:
//
//   CHROMIUM=<path> node tests/pictures.mjs <program built from tests/tools/pictures.espuki>
//
// Every `*.example.com` is a server of this file on 127.0.0.1, and no other name has an address, so nothing leaves the computer.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { runTests, start } from './tools/browser.mjs';
import { openBrowser } from './tools/chromium.mjs';

const program = process.argv[2];
assert(program, 'Write the path of the program.');

// A picture whose left half is red and whose right half shows what is behind it.
function drawing(width, height) {
  const part = (name, bytes) => {
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    const named = Buffer.concat([Buffer.from(name), bytes]);
    size.writeUInt32BE(bytes.length);
    sum.writeUInt32BE(crc32(named));
    return Buffer.concat([size, named, sum]);
  };
  const header = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0]);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  const row = Buffer.concat([Buffer.from([0]), ...Array.from({ length: width }, (_, x) => Buffer.from(x < width / 2 ? [255, 0, 0, 255] : [0, 0, 0, 0]))]);
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', header), part('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), part('IEND', Buffer.alloc(0))]);
}

const small = drawing(40, 20);
const large = drawing(3000, 1500);
const answers = {
  '/moved.png': [302, { location: 'https://second.example.com/small.png' }],
  '/unsafe.png': [302, { location: 'http://pictures.example.com/small.png' }],
  '/near.png': [302, { location: '/small.png' }],
  '/large.png': [200, { 'content-type': 'image/png' }, large],
  '/page.html': [200, { 'content-type': 'text/html' }, '<img src="https://second.example.com/small.png">'],
  '/missing.png': [404, { 'content-type': 'text/plain' }, 'There is no picture.'],
  '/hostile.svg': [200, { 'content-type': 'image/svg+xml', link: '<https://second.example.com/hint.png>; rel=prefetch, <https://second.example.com/hint.css>; rel=preload; as=style' },
    `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" onload="fetch('https://second.example.com/script')"><script>fetch('https://second.example.com/script')</script>
      <style>@import url(https://second.example.com/style.css);</style><image href="https://second.example.com/small.png" width="30" height="30"/><foreignObject><iframe xmlns="http://www.w3.org/1999/xhtml" src="https://second.example.com/page.html"/></foreignObject></svg>`],
};
let asked = [];
const folder = mkdtempSync(join(tmpdir(), 'espuki-html-'));
const [key, cert] = [join(folder, 'key.pem'), join(folder, 'cert.pem')];
execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=example.com', '-addext', 'subjectAltName=DNS:*.example.com'], { stdio: 'pipe' });
const others = https.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, ({ url, headers }, answer) => {
  // The browser asks for the icon of a site when it wants.
  if (url !== '/favicon.ico') asked.push({ address: `${headers.host}${url}`, cookie: headers.cookie, referrer: headers.referer });
  // The slow one never answers.
  if (url === '/slow.png') return;
  const [status, given, body] = answers[url] ?? [200, { 'content-type': 'image/png' }, small];
  answer.writeHead(status, { 'cache-control': 'no-store', ...given });
  answer.end(body);
});
// A site of somebody else, which tries to use the documents of the own site.
let hostile = '';
const attacker = http.createServer((_, answer) => { answer.writeHead(200, { 'content-type': 'text/html' }); answer.end(hostile); });
for (const server of [others, attacker]) await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });

const browser = await openBrowser([`--host-resolver-rules=MAP *.example.com 127.0.0.1:${others.address().port}, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost`, '--ignore-certificate-errors']);
const running = [];

// A page of the site, after its widget is there.
async function open(loads, path = '/', options = {}) {
  const { line, stop } = await start(program, 'tests/files', ...loads);
  running.push(stop);
  const opened = new URL(line.replace('Open ', ''));
  const page = await browser.page(opened.href, options);
  await page.until('typeof globalThis.show === "function"', 'the widget is there');
  if (path !== '/') {
    await page.send('Page.navigate', { url: opened.origin + path });
    await page.until(`location.pathname === ${JSON.stringify(path)} && typeof globalThis.show === "function"`, 'the widget of the other page is there');
  }
  asked = [];
  return Object.assign(page, { origin: opened.origin });
}
const show = (page, address, options = {}, width = null) => page.run(`show(${JSON.stringify(address)}, ${JSON.stringify(options)}, ${JSON.stringify(width)})`);
// The addresses that the other sites heard of. A browser sends a request again when a connection that it kept open is gone, so each one is
// here once. Where nobody may ask for anything, a test looks at `asked` itself.
const addresses = () => [...new Set(asked.map(({ address }) => address))].sort();
// This site has no icon.
const problemsOf = ({ problems }) => problems.filter((problem) => !problem.includes('/favicon.ico'));
const site = 'https://pictures.example.com';

const tests = {
  async 'should ask no other site for anything when the site opened nothing'() {
    const page = await open(['closed', '']);
    await page.send('Page.navigate', { url: `${page.origin}/direct` });
    await page.until('location.pathname === "/direct" && typeof globalThis.show === "function"', 'the page');
    // Its code gets nothing either.
    assert.deepEqual(await page.run(`Promise.all([
      fetch('${site}/data').then(() => 'came', () => 'stopped'),
      new Promise((resolve) => { const picture = new Image(); picture.onload = () => resolve('came'); picture.onerror = () => resolve('stopped'); picture.src = '${site}/script.png'; }),
      new Promise((resolve) => { const socket = new WebSocket('wss://pictures.example.com/'); socket.onopen = () => resolve('came'); socket.onerror = () => resolve('stopped'); }),
    ])`), ['stopped', 'stopped', 'stopped']);
    await page.pause(500);
    // The sheet is one that the site itself names.
    assert.deepEqual(addresses(), ['styles.example.com/app.css']);
  },

  async 'should load what the site opened and nothing more'() {
    const one = await open(['one', site], '/direct');
    await one.send('Page.reload');
    await one.until('document.querySelector("#direct img")?.naturalWidth === 40', 'the picture');
    await one.pause(500);
    assert.deepEqual(addresses(), ['pictures.example.com/direct.html', 'pictures.example.com/direct.png', 'styles.example.com/app.css']);
    assert.deepEqual(asked.filter(({ referrer }) => referrer), []);
    const every = await open(['every', ''], '/direct');
    await every.send('Page.reload');
    await every.until('document.querySelector("#direct img")?.naturalWidth === 40', 'the picture');
    await every.pause(500);
    assert.deepEqual(addresses(), ['pictures.example.com/direct.mp4', 'pictures.example.com/direct.png', 'styles.example.com/app.css']);
  },

  async 'should show a picture with its size, or the one that the text wants, in its place'() {
    const page = await open(['closed', '']);
    assert.equal(await show(page, `${site}/small.png`), '40 20');
    assert.equal(await show(page, `${site}/small.png`, { width: 20 }), '20 10');
    assert.equal(await show(page, `${site}/small.png`, { height: '60' }), '120 60');
    assert.equal(await show(page, `${site}/small.png`, { width: 50, height: 50 }), '50 50');
    assert.equal(await show(page, `${site}/small.png`, { width: '100%', height: -4 }), '40 20');
    assert.equal(await show(page, `${site}/small.png`, { width: 50, height: 50 }, '25px'), '25 25');
    assert.equal(await show(page, `${site}/large.png`, {}, '50vw'), '640 320');
    await page.resize({ width: 600 });
    await page.until('frame.getBoundingClientRect().width === 300 && frame.getBoundingClientRect().height === 150', 'the picture follows the window');
    assert.deepEqual(await page.run(`(() => {
      const root = frame.contentDocument.documentElement;
      const box = frame.contentDocument.images[0].getBoundingClientRect();
      return [box.width, box.height, root.clientWidth, root.clientHeight];
    })()`), [300, 150, 300, 150]);
    assert.deepEqual(addresses(), ['pictures.example.com/large.png', 'pictures.example.com/small.png']);
    assert.deepEqual(problemsOf(page), []);
  },

  async 'should describe the picture and leave the frame out of the way of the keyboard'() {
    const page = await open(['closed', '']);
    await show(page, `${site}/small.png`, { description: 'A "red" <half>' });
    assert.deepEqual(await page.run('[frame.contentDocument.images[0].alt, frame.getAttribute("aria-label")]'), ['A "red" <half>', 'A "red" <half>']);
    await page.run(`(() => {
      const [before, after] = ['before', 'after'].map((id) => Object.assign(document.createElement('button'), { id, textContent: id }));
      place.prepend(before);
      place.append(after);
      before.focus();
    })()`);
    await page.press('Tab');
    assert.equal(await page.run('document.activeElement.id'), 'after');
  },

  async 'should leave the presses, the wheel and the keys to the page when the pointer is over the picture'() {
    const page = await open(['closed', '']);
    await show(page, `${site}/small.png`, { width: 200, height: 100 });
    await page.run(`(() => {
      globalThis.heard = [];
      for (const type of ['click', 'wheel']) place.addEventListener(type, () => heard.push(type), { passive: true });
      document.addEventListener('keydown', ({ key }) => heard.push(key));
    })()`);
    const { x, y } = await page.run('(() => { const { x, y } = frame.getBoundingClientRect(); return { x: x + 50, y: y + 50 }; })()');
    await page.click({ x, y });
    await page.wheel(x, y, 10);
    await page.press('ArrowRight');
    assert.deepEqual(await page.run('heard'), ['click', 'wheel', 'ArrowRight']);
  },

  async 'should tell the other site nothing about the person or the page'() {
    const page = await open(['closed', '']);
    await page.send('Network.setCookie', { url: site, name: 'known', value: 'person', secure: true, sameSite: 'None' });
    // A visit of the site itself has the cookie, so the browser would give it.
    const visit = await browser.page(`${site}/visit`, { cookies: page.cookies });
    await visit.until('location.host === "pictures.example.com"', 'the visit');
    await visit.close();
    assert.equal(asked.find(({ address }) => address.endsWith('/visit')).cookie, 'known=person');
    asked = [];
    assert.equal(await show(page, `${site}/small.png`), '40 20');
    assert.deepEqual(addresses(), ['pictures.example.com/small.png']);
    assert.deepEqual(asked.filter(({ cookie, referrer }) => cookie || referrer), []);
  },

  async 'should only ask the site of the address'() {
    const page = await open(['closed', '']);
    assert.equal(await show(page, `${site}/near.png`), '40 20');
    assert.equal(await show(page, `${site}/hostile.svg`), '30 30');
    for (const name of ['moved.png', 'unsafe.png', 'page.html', 'missing.png']) assert.equal(await show(page, `${site}/${name}`), `The site gives no picture at this address: ${site}/${name} 0`);
    await page.pause(500);
    assert.deepEqual(addresses(), ['hostile.svg', 'missing.png', 'moved.png', 'near.png', 'page.html', 'small.png', 'unsafe.png'].map((name) => `pictures.example.com/${name}`));
    asked = [];
    for (const address of ['http://pictures.example.com/small.png', 'https://pictures.example.com;img-src */small.png', 'javascript:alert(1)', '/small.png']) assert.equal(await show(page, address), `The site gives no picture at this address: ${address} 0`);
    assert.deepEqual(asked, []);
  },

  async 'should take the frame away when the picture takes too long'() {
    const page = await open(['closed', '']);
    assert.equal(await show(page, `${site}/slow.png`, { patience: 700 }), `The picture did not arrive in time: ${site}/slow.png 0`);
    assert.deepEqual(problemsOf(page), []);
  },

  async 'should load the picture again with its text when the frame moves in the page'() {
    const page = await open(['closed', '']);
    await show(page, `${site}/small.png`, { description: 'Halves' });
    asked = [];
    await page.run('document.querySelector("main").prepend(frame)');
    await page.until('frame.contentDocument?.images[0]?.naturalWidth === 40 && frame.contentDocument.images[0].alt === "Halves"', 'the picture is there again');
    assert.deepEqual([addresses(), await page.run('frame.getBoundingClientRect().width')], [['pictures.example.com/small.png'], 40]);
  },

  async 'should show the page behind the transparent part of a picture in both themes'() {
    for (const isDark of [false, true]) {
      const page = await open(['closed', ''], '/', { isDark, width: 400, height: 300 });
      await page.run('document.documentElement.style.colorScheme = "light dark"; document.body.style.background = "rgb(10, 120, 30)"');
      await show(page, `${site}/small.png`, { width: 100, height: 60 });
      const { x, y } = await page.run('(() => { frame.scrollIntoView(); const { x, y } = frame.getBoundingClientRect(); return { x, y }; })()');
      const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
      const colors = await page.run(`(async () => {
        const picture = new Image();
        picture.src = 'data:image/png;base64,${data}';
        await picture.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width: picture.width, height: picture.height });
        const pen = canvas.getContext('2d');
        pen.drawImage(picture, 0, 0);
        return [25, 75].map((left) => [...pen.getImageData(${x} + left, ${y} + 30, 1, 1).data].slice(0, 3).join(' '));
      })()`);
      assert.deepEqual(colors, ['255 0 0', '10 120 30'], `dark: ${isDark}`);
    }
  },

  async 'should give the document to nobody else'() {
    const page = await open(['closed', '']);
    const document = `${page.origin}/outside-picture?address=${encodeURIComponent(`${site}/small.png`)}`;
    hostile = `<iframe src="${document}"></iframe><img src="${document}"><object data="${document}"></object><embed src="${document}">`;
    // One is another site, and the other one is only another port.
    for (const host of ['localhost', '127.0.0.1']) {
      const other = await browser.page(`http://${host}:${attacker.address().port}/`);
      await other.until('document.readyState === "complete" && document.querySelector("iframe")', 'the page of somebody else');
      await other.pause(500);
    }
    const alone = await browser.page(document);
    await alone.until('document.readyState === "complete" && location.pathname === "/outside-picture"', 'the document in a tab');
    assert.equal(await alone.run('document.images.length'), 0);
    assert.deepEqual(asked, []);
  },
};

const hasPassed = await runTests(tests);
await browser.close();
for (const stop of running) stop();
for (const server of [others, attacker]) { server.closeAllConnections(); server.close(); }
rmSync(folder, { recursive: true });
process.exit(hasPassed ? 0 : 1);
