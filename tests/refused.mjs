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
  ['a style that is neither a text nor a number', '$p [$style [$color true]] "a"', /properties of CSS/, '$p [$style [$color "red", $order 2]] "a"'],
  ['a word that the attribute does not take', '$button [$type "sumbit"] "a"', /only takes some words/, '$button [$type "submit"] "a"'],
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
  ['a part of a formula outside of it', '$div [] [$mi [] "x"]', /does not take this content/, '$math [] [$mi [] "x"]'],
  ['an element of HTML in a formula', '$math [] [$mrow [] [$span [] "x"]]', /does not take this content/, '$math [] [$mrow [] [$mtext [] "x"]]'],
  ['a term outside of a list of terms', '$ul [] [$dt [] "a"]', /does not take this content/, '$dl [] [$dt [] "a", $dd [] "b"]'],
  ['an element of the head in the page', '$div [] [$meta [$name "a", $content "b"] []]', /does not take this content/, '$div [] [$html [] [$meta [$name "a", $content "b"] []]]'],
  ['an element of the page in the head', '$html [] [$p [] "a"]', /does not take this content/, '$html [] [$title [] "a"]'],
  ['a status that is not for a page', '$html [$status 302] []', /only takes some words/, '$html [$status 404] []'],
  ['a text for the address of a link of the head', '$html [] [$link [$rel "icon", $href "/a.png"] []]', /Url/, '$html [] [$link [$rel "icon", $href (url "/a.png")] []]'],
  ['a group of terms outside of a list of terms', '$main [] [$div [] [$dt [] "a", $dd [] "b"]]', /does not take this content/, '$dl [] [$div [$class "fact"] [$dt [] "a", $dd [] "b"], $dt [] "c", $dd [] "d"]'],
  ['a block with words in a list of terms', '$dl [] [$div [] "a"]', /does not take this content/, '$dl [] [$div [] [$dd [] "a"]]'],
  ['a step of a filter outside of it', '$svg [] [$feGaussianBlur [$stdDeviation 2] []]', /does not take this content/, '$svg [] [$filter [$id "a"] [$feGaussianBlur [$stdDeviation 2] []]]'],
  ['a countdown with content', '$time [$until 5] "a"', /has no content/, '$time [$until 5] []'],
  ['a moment with content', '$time [$moment 5] "a"', /has no content/, '$time [$datetime "2026"] "a"'],
  ['a moment that is also a countdown', '$time [$moment 5, $until 5] []', /not both/, '$time [$moment 5] []'],
  ['a part of a date that does not exist', '$time [$moment 5, $format [$monht "short"]] []', /has the parts to show/, '$time [$moment 5, $format [$month "short"]] []'],
  ['a wrong way to write a part of a date', '$time [$moment 5, $format [$month "shrt"]] []', /ways to write it/, '$time [$moment 5, $format [$month "narrow"]] []'],
  ['a moment in another unit than milliseconds', '$time [$moment 1774837805000000] []', /milliseconds since the start of 1970/, '$time [$moment 1774837805000] []'],
  ['units of time that are not five words', '$time [$until 5, $units (time units "h min s")] []', /five words/, '$time [$until 5, $units (time units "day days h min s")] []'],
  ['a text for the units of time', '$time [$until 5, $units "day days h min s"] []', /TimeUnits/, '$time [$until 5] []'],
  ['a wait without its event', '$form [$onsubmit (Pressed [$saved (nothing)])] [$button [$type "submit", $waits "Saving..."] "Save"]', /beside the event/, '$form [$onsubmit (Pressed [$saved (nothing)]), $waits "Saving..."] [$button [$type "submit"] "Save"]', 'Pressed'],
  ['a wait of a field', '$input [$ariaLabel "a", $waits true, $onclick (Pressed [$saved (nothing)])] []', /no attribute with this name/, '$button [$waits true, $onclick (Pressed [$saved (nothing)])] "a"', 'Pressed'],
  ['a number for a wait', '$button [$waits 1, $onclick (Pressed [$saved (nothing)])] "a"', /a Boolean, or the words/, '$button [$waits "Saving...", $onclick (Pressed [$saved (nothing)])] "a"', 'Pressed'],
  ['a text as HTML', '$div [] (HtmlText of "<b>a</b>")', /./, '$div [] (trusted html "<b>a</b>")'],
  ['a key with another name in a combination', '$button [$onkeydown ((Pressed [$saved (nothing)]) on key "Ctrl+Enter")] "a"', /name that browsers give/, '$button [$onkeydown ((Pressed [$saved (nothing)]) on key "Control+Enter")] "a"', 'Pressed'],
  ['a character with Shift', '$button [$onkeydown [(Pressed [$saved (nothing)]) on key "Shift+a"]] "a"', /name that browsers give/, '$button [$onkeydown [(Pressed [$saved (nothing)]) on key "A", (Pressed [$saved (nothing)]) on key "Alt+Shift+Enter"]] "a"', 'Pressed'],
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

