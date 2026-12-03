// Check the Git objects being pushed, even when the worktree or index differs.
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { ESLint } from 'eslint';
import { formatConfig, isConfigPath } from './study-config-format.mjs';

const [tip, previousTip] = process.argv.slice(2);
const root = path.resolve(import.meta.dirname, '..');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const snapshot = (name) => git('show', `${tip}:${name}`);
const tree = (dir) => git('ls-tree', '-rz', '--name-only', tip, dir).split('\0').filter(Boolean);
for (const file of tree('public').filter((name) => isConfigPath(path.relative('public', name)))) {
  const source = snapshot(file);
  if (formatConfig(file, source) !== source) {
    console.error(`${file} needs formatting at ${tip}. Run yarn format:configs and commit the result.`);
    process.exitCode = 1;
  }
}

const havePrevious = previousTip && !/^0+$/.test(previousTip)
  && spawnSync('git', ['cat-file', '-e', previousTip], { cwd: root }).status === 0;
const sources = havePrevious
  ? git('diff', '--name-only', '--diff-filter=ACMRT', '-z', previousTip, tip, '--', 'src').split('\0')
  : tree('src');
const eslint = new ESLint({ cwd: root });
const messages = [];
for (const file of sources.filter((name) => /\.[jt]sx?$/.test(name))) {
  const results = await eslint.lintText(snapshot(file), { filePath: path.join(root, file) });
  messages.push(...results.filter((result) => result.errorCount));
}
if (messages.length) {
  console.error((await eslint.loadFormatter('stylish')).format(messages));
  process.exitCode = 1;
}
