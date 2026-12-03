// @vitest-environment node
import { execFileSync } from 'node:child_process';
import {
  mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isRepositoryFile, repositoryJsonFiles, writeFormattedFile } from '../repository-json.mjs';
import { formatConfig } from '../study-config-format.mjs';

describe('formatConfig', () => {
  it('changes whitespace while preserving literal spelling, key order and empty collections', () => {
    const input = String.raw`{"2":[],"1":{},"literal":["a\":,{}","\u0041",1.2300,90071992547409931]}`;
    const expected = String.raw`{
  "2": [],
  "1": {},
  "literal": [
    "a\":,{}",
    "\u0041",
    1.2300,
    90071992547409931
  ]
}
`;
    expect(formatConfig('public/demo/config.json', input)).toBe(expected);
    expect(formatConfig('public/demo/config.json', expected)).toBe(expected);
  });

  it('preserves comments in YAML configs and rejects incomplete input', () => {
    const result = formatConfig('public/demo/config.json', '# study note\nname:  example\n');
    expect(result).toContain('# study note');
    expect(formatConfig('public/demo/config.json', result)).toBe(result);
    expect(() => formatConfig('public/demo/config.json', '{"unfinished": [')).toThrow();
  });

  it.each(['data/sample.json', 'public/global.json', 'public/libraries/foo/config.json'])(
    'rejects non-JSON input for %s',
    (file) => expect(() => formatConfig(file, 'name: example')).toThrow(file),
  );
});

it('discovers tracked and new JSON across the repository and respects Git ignores', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'revisit-json-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: root });
    writeFileSync(path.join(root, '.gitignore'), 'cache/\n');
    mkdirSync(path.join(root, 'cache'));
    mkdirSync(path.join(root, 'data'));
    for (const file of ['package.json', 'cache/tracked.json', 'cache/ignored.json', 'data/My Dataset.JSON', 'data/file.txt']) {
      writeFileSync(path.join(root, file), '[]');
    }
    execFileSync('git', ['add', '--force', 'cache/tracked.json'], { cwd: root });
    expect(repositoryJsonFiles(root).sort()).toEqual(['cache/tracked.json', 'data/My Dataset.JSON', 'package.json']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('leaves the external file untouched when a tracked directory becomes a symlink during formatting', () => {
  const temp = mkdtempSync(path.join(tmpdir(), 'revisit-format-'));
  try {
    const root = path.join(temp, 'repo');
    const directory = path.join(root, 'data');
    const outside = path.join(temp, 'outside');
    mkdirSync(directory, { recursive: true });
    const file = path.join(directory, 'dataset.json');
    writeFileSync(file, '[1,2]');
    execFileSync('git', ['init', '-q'], { cwd: root });
    execFileSync('git', ['add', 'data'], { cwd: root });
    expect(isRepositoryFile(root, file)).toBe(true);
    const source = readFileSync(file, 'utf8');
    renameSync(directory, outside);
    symlinkSync(outside, directory, 'junction');

    expect(repositoryJsonFiles(root)).toContain('data/dataset.json');
    expect(isRepositoryFile(root, file)).toBe(false);
    expect(writeFormattedFile(root, file, source, formatConfig(file, source))).toBe(false);
    expect(readFileSync(path.join(outside, 'dataset.json'), 'utf8')).toBe(source);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
