// Enters and leaves a site as people do, with networks that lose answers, and as somebody who took a copy of a cookie does:
//
//   node tests/accounts.mjs <program built from tests/tools/accounts.espuki>

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { openBrowser, runApart, runTests, start } from './tools/browser.mjs';

const [program, chosen] = process.argv.slice(2);
assert(program, 'Write the path of the program.');

const pause = (time) => new Promise((resolve) => { setTimeout(resolve, time); });
const name = (tab) => tab.all('h1')[0]?.textContent;
const visitor = (tab) => tab.all('p')[0].textContent;
const nameOf = (secret) => createHash('sha256').update(secret).digest('hex');
let origin;
let entrance;

// A browser that opened the site. `copy` gives the cookies that it has now, as somebody who took them has. Only the last browser
// can open pages.
async function enterSite() {
  const browser = openBrowser(origin);
  await browser.ask(entrance);
  await browser.ask('/');
  const [cookie] = [...browser.cookies.keys()].filter((key) => key.startsWith('espuki-visitor-'));
  // A cookie that the browser keeps for some time also says how long and since when.
  const secret = () => browser.cookies.get(cookie).split('.')[0];
  return {
    ...browser,
    cookie,
    secret,
    copy: () => [...browser.cookies].map((pair) => pair.join('=')).join('; '),
  };
}

// The name of the person at an address of the site, for a browser or for who has some cookies.
async function nameFor(browser, cookie = browser.copy(), path = '/') {
  return /<h1>(.*?)<\/h1>/.exec((await browser.ask(path, { headers: { cookie } })).text)?.[1];
}
const sessionOf = (tab) => tab.root.getAttribute('data-session');

// Presses a button that makes a new visitor, and waits until the browser loads the address.
async function pressAndGo(browser, tab, button) {
  const before = browser.outside.length;
  tab.press(button);
  await tab.until(() => browser.outside.length > before, 'the browser goes to the address');
  return browser.outside.at(-1).slice(origin.length);
}

