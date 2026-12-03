import { execFileSync } from 'node:child_process';

// Git's file list includes new, non-ignored files and respects nested ignore rules.
export function repositoryJsonFiles(root, paths = []) {
  const pathspecs = paths.length ? paths.map((file) => `:(literal)${file}`) : [':(glob,icase)**/*.json'];
  return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--deduplicate', '--', ...pathspecs], {
    cwd: root, encoding: 'utf8',
  }).split('\0').filter((file) => /\.json$/i.test(file));
}
