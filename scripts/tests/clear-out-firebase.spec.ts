// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Load functions without invoking the cleanup entry point. All cloud boundaries
// below are shell functions, so these tests never contact Firebase or gcloud.
const script = readFileSync(new URL('../clear-out-firebase.sh', import.meta.url), 'utf8')
  .replace(/main "\$@"\s*$/, '');
const snapshotSuffix = '-snapshot-2026-01-01T00:00:00';
const snapshot = `prod-demo${snapshotSuffix}`;
const bucket = 'gs://revisit-utah.appspot.com';
const mocks: Record<string, string> = {
  require_commands: 'require_commands() { :; }',
  load_studies_from_global_config: "load_studies_from_global_config() { printf '%s\\n' demo; }",
  discover_firestore_collections: `discover_firestore_collections() {
    printf '%s\\n' prod-demo prod-retired dev-retired prod-snapshot-comparison ${snapshot} user-management unrelated;
  }`,
  // Plans each collection as a whole; the real planner is covered separately.
  firestore_api: "firestore_api() { shift 2; printf '%s\\n' \"$@\"; }",
  firebase: 'firebase() { :; }',
  gcloud: `gcloud() {
    if [[ "$1 $2" == "auth print-access-token" ]]; then
      echo token;
    elif [[ "$1 $2 $3" == "storage ls ${bucket}/" ]]; then
      printf '%s\\n' ${bucket}/prod-retired/ ${bucket}/dev-retired/ ${bucket}/${snapshot}/ ${bucket}/root-object.json;
    elif [[ "$1 $2" != "storage ls" && "$1 $2" != "storage rm" ]]; then
      return 99;
    fi
  }`,
};

// Older bash (macOS ships 3.2) is rejected by the script itself.
const bashVersion = spawnSync('bash', ['-c', 'echo $BASH_VERSION'], { encoding: 'utf8' })
  .stdout.split('.').slice(0, 2).map(Number);
const bashTooOld = bashVersion[0] < 4 || (bashVersion[0] === 4 && bashVersion[1] < 4);

type RunOptions = { real?: string[]; env?: Record<string, string> };
// One job keeps output lines whole; parallel tasks can interleave mid-line.
const run = (args = '', overrides = '', { real = [], env = {} }: RunOptions = {}) => {
  const mockFunctions = Object.entries(mocks)
    .filter(([name]) => !real.includes(name))
    .map(([, definition]) => definition)
    .join('\n');
  return spawnSync('bash', [], {
    input: `${script}\n${mockFunctions}\n${overrides}\nmain --include-dev --jobs 1 ${args}\n`,
    encoding: 'utf8',
    env: {
      ...process.env,
      FIREBASE_PROJECT_ID: 'revisit-utah',
      FIREBASE_STORAGE_BUCKET: 'revisit-utah.appspot.com',
      FIRESTORE_DATABASE_ID: '(default)',
      STORAGE_BACKEND: 'gcloud',
      ...env,
    },
  });
};
const targets = (output: string) => output.split('\n')
  .filter((line) => line.startsWith('[start] ')).sort();
const tempFile = (name: string, contents: string) => {
  const path = join(mkdtempSync(join(tmpdir(), 'clear-out-firebase-')), name);
  writeFileSync(path, contents);
  return path;
};

