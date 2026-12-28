// Controls a real Chromium through its DevTools protocol, only with the modules of Node. The variable `CHROMIUM` of the
// environment has the path of the browser.
//
//   const browser = await openBrowser();
//   const page = await browser.page('http://127.0.0.1:4300/?key=...', { width: 1280, height: 800 });
//   await page.click('New page'); await page.type('Hello'); await page.press('Enter');
//   await page.picture('page.png'); console.log(page.problems); await browser.close();
//
// `isPhone` gives a page with touch and without scroll bars that take space, and `isDark` one with the dark theme. `held` is the
// address of what the page does not get until `release`, such as `*/client.js`. Each page has cookies of its own, except one with
// the `cookies` of another page, which is another tab of the same browser.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const pause = (time) => new Promise((resolve) => { setTimeout(resolve, time); });
const KEYS = {
  Enter: [13, '\r'], Backspace: [8], Delete: [46], Tab: [9], Escape: [27], ArrowLeft: [37], ArrowUp: [38], ArrowRight: [39], ArrowDown: [40], Home: [36], End: [35], ' ': [32, ' '],
};

// `flags` are more words for the command of Chromium.
export async function openBrowser(flags = []) {
  assert(process.env.CHROMIUM, 'The variable CHROMIUM of the environment needs the path of Chromium.');
  const profile = mkdtempSync(join(tmpdir(), 'chromium-'));
  // The browser takes the messages from one pipe and answers in another one, each with a zero at its end. It ends by itself when
  // the pipes are closed, so no browser stays when the process of the tests ends in any way.
  const child = spawn(process.env.CHROMIUM, ['--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-pipe', ...flags, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const [toBrowser, fromBrowser] = child.stdio.slice(3);
  let last = 0;
  const waiting = new Map();
  const hearing = new Map();
  const receive = (message) => {
    if (message.id) {
      // The call can have failed already with the page that ended.
      if (!waiting.has(message.id)) return;
      const [resolve, reject] = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    } else if (message.method === 'Target.targetCrashed') {
      // The system ends the process of a page when it has no memory left, and the browser goes on without an answer.
      fail(new Error(`A page of Chromium ended: ${message.params.status}.`));
    } else hearing.get(message.sessionId)?.(message);
  };
  let pieces = [];
  fromBrowser.on('data', (bytes) => {
    let start = 0;
    for (let end = bytes.indexOf(0); end >= 0; end = bytes.indexOf(0, start)) {
      const message = Buffer.concat([...pieces, bytes.subarray(start, end)]);
      pieces = [];
      start = end + 1;
      receive(JSON.parse(message));
    }
    pieces.push(bytes.subarray(start));
  });
  // What waits for an answer fails when the browser or a page ends.
  const fail = (problem) => {
    for (const [, reject] of waiting.values()) reject(problem);
    waiting.clear();
  };
  child.once('error', fail);
  child.once('exit', (status, signal) => fail(new Error(`Chromium ended with ${signal ?? status}.`)));
  toBrowser.on('error', fail);
  const call = (method, params = {}, sessionId = undefined) => new Promise((resolve, reject) => {
    last += 1;
    waiting.set(last, [resolve, reject]);
    toBrowser.write(`${JSON.stringify({ id: last, method, params, sessionId })}\0`, (problem) => { if (problem) reject(problem); });
  });

  await call('Target.setDiscoverTargets', { discover: true });

  async function page(address, { width = 1280, height = 800, isPhone = false, isDark = false, scale = 1, held = null, cookies = null } = {}) {
    const browserContextId = cookies ?? (await call('Target.createBrowserContext')).browserContextId;
    const { targetId } = await call('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params) => call(method, params, sessionId);
    const problems = [];
    // What the browser drags, when an element has the attribute `draggable`. The mouse gives no events meanwhile.
    let dragged = null;
    const waitingRequests = [];
    hearing.set(sessionId, ({ method, params }) => {
      if (method === 'Fetch.requestPaused') waitingRequests.push(params.requestId);
      if (method === 'Input.dragIntercepted') dragged = params.data;
      if (method === 'Runtime.exceptionThrown') problems.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
      if (method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(params.type)) problems.push(`${params.type}: ${params.args.map((part) => part.value ?? part.description).join(' ')}`);
      if (method === 'Log.entryAdded' && ['error', 'warning'].includes(params.entry.level)) problems.push(`${params.entry.level}: ${params.entry.text} ${params.entry.url ?? ''}`);
    });
    await Promise.all(['Page.enable', 'Runtime.enable', 'Log.enable', 'DOM.enable'].map((method) => send(method)));
    const resize = (options) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: isPhone, ...options });
    await resize();
    // A phone draws no scroll bars that take space.
    if (isPhone) { await send('Emulation.setTouchEmulationEnabled', { enabled: true }); await send('Emulation.setScrollbarsHidden', { hidden: true }); }
    const dark = (value) => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: value ? 'dark' : 'light' }] });
    await dark(isDark);
    if (held) await send('Fetch.enable', { patterns: [{ urlPattern: held }] });
    await send('Page.navigate', { url: address });

    const run = async (code) => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: code, returnByValue: true, awaitPromise: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    };
    // The middle of what a person would press: an element with this name, label or text, or a CSS selector after `css=`. One
    // that something else covers is only for when there is no other.
    const find = (what) => run(`(() => {
      const what = ${JSON.stringify(what)};
      const isSeen = (node) => { const box = node.getBoundingClientRect(); return box.width > 0 && box.height > 0 && getComputedStyle(node).visibility !== 'hidden'; };
      const nodes = what.startsWith('css=') ? [...document.querySelectorAll(what.slice(4))]
        : [...document.querySelectorAll('button, a, input, textarea, select, summary, label, [role], [contenteditable], li, option')].filter((node) => [node.getAttribute('aria-label'), node.title, node.placeholder, node.textContent?.trim()].includes(what));
      const placeOf = (node) => {
        node.scrollIntoViewIfNeeded?.();
        const box = node.getBoundingClientRect();
        const over = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return { x: box.x + box.width / 2, y: box.y + box.height / 2, left: box.x, top: box.y, width: box.width, height: box.height, isCovered: !(over && (node.contains(over) || over.contains(node))) };
      };
      const seen = nodes.filter(isSeen);
      if (!what.startsWith('css=')) seen.reverse();
      const node = seen.find((node) => !placeOf(node).isCovered) ?? seen[0];
      globalThis[Symbol.for('wanted')] = node;
      return node ? placeOf(node) : null;
    })()`);
    const until = async (code, what = code, time = 5000) => {
      // A page that goes away for another one answers nothing.
      const isTrue = () => run(code).catch((problem) => { if (/navigated|context/.test(problem.message)) return false; throw problem; });
      for (const end = Date.now() + time; Date.now() < end; await pause(30)) if (await isTrue()) return;
      throw new Error(`This did not happen: ${what}`);
    };
    const mouse = (type, x, y, more = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !more.buttons ? 'none' : 'left', clickCount: 1, ...more });
    // Where something is once it stands still: a page that just appeared can still move, and a press would land beside what the test means. What never
    // stands still, such as a part of a game, is where it was the last time.
    const where = async (what) => {
      let before = null;
      for (const end = Date.now() + 4000; Date.now() < end; await pause(before ? 20 : 50)) {
        const found = await find(what);
        if (found && before && ['left', 'top', 'width', 'height'].every((side) => found[side] === before[side])) return found;
        before = found;
      }
      if (before) return before;
      throw new Error(`Nothing to press: ${what}`);
    };
    // Notes in the page whether the next press lands on what `where` found last, and gives a function that fails when it does not.
    const watchPress = async (what) => {
      const isWatched = await run(`(() => {
        const wanted = globalThis[Symbol.for('wanted')];
        if (!wanted) return false;
        globalThis[Symbol.for('landed')] = null;
        addEventListener('pointerdown', ({ target }) => {
          globalThis[Symbol.for('landed')] = wanted.contains(target) ? 'there' : \`<\${target.localName} class="\${target.getAttribute?.('class') ?? ''}">\`;
        }, { capture: true, once: true });
        return true;
      })()`);
      return async () => {
        // A page that went away for another one got its press.
        const landed = isWatched ? await run("globalThis[Symbol.for('landed')] ?? null").catch(() => null) : null;
        if (landed !== null && landed !== 'there') throw new Error(`A press for ${what} landed on ${landed}.`);
      };
    };
    return {
      send, run, find, where, until, problems, resize, dark, pause, cookies: browserContextId,
      async release() {
        // The ones of a document that the page left are not there any more.
        for (const requestId of waitingRequests.splice(0)) await send('Fetch.continueRequest', { requestId }).catch(() => {});
        await send('Fetch.disable');
      },
      async click(what, more = {}) {
        const place = typeof what === 'string' ? await where(what) : what;
        if (place.isCovered) problems.push(`covered: ${what}`);
        const landed = typeof what === 'string' && !place.isCovered ? await watchPress(what) : () => {};
        if (isPhone) {
          await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: place.x, y: place.y }] });
          await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } else {
          await mouse('mouseMoved', place.x, place.y);
          await mouse('mousePressed', place.x, place.y, more);
          await mouse('mouseReleased', place.x, place.y, more);
        }
        await landed();
        await pause(120);
      },
      async hover(what) { const place = typeof what === 'string' ? await where(what) : what; await mouse('mouseMoved', place.x, place.y); await pause(120); },
      async drag(from, to, steps = 12) {
        const [start, end] = [typeof from === 'string' ? await where(from) : from, typeof to === 'string' ? await where(to) : to];
        const drop = (type, x, y) => send('Input.dispatchDragEvent', { type, x, y, data: dragged });
        dragged = null;
        await send('Input.setInterceptDrags', { enabled: true });
        await mouse('mouseMoved', start.x, start.y);
        await mouse('mousePressed', start.x, start.y);
        let hasEntered = false;
        for (let step = 1; step <= steps; step += 1) {
          const [x, y] = [start.x + (end.x - start.x) * step / steps, start.y + (end.y - start.y) * step / steps];
          if (dragged) {
            // The browser gives no `dragover` to a page that the drag did not enter.
            if (!hasEntered) await drop('dragEnter', x, y);
            hasEntered = true;
            await drop('dragOver', x, y);
          } else await mouse('mouseMoved', x, y, { button: 'left', buttons: 1 });
          await pause(15);
        }
        if (dragged) await drop('drop', end.x, end.y);
        await mouse('mouseReleased', end.x, end.y);
        await send('Input.setInterceptDrags', { enabled: false });
        await pause(150);
      },
      async wheel(x, y, deltaY) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY }); await pause(200); },
      // Letters as keys of a keyboard. `put` gives the whole text at once, as a paste or a keyboard on a screen does.
      async type(text) { for (const letter of text) { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: letter, text: letter }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: letter }); } await pause(80); },
      async put(text) { await send('Input.insertText', { text }); await pause(80); },
      async press(key, { control = false, shift = false, alt = false } = {}) {
        const [code, text] = KEYS[key] ?? [key.toUpperCase().charCodeAt(0), control || alt ? undefined : key];
        const given = { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: code, modifiers: (alt ? 1 : 0) + (control ? 2 : 0) + (shift ? 8 : 0) };
        await send('Input.dispatchKeyEvent', { type: 'keyDown', ...given, ...control ? { commands: { a: ['selectAll'], c: ['copy'], x: ['cut'], v: ['paste'] }[key] ?? [] } : { text } });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...given });
        await pause(80);
      },
      async picture(path) { const { data } = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(path, Buffer.from(data, 'base64')); },
      close: () => call('Target.closeTarget', { targetId }),
    };
  }

  return {
    page,
    async close() {
      const ended = new Promise((resolve) => { child.once('exit', resolve); });
      await call('Browser.close').catch(() => {});
      await Promise.race([ended, pause(3000)]);
      child.kill('SIGKILL');
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}
