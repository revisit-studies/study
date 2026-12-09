import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const releaseTagPattern = /^v(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/;

function gitOutput(root, ...args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : null;
}

function stableTags(root, ...args) {
  return (gitOutput(root, 'tag', ...args) ?? '').split('\n').filter((tag) => releaseTagPattern.test(tag));
}

export function getBuildVersion(root, { includeBaseRelease = false, pullRequestNumber = '', pullRequestHead = '' } = {}) {
  // A source archive unpacked inside another repo must not inherit its version.
  if (!existsSync(join(root, '.git'))) return 'unversioned';

  const commit = gitOutput(root, 'rev-parse', '--short=7', 'HEAD');
  const status = gitOutput(root, 'status', '--porcelain', '--untracked-files=normal');
  if (!commit || status === null) return 'unversioned';
  if (status) return `build (${commit}, modified)`;
  if (/^[1-9][0-9]*$/.test(pullRequestNumber) && /^[a-f0-9]{40}$/.test(pullRequestHead)) {
    return `PR #${pullRequestNumber} (${pullRequestHead.slice(0, 7)}, build ${commit})`;
  }

  const exactTags = stableTags(root, '--points-at', 'HEAD');
  if (exactTags.length === 1) return exactTags[0];

  if (includeBaseRelease && exactTags.length === 0) {
    const matches = stableTags(root, '--list').map((tag) => `--match=${tag}`);
    if (matches.length) {
      const baseRelease = gitOutput(root, 'describe', '--tags', '--first-parent', '--abbrev=0', ...matches, 'HEAD');
      if (baseRelease) return `${baseRelease} (${commit})`;
    }
  }

  return `build (${commit})`;
}