describe.skipIf(bashTooOld)('Firebase cleanup planning', () => {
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
      `[start] firestore ${snapshot}`,
      '[start] firestore prod-retired',
      '[start] firestore prod-snapshot-comparison',
      '[start] storage dev-demo',
      '[start] storage dev-retired',
      '[start] storage prod-demo',
      `[start] storage ${snapshot}`,
      '[start] storage prod-retired',
    ]);
    expect(dryRun.stdout).toContain('[dry-run]');
    expect(dryRun.stdout).not.toContain('[run]');
  });

  it('excludes only timestamped snapshot names by default', () => {
    const result = run();
    expect(result.status, result.stderr).toBe(0);
    expect(targets(result.stdout)).toEqual([
      '[start] firestore _revisit',
      '[start] firestore dev-demo',
      '[start] firestore dev-retired',
      '[start] firestore prod-demo',
      '[start] firestore prod-retired',
      '[start] firestore prod-snapshot-comparison',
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
    ["--bucket '*'", '--bucket takes a bucket name'],
    ['--storage-backend aws', '--storage-backend must be gcloud or none'],
    ['--jobs 0', '--jobs must be a positive integer'],
    ['--global-config missing.json', 'global config not found: missing.json'],
    ["--study 'demo*' --no-discover-firestore", 'needs Firestore discovery'],
    ['--include-snapshots --no-discover-firestore', '--include-snapshots needs Firestore discovery'],
    ['--include-snapshots --no-discover-storage', '--include-snapshots needs storage discovery'],
    ['--study demo --include-snapshots --no-discover-storage', '--include-snapshots needs storage discovery'],
  ])('rejects %s before any work', (args, message) => {
    const result = run(`${args} --execute`, 'discover_firestore_collections() { echo discovery-ran >&2; }');
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(message);
    expect(result.stderr).not.toContain('discovery-ran');
    expect(targets(result.stdout)).toEqual([]);
  });

  it.each([
    ['{"configsList":"demo"}', 'configsList must be an array of study IDs'],
    ['{"configsList":["bad/path"]}', 'invalid study ID in configsList: "bad/path"'],
  ])('rejects global config %s before any work', (config, message) => {
    const result = run(
      `--global-config ${tempFile('global.json', config)}`,
      'discover_firestore_collections() { echo discovery-ran >&2; }',
      { real: ['load_studies_from_global_config'] },
    );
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

  describe('snapshot study matching', () => {
    const liveStudy = 'prod-demo-snapshot-comparison';
    const discovered = ['prod-demo', snapshot, liveStudy, `${snapshot}-extra`, `${liveStudy}${snapshotSuffix}`];
    const discovery = `
discover_firestore_collections() { printf '%s\\n' ${discovered.join(' ')}; }
gcloud() {
  [[ "$1 $2 $3" == "storage ls ${bucket}/" ]] || return 99;
  printf '%s\\n' ${discovered.map((name) => `${bucket}/${name}/`).join(' ')};
}`;

    it.each([
      { args: "--study 'dem?' --include-snapshots", expected: ['prod-demo', snapshot] },
      { args: "--study 'dem?'", expected: ['prod-demo'] },
      { args: "--study 'demo-snapshot-compariso?'", expected: [liveStudy] },
    ])('plans the matching Firestore collections and storage prefixes for $args', ({ args, expected }) => {
      const result = run(args, discovery);
      expect(result.status, result.stderr).toBe(0);
      expect(targets(result.stdout)).toEqual([
        ...expected.map((name) => `[start] firestore ${name}`),
        ...expected.map((name) => `[start] storage ${name}`),
      ]);
    });
  });

  it('lists every target before asking for confirmation and deletes nothing when declined', () => {
    const result = run('--study demo --execute <<< no');
    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain([
      'About to delete Firebase study data from project revisit-utah:',
      '  firestore prod-demo',
      '  firestore dev-demo',
      `  storage ${bucket}/prod-demo/**`,
      `  storage ${bucket}/dev-demo/**`,
    ].join('\n'));
    expect(result.stderr).toContain('confirmation did not match');
    expect(targets(result.stdout)).toEqual([]);
  });

  it('deletes nothing when no confirmation is received', () => {
    const result = run('--study demo --execute < /dev/null');
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('no confirmation received; nothing deleted');
    expect(targets(result.stdout)).toEqual([]);
  });

  it('skips storage prefixes with no objects but fails on other listing errors', () => {
    const listing = (missing: string) => `gcloud() {
      if [[ "$3" == ${bucket}/prod-demo/* ]]; then ${missing}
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

  describe('Firestore planning against the REST API', () => {
    // Replaces https.request in the planner's node process with canned
    // responses keyed by "METHOD /collection".
    const fakeHttps = tempFile('fake-https.cjs', `
const https = require('https');
const { EventEmitter } = require('events');
const responses = JSON.parse(process.env.FAKE_FIRESTORE);
https.request = (options, callback) => {
  const request = new EventEmitter();
  request.end = () => {
    const key = options.method + ' ' + decodeURIComponent(options.path.split('?')[0].split('/documents')[1]);
    const response = new EventEmitter();
    response.statusCode = 200;
    response.setEncoding = () => {};
    callback(response);
    response.emit('data', JSON.stringify(responses[key] || {}));
    response.emit('end');
  };
  return request;
};
`);
    const documents = (collection: string, ids: string[]) => ({
      documents: ids.map((id) => ({ name: `projects/revisit-utah/databases/(default)/documents/${collection}/${id}` })),
    });
    const plan = (args: string) => run(`--study demo ${args}`, '', {
      real: ['firestore_api'],
      env: {
        NODE_OPTIONS: `--require ${fakeHttps}`,
        FAKE_FIRESTORE: JSON.stringify({
          // Resource names hold literal IDs, so percent signs must not be decoded.
          'GET /prod-demo': documents('prod-demo', ['allocation', 'sequenceAssignment', 'snapshots', '%2F', '100%complete']),
          [`GET /${snapshot}`]: documents(snapshot, ['configHash']),
        }),
      },
    });

    it('keeps the snapshot index and drops empty collections by default', () => {
      const result = plan('');
      expect(result.status, result.stderr).toBe(0);
      expect(result.stderr).toContain('[keep] firestore prod-demo/snapshots (snapshot index)');
      expect(targets(result.stdout).filter((target) => target.startsWith('[start] firestore'))).toEqual([
        '[start] firestore prod-demo/%2F',
        '[start] firestore prod-demo/100%complete',
        '[start] firestore prod-demo/allocation',
        '[start] firestore prod-demo/sequenceAssignment',
      ]);
    });

    it('deletes the whole study collection with --include-snapshots', () => {
      const result = plan('--include-snapshots');
      expect(result.status, result.stderr).toBe(0);
      expect(result.stderr).not.toContain('[keep]');
      expect(targets(result.stdout).filter((target) => target.startsWith('[start] firestore'))).toEqual([
        '[start] firestore prod-demo',
        `[start] firestore ${snapshot}`,
      ]);
    });
  });
});
