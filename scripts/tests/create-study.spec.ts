// @vitest-environment node
import { spawnSync } from 'node:child_process';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Ajv from 'ajv';
import {
  afterEach, beforeEach, describe, expect, it,
} from 'vitest';

const schema = JSON.parse(readFileSync(new URL('../../src/parser/StudyConfigSchema.json', import.meta.url), 'utf8'));
const validate = new Ajv({ allowUnionTypes: true }).compile(schema);
let root: string;
const publicPath = (...parts: string[]) => path.join(root, 'public', ...parts);
const readJson = (...parts: string[]) => JSON.parse(readFileSync(publicPath(...parts), 'utf8'));
const run = (...args: string[]) => spawnSync(process.execPath, [path.join(root, 'scripts/create-study.mjs'), ...args], { encoding: 'utf8' });

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'create-study-'));
  mkdirSync(path.join(root, 'scripts'));
  mkdirSync(publicPath());
  copyFileSync(new URL('../create-study.mjs', import.meta.url), path.join(root, 'scripts/create-study.mjs'));
  writeFileSync(publicPath('global.json'), JSON.stringify({ configsList: [], configs: {} }));
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('create-study CLI', () => {
  it('creates a valid scaffold with visible instructions, assets, and registration', () => {
    const result = run('My Study', '--author', 'A Designer');
    expect(result.status, result.stderr).toBe(0);
    const config = readJson('my-study', 'config.json');
    expect(validate(config), JSON.stringify(validate.errors)).toBe(true);
    expect(config.studyMetadata).toMatchObject({ title: 'My Study', authors: ['A Designer'] });
    expect(config.uiConfig.withSidebar).toBe(false);
    expect(config.components.question.instructionLocation).toBe('aboveStimulus');
    expect(existsSync(publicPath(config.components.introduction.path))).toBe(true);
    expect(existsSync(publicPath(config.uiConfig.helpTextPath))).toBe(true);
    expect(readJson('global.json')).toEqual({
      configsList: ['my-study'], configs: { 'my-study': { path: 'my-study/config.json' } },
    });
  });

  it('skips registration with --no-global', () => {
    const original = readFileSync(publicPath('global.json'), 'utf8');
    expect(run('example', '--title', 'A Title', '--no-global').status).toBe(0);
    expect(readJson('example', 'config.json').studyMetadata.title).toBe('A Title');
    expect(readFileSync(publicPath('global.json'), 'utf8')).toBe(original);
  });

  it.each([
    ['--title', '- Methods', { title: '- Methods' }],
    ['--author', '-Jane Doe', { authors: ['-Jane Doe'] }],
  ] as const)('accepts a hyphen at the start of the %s value', (flag, value, metadata) => {
    const result = run('example', flag, value);
    expect(result.status, result.stderr).toBe(0);
    expect(readJson('example', 'config.json').studyMetadata).toMatchObject(metadata);
  });

  it.each(['constructor', 'toString', 'hasOwnProperty'])('registers %s as an own property', (name) => {
    expect(run(name).status).toBe(0);
    const global = readJson('global.json');
    expect(Object.hasOwn(global.configs, name)).toBe(true);
    expect(global.configs[name]).toEqual({ path: `${name}/config.json` });
    expect(global.configsList).toEqual([name]);
  });

  it('rejects conflicting registration before overwriting scaffold files, even with --force', () => {
    const original = JSON.stringify({ configsList: ['existing'], configs: { existing: { path: 'other/config.json' } } });
    writeFileSync(publicPath('global.json'), original);
    expect(run('existing').status).toBe(1);
    expect(existsSync(publicPath('existing'))).toBe(false);
    mkdirSync(publicPath('existing'));
    writeFileSync(publicPath('existing', 'config.json'), 'existing work');
    const result = run('existing', '--force');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('other/config.json');
    expect(readFileSync(publicPath('existing', 'config.json'), 'utf8')).toBe('existing work');
    expect(readFileSync(publicPath('global.json'), 'utf8')).toBe(original);
  });

  it('preserves metadata and avoids duplicates for matching registrations', () => {
    const global = { configsList: ['existing'], configs: { existing: { path: 'existing/config.json', tab: 'Examples' } } };
    writeFileSync(publicPath('global.json'), JSON.stringify(global));
    expect(run('existing').status).toBe(0);
    expect(run('existing').status).toBe(1);
    expect(run('existing', '--force').status).toBe(0);
    expect(readJson('global.json')).toEqual(global);
  });

  it('rejects an invalid global config before writing scaffold files', () => {
    writeFileSync(publicPath('global.json'), '{');
    expect(run('example').status).toBe(1);
    expect(existsSync(publicPath('example'))).toBe(false);
  });

  it.each(['analysis', 'settings', 'login', 'LoGiN', ' ANALYSIS '])('rejects reserved name %j before writing files', (name) => {
    const original = readFileSync(publicPath('global.json'), 'utf8');
    const result = run(name);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('reserved');
    expect(readFileSync(publicPath('global.json'), 'utf8')).toBe(original);
    expect(existsSync(publicPath(name.trim().toLowerCase()))).toBe(false);
  });

  it.each([
    ['--title'], ['--author'], ['--title', '--no-global'], ['--author', '--force'],
  ])('rejects missing option value %j before writing files', (...args) => {
    const original = readFileSync(publicPath('global.json'), 'utf8');
    const result = run('example', ...args);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('requires a value');
    expect(existsSync(publicPath('example'))).toBe(false);
    expect(readFileSync(publicPath('global.json'), 'utf8')).toBe(original);
  });
});
