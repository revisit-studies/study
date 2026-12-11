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
  git('init', '--template=', '--initial-branch=main');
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
  expect(getBuildVersion(root, { includeBaseRelease: true })).toBe('v3.0.0');
});

test('uses the commit ID after release, including when HEAD has a prerelease tag', () => {
  git('commit', '--allow-empty', '-m', 'Hotfix');
  git('tag', 'v3.0.1-rc.1');
  const commit = git('rev-parse', '--short=7', 'HEAD');
  expect(getBuildVersion(root)).toBe(`build (${commit})`);
  expect(getBuildVersion(root, { includeBaseRelease: true })).toBe(`v3.0.0 (${commit})`);
});

test('chooses the most recent stable tag on the first-parent history', () => {
  git('commit', '--allow-empty', '-m', 'Next release');
  git('tag', '-a', 'v3.0.1', '-m', 'Next release');
  git('switch', '-c', 'side');
  git('commit', '--allow-empty', '-m', 'Side release');
  git('tag', '-a', 'v4.0.0', '-m', 'Side release');
  git('switch', 'main');
  git('merge', '--no-ff', '-m', 'Merge side branch', 'side');
  expect(getBuildVersion(root, { includeBaseRelease: true })).toBe(`v3.0.1 (${git('rev-parse', '--short=7', 'HEAD')})`);
});

test('starts the preview label with the PR number and includes both commits', () => {
  git('switch', '-c', 'feature');
  git('commit', '--allow-empty', '-m', 'Feature');
  const pullRequestHead = git('rev-parse', 'HEAD');
  git('switch', 'main');
  git('merge', '--no-ff', '-m', 'Preview merge', 'feature');
  const commit = git('rev-parse', '--short=7', 'HEAD');

  expect(getBuildVersion(root, { pullRequestNumber: '1600', pullRequestHead }))
    .toBe(`PR #1600 (${pullRequestHead.slice(0, 7)}, build ${commit})`);
});

test('uses the commit ID for production when there is no stable tag', () => {
  git('tag', '-d', 'v3.0.0');
  expect(getBuildVersion(root, { includeBaseRelease: true })).toBe(`build (${git('rev-parse', '--short=7', 'HEAD')})`);
});

test.each(['app.txt', 'untracked.txt'])('marks a tagged checkout modified when %s changes', (file) => {
  writeFileSync(join(root, file), 'local work');
  expect(getBuildVersion(root, { includeBaseRelease: true })).toBe(`build (${git('rev-parse', '--short=7', 'HEAD')}, modified)`);
});

test('does not inherit a tag from the parent repo of a source export', () => {
  const archive = join(root, 'archive');
  mkdirSync(archive);
  expect(getBuildVersion(archive)).toBe('unversioned');
});