// Mistakes in what the program writes, beside a `name` that only the running program knows.
const partlyKnown = [
  ['a wrong word beside a value of the running program', '$button [$type "sumbit", $class name] "a"', /part\d+\.espuki:\d+:\d+: error: .*only takes some words/, '$button [$type "submit", $class name] "a"'],
  ['a wrong word around a text of the running program', '$button [$type "sumbit"] name', /only takes some words/, '$button [$type "submit"] name'],
  ['a wrong word in a part inside another one', '$div [$title name] [$p [] [$button [$type "sumbit"] name]]', /only takes some words/, '$div [$title name] [$p [] [$button [$type "submit"] name]]'],
  ['a wrong word in a condition', '(name equals "b") match [$true {$button [$type "sumbit", $class name] "a"}, $false {$b [] name}]', /only takes some words/, '(name equals "b") match [$true {$button [$type "submit", $class name] "a"}, $false {$b [] name}]'],
  ['a wrong word in the items of a list', '$div [] ([name, "b"] map {$button [$type "sumbit", $class _] _})', /only takes some words/, '$div [] ([name, "b"] map {$button [$type "submit", $class _] _})'],
  ['a wrong style beside a value of the running program', '$p [$style [$color "red; top: 0", $width name]] "a"', /CSS property/, '$p [$style [$color "red", $width name]] "a"'],
];

// Mistakes in the parts that a JavaScript module draws.
const widgets = [
  ['a widget with a text as the address of its module', 'widget "/a.js" showing 1', /Url/, 'widget (url "/a.js") showing 1'],
  ['a widget that sends what JSON does not have', 'widget (url "/a.js") showing 1 sending (Block [$input U8String, $result U8String]) as {_ → sent. Pressed [$chosen 1]}', /can be read from JSON/, 'widget (url "/a.js") showing 1 sending NaturalNumber as {Pressed [$chosen _]}', 'Pressed'],
  ['a widget that shows what JSON does not have', 'widget (url "/a.js") showing {"a"}', /./, 'widget (url "/a.js") showing ["a"]'],
  ['a widget that holds a part with events of another type', 'widget (url "/a.js") showing 1 holding [[$name "a", $part ($button [$onclick 1] "b")]]', /./, 'widget (url "/a.js") showing 1 holding [[$name "a", $part ($button [$onclick (Pressed [$saved nothing])] "b")]]', 'Pressed'],
  ['a widget that sends a value of another type', 'widget (url "/a.js") showing 1 sending U8String as {Pressed [$chosen _]}', /./, 'widget (url "/a.js") showing 1 sending U8String as {Pressed [$chosen (length of _)]}', 'Pressed'],
];

const program = (html, event) => `import ${JSON.stringify(join(library, 'html.espuki'))}.
import ${JSON.stringify(join(library, 'writing.espuki'))} only [{written _}].
import ${JSON.stringify(join(library, 'times.espuki'))}.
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

const widgetProgram = (html, event) => `import ${JSON.stringify(join(library, 'widgets.espuki'))}.\n${program(html, event)}`;

// The first argument of the program is the name.
const partlyKnownProgram = (html) => `import ${JSON.stringify(join(library, 'html.espuki'))} only [{_ _ _}, {Html of _}].
import ${JSON.stringify(join(library, 'writing.espuki'))} only [{written _}].
core {part for U8String $name} (Html of Never) {${html}}.
core {name in (List of U8String) $arguments} (Result of U8String) {
  (Result of U8String) [$succeeded ((first of arguments) match [$none {"a"}, $some {_}])]
}.
input {given name} (Result of U8String) {program arguments; name in _}.
core {shown U8String $name} TerminalText {TerminalText of (U8String of (written (part for name)))}.
shell {main} Nothing {given name; match [$failed {throw (_ $message)}, $succeeded {print (shown _)}]}.
`;

const folder = await mkdtemp(join(tmpdir(), 'espuki-html-'));
let written = 0;
async function check(html, event = 'Never', write = program) {
  written += 1;
  const path = join(folder, `part${written}.espuki`);
  await writeFile(path, write(html, event));
  return new Promise((resolve) => {
    execFile(espuki, ['check', path], (problem, output, errors) => resolve({ refused: problem !== null, output: output + errors }));
  });
}

let failed = 0;
async function test([name, wrong, expected, right, event, write]) {
  const [refused, taken] = [await check(wrong, event, write), await check(right, event, write)];
  const problems = [];
  if (!refused.refused) problems.push(`The compiler took ${wrong}`);
  else if (!expected.test(refused.output)) problems.push(`The error of ${wrong} is another one:\n${refused.output}`);
  if (taken.refused) problems.push(`The compiler refused ${right}\n${taken.output}`);
  if (process.argv.includes('--errors')) console.log(`${name}: ${wrong}\n${refused.output.split('\n').slice(0, 2).join('\n')}\n`);
  else console.log(problems.length === 0 ? `passed should refuse ${name}` : `failed should refuse ${name}\n${problems.join('\n')}`);
  failed += problems.length;
}

const waiting = [...mistakes, ...nestings, ...partlyKnown.map((mistake) => [...mistake, 'Never', partlyKnownProgram]), ...widgets.map(([name, wrong, expected, right, event = 'Never']) => [name, wrong, expected, right, event, widgetProgram])];
await Promise.all(Array.from({ length: Math.min(8, availableParallelism()) }, async () => {
  while (waiting.length > 0) await test(waiting.shift());
}));
await rm(folder, { recursive: true });
process.exitCode = failed === 0 ? 0 : 1;
