// Makes the code of a site fail while the server answers a request, and looks at the report of the failure:
//
//   node tests/failures.mjs <program built from tests/tools/failing.espuki> <program built from tests/tools/accounts.espuki>

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { text } from 'node:stream/consumers';
import { openBrowser, runTests } from './tools/browser.mjs';

const [failing, accounts] = process.argv.slice(2);
assert(accounts, 'Write the paths of the two programs.');

// What only the program may see: who sent a request, and a password of somebody.
const SENT = { 'x-forwarded-for': '203.0.113.77', authorization: 'Bearer a-hidden-word', 'x-of-a-proxy': 'another-hidden-word' };

// Asks for an address where a program fails, and gives the report of the failure, which has none of the secrets of the browser.
async function reportAt(path, reason, program, ...given) {
  const child = spawn(program, given, { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    // It ends with the program.
    const report = text(child.stderr);
    const [line] = await once(createInterface({ input: child.stdout }), 'line');
    const address = new URL(line.replace('Open ', ''));
    const { ask, cookies } = openBrowser(address.origin);
    await ask(address.pathname + address.search);
    assert.equal((await ask('/a/b')).status, 200);
    const secrets = [...cookies.values()];
    assert.deepEqual(secrets.map((secret) => /^[0-9a-f]{32}$/.test(secret)), [true, true]);
    await assert.rejects(ask(path, { headers: SENT }));
    const said = await report;
    assert.match(said, reason);
    for (const secret of [...secrets, ...Object.values(SENT)]) assert(!said.includes(secret), `The report has ${secret}.`);
    return said;
  } finally {
    child.kill();
  }
}

async function failAt(path, reason) {
  assert.match(await reportAt(path, reason, failing), /"a", "b", "c"/);
}

const tests = {
  async 'should keep the secret of a new visitor out of the report when the code that saves its session fails'() {
    const report = await reportAt('/back', /The program breaks while a person enters\./, accounts, 'break');
    const visitors = new Set(report.match(/\b[0-9a-f]{64}\b/g));
    // The one before and the new one.
    assert.equal(visitors.size, 2);
    const texts = report.match(/\b[0-9a-f]{32}\b/g);
    assert.deepEqual(texts.filter((word) => visitors.has(createHash('sha256').update(word).digest('hex'))), []);
  },
  'should keep the key and the cookies out of the report when the code of the site fails': () => failAt('/a/b/c', /The address has more than two parts\./),
  'should keep them out when the code for the answers that are not pages fails': () => failAt('/a/b/c/d', /The address has more than three parts\./),
};

process.exit(await runTests(tests) ? 0 : 1);
