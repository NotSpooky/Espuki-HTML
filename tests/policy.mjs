// Reads what the pages of a site can load, and asks for documents with a picture of another site as a browser and as others do:
//
//   node tests/policy.mjs <program built from tests/tools/pictures.espuki>

import assert from 'node:assert/strict';
import { openBrowser, runTests, start } from './tools/browser.mjs';

const program = process.argv[2];
assert(program, 'Write the path of the program.');

// The headers of the pages of a site that lets some things in.
async function headersWith(...loads) {
  const { line, stop } = await start(program, 'tests/files', ...loads);
  const address = new URL(line.replace('Open ', ''));
  const { ask } = openBrowser(address.origin);
  await ask(address.pathname + address.search);
  const { headers } = await ask('/');
  stop();
  return headers;
}
const policyWith = async (...loads) => (await headersWith(...loads))['content-security-policy'].split('; ');

const closed = [
  "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "connect-src 'self'", "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline' https://styles.example.com", "font-src 'self' data:", "img-src 'self' data: blob:", "media-src 'self' blob:",
  "frame-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
];
const others = (policy) => policy.filter((rule) => !closed.includes(rule));

const { line, stop } = await start(program, 'tests/files', 'closed', '');
const { origin } = new URL(line.replace('Open ', ''));
// A frame has no cookies, so this browser never opened the site.
const { ask, cookies } = openBrowser(origin);
const inFrame = { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'iframe' };
const pictureAt = (address, headers = inFrame) => ask(`/outside-picture?address=${encodeURIComponent(address)}`, { headers });

const tests = {
  async 'should let nothing of other sites in, except its style sheets, when a site says nothing'() {
    const headers = await headersWith('closed', '');
    assert.deepEqual(headers['content-security-policy'].split('; '), closed);
    assert.deepEqual([headers['x-dns-prefetch-control'], headers['referrer-policy']], ['off', 'no-referrer']);
  },

  async 'should only let in what the site says'() {
    const site = 'https://pictures.example.com:8443';
    assert.deepEqual(others(await policyWith('one', site)), [
      `connect-src 'self' ${site} wss://pictures.example.com:8443`, `img-src 'self' data: blob: ${site}`, `frame-src 'self' ${site}`,
    ]);
    assert.deepEqual(others(await policyWith('every', '')), ["connect-src 'self' https: wss:", "img-src 'self' data: blob: https:", "media-src 'self' blob: https:"]);
  },

  async 'should take no site from a text that is more than one'() {
    for (const text of [
      'https://a.example.com; script-src *', 'https://a.example.com,b', 'https://a.example.com *', 'https://*.example.com', '*', 'https:', 'https://', 'http://a.example.com',
      "https://a.example.com'", 'https://user@a.example.com', 'https://a.example.com:0', 'https://a.example.com:65536', 'https://a.example.com:08443', 'https://a.example.com:',
      'https://a.example.com:80:80', 'https://A.example.com', 'https://bücher.example.com', 'https://a..example.com', 'https://.example.com', 'https://[::1]', `https://${'a'.repeat(254)}`, 'data:', '\\\\a.example.com', 'https:\\\\a.example.com',
    ]) assert.deepEqual(await policyWith('one', text), closed, text);
  },

  async 'should give a document that shows a picture of one site and can do nothing else'() {
    const { status, headers, text } = await pictureAt('https://pictures.example.com:8443/a cat.png?size=1&kind="><script>alert(1)</script>'.replaceAll(' ', '%20'));
    assert.equal(status, 200);
    assert.match(headers['content-security-policy'], /^default-src 'none'; img-src https:\/\/pictures\.example\.com:8443; style-src 'sha256-[\w+/]{43}='; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-same-origin$/);
    assert.deepEqual([headers['referrer-policy'], headers['x-dns-prefetch-control'], headers['x-content-type-options'], headers['set-cookie']], ['no-referrer', 'off', 'nosniff', undefined]);
    assert.match(text, /<body><img alt src="https:\/\/pictures\.example\.com:8443\/a%20cat\.png\?size=1&amp;kind=&quot;&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;"><\/body>/);
    assert.equal(cookies.size, 0);
  },

  async 'should only answer to a frame of a page of this site'() {
    const address = 'https://pictures.example.com/cat.png';
    for (const headers of [
      {}, { ...inFrame, 'sec-fetch-site': 'cross-site' }, { ...inFrame, 'sec-fetch-site': 'same-site' }, { ...inFrame, 'sec-fetch-site': 'none' },
      { ...inFrame, 'sec-fetch-dest': 'document' }, { ...inFrame, 'sec-fetch-dest': 'image' }, { 'sec-fetch-dest': 'iframe' }, { 'sec-fetch-site': 'same-origin' },
    ]) {
      const { status, text } = await pictureAt(address, headers);
      assert.deepEqual([status, text.includes('example.com')], [403, false], JSON.stringify(headers));
    }
  },

  async 'should give no document for an address that a browser would read in another way'() {
    for (const address of [
      '', '/cat.png', 'http://a.example.com/cat.png', 'data:image/png;base64,AAAA', 'javascript:alert(1)', '//a.example.com/cat.png', 'https:a.example.com/cat.png', 'https:/a.example.com/cat.png',
      'https://a.example.com\\@b.example.com/cat.png', 'https://a.example.com@b.example.com/cat.png', 'https://a.example.com;script-src */cat.png', 'https://a.example.com%2f@b.example.com/',
      'https://a.example.com\n/cat.png', 'https://\ta.example.com/cat.png', 'https://a.example.com /cat.png', ' https://a.example.com/cat.png', 'HTTPS://a.example.com/cat.png',
    ]) {
      const { status, headers } = await pictureAt(address);
      assert.deepEqual([status, headers['content-security-policy']], [400, undefined], JSON.stringify(address));
    }
    assert.equal((await ask('/outside-picture', { headers: inFrame })).status, 400);
    assert.equal((await ask('/outside-picture?address=%ff', { headers: inFrame })).status, 400);
  },
};

const hasPassed = await runTests(tests);
stop();
process.exit(hasPassed ? 0 : 1);
