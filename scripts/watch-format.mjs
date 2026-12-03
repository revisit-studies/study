import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import { createServer } from 'vite';
import { repositoryJsonFiles } from './repository-json.mjs';
import { formatConfig } from './study-config-format.mjs';

export function watchFormat(root, watcher) {
  const eslint = new ESLint({ cwd: root, fix: true });
  const pending = new Map();

  async function lint(file, source) {
    const results = await eslint.lintText(source, { filePath: file });
    if (results.some((result) => result.messages.length)) {
      const reporter = await eslint.loadFormatter('stylish');
      console.error(reporter.format(results));
    }
    return results[0]?.output ?? source;
  }

  function onSave(file) {
    const relative = path.relative(root, file).split(path.sep).join('/');
    const json = /\.json$/i.test(relative);
    if (relative.startsWith('../') || path.isAbsolute(relative) || (!json && !/^src\/.*\.[jt]sx?$/.test(relative))) return;
    clearTimeout(pending.get(file));
    pending.set(file, setTimeout(async () => {
      pending.delete(file);
      try {
        if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) return;
        if (json && !repositoryJsonFiles(root, [relative]).includes(relative)) return;
        const source = readFileSync(file, 'utf8');
        const formatted = json ? formatConfig(relative, source) : await lint(file, source);
        // Linting can overlap another save. Only apply fixes to the version we read.
        if (formatted !== source && readFileSync(file, 'utf8') === source) writeFileSync(file, formatted);
      } catch (error) {
        if (error.code !== 'ENOENT') console.error(error.message);
      }
    }, 200));
  }

  watcher.on('add', onSave).on('change', onSave);
  return () => {
    watcher.off('add', onSave).off('change', onSave);
    for (const timer of pending.values()) clearTimeout(timer);
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = path.resolve(import.meta.dirname, '..');
  const server = await createServer({
    root,
    configFile: false,
    server: { middlewareMode: true, ws: false },
    optimizeDeps: { noDiscovery: true },
  });
  watchFormat(root, server.watcher);
  console.log('Watching repository JSON and source files for saved changes.');
}
