// Asks for the documents of a site as a browser, a search engine and an impatient person do, and goes on with some of them:
//
//   node tests/first.mjs <program built from tests/tools/first.espuki>

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openBrowser, runTests, start } from './tools/browser.mjs';
import { all } from './tools/dom.mjs';

const program = process.argv[2];
assert(program, 'Write the path of the program.');

const folder = mkdtempSync(join(tmpdir(), 'espuki-html-'));
// Only the first three names have a hash: a date, a word and a part of a hash are too short.
const files = ['0123456789abcdef0.css', 'look-0123456789abcdef.css', 'app.3f2a9c1b7d4e6f803f2a9c1b.js', 'photo-20261227.png', 'a-capybara.png', 'a-0123456789abcde.css', '0123456789abcdeg.css'];
for (const name of files) writeFileSync(join(folder, name), name);
const { line, stop } = await start(program, folder);
const address = new URL(line.replace('Open ', ''));
const { origin } = address;
const enter = async () => {
  const browser = openBrowser(origin);
  await browser.ask(address.pathname + address.search);
  return browser;
};
// Only the last browser has the address and the history.
const stranger = await enter();
const browser = await enter();
await browser.ask('/arrived');
const { ask, openTab } = browser;
const session = ({ text }) => /data-session="([0-9a-f]{32})"/.exec(text)?.[1];
const withId = (tab, id) => tab.all('p').find((node) => node.getAttribute('id') === id)?.textContent;
const said = (tab) => withId(tab, 'said').split(', ');
const pause = (time) => new Promise((resolve) => { setTimeout(resolve, time); });

// What the program counted so far.
async function counts() {
  const tab = await openTab('/');
  tab.press('Count');
  await tab.until(() => withId(tab, 'counts').includes('joined') && said(tab).includes('joined'), 'the counts');
  return Object.fromEntries([...withId(tab, 'counts').matchAll(/(\w+) (\d+)/g)].map(([, name, count]) => [name, Number(count)]));
}

