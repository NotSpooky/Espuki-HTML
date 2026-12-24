// Checks that the code of each document compiles. The blocks of a document marked as `espuki` are one program:
//
//   node tests/docs.mjs <espuki>

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const espuki = process.argv[2];
assert(espuki, 'Write the path of the compiler.');
const library = fileURLToPath(new URL('..', import.meta.url));
const folder = mkdtempSync(join(tmpdir(), 'espuki-html-'));

for (const name of ['README.md', 'docs/from-svelte.md']) {
  const blocks = [...readFileSync(join(library, name), 'utf8').matchAll(/^```espuki\n(.*?)^```$/gms)].map(([, code]) => code);
  assert(blocks.length > 0, `${name} has no code.`);
  const code = blocks.join('\n').replace(/^import "([a-z]+\.espuki)"/gm, (_, file) => `import ${JSON.stringify(join(library, file))}`);
  const imports = code.match(/^import .*$/gm);
  const path = join(folder, 'document.espuki');
  writeFileSync(path, `${imports.join('\n')}\n\n${code.replace(/^import .*$/gm, '')}`);
  try {
    execFileSync(espuki, ['check', path], { encoding: 'utf8', stdio: 'pipe' });
    console.log(`passed the code of ${name}`);
  } catch (problem) {
    console.log(`failed the code of ${name}\n${problem.stdout}${problem.stderr}`);
    process.exitCode = 1;
  }
}
rmSync(folder, { recursive: true });
