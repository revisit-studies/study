// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Load functions without invoking the cleanup entry point. All cloud boundaries
// below are shell functions, so these tests never contact Firebase or gcloud.
const script = readFileSync(new URL('../clear-out-firebase.sh', import.meta.url), 'utf8')
  .replace(/main "\$@"\s*$/, '');
const mocks = `
require_commands() { :; }
load_studies_from_global_config() { printf '%s\\n' demo; }
discover_firestore_collections() {
  printf '%s\\n' prod-demo prod-retired dev-retired prod-demo-snapshot-123 user-management unrelated;
}
firebase() { :; }
gcloud() {
  if [[ "$1 $2" == "storage ls" ]]; then
    printf '%s\\n' gs://revisit-utah.appspot.com/prod-retired/file gs://revisit-utah.appspot.com/dev-retired/file gs://revisit-utah.appspot.com/prod-demo-snapshot-123/file;
  elif [[ "$1 $2" != "storage rm" ]]; then
    return 99;
  fi
}
`;
// One job keeps output lines whole; parallel tasks can interleave mid-line.
const run = (args = '', overrides = '') => spawnSync('bash', [], {
  input: `${script}\n${mocks}\n${overrides}\nmain --include-dev --jobs 1 ${args}\n`,
  encoding: 'utf8',
  env: {
    ...process.env,
    FIREBASE_PROJECT_ID: 'revisit-utah',
    FIREBASE_STORAGE_BUCKET: 'revisit-utah.appspot.com',
    FIRESTORE_DATABASE_ID: '(default)',
    STORAGE_BACKEND: 'gcloud',
  },
});
const targets = (output: string) => output.split('\n')
  .filter((line) => line.startsWith('[start] ')).sort();

describe('Firebase cleanup planning', () => {
  it('discovers the same collections, snapshots and storage prefixes in both modes', () => {
    const dryRun = run('--include-snapshots');
    const execute = run('--include-snapshots --execute', 'confirm_destructive_run() { :; }');
    expect(dryRun.status, dryRun.stderr).toBe(0);
    expect(execute.status, execute.stderr).toBe(0);
    expect(targets(dryRun.stdout)).toEqual(targets(execute.stdout));
    expect(targets(dryRun.stdout)).toEqual([
      '[start] firestore _revisit',
      '[start] firestore dev-demo',
      '[start] firestore dev-retired',
      '[start] firestore prod-demo',
      '[start] firestore prod-demo-snapshot-123',
      '[start] firestore prod-retired',
      '[start] storage dev-demo',
      '[start] storage dev-retired',
      '[start] storage prod-demo',
      '[start] storage prod-demo-snapshot-123',
      '[start] storage prod-retired',
    ]);
    expect(dryRun.stdout).toContain('[dry-run]');
    expect(dryRun.stdout).not.toContain('[run]');
  });

  it('excludes discovered snapshots by default', () => {
    const result = run();
    expect(result.status, result.stderr).toBe(0);
    expect(targets(result.stdout)).toEqual([
      '[start] firestore _revisit',
      '[start] firestore dev-demo',
      '[start] firestore dev-retired',
      '[start] firestore prod-demo',
      '[start] firestore prod-retired',
      '[start] storage dev-demo',
      '[start] storage dev-retired',
      '[start] storage prod-demo',
      '[start] storage prod-retired',
    ]);
  });

  it('accepts an empty storage listing', () => {
    const result = run('', 'gcloud() { :; }');
    expect(result.status, result.stderr).toBe(0);
    expect(targets(result.stdout).filter((target) => target.startsWith('[start] storage'))).toEqual([
      '[start] storage dev-demo',
      '[start] storage prod-demo',
    ]);
  });

  it.each(['', '--execute'])('stops before deletion if Firestore discovery fails (%s)', (args) => {
    const result = run(args, 'discover_firestore_collections() { return 1; }');
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Firestore discovery failed; no data deleted');
    expect(targets(result.stdout)).toEqual([]);
  });

  it.each(['', '--execute'])('stops before deletion if storage discovery fails (%s)', (args) => {
    const result = run(args, 'gcloud() { return 1; }');
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Storage discovery failed; no data deleted');
    expect(targets(result.stdout)).toEqual([]);
  });

  it.each([
    ['--study', '--study requires a value'],
    ['--study --execute', '--study requires a value'],
    ["--study ''", '--study requires a value'],
    ['--study a/b', "--study cannot contain '/'"],
    ["--prefix ''", '--prefix requires a value'],
    ['--prefix prod', '--prefix must be a name ending in "-"'],
    ["--prefix 'p*-'", '--prefix must be a name ending in "-"'],
    ["--collection ''", '--collection requires a value'],
    ['--collection user-management', '--collection cannot be user-management'],
    ["--collection 'x*'", '--collection takes an exact name'],
    ['--bucket gs://revisit-utah.appspot.com', '--bucket takes a bucket name'],
    ['--storage-backend aws', '--storage-backend must be gcloud or none'],
    ['--jobs 0', '--jobs must be a positive integer'],
    ['--global-config missing.json', 'global config not found: missing.json'],
    ["--study 'demo*' --no-discover-firestore", 'needs Firestore discovery'],
  ])('rejects %s before any work', (args, message) => {
    const result = run(`${args} --execute`, 'discover_firestore_collections() { echo discovery-ran >&2; }');
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(message);
    expect(result.stderr).not.toContain('discovery-ran');
    expect(targets(result.stdout)).toEqual([]);
  });

  it('expands wildcard study IDs against discovered names only', () => {
    const result = run("--study 're*' --include-snapshots");
    expect(result.status, result.stderr).toBe(0);
    expect(targets(result.stdout)).toEqual([
      '[start] firestore dev-retired',
      '[start] firestore prod-retired',
      '[start] storage dev-retired',
      '[start] storage prod-retired',
    ]);
  });

  it('lists every target before asking for confirmation and deletes nothing when declined', () => {
    const result = run('--study demo --execute <<< no');
    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain([
      'About to delete Firebase study data from project revisit-utah:',
      '  firestore prod-demo',
      '  firestore dev-demo',
      '  storage gs://revisit-utah.appspot.com/prod-demo/**',
      '  storage gs://revisit-utah.appspot.com/dev-demo/**',
    ].join('\n'));
    expect(result.stderr).toContain('confirmation did not match');
    expect(targets(result.stdout)).toEqual([]);
  });

  it('skips storage prefixes with no objects but fails on other listing errors', () => {
    const listing = (missing: string) => `gcloud() {
      if [[ "$3" == gs://revisit-utah.appspot.com/prod-demo/* ]]; then ${missing}
      elif [[ "$1 $2" != "storage rm" ]]; then :; fi
    }`;
    const execute = (missing: string) => run('--study demo --no-discover-storage --execute', `confirm_destructive_run() { :; }\n${listing(missing)}`);

    const empty = execute('echo "ERROR: One or more URLs matched no objects." >&2; return 1;');
    expect(empty.status, empty.stderr).toBe(0);
    expect(empty.stdout).toContain('[skip] storage prefix prod-demo matched no objects');

    const denied = execute('echo "ERROR: HTTPError 403: access denied" >&2; return 1;');
    expect(denied.status).not.toBe(0);
    expect(denied.stderr).toContain('HTTPError 403: access denied');
    expect(denied.stderr).toContain('1 storage cleanup task(s) failed');
  });
});
