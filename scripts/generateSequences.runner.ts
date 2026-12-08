/**
 * Runs inside Vitest for scripts/generate-sequences.mjs; it is not a unit test and is not matched by `yarn unittest`.
 *
 * The app's parser loads every study's custom response modules, which include CommonJS packages and browser code.
 * Vitest's jsdom environment, configured in vite.config.ts, loads them the same way the unit tests do, so the parsed
 * config, its hash, and the generated sequences match what the participant's browser would produce.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { test } from 'vitest';
import { parseStudyConfig } from '../src/parser/parser';
import { GlobalConfig } from '../src/parser/types';
import { FirebaseStorageEngine } from '../src/storage/engines/FirebaseStorageEngine';
import { SupabaseStorageEngine } from '../src/storage/engines/SupabaseStorageEngine';
import { Sequence } from '../src/store/types';
import { resolveConfigKey } from '../src/utils/fetchConfig';
import { generateSequenceArray } from '../src/utils/handleRandomSequences';

type RunnerInput = {
  studyId: string;
  reportPath: string;
  outPath?: string;
  /** Upload to the deployed (`prod`) or local development (`dev`) copy of the study's storage. */
  upload?: 'prod' | 'dev';
  /** Storage engine to upload to; defaults to VITE_STORAGE_ENGINE. */
  engine?: string;
  /** Connect and report whether a sequence array exists, without writing one. */
  dryRun?: boolean;
};

type UploadReport = {
  engine: string;
  location: string;
  /** `exists`: a sequence array was already stored; `uploaded`: ours was stored; `wouldUpload`: dry run. */
  outcome: 'exists' | 'uploaded' | 'wouldUpload';
  storedCount?: number;
  storedMatchesGenerated?: boolean;
};

/** Serves root-relative fetches, which the parser uses for imported libraries, from the public folder. */
function servePublicFetches(publicDir: string) {
  const networkFetch = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith('/')) return networkFetch(input, init);
    const file = path.join(publicDir, decodeURIComponent(url.split('?')[0]));
    try {
      return new Response(readFileSync(file));
    } catch {
      return new Response('Not found', { status: 404, statusText: 'Not Found' });
    }
  };
}

/**
 * Uploads the sequence array the way the app's first visitor would, through `getOrCreateSequenceArray`: an existing
 * array for this config hash is never replaced, and the write happens under the same lock the app uses.
 */
async function uploadSequences(
  input: RunnerInput,
  studyId: string,
  configHash: string,
  sequenceArray: Sequence[],
): Promise<UploadReport> {
  const engineName = input.engine ?? import.meta.env.VITE_STORAGE_ENGINE;
  // reCAPTCHA cannot run outside a browser, so App Check, when enforced, needs a debug token registered in the
  // Firebase console. Without one, Firebase generates an unregistered token that enforcing projects reject.
  const debugToken = process.env.FIREBASE_APPCHECK_DEBUG_TOKEN;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (engineName === 'firebase' && debugToken) (window as any).FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken;
  let engine: FirebaseStorageEngine | SupabaseStorageEngine;
  if (engineName === 'firebase') engine = new FirebaseStorageEngine();
  else if (engineName === 'supabase') engine = new SupabaseStorageEngine();
  else throw new Error(`Cannot upload to the \`${engineName}\` storage engine; use --engine firebase or --engine supabase`);

  // The app names collections `dev-<study>` in development builds and `prod-<study>` in deployed builds. This
  // runner is a development build, so the prefix is set explicitly to the copy the caller asked for.
  const prefix = `${input.upload}-`;
  (engine as unknown as { collectionPrefix: string }).collectionPrefix = prefix;
  const location = `${prefix}${studyId}/configs/${configHash}/sequenceArray`;

  await engine.connect();
  if (!engine.isConnected()) throw new Error(`Could not connect to ${engineName}; check the VITE_ settings in .env`);
  await engine.initializeStudyDb(studyId);

  const existing = await engine.getSequenceArray(configHash);
  if (existing) {
    return {
      engine: engineName, location, outcome: 'exists', storedCount: existing.length, storedMatchesGenerated: JSON.stringify(existing) === JSON.stringify(sequenceArray),
    };
  }
  if (input.dryRun) {
    return { engine: engineName, location, outcome: 'wouldUpload' };
  }
  // Rechecks under the lock, so a participant's browser that got there first keeps its array.
  const stored = await engine.getOrCreateSequenceArray(configHash, () => sequenceArray);
  const ours = stored === sequenceArray || JSON.stringify(stored) === JSON.stringify(sequenceArray);
  return {
    engine: engineName, location, outcome: ours ? 'uploaded' : 'exists', storedCount: stored.length, storedMatchesGenerated: ours,
  };
}

type SamplingCounts = Record<string, { uniform: number; backtracking: number }>;

/** Collects each constrained block's sampling method from a generated sequence tree. */
function collectSampling(sequence: Sequence | string, counts: SamplingCounts) {
  if (typeof sequence === 'string') return;
  if (sequence.constraintSampling) {
    const key = sequence.id ?? sequence.orderPath;
    counts[key] ??= { uniform: 0, backtracking: 0 };
    counts[key][sequence.constraintSampling] += 1;
  }
  sequence.components.forEach((child) => collectSampling(child, counts));
}

test('generate sequences', { timeout: 0 }, async () => {
  const input = JSON.parse(process.env.GENERATE_SEQUENCES_INPUT ?? '{}') as RunnerInput;
  const publicDir = path.resolve('public');
  servePublicFetches(publicDir);
  const report: Record<string, unknown> = { studyId: input.studyId };

  try {
    const globalConfig = JSON.parse(readFileSync(path.join(publicDir, 'global.json'), 'utf8')) as GlobalConfig;
    const configKey = resolveConfigKey(input.studyId, globalConfig);
    if (!configKey) throw new Error(`No study \`${input.studyId}\` in public/global.json`);
    report.studyId = configKey;

    const configText = readFileSync(path.join(publicDir, globalConfig.configs[configKey].path), 'utf8');
    const config = await parseStudyConfig(configText);
    // The app files a study's sequences under sha256(JSON.stringify(parsed config)); see Shell.tsx.
    const configHash = createHash('sha256').update(JSON.stringify(config)).digest('hex');
    Object.assign(report, { configHash, errors: config.errors, warnings: config.warnings });
    if (config.errors.length > 0) {
      throw new Error(`The config has ${config.errors.length} error(s); the app would not start this study`);
    }

    const numSequences = config.uiConfig.numSequences || 1000;
    const start = performance.now();
    const sequenceArray = generateSequenceArray(config);
    report.seconds = (performance.now() - start) / 1000;
    report.count = sequenceArray.length;

    const sampling: SamplingCounts = {};
    sequenceArray.forEach((sequence) => collectSampling(sequence, sampling));
    report.sampling = sampling;

    if (input.outPath) {
      writeFileSync(input.outPath, `${JSON.stringify({
        studyId: configKey, configHash, numSequences, generatedAt: new Date().toISOString(), sequenceArray,
      }, null, 2)}\n`);
      report.outPath = input.outPath;
    }

    if (input.upload) {
      report.upload = await uploadSequences(input, configKey, configHash, sequenceArray);
    }
  } catch (error) {
    report.failure = error instanceof Error ? error.message : String(error);
  }

  writeFileSync(input.reportPath, JSON.stringify(report));
});
