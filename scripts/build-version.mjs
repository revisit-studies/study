import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const releaseTagPattern = /^v(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/;

function gitOutput(root, ...args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : null;
}

export function getBuildVersion(root) {
  // A source archive unpacked inside another repo must not inherit its version.
  if (!existsSync(join(root, '.git'))) return 'unversioned';

  const commit = gitOutput(root, 'rev-parse', '--short=7', 'HEAD');
  const status = gitOutput(root, 'status', '--porcelain', '--untracked-files=normal');
  if (!commit || status === null) return 'unversioned';
  if (status) return `build (${commit}, modified)`;

  const tags = gitOutput(root, 'tag', '--points-at', 'HEAD');
  const releaseTags = (tags ?? '').split('\n').filter((tag) => releaseTagPattern.test(tag));
  return releaseTags.length === 1 ? releaseTags[0] : `build (${commit})`;
}
