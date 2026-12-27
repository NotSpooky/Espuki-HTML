// Writes the scripts of the library as texts of Espuki files, because a library of Espuki only has Espuki files: `client.js` in
// `client.espuki`, and the others in the files that `files` below names. With `--check`, it only says whether they have the same code.
//
//   node tests/tools/embed.mjs [--check]

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const at = (name) => new URL(`../../${name}`, import.meta.url);
const textOf = (script) => script.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
const written = (words, source, script) => `# The code of \`${source}\`, which \`tests/tools/embed.mjs\` writes here.\ncore {${words}} U8String {\n  "${textOf(script)}"\n}.\n`;
const hash = (script) => createHash('sha256').update(script).digest('hex').slice(0, 16);
const files = [
  ['client.js', 'client.espuki', (script) => `# A part of the SHA-256 of the script. Its address has it, so browsers keep the script until it changes.\ncore {client script hash} U8String {"${hash(script)}"}.\n\n${written('client script', 'client.js', script)}`],
  ['page_steps.js', 'page_steps_script.espuki', (script) => written('page steps script', 'page_steps.js', script)],
  ['outside_picture.js', 'outside_picture_script.espuki', (script) => written('outside picture script', 'outside_picture.js', script)],
];
for (const [source, target, moduleOf] of files) {
  const module = moduleOf(readFileSync(at(source), 'utf8'));
  if (!process.argv.includes('--check')) writeFileSync(at(target), module);
  else if (!existsSync(at(target)) || readFileSync(at(target), 'utf8') !== module) {
    console.error(`${target} does not have the code of ${source}. Run: node tests/tools/embed.mjs`);
    process.exitCode = 1;
  } else console.log(`passed ${target} has the code of ${source}`);
}
