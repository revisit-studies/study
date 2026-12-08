#!/usr/bin/env node
/**
 * Generates a study's participant sequences ahead of time, the same way the first visitor's browser would.
 *
 * Usage:
 *   yarn generate-sequences <studyId> [--out <file>] [--check] [--upload <prod|dev> [--engine <firebase|supabase>] [--dry-run]]
 *
 * <studyId> is a key from public/global.json, such as `demo-constraints-magnitude`.
 *
 * The study config is parsed with the app's own parser and the sequences come from the app's own
 * `generateSequenceArray`, run inside Vitest (see generateSequences.runner.ts) so that study modules load the same
 * way they do in the unit tests. The script reports parser errors and warnings, how long generation took, and how
 * each constrained factor block's orders were sampled, then writes:
 *
 *   { studyId, configHash, numSequences, generatedAt, sequenceArray }
 *
 * `sequenceArray` is exactly what the app stores: one sequence per participant. It is not a study config.
 * `configHash` is the SHA-256 of the parsed config: the key the storage engines file the sequence array under
 * (`configs/<configHash>/sequenceArray`), so the output can be matched to, or loaded into, a deployment.
 * With `--check`, no file is written: the script only verifies that generation succeeds and reports its cost.
 *
 * With `--upload prod` (the deployed site) or `--upload dev` (a local `yarn serve`), the array is also stored in the
 * study's storage under that hash, but only if none is stored yet: an existing array is never replaced, because
 * participants may already be assigned rows from it. The upload goes through the app's own storage engine and lock,
 * signing in anonymously like a participant, so it needs only the `VITE_` settings in .env for the engine. The engine
 * defaults to VITE_STORAGE_ENGINE; `--engine` overrides it. `--dry-run` connects and reports whether an array exists
 * without writing. If the Firebase project enforces App Check, set FIREBASE_APPCHECK_DEBUG_TOKEN to a debug token
 * registered in the Firebase console.
 */
/* eslint-disable no-console -- a command-line script reports through the console. */
import {
  mkdtemp, mkdir, readFile, rm,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startVitest } from 'vitest/node';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runner = 'scripts/generateSequences.runner.ts';
const usage = 'Usage: yarn generate-sequences <studyId> [--out <file>] [--check] [--upload <prod|dev> [--engine <firebase|supabase>] [--dry-run]]';

function parseArgs(argv) {
  const args = {
    studyId: undefined, out: undefined, check: false, upload: undefined, engine: undefined, dryRun: false,
  };
  const valueOf = (flag, index) => {
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value. ${usage}`);
    return value;
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--check') {
      args.check = true;
    } else if (arg === '--dry-run') {
      args.dryRun = true;
    } else if (arg === '--out' || arg === '--upload' || arg === '--engine') {
      args[arg.slice(2)] = valueOf(arg, index);
      index += 1;
    } else if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else if (!args.studyId) {
      args.studyId = arg;
    } else {
      throw new Error(`Unexpected argument \`${arg}\`. ${usage}`);
    }
  }
  if (args.upload !== undefined && !['prod', 'dev'].includes(args.upload)) {
    throw new Error(`--upload must be \`prod\` (the deployed site) or \`dev\` (a local \`yarn serve\`). ${usage}`);
  }
  if ((args.engine || args.dryRun) && !args.upload) {
    throw new Error(`--engine and --dry-run only apply with --upload. ${usage}`);
  }
  return args;
}

function printIssues(label, issues = []) {
  issues.forEach((issue) => console.log(`  ${label}: ${issue.message}${issue.params?.action ? ` (${issue.params.action})` : ''}`));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.studyId) {
    console.log(usage);
    process.exitCode = args.help ? 0 : 1;
    return;
  }

  const workDir = await mkdtemp(path.join(tmpdir(), 'revisit-sequences-'));
  const reportPath = path.join(workDir, 'report.json');
  const outPath = args.check
    ? undefined
    : path.resolve(args.out ?? path.join(root, 'generated-sequences', `${args.studyId}.json`));
  if (outPath) await mkdir(path.dirname(outPath), { recursive: true });

  process.env.GENERATE_SEQUENCES_INPUT = JSON.stringify({
    studyId: args.studyId, reportPath, outPath, upload: args.upload, engine: args.engine, dryRun: args.dryRun,
  });
  try {
    const vitest = await startVitest('test', [runner], {
      root,
      run: true,
      watch: false,
      include: [runner],
      reporters: [{}],
      fileParallelism: false,
      coverage: { enabled: false },
    });
    await vitest?.close();

    const report = JSON.parse(await readFile(reportPath, 'utf8').catch(() => '{}'));
    if (report.configHash) {
      console.log(`Study:       ${report.studyId}`);
      console.log(`Config hash: ${report.configHash}`);
    }
    printIssues('warning', report.warnings);
    printIssues('error', report.errors);
    if (report.failure || !report.configHash) {
      throw new Error(report.failure ?? 'The generator did not run; see the Vitest output above');
    }
    console.log(`Generated:   ${report.count} sequences in ${report.seconds.toFixed(2)} s`);
    Object.entries(report.sampling).forEach(([block, { uniform, backtracking }]) => {
      console.log(`  constrained block \`${block}\`: ${uniform} uniform, ${backtracking} backtracking`);
    });
    if (report.outPath) console.log(`Wrote:       ${path.relative(process.cwd(), report.outPath)}`);
    if (report.upload) {
      const {
        engine, location, outcome, storedCount, storedMatchesGenerated,
      } = report.upload;
      if (outcome === 'uploaded') {
        console.log(`Uploaded:    ${storedCount} sequences to ${engine} at ${location}`);
      } else if (outcome === 'wouldUpload') {
        console.log(`Dry run:     no sequence array at ${engine} ${location}; --upload without --dry-run would store this one`);
      } else {
        console.log(`Skipped:     ${engine} already has ${storedCount} sequences at ${location}; left unchanged`);
        console.log(`             ${storedMatchesGenerated ? 'It matches the generated array.' : 'It differs from the generated array (orders are random), and participants may already be assigned rows from it.'}`);
      }
    }
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`generate-sequences failed: ${error.message}`);
  process.exitCode = 1;
});
