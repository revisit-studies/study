// @vitest-environment node
import { execFileSync } from 'node:child_process';
import {
  mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { repositoryJsonFiles } from '../repository-json.mjs';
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
