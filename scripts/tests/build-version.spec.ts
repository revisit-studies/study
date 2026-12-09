// @vitest-environment node
import { execFileSync } from 'node:child_process';
import {
  mkdtempSync, mkdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  afterEach, beforeEach, expect, test,
} from 'vitest';
import { getBuildVersion } from '../build-version.mjs';

let root: string;
const git = (...args: string[]) => execFileSync('git', args, {
  cwd: root,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
}).trim();

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'revisit-build-version-'));
  git('init', '--template=');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('config', 'commit.gpgSign', 'false');
  writeFileSync(join(root, 'app.txt'), 'released');
  git('add', 'app.txt');
  git('commit', '-m', 'Release');
  git('tag', '-a', 'v3.0.0', '-m', 'Release');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test('uses the stable tag on its clean release commit', () => {
  expect(getBuildVersion(root)).toBe('v3.0.0');
});

test('uses the commit ID after release, including when HEAD has a prerelease tag', () => {
  git('commit', '--allow-empty', '-m', 'Hotfix');
  git('tag', 'v3.0.1-rc.1');
  expect(getBuildVersion(root)).toBe(`build (${git('rev-parse', '--short=7', 'HEAD')})`);
});

test.each(['app.txt', 'untracked.txt'])('marks a tagged checkout modified when %s changes', (file) => {
  writeFileSync(join(root, file), 'local work');
  expect(getBuildVersion(root)).toBe(`build (${git('rev-parse', '--short=7', 'HEAD')}, modified)`);
});

test('does not inherit a tag from the parent repo of a source export', () => {
  const archive = join(root, 'archive');
  mkdirSync(archive);
  expect(getBuildVersion(archive)).toBe('unversioned');
});
