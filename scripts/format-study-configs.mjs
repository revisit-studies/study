import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDocument } from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicRoot = path.join(root, 'public');
const checkOnly = process.argv[2] === '--check';
const requestedFiles = process.argv.slice(checkOnly ? 3 : 2);

async function findConfigFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => findConfigFiles(path.join(directory, entry.name))));

  return [
    ...entries
      .filter((entry) => entry.isFile()
        && (entry.name === 'config.json' || (directory === publicRoot && entry.name === 'global.json')))
      .map((entry) => path.join(directory, entry.name)),
    ...nested.flat(),
  ];
}

function validateRequestedFile(file) {
  const resolvedFile = path.resolve(file);
  const relativeFile = path.relative(publicRoot, resolvedFile);
  const isPublicGlobalConfig = relativeFile === 'global.json';

  if (relativeFile === '..' || relativeFile.startsWith(`..${path.sep}`) || path.isAbsolute(relativeFile)
    || (!isPublicGlobalConfig && path.basename(resolvedFile) !== 'config.json')) {
    throw new Error(`Expected public/global.json or a config.json file inside public/: ${file}`);
  }

  return resolvedFile;
}

async function formatFile(file) {
  const source = await readFile(file, 'utf8');
  let config;

  try {
    config = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    // Study configs also accept YAML syntax, so match the app parser's fallback for JSON files.
    const document = parseDocument(source);
    if (document.errors.length > 0) {
      throw new Error(`Cannot format invalid config in ${path.relative(root, file)}: ${document.errors.map((error) => error.message).join('; ')}`);
    }
    config = document.toJSON();
  }

  return `${JSON.stringify(config, null, 2)}\n`;
}

async function main() {
  const files = requestedFiles.length > 0
    ? requestedFiles.map(validateRequestedFile)
    : await findConfigFiles(publicRoot);
  const changedFiles = [];

  for (const file of files.sort()) {
    const formatted = await formatFile(file);
    const current = await readFile(file, 'utf8');

    if (formatted !== current) {
      changedFiles.push(file);
      if (!checkOnly) await writeFile(file, formatted);
    }
  }

  if (changedFiles.length === 0) {
    console.log(`All ${files.length} public config file${files.length === 1 ? ' is' : 's are'} formatted.`);
    return;
  }

  if (checkOnly) {
    changedFiles.forEach((file) => console.error(path.relative(root, file)));
    throw new Error(`${changedFiles.length} study config${changedFiles.length === 1 ? ' needs' : 's need'} formatting. Run ./autoformat.sh.`);
  }

  console.log(`Formatted ${changedFiles.length} of ${files.length} public config file${files.length === 1 ? '' : 's'}.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
