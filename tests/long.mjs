// Checks that a server goes on after more requests and messages than the calls that can run one inside another, which are
// 100,000: each loop of the server must end with its next turn as its result, without a period after it.
//
//   node tests/long.mjs <program built from tests/tools/site.espuki>

import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { openBrowser, runTests, start } from './tools/browser.mjs';

const REQUESTS = 101_000;
const program = process.argv[2];
assert(program, 'Write the path of the program.');

const { line, stop } = await start(program);
const address = new URL(line.replace('Open ', ''));
const browser = openBrowser(address.origin);
await browser.ask(address.pathname + address.search);
await browser.ask('/');

const passed = await runTests({
  async 'should go on after more requests than the calls that can run one inside another'() {
    let session = '';
    const { send } = browser.network;
    browser.network.send = (path, options) => { session = path.split(/[/?]/)[2]; return send(path, options); };
    const tab = await browser.openTab();
    await tab.until(() => tab.all('li').length === 2 && session, 'the first tasks');
    const cookie = [...browser.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    const body = '{"drawn":1}';
    const request = `POST /events/${session} HTTP/1.1\r\ncookie: ${cookie}\r\norigin: ${address.origin}\r\ncontent-length: ${body.length}\r\n\r\n${body}`;
    let asked = 0;
    let taken = 0;
    // The requests go without the client of Node.js, which takes most of the time.
    const ask = () => new Promise((resolve, reject) => {
      const socket = connect(address.port, '127.0.0.1', () => socket.write(request));
      socket.on('data', (part) => { if (part.toString('latin1').startsWith('HTTP/1.1 204')) taken += 1; });
      socket.on('close', resolve);
      socket.on('error', reject);
    });
    await Promise.all(Array.from({ length: 16 }, async () => { while (asked < REQUESTS) { asked += 1; await ask(); } }));
    assert.equal(taken, asked);
    tab.press('Remove');
    await tab.until(() => tab.all('li').length === 1, 'the page answers after all the requests');
  },
});
browser.close();
stop();
process.exit(passed ? 0 : 1);
