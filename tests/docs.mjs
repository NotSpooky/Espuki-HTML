// Checks that the code of each document compiles. The blocks of a document marked as `espuki` are one program:
//
//   node tests/docs.mjs <espuki>
//
// The one about Tauri needs the repository `espuki-tauri` next to this one.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const espuki = process.argv[2];
assert(espuki, 'Write the path of the compiler.');
const library = fileURLToPath(new URL('..', import.meta.url));
const folder = mkdtempSync(join(tmpdir(), 'espuki-html-'));

const tauri = join(library, '../espuki-tauri/tauri.espuki');
const documents = ['README.md', 'docs/components.md', 'docs/from-svelte.md', 'docs/internet.md', 'docs/packages.md', 'docs/responses.md'];
if (existsSync(tauri)) documents.push('docs/tauri.md');
else console.log('skipped docs/tauri.md, because espuki-tauri is not next to this repository');

for (const name of documents) {
  const blocks = [...readFileSync(join(library, name), 'utf8').matchAll(/^```espuki\n(.*?)^```$/gms)].map(([, code]) => code);
  assert(blocks.length > 0, `${name} has no code.`);
  const code = blocks.join('\n').replace(/^import "(?:(html|tauri):)?([a-z_]+\.espuki)"/gm, (_, name, file) => `import ${JSON.stringify(name === 'tauri' ? tauri : join(library, file))}`);
  // A file starts with its imports, and a document has them where it needs them.
  const imports = /^import "[^"]*"[^.]*\.$/gm;
  const path = join(folder, 'document.espuki');
  writeFileSync(path, `${code.match(imports).join('\n')}\n\n${code.replace(imports, '')}`);
  try {
    execFileSync(espuki, ['check', path], { encoding: 'utf8', stdio: 'pipe' });
    console.log(`passed the code of ${name}`);
  } catch (problem) {
    console.log(`failed the code of ${name}\n${problem.stdout}${problem.stderr}`);
    process.exitCode = 1;
  }
}
rmSync(folder, { recursive: true });
