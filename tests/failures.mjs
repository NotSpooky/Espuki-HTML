// Makes the code of a site fail while the server answers a request, and looks at the report of the failure:
//
//   node tests/failures.mjs <program built from tests/tools/failing.espuki>

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { text } from 'node:stream/consumers';
import { openBrowser, runTests } from './tools/browser.mjs';

const program = process.argv[2];
assert(program, 'Write the path of the program.');

// Asks for an address where the program fails, and looks at the report of the failure.
async function failAt(path, reason) {
  const child = spawn(program, [], { stdio: ['ignore', 'pipe', 'pipe'] });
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
    await assert.rejects(ask(path));
    const said = await report;
    assert.match(said, reason);
    assert.match(said, /"a", "b", "c"/);
    for (const secret of secrets) assert(!said.includes(secret), 'The report has a secret.');
  } finally {
    child.kill();
  }
}

const tests = {
  'should keep the key and the cookies out of the report when the code of the site fails': () => failAt('/a/b/c', /The address has more than two parts\./),
  'should keep them out when the code for the answers that are not pages fails': () => failAt('/a/b/c/d', /The address has more than three parts\./),
};

process.exit(await runTests(tests) ? 0 : 1);
