// Checks that the compiler refuses HTML with mistakes, with an error that says what is wrong, and takes the same HTML
// without them:
//
//   node tests/refused.mjs <espuki>

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const espuki = process.argv[2];
assert(espuki, 'Write the path of the compiler.');
const library = fileURLToPath(new URL('..', import.meta.url));

// What the mistake is, the HTML with it, a part of its error, and the same HTML without the mistake.
const mistakes = [
  ['an element that HTML does not have', '$dvi [] "a"', /HTML has no element with this name/, '$div [] "a"'],
  ['an attribute that HTML does not have', '$div [$clas "a"] "a"', /The element has no attribute with this name/, '$div [$class "a"] "a"'],
  ['an attribute of another element', '$div [$href (url "/a")] "a"', /The element has no attribute with this name/, '$a [$href (url "/a")] "a"'],
  ['a text for a flag', '$input [$ariaLabel "a", $disabled "no"] []', /Boolean/, '$input [$ariaLabel "a", $disabled (false)] []'],
  ['a number with a point for a whole number', '$input [$ariaLabel "a", $maxlength 1.5] []', /without decimals/, '$input [$ariaLabel "a", $maxlength 2] []'],
  ['a text for a number', '$progress [$ariaLabel "a", $value "1"] []', /takes a number/, '$progress [$ariaLabel "a", $value 0.5] []'],
  ['a number for a word', '$button [$type 1] "a"', /takes a text/, '$button [$type "reset"] "a"'],
  ['a text for the styles', '$p [$style "color: red"] "a"', /properties of CSS/, '$p [$style [$color "red"]] "a"'],
  ['a word that the attribute does not take', '$button [$type "sumbit"] "a"', /only takes some texts/, '$button [$type "submit"] "a"'],
  ['a text for an address', '$a [$href "/a"] "a"', /Url/, '$a [$href (url "/a")] "a"'],
  ['an address that runs code', '$a [$href (url "javascript:alert(1)")] "a"', /address/, '$a [$href (url "https://example.com/")] "a"'],
  ['an image without its description', '$img [$src (url "/a.png")] []', /alt/, '$img [$src (url "/a.png"), $alt ""] []'],
  ['a frame without its title', '$iframe [$src (url "https://example.com/")] []', /title/, '$iframe [$src (url "https://example.com/"), $title "a"] []'],
  ['content in an element that has none', '$br [] "a"', /does not take this content/, '$br [] []'],
  ['a text in a list of items', '$ul [] "a"', /does not take this content/, '$ul [] ($li [] "a")'],
  ['a block in a list of items', '$ul [] [$div [] "a"]', /does not take this content/, '$ul [] [$li [] "a"]'],
  ['an item outside of a list', '$div [] [$li [] "a"]', /does not take this content/, '$ol [] [$li [] "a"]'],
  ['a cell outside of a row', '$table [] [$tbody [] [$td [] "a"]]', /does not take this content/, '$table [] [$tbody [] [$tr [] [$td [] "a"]]]'],
  ['a row outside of the parts of a table', '$table [] [$tr [] [$td [] "a"]]', /does not take this content/, '$table [] [$thead [] [$tr [] [$th [] "a"]]]'],
  ['an option outside of a list of options', '$div [] [$option [] "a"]', /does not take this content/, '$select [$ariaLabel "a"] [$option [] "a"]'],
  ['a shape outside of a drawing', '$div [] [$circle [$r 1] []]', /does not take this content/, '$svg [] [$circle [$r 1] []]'],
  ['a term outside of a list of terms', '$ul [] [$dt [] "a"]', /does not take this content/, '$dl [] [$dt [] "a", $dd [] "b"]'],
  ['a text as HTML', '$div [] (HtmlText of "<b>a</b>")', /./, '$div [] (trusted html "<b>a</b>")'],
  ['an event of another type', '$button [$onclick 1] "a"', /./, '$button [$onclick (Pressed [$saved (nothing)])] "a"', 'Pressed'],
  ['a component with other events', '$div [] [other]', /./, '$div [] [(other) as {Pressed [$chosen _]}]', 'Pressed'],
  ['a class that is not a text', '$div [$class ["a", 2]] "a"', /./, '$div [$class ["a", "b" when (true)]] "a"'],
];

// What the compiler refuses when it writes a part that is constant: a browser would move these elements.
const nestings = [
  ['a block in a paragraph', '$p [] [$span [] [$div [] "a"]]', /another structure/, '$div [] [$p [] "a"]'],
  ['a link in a link', '$a [$href (url "/a")] [$b [] [$a [$href (url "/b")] "a"]]', /another structure/, '$b [] [$a [$href (url "/a")] "a"]'],
  ['a button in a button', '$button [] [$button [] "a"]', /another structure/, '$div [] [$button [] "a"]'],
  ['a form in a form', '$form [] [$div [] [$form [] "a"]]', /another structure/, '$div [] [$form [] "a"]'],
];

const program = (html, event) => `import ${JSON.stringify(join(library, 'html.espuki'))}.
import ${JSON.stringify(join(library, 'writing.espuki'))} only [{written _}].
Sum [$saved Nothing, $chosen NaturalNumber] → Pressed.
core {other} (Html of NaturalNumber) {$button [$onclick (NaturalNumber of 1)] "a"}.
core {unused of Pressed $event} U8String {event match [$saved {"a"}, $chosen {U8String of _}]}.
core {part} (Html of ${event}) {${html}}.
shell {main} Nothing {
  print (TerminalText of (U8String of (written (part)))).
  print (TerminalText of (U8String of (written (other)))).
  print (TerminalText of (unused of (Pressed [$saved (nothing)]))).
}.
`;

const folder = await mkdtemp(join(tmpdir(), 'espuki-html-'));
let written = 0;
async function check(html, event = 'Never') {
  written += 1;
  const path = join(folder, `part${written}.espuki`);
  await writeFile(path, program(html, event));
  return new Promise((resolve) => {
    execFile(espuki, ['check', path], (problem, output, errors) => resolve({ refused: problem !== null, output: output + errors }));
  });
}

let failed = 0;
async function test([name, wrong, expected, right, event]) {
  const [refused, taken] = [await check(wrong, event), await check(right, event)];
  const problems = [];
  if (!refused.refused) problems.push(`The compiler took ${wrong}`);
  else if (!expected.test(refused.output)) problems.push(`The error of ${wrong} is another one:\n${refused.output}`);
  if (taken.refused) problems.push(`The compiler refused ${right}\n${taken.output}`);
  if (process.argv.includes('--errors')) console.log(`${name}: ${wrong}\n${refused.output.split('\n').slice(0, 2).join('\n')}\n`);
  else console.log(problems.length === 0 ? `passed should refuse ${name}` : `failed should refuse ${name}\n${problems.join('\n')}`);
  failed += problems.length;
}

const waiting = [...mistakes, ...nestings];
await Promise.all(Array.from({ length: Math.min(8, availableParallelism()) }, async () => {
  while (waiting.length > 0) await test(waiting.shift());
}));
await rm(folder, { recursive: true });
process.exitCode = failed === 0 ? 0 : 1;
