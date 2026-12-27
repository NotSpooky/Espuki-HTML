// Checks with random pages that the changes from a page to another one give what the second one alone gives, and that the page
// goes on with the HTML of the first answer of a server:
//
//   node tests/versions.mjs <program built from tests/tools/versions.espuki> [number for the random pages]

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { openPage } from '../client.js';
import { openDocument, seen } from './tools/dom.mjs';

const [program, start = String(Date.now() % 1_000_000)] = process.argv.slice(2);
assert(program, 'Write the path of the program.');
const lines = execFileSync(program, [start], { encoding: 'utf8', maxBuffer: 1e9 }).trim().split('\n').map((line) => JSON.parse(line));

function drawn(html, ...versions) {
  const root = openDocument(`<div>${html}</div>`);
  const page = openPage(root, () => {});
  versions.forEach((children, place) => page.receive({ version: place + 1, answered: 0, ...(children && { children }) }));
  return seen(root);
}

let kept = 0;
for (let at = 0; at < lines.length; at += 4) {
  const [first, changes, second, html] = lines.slice(at, at + 4);
  const expected = drawn('', second);
  const said = `The pair ${at / 4} of the random pages from ${start}.`;
  assert.equal(drawn('', first, changes), expected, said);
  assert.equal(drawn(html, first, changes), expected, `${said} The first one is in the document.`);
  if (changes?.some((change) => !('added' in change))) kept += 1;
}
assert(kept > lines.length / 4 / 5, 'The random pages share too few elements to say anything.');
console.log(`passed the changes between ${lines.length / 4} pairs of random pages, ${kept} of them with elements in common, also from their HTML`);
