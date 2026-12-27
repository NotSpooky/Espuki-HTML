// Runs the program of `tests/tools/steps.espuki` with a page that writes down what the steps do: node tests/steps.mjs <steps.wasm>
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const program = resolve(process.argv[2]);
const { run } = await import(pathToFileURL(program.replace(/\.wasm$/, '.js')));
const done = [];
let made = 0;
globalThis.Shape = class {
  constructor(text) {
    made += 1;
    this.text = `${text}, shape ${made}`;
  }
};
const shown = (value) => (typeof value === 'function' ? 'a function' : value === other ? 'the other object' : value);
const other = { style: {}, say: (...values) => done.push(['say', ...values]) };
const pen = {
  style: {},
  set color(value) { done.push(['color', value]); },
  line: (...values) => done.push(['line', ...values]),
  all: (...values) => done.push(['all', ...values.map(shown)]),
};
const lines = [];
console.log = (line) => lines.push(line);
await run(readFileSync(program), { pen, other });

const shapes = [{ text: 'M 1 2.5 L -3, shape 1' }, { text: 'M 1 2.5 L -3, shape 1' }];
const once = [
  ['color', 'red'],
  ['line', 1, 2, 3, 4.5, 5, 6, 7],
  ['all', undefined, false, true, 7.25, 'año', [0.5, 2], 'M 1 2.5 L -3', 'a function', 'the other object'],
  ['all', shapes],
  ['say', 3],
];
assert.deepEqual(JSON.parse(JSON.stringify(done)), JSON.parse(JSON.stringify([...once, ...once, ['color', 'blue']])));
assert.equal(made, 1, 'the page makes the same shape once');
assert.deepEqual([pen.style, other.style, other.size], [{ width: '12px' }, { width: '7px' }, 2]);
assert.deepEqual(lines, [
  '3.0',
  'JavaScript refused `the steps`: the step 2, `missing`, gave TypeError: missing is not a function of this object.',
  'JavaScript refused `the steps`: the step 1, `color`, gave Error: "_ and _" has 2 places for numbers and got 1.',
  'JavaScript refused `the steps`: the step 1, `shapes`, gave Error: The page keeps no object with the name shapes.',
]);
process.stdout.write('passed steps for the objects of a page\n');
