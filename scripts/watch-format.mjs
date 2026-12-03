import { lstatSync, readFileSync, watch, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import { formatConfig, isConfigPath } from './study-config-format.mjs';

function watchFiles(directory, matches, format) {
  const pending = new Map();
  const watcher = watch(directory, { recursive: true }, (_, relative) => {
    if (!relative || !matches(relative)) return;
    clearTimeout(pending.get(relative));
    pending.set(relative, setTimeout(async () => {
      pending.delete(relative);
      const file = path.join(directory, relative);
      try {
        if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) return;
        const source = readFileSync(file, 'utf8');
        const formatted = await format(file, source);
        // Linting can overlap another save. Only apply fixes to the version we read.
        if (formatted !== source && readFileSync(file, 'utf8') === source) writeFileSync(file, formatted);
      } catch (error) {
        if (error.code !== 'ENOENT') console.error(error.message);
      }
    }, 200));
  });
  return () => {
    watcher.close();
    for (const timer of pending.values()) clearTimeout(timer);
  };
}

export function watchFormat(root) {
  const eslint = new ESLint({ cwd: root, fix: true });
  const configs = watchFiles(path.join(root, 'public'), isConfigPath, formatConfig);
  const sources = watchFiles(path.join(root, 'src'), (file) => /\.[jt]sx?$/.test(file), async (file, source) => {
    const results = await eslint.lintText(source, { filePath: file });
    if (results.some((result) => result.messages.length)) {
      const reporter = await eslint.loadFormatter('stylish');
      console.error(reporter.format(results));
    }
    return results[0]?.output ?? source;
  });
  return () => { configs(); sources(); };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  watchFormat(path.resolve(import.meta.dirname, '..'));
  console.log('Watching study configs and source files for saved changes.');
}
