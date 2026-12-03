import { execFileSync } from 'node:child_process';
import { closeSync, fstatSync, ftruncateSync, lstatSync, openSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// Git's file list includes new, non-ignored files and respects nested ignore rules.
export function repositoryJsonFiles(root, paths = []) {
  const pathspecs = paths.length ? paths.map((file) => `:(literal)${file}`) : [':(glob,icase)**/*.json'];
  return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--deduplicate', '--', ...pathspecs], {
    cwd: root, encoding: 'utf8',
  }).split('\0').filter((file) => /\.json$/i.test(file));
}

// Git can still list a tracked file after a parent directory is replaced by a symlink.
export function isRepositoryFile(root, file) {
  const relative = path.relative(root, file);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return false;
  return lstatSync(file, { throwIfNoEntry: false })?.isFile()
    && realpathSync(file) === path.join(realpathSync(root), relative);
}

// Pin the destination before checking it so a directory replacement cannot redirect the write.
export function writeFormattedFile(root, file, source, formatted) {
  const fd = openSync(file, 'r+');
  try {
    if (!isRepositoryFile(root, file)) return false;
    const opened = fstatSync(fd);
    const current = lstatSync(file);
    if (opened.dev !== current.dev || opened.ino !== current.ino || readFileSync(file, 'utf8') !== source) return false;
    writeFileSync(fd, formatted);
    ftruncateSync(fd, Buffer.byteLength(formatted));
    return true;
  } finally {
    closeSync(fd);
  }
}