const tests = {
  async 'should answer with the content of the page, its title and the page to go on with'() {
    const answer = await ask('/arrived');
    assert.equal(answer.status, 200);
    assert.equal(answer.headers['cache-control'], 'no-store');
    assert.match(answer.text, /<title>Page arrived - First<\/title>/);
    assert.match(answer.text, /<h1>Page <em>arrived<\/em><\/h1>/);
    assert.match(answer.text, /<p id="texts">Hello, Ana<\/p>/);
    assert.match(session(answer), /^[0-9a-f]{32}$/);
  },

  async 'should say in the first answer what is around the page, and the status of one that is not there'() {
    const answer = await ask('/titled');
    assert.equal(answer.status, 200);
    const [, attributes, head] = /<html([^>]*)><head>(.*)<\/head>/s.exec(answer.text);
    assert.equal(attributes, ' data-page="data-theme lang style" data-theme="light" lang="es" style="color-scheme:light"');
    assert.match(head, /<title>Ana &lt;here&gt;<\/title>/);
    assert.match(head, /<script type="module" src="\/client\.js\?[0-9a-f]+"><\/script><meta content="#ffffff" data-page name="theme-color"><meta content="The page of &quot;Ana&quot;" data-page name="description">/);
    assert.match(head, /<meta content="https:\/\/first\.example\.com\/dot\.png" data-page property="og:image"><link data-page href="https:\/\/first\.example\.com\/titled" rel="canonical">$/);
    // The body has none of it.
    assert(!/<body>.*(<html|<meta|<title)/s.test(answer.text));
    const lost = await ask('/lost');
    assert.deepEqual([lost.status, /<h1>Page <em>lost<\/em><\/h1>/.test(lost.text)], [404, true]);
    assert(!lost.text.includes('status='));
  },

  async 'should change what is around the page without loading it again'() {
    const tab = await openTab('/');
    const { documentElement, head } = globalThis.document;
    const theme = head.childNodes.at(-1);
    const around = () => [documentElement.getAttribute('data-theme'), documentElement.style.cssText, documentElement.getAttribute('class'), documentElement.getAttribute('lang'), globalThis.document.title];
    const metas = () => all(head, 'meta').map((node) => node.getAttribute('content')).filter((content) => !content?.includes('device-width') && content !== null);
    assert.deepEqual(around(), ['light', 'color-scheme:light', null, 'en', 'Page  - First']);
    tab.press('Dark');
    await tab.until(() => documentElement.getAttribute('data-theme') === 'dark', 'the theme');
    assert.deepEqual(around(), ['dark', 'color-scheme:dark', 'night', 'en', 'Page  - First']);
    assert.deepEqual(metas(), ['#000000']);
    // The element is the one that the server wrote.
    assert.equal(head.childNodes.at(-1), theme);
    tab.press('Titled');
    await tab.until(() => globalThis.document.title === 'Ana <here>', 'the title of the page');
    assert.deepEqual(metas(), ['#000000', 'The page of "Ana"', 'https://first.example.com/dot.png']);
    assert.equal(all(head, 'link').length, 1);
    tab.type(tab.all('input')[0], 'Eva');
    await tab.until(() => globalThis.document.title === 'Eva <here>', 'the next title');
    tab.press('Dark');
    await tab.until(() => documentElement.getAttribute('class') === null, 'the theme');
    tab.back();
    await tab.until(() => globalThis.document.title === 'Page  - First', 'the title of the site');
    assert.deepEqual(around(), ['light', 'color-scheme:light', null, 'en', 'Page  - First']);
    assert.deepEqual([metas(), all(head, 'link').length], [['#ffffff'], 0]);
  },

  async 'should count until a moment with the clock of the server, and say when it is over'() {
    const answer = await ask('/timed');
    assert.match(answer.text, /Ready in <time aria-live="off" datetime="[^"]+" id="soon" role="timer" until="\d+">0:02<\/time> and <time aria-live="off" datetime="[^"]+" id="late" role="timer" units="day days h min s" until="\d+">3 h 20 min<\/time>/);
    // The clock of this computer is wrong.
    const { now } = Date;
    Date.now = () => now() - 3_600_000;
    const tab = await openTab('/timed');
    const time = (id) => tab.all('time').find((node) => node.getAttribute('id') === id);
    const start = performance.now();
    assert.equal(time('soon').textContent, '0:02');
    await tab.until(() => time('soon').textContent === '0:01', 'the next second');
    await tab.until(() => said(tab).includes('soon is over'), 'the end');
    const taken = performance.now() - start;
    assert(taken > 1000 && taken < 1700, `${taken} milliseconds`);
    Date.now = now;
    assert.deepEqual([time('soon').textContent, time('late').textContent], ['0:00', '3 h 20 min']);
    await pause(300);
    assert.equal(said(tab).filter((words) => words === 'soon is over').length, 1);
    // The element is not a countdown any more.
    tab.press('Stop');
    await tab.until(() => time('late').textContent === 'some day', 'the words of the page');
    await pause(150);
    assert.equal(time('late').textContent, 'some day');
  },

  async 'should write a moment in UTC, and in the time zone and the language of the person once the script knows them'() {
    const answer = await ask('/dated');
    const written = (html) => /<p id="dated">(.*?)<span/.exec(html)[1].replace(/<[^>]*>/g, '');
    assert.equal(written(answer.text), '2026-03-30 UTC | 2026-03-30 02:30 UTC | 2026-03-30 UTC | 2026-03-30 02:30 UTC | 2026-03-30 02:30:05 UTC');
    assert.match(answer.text, /<time datetime="2026-03-30T02:30:05Z" format="day:numeric;month:short;year:numeric" moment="1774837805000">/);
    const zone = process.env.TZ;
    process.env.TZ = 'America/Costa_Rica';
    const tab = await openTab('/dated');
    const times = () => tab.all('time').map((node) => node.textContent.replaceAll('\u202f', ' '));
    assert.deepEqual(times().slice(0, 4), ['Mar 29, 2026', 'Mar 29, 2026, 08:30 PM', 'Mar 29', 'Mar 29, 2026, 8:30 PM']);
    const own = new Date(1_774_837_805_000).toLocaleString().replaceAll('\u202f', ' ');
    assert.deepEqual(times().slice(4), [own, 'March 29']);
    // Another moment for one element, and another language for the page.
    tab.press('Open');
    await tab.until(() => times()[0] === '29 mar 2026', 'the other language');
    assert.deepEqual(times().slice(4), [new Date(0).toLocaleString().replaceAll('\u202f', ' '), '29 de marzo']);
    if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
  },

  async 'should let browsers keep its script until it changes'() {
    const [, address] = /<script type="module" src="([^"]+)">/.exec((await ask('/')).text);
    const script = await ask(address);
    assert.match(address, /^\/client\.js\?[0-9a-f]{16}$/);
    assert.equal(script.text, readFileSync(new URL('../client.js', import.meta.url), 'utf8'));
    assert.deepEqual([script.headers['content-type'], script.headers['cache-control']], ['text/javascript; charset=utf-8', 'public, max-age=31536000, immutable']);
    const other = await ask('/client.js');
    assert.deepEqual([other.text === script.text, other.headers['cache-control']], [true, 'no-store']);
  },

  async 'should let browsers keep the files whose name has a hash of their content'() {
    const answers = await Promise.all(files.map((name) => ask(`/${name}`)));
    assert.deepEqual(answers.map(({ text }) => text), files);
    const kept = 'public, max-age=31536000, immutable';
    assert.deepEqual(answers.map(({ headers }) => headers['cache-control']), [kept, kept, kept, ...Array(4).fill('no-store')]);
    // The proxy of the guide gives the files itself, with the same rule.
    const [, rule] = /location ~ "([^"]+)"/.exec(readFileSync(new URL('../docs/internet.md', import.meta.url), 'utf8'));
    assert.deepEqual(files.map((name) => new RegExp(rule).test(`/${name}`)), [true, true, true, false, false, false, false]);
  },

  async 'should not believe a network address that somebody writes in a site without a proxy'() {
    const answer = await ask('/', { headers: { 'x-forwarded-for': '203.0.113.7' } });
    assert.match(answer.text, /<p id="network">unknown<\/p>/);
  },

  async 'should write what waits for the script so that a browser does nothing with it before'() {
    const answer = await ask('/');
    assert.match(answer.text, /<form method="dialog">/);
    assert.match((await ask('/dialog')).text, /<dialog><button type="button">Close<\/button><\/dialog>/);
    assert.match((await ask('/widget')).text, /<espuki-widget data-loading module="\/frame\.js"><espuki-part name="field"><input aria-label="Inside" value="Ana">/);
  },

  async 'should go on with the elements of the document, and get the first event only once'() {
    const before = await counts();
    let nodes = [];
    const tab = await openTab('/arrived', ({ root }) => { nodes = ['h1', 'em', 'input', 'select', 'button', 'a'].flatMap((name) => all(root, name)); });
    // The image answers to an event that can be over, so it is another one.
    assert.deepEqual(['h1', 'em', 'input', 'select', 'button', 'a'].flatMap((name) => tab.all(name)), nodes);
    const texts = tab.all('p').find((node) => node.getAttribute('id') === 'texts');
    assert.deepEqual(texts.childNodes.map((node) => node.data), ['Hello, ', '', 'Ana']);
    tab.type(tab.all('input')[0], 'Eva');
    await tab.until(() => texts.textContent === 'Hello, Eva', 'the program answers');
    const after = await counts();
    assert.equal(after.opened - before.opened, 2);
    assert.equal(after.joined - before.joined, 2);
  },

  async 'should tell the program what the person did before the script ran'() {
    const tab = await openTab('/', ({ root }) => {
      const inputs = all(root, 'input');
      const byLabel = (name) => inputs.find((node) => node.getAttribute('aria-label') === name);
      byLabel('Name').value = 'Isabella Maria';
      byLabel('Ready').checked = true;
      byLabel('Free').value = 'mine';
      all(root, 'textarea')[0].value = 'a note';
      const [small, large] = inputs.filter((node) => node.getAttribute('type') === 'radio');
      [small.checked, large.checked] = [false, true];
      all(root, 'select')[0].value = 'blue';
    });
    const field = (name) => tab.all('input').find((node) => node.getAttribute('aria-label') === name);
    // The program only takes 8 letters.
    await tab.until(() => withId(tab, 'texts') === 'Hello, Isabella' && field('Name').value === 'Isabella', 'the name');
    await tab.until(() => tab.all('textarea')[0].value === 'a note', 'the note');
    tab.press('Count');
    await tab.until(() => said(tab).includes('joined'), 'the program sees everything');
    assert.equal(field('Ready').checked, true);
    assert.equal(field('Free').value, 'mine');
    assert.deepEqual(tab.all('input').filter((node) => node.getAttribute('type') === 'radio').map((node) => node.checked), [false, true]);
    assert.equal(tab.all('select')[0].value, 'blue');
  },

  async 'should send the browser to another address before it shows anything'() {
    const away = await stranger.ask('/away');
    assert.deepEqual([away.status, away.headers.location, away.text], [303, '/arrived?from=away', '']);
    // What the program keeps for the visitor before it sends them to another site is for the same person who comes back.
    assert.match(away.headers['set-cookie'][0], /^espuki-visitor-\d+=[0-9a-f]{32};/);
    assert.equal((await ask('/guarded')).headers.location, '/arrived');
    // Without an end, because the page is at that address already.
    assert.equal((await ask('/same')).status, 200);
  },

  async 'should give the person an address where the program goes while no browser had the page'() {
    const tab = await openTab('/later', () => pause(200));
    await tab.until(() => tab.all('em')[0].textContent === 'arrived', 'the later address');
    assert.deepEqual(tab.entries(), ['/later', '/arrived']);
  },

  async 'should show what the program does while no browser has the page'() {
    const tab = await openTab('/late', () => pause(100));
    await tab.until(() => said(tab).includes('late'), 'the late event');
  },

  async 'should put an address in the place of another one'() {
    const tab = await openTab('/');
    tab.press('Guarded');
    await tab.until(() => tab.all('em')[0].textContent === 'arrived', 'the other address');
    assert.deepEqual(tab.entries(), ['/', '/arrived']);
    tab.back();
    await tab.until(() => tab.all('em')[0].textContent === '', 'the first address');
    // A browser that comes back gets the last address of the program again, and the person stays where they are.
    const { streams } = browser;
    const count = streams.length;
    streams.at(-1).cut();
    await tab.until(() => streams.length > count && !globalThis.document.documentElement.hasAttribute('data-disconnected'), 'the connection');
    await pause(100);
    assert.deepEqual([tab.entries(), tab.all('em')[0].textContent], [['/'], '']);
  },

  async 'should give the document without content when the program fails, and go on trying'() {
    const answer = await ask('/fails');
    assert.equal(answer.status, 503);
    assert.match(answer.text, /<title>First<\/title>.*<div data-language="en" data-title="First" id="espuki-page"><\/div>/);
  },

  async 'should tell the program that a page ended, also when no browser joined it'() {
    const before = await counts();
    await ask('/away');
    await ask('/fails');
    const after = await counts();
    assert.equal(after.opened - before.opened, 3);
    assert.equal(after.ended - before.ended, 2);
    assert.equal(after.joined - before.joined, 1);
  },

  async 'should show the same page, only later, when too many documents wait for a browser'() {
    const before = await counts();
    const answers = [];
    await Promise.all(Array.from({ length: 16 }, async () => {
      while (answers.length < 1100) { const place = answers.push(null) - 1; answers[place] = await ask('/arrived'); }
    }));
    const full = answers.filter(({ status }) => status === 503);
    assert(full.length >= 100 && full.length < 200, `${full.length} documents without content`);
    assert(full.every((answer) => session(answer) === undefined));
    let begun = '';
    const tab = await openTab('/arrived', ({ root }) => { begun = root.textContent; });
    assert.equal(begun, '');
    await tab.until(() => tab.all('em')[0]?.textContent === 'arrived', 'the page');
    assert.equal(globalThis.document.title, 'Page arrived - First');
    tab.type(tab.all('input')[0], 'Eva');
    await tab.until(() => withId(tab, 'texts') === 'Hello, Eva', 'the program answers');
    // No code of the program ran for the documents without content.
    const { opened, joined } = await counts();
    assert(opened - before.opened <= 1002, `${opened - before.opened} pages opened`);
    assert.equal(joined - before.joined, 2);
  },

  async 'should end the pages that no browser joined after some seconds, and have places again'() {
    const before = await counts();
    const start = performance.now();
    let ended = 0;
    while (ended < 990) {
      assert(performance.now() - start < 20_000, `Only ${ended} pages ended.`);
      await pause(500);
      ended = (await counts()).ended - before.ended;
    }
    assert.equal((await ask('/arrived')).status, 200);
  },
};

const passed = await runTests(tests);
browser.close();
stop();
rmSync(folder, { recursive: true });
// The pages that are open keep trying to reach the program, as they do in a browser.
process.exit(passed ? 0 : 1);
