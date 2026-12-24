// Writes `client.espuki`, which holds `client.js` as a text, because a library of Espuki only has Espuki files. With
// `--check`, it only says whether both have the same code.
//
//   node tests/tools/embed.mjs [--check]

import { readFileSync, writeFileSync } from 'node:fs';

const at = (name) => new URL(`../../${name}`, import.meta.url);
const script = readFileSync(at('client.js'), 'utf8');
const escaped = script.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
const module = `# The code of \`client.js\`, which \`tests/tools/embed.mjs\` writes here.\ncore {client script} U8String {\n  "${escaped}"\n}.\n`;
if (process.argv.includes('--check')) {
  if (readFileSync(at('client.espuki'), 'utf8') !== module) {
    console.error('client.espuki does not have the code of client.js. Run: node tests/tools/embed.mjs');
    process.exit(1);
  }
  console.log('passed client.espuki has the code of client.js');
} else {
  writeFileSync(at('client.espuki'), module);
}
