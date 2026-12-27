// Checks that the browser writes the time that is left as the server does in the first answer, that the calendar of the server is
// the one of JavaScript, and what a person reads for a moment:
//
//   node tests/times.mjs <program built from tests/tools/times.espuki>

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { momentText, timeText } from '../client.js';

const program = process.argv[2];
assert(program, 'Write the path of the program.');
const lines = execFileSync(program, ['19900'], { encoding: 'utf8', maxBuffer: 1e9 }).trim().split('\n').map((line) => line.split('|'));
const linesOf = (kind) => lines.filter(([written]) => written === kind).map(([, ...parts]) => parts);

const left = linesOf('left');
for (const [seconds, clock, words] of left) {
  assert.deepEqual([timeText(Number(seconds), null), timeText(Number(seconds), 'día días h min s')], [clock, words], `${seconds} seconds`);
}
const said = (seconds) => left.find(([written]) => written === String(seconds)).slice(1);
assert.deepEqual([0, 45, 60, 299, 3600].map(said), [['0:00', '0 s'], ['0:45', '45 s'], ['1:00', '1 min'], ['4:59', '5 min'], ['1:00:00', '1 h']]);
assert(left.some(([, , words]) => words === '1 día 1 h') && left.some(([, , words]) => /^1[0-9] días \d+ h$/.test(words)));
console.log(`passed ${left.length} times that the server and the browser write in the same way`);

const moments = linesOf('moment');
for (const [moment, datetime] of moments) assert.equal(datetime, new Date(Number(moment)).toISOString().replace(/\.\d+Z$/, 'Z'), moment);
assert(moments.length > 90_000);
console.log(`passed ${moments.length} moments of the calendar`);

// The same moment for two people, in the forms of `toLocaleDateString` and `toLocaleString`. The browser can write another space
// before PM.
const moment = 1_774_837_805_000;
const shown = (format, language) => momentText(moment, format, language).replaceAll('\u202f', ' ');
const day = 'day:numeric;month:short;year:numeric';
const texts = () => [shown(day, 'en'), shown(`${day};hour:2-digit;minute:2-digit`, 'en'), shown('day:numeric;month:short', 'en'), shown(null, 'en'), shown(day, 'es')];
process.env.TZ = 'America/Costa_Rica';
assert.deepEqual(texts(), ['Mar 29, 2026', 'Mar 29, 2026, 08:30 PM', 'Mar 29', 'Mar 29, 2026, 8:30 PM', '29 mar 2026']);
process.env.TZ = 'Asia/Tokyo';
assert.deepEqual(texts(), ['Mar 30, 2026', 'Mar 30, 2026, 11:30 AM', 'Mar 30', 'Mar 30, 2026, 11:30 AM', '30 mar 2026']);
const { warn } = console;
const problems = [];
console.warn = (problem) => problems.push(problem);
const own = new Intl.DateTimeFormat([], { month: 'long' }).format(moment);
assert.deepEqual([momentText(moment, 'month:long', ''), momentText(moment, 'month:long', 'not a language')], [own, own]);
console.warn = warn;
assert.equal(problems.length, 1);
console.log('passed a moment in two time zones and two languages');