const tests = {
  async 'should give the browser another secret when a person enters and leaves, and forget the copies of each one'() {
    const browser = await enterSite();
    const secrets = [browser.secret()];
    const thief = browser.copy();
    const tab = await browser.openTab('/');
    assert.equal(name(tab), 'Nobody');
    assert.equal(visitor(tab), nameOf(secrets[0]));
    assert.equal(await pressAndGo(browser, tab, 'Enter'), '/account');
    secrets.push(browser.secret());
    const inside = await browser.openTab('/account');
    assert.deepEqual([name(inside), visitor(inside)], ['Ana', nameOf(secrets[1])]);
    assert.equal(await nameFor(browser, thief), 'Nobody');
    const second = browser.copy();
    assert.equal(await nameFor(browser, second), 'Ana');
    assert.equal(await pressAndGo(browser, inside, 'Leave'), '/');
    secrets.push(browser.secret());
    assert.deepEqual([await nameFor(browser), await nameFor(browser, second)], ['Nobody', 'Nobody']);
    const again = await browser.openTab('/');
    await pressAndGo(browser, again, 'Enter');
    secrets.push(browser.secret());
    assert.deepEqual([await nameFor(browser), await nameFor(browser, thief), await nameFor(browser, second)], ['Ana', 'Nobody', 'Nobody']);
    assert.equal(new Set(secrets).size, 4);
    assert.deepEqual(secrets.filter((secret) => !/^[0-9a-f]{32}$/.test(secret)), []);
  },

  async 'should give the cookie with the answer that sends a person on, once the session is there'() {
    const browser = await enterSite();
    const before = browser.secret();
    const answer = await browser.ask('/back?code=1');
    assert.deepEqual([answer.status, answer.headers.location], [303, '/account']);
    const given = answer.headers['set-cookie'].filter((line) => line.startsWith(browser.cookie));
    assert.equal(given.length, 1);
    assert.match(given[0], /; HttpOnly; SameSite=Lax; Path=\/; Max-Age=604800$/);
    assert.notEqual(browser.secret(), before);
    assert.equal(await nameFor(browser, browser.copy(), '/account'), 'Ana');
  },

  async 'should give another secret at the same address, once'() {
    const browser = await enterSite();
    await browser.ask('/back');
    const before = browser.secret();
    const answer = await browser.ask('/again');
    assert.deepEqual([answer.status, answer.headers.location], [303, '/again']);
    assert.notEqual(browser.secret(), before);
    const next = await browser.ask('/again');
    assert.equal(next.status, 200);
    assert.match(next.text, /<h1>Ana again<\/h1>/);
    assert.equal(next.headers['set-cookie']?.some((line) => line.startsWith(browser.cookie)) ?? false, false);
  },

  async 'should save before the browser can come, also when saving takes a while'() {
    const browser = await enterSite();
    const before = browser.secret();
    const tab = await browser.openTab('/account');
    const session = sessionOf(tab);
    tab.press('Enter later');
    tab.press('0');
    await tab.until(() => tab.all('button')[0].textContent === '1', 'the page goes on meanwhile');
    // Nobody gets the cookie before the program saved the session.
    const early = await browser.ask(`/visitor/${session}`, { method: 'POST', body: '', headers: { origin } });
    assert.deepEqual([early.status, early.headers['set-cookie']], [204, undefined]);
    assert.equal(browser.secret(), before);
    await tab.until(() => browser.outside.length > 0, 'the browser loads the address');
    // The address is the one of the page, so only a new document has the new visitor.
    assert.equal(browser.outside[0], `${origin}/account#top`);
    assert.notEqual(browser.secret(), before);
    assert.equal(await nameFor(browser), 'Ana');
  },

  async 'should ask again for the cookie when the answer gets lost'() {
    for (const isStored of [false, true]) {
      const browser = await enterSite();
      const before = browser.secret();
      const tab = await browser.openTab('/');
      const { ask, network } = browser;
      let lost = 0;
      network.send = async (path, options) => {
        if (!path.startsWith('/visitor/') || lost > 0) return ask(path, options);
        lost += 1;
        await ask(path, options);
        // The connection ended before the cookie, or right after it.
        if (!isStored) browser.cookies.set(browser.cookie, before);
        throw new TypeError('The network ended.');
      };
      assert.equal(await pressAndGo(browser, tab, 'Enter'), '/account');
      assert.equal(lost, 1);
      assert.notEqual(browser.secret(), before);
      assert.equal(await nameFor(browser), 'Ana');
    }
  },

  async 'should make the other pages of the browser load again'() {
    for (const button of ['Enter', 'Leave']) {
      const stranger = await enterSite();
      const kept = sessionOf(await stranger.openTab('/'));
      const browser = await enterSite();
      if (button === 'Leave') await browser.ask('/back');
      const others = [await browser.openTab('/one'), await browser.openTab('/two')];
      const thief = browser.copy();
      const tab = await browser.openTab('/three');
      const before = browser.outside.length;
      tab.press(button);
      await tab.until(() => browser.outside.length >= before + 3, 'every page of the browser loads again');
      await pause(100);
      assert.equal(browser.outside.length, before + 3);
      assert.equal(await nameFor(browser), button === 'Enter' ? 'Ana' : 'Nobody');
      assert.equal(await nameFor(browser, thief), 'Nobody');
      // What the pages from before say gets no answer from the program.
      for (const other of others) {
        const { status } = await browser.ask(`/events/${sessionOf(other)}`, { method: 'POST', body: '{"drawn":1}', headers: { origin } });
        assert.equal(status, 410);
      }
      const { status } = await stranger.ask(`/events/${kept}`, { method: 'POST', body: '{"drawn":1}', headers: { origin } });
      assert.equal(status, 204);
    }
  },

  async 'should make the other pages load again when the browser never comes for the cookie'() {
    const browser = await enterSite();
    await browser.ask('/back');
    const before = browser.secret();
    await browser.openTab('/one');
    const tab = await browser.openTab('/two');
    const { ask, network } = browser;
    network.send = async (path, options) => {
      if (path.startsWith('/visitor/')) throw new TypeError('There is no network.');
      return ask(path, options);
    };
    const pages = browser.outside.length;
    tab.press('Leave');
    await pause(500);
    assert.equal(browser.outside.length, pages);
    assert.equal(await nameFor(browser), 'Nobody');
    for (const end = Date.now() + 12_000; Date.now() < end && browser.outside.length === pages;) await pause(100);
    assert.equal(browser.outside.length, pages + 1);
    assert.equal(browser.secret(), before);
  },

  async 'should give the cookie of a page only to its browser and its site'() {
    const stranger = await enterSite();
    const browser = await enterSite();
    const tab = await browser.openTab('/');
    const session = sessionOf(tab);
    const { ask, network } = browser;
    let arrive;
    const asked = new Promise((resolve) => { arrive = resolve; });
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    network.send = async (path, options) => {
      if (path.startsWith('/visitor/')) { arrive(); await held; }
      return ask(path, options);
    };
    tab.press('Enter');
    await asked;
    const own = stranger.secret();
    const wrong = await stranger.ask(`/visitor/${session}`, { method: 'POST', body: '', headers: { origin } });
    assert.deepEqual([wrong.status, wrong.headers['set-cookie']], [204, undefined]);
    assert.equal(stranger.secret(), own);
    for (const headers of [{}, { origin: 'http://127.0.0.1:1' }]) {
      const refused = await browser.ask(`/visitor/${session}`, { method: 'POST', body: '', headers });
      assert.deepEqual([refused.status, refused.headers['set-cookie']], [403, undefined]);
    }
    assert.notEqual((await browser.ask(`/visitor/${session}`)).status, 204);
    release();
    await tab.until(() => browser.outside.length > 0, 'the browser goes to the address');
    assert.equal(await nameFor(browser), 'Ana');
  },

  async 'should let a guest keep the cookie until the browser closes, and an account for its time'() {
    const browser = openBrowser(origin);
    await browser.ask(entrance);
    const given = ({ headers }) => (headers['set-cookie'] ?? []).filter((line) => line.startsWith('espuki-visitor-')).map((line) => line.replace(/^[^=]+=/, ''));
    const [guest] = given(await browser.ask('/'));
    assert.match(guest, /^[0-9a-f]{32}; HttpOnly; SameSite=Lax; Path=\/$/);
    assert.deepEqual(given(await browser.ask('/')), []);
    const [account] = given(await browser.ask('/back'));
    const [, secret, since] = /^([0-9a-f]{32})\.604800\.(\d{13}); HttpOnly; SameSite=Lax; Path=\/; Max-Age=604800$/.exec(account);
    assert(Math.abs(Date.now() - since) < 10_000);
    const cookie = [...browser.cookies.keys()].find((key) => key.startsWith('espuki-visitor-'));
    const tab = await browser.openTab('/account');
    const say = async (value, session = sessionOf(tab), body = '{"drawn":1}') => {
      if (value) browser.cookies.set(cookie, value);
      return given(await browser.ask(`/events/${session}`, { method: 'POST', body, headers: { origin } }));
    };
    // The time starts again after a hundredth of it, which is 6,048 seconds.
    assert.deepEqual(await say(), []);
    assert.deepEqual(await say(`${secret}.604800.${Date.now() - 6_000_000}`), []);
    // A page only asks whether it is there while nobody has to be at the computer.
    assert.deepEqual(await say(`${secret}.604800.${Date.now() - 6_060_000}`, sessionOf(tab), ''), []);
    const [again] = await say(`${secret}.604800.${Date.now() - 6_060_000}`);
    const [, same, later] = /^([0-9a-f]{32})\.604800\.(\d{13}); .*; Max-Age=604800$/.exec(again);
    assert.equal(same, secret);
    assert(later >= since);
    // Only the page of this visitor gives it, so an answer that comes late cannot take the place of the cookie of a new one.
    const old = `${secret}.604800.1`;
    assert.deepEqual(await say(old, '0'.repeat(32)), []);
    browser.cookies.set(cookie, old);
    const answer = await browser.ask('/account');
    assert.deepEqual([given(answer), /<h1>(.*?)<\/h1>/.exec(answer.text)[1]], [[], 'Ana']);
    // Somebody can write anything in their own cookie.
    for (const changed of [`${secret}.a.b`, `${secret}.604800`, `${secret}.604800.99999999999999999999`, `${secret}.18446744073709551615.18446744073709551615`, `${secret}.1.2.3`]) {
      assert.deepEqual([changed, await say(changed)], [changed, []]);
      assert.equal(await nameFor(browser, [...browser.cookies].map((pair) => pair.join('=')).join('; ')), 'Ana');
    }
  },

  async 'should load the document again when the browser lost the cookie of an open page'() {
    for (const act of [(tab) => tab.press('0'), (tab, stream) => stream.cut()]) {
      const browser = await enterSite();
      const tab = await browser.openTab('/account');
      browser.cookies.delete(browser.cookie);
      act(tab, browser.streams.at(-1));
      await tab.until(() => browser.outside.length > 0, 'the browser loads the document again');
      const { length } = browser.streams;
      await pause(2000);
      assert.deepEqual([browser.outside, browser.streams.length], [[`${origin}/account`], length]);
      assert.equal(await nameFor(browser), 'Nobody');
      assert.match(browser.secret(), /^[0-9a-f]{32}$/);
    }
  },

  async 'should not load documents for ever in a browser that takes no cookies'() {
    const browser = await enterSite();
    const { error } = console;
    const problems = [];
    console.error = (problem) => problems.push(problem);
    browser.openTab('/', () => browser.cookies.delete(browser.cookie)).catch(() => {});
    await pause(2500);
    console.error = error;
    assert.deepEqual([browser.outside.length, browser.streams.length, problems.length], [0, 1, 1]);
    assert.match(problems[0], /needs the cookie of its site/);
  },

  async 'should leave the browser as it was when the program refuses'() {
    const browser = await enterSite();
    const before = browser.secret();
    const tab = await browser.openTab('/');
    const session = sessionOf(tab);
    tab.press('Enter wrong');
    tab.press('0');
    await tab.until(() => tab.all('button')[0].textContent === '1', 'the page goes on');
    const answer = await browser.ask(`/visitor/${session}`, { method: 'POST', body: '', headers: { origin } });
    assert.deepEqual([answer.status, answer.headers['set-cookie']], [204, undefined]);
    assert.equal(browser.secret(), before);
    assert.deepEqual([browser.outside.length, await nameFor(browser)], [0, 'Nobody']);
  },

  async 'should leave the browser as it was when saving fails'() {
    const browser = await enterSite();
    const before = browser.secret();
    const tab = await browser.openTab('/');
    const streams = browser.streams.length;
    tab.press('Fail');
    await tab.until(() => browser.streams.length > streams, 'the browser opens a new page');
    await pause(100);
    assert.equal(browser.secret(), before);
    assert.deepEqual([browser.outside.length, await nameFor(browser)], [0, 'Nobody']);
  },

  async 'should never say the secret to the page'() {
    const browser = await enterSite();
    const heard = [];
    const { ask, network } = browser;
    const listen = async (path, options) => {
      const answer = await ask(path, options);
      heard.push(answer.text);
      return answer;
    };
    network.send = listen;
    const tab = await browser.openTab('/', ({ text }) => heard.push(text));
    browser.streams.at(-1).request.on('response', (answer) => answer.on('data', (part) => heard.push(part)));
    await pressAndGo(browser, tab, 'Enter');
    heard.push((await ask('/account')).text);
    const said = heard.join('');
    assert(said.includes(nameOf(browser.secret())));
    assert(!said.includes(browser.secret()));
  },
};

// Each test has a browser of its own, because only the last one has the address and the history.
if (chosen) {
  const { line, stop } = await start(program);
  const address = new URL(line.replace('Open ', ''));
  origin = address.origin;
  entrance = address.pathname + address.search;
  const hasPassed = await runTests({ [chosen]: tests[chosen] });
  stop();
  process.exit(hasPassed ? 0 : 1);
}
process.exit(await runApart(tests) ? 0 : 1);
