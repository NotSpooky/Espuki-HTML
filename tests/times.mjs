// Checks that the browser writes the time that is left as the server does in the first answer:
//
//   node tests/times.mjs <program built from tests/tools/times.espuki>

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { timeText } from '../client.js';

const program = process.argv[2];
assert(program, 'Write the path of the program.');
const lines = execFileSync(program, { encoding: 'utf8', maxBuffer: 1e9 }).trim().split('\n').map((line) => line.split('|'));
for (const [seconds, clock, words] of lines) {
  assert.deepEqual([timeText(Number(seconds), null), timeText(Number(seconds), 'día días h min s')], [clock, words], `${seconds} seconds`);
}
const said = (seconds) => lines.find(([written]) => written === String(seconds)).slice(1);
assert.deepEqual([0, 45, 60, 299, 3600].map(said), [['0:00', '0 s'], ['0:45', '45 s'], ['1:00', '1 min'], ['4:59', '5 min'], ['1:00:00', '1 h']]);
assert(lines.some(([, , words]) => words === '1 día 1 h') && lines.some(([, , words]) => /^1[0-9] días \d+ h$/.test(words)));
console.log(`passed ${lines.length} times that the server and the browser write in the same way`);
