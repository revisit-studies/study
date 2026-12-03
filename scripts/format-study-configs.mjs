import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { isRepositoryFile, repositoryJsonFiles, writeFormattedFile } from './repository-json.mjs';
import { formatConfig } from './study-config-format.mjs';

const root = path.resolve(import.meta.dirname, '..');
const checkOnly = process.argv[2] === '--check';
const requested = process.argv.slice(checkOnly ? 3 : 2).map((file) => path.relative(root, path.resolve(file)));

async function main() {
  const files = repositoryJsonFiles(root, requested);
  const missing = requested.find((file) => !files.includes(file.split(path.sep).join('/')));
  if (missing !== undefined) throw new Error(`Expected a repository JSON file: ${missing}`);

  let checked = 0;
  let changed = 0;
  for (const file of files) {
    const absolute = path.join(root, file);
    if (!isRepositoryFile(root, absolute)) continue;
    checked += 1;
    const current = await readFile(absolute, 'utf8');
    const formatted = formatConfig(file, current);
    if (current !== formatted) {
      if (checkOnly) console.error(file);
      else if (!writeFormattedFile(root, absolute, current, formatted)) throw new Error(`File changed during formatting: ${file}`);
      changed += 1;
    }
  }
  if (checkOnly && changed) throw new Error(`${changed} JSON files need formatting. Run ./autoformat.sh.`);
  console.log(`Checked ${checked} JSON files. Formatted ${changed}.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
