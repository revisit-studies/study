/**
 * Real-network study load test. Run with `yarn test:perf-real`.
 *
 * Builds the app for production and loads the test-load-performance study
 * against the real Firebase project in .env (revisit-utah), as a new
 * participant and then as the same participant returning, and as a new
 * participant who opens it from the landing page, as in a demo. Each load reads the
 * app's `revisit:*` performance marks (the same phases stored in participant
 * metadata) and counts Firebase requests. Results print as a table and are
 * written to test-results/perf-real/.
 *
 * Participants are created for real, under prod-test-load-performance. Those
 * loaded by URL have IDs starting `perf-` so they can be told apart; the
 * landing page's link carries no ID, so those participants get generated ones.
 *
 * Environment:
 * - PERF_RUNS: loads per scenario (default 5).
 * - REVISIT_APPCHECK_DEBUG_TOKEN (required): a debug token registered for the
 *   web app in the Firebase console (App Check > Apps > Manage debug tokens).
 *   The reCAPTCHA key only accepts the deployed domains, so a local build
 *   cannot pass App Check without one.
 * - PERF_HEADED=1: open the browsers visibly.
 * - PERF_BROWSERS=chrome,webkit: also run WebKit, which takes the Safari
 *   long-polling path (default: chrome only; see playwright.perf.config.ts).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  expect, test, type Page, type Request,
} from '@playwright/test';

const STUDY = 'test-load-performance';
const RUNS = Number(process.env.PERF_RUNS) || 5;

// The phases the app marks, in order, as stored in ParticipantLoadTiming. A new participant's
// static preview appears once modes load, before they join; a returning participant's after.
const PHASES = [
  'config-loaded',
  'storage-ready',
  'study-database-ready',
  'config-saved',
  'sequence-array-loaded',
  'static-preview-ready',
  'participant-joined',
  'ready',
] as const;

// About 1.5x the medians measured in Chrome on 2026-11-27 (new participant
// 9.0s and 57 requests; returning 2.4s and 35 requests), so they catch a real
// regression without failing on ordinary network noise. Lower them as the
// load gets faster.
const CEILINGS = {
  'new participant': { readyMs: 13_500, firebaseRequests: 85 },
  'returning participant': { readyMs: 3_600, firebaseRequests: 52 },
  // Not yet measured with this test, so it borrows the new participant's
  // ceilings. The landing page has already signed in by the click, so this
  // should come in well under them; lower them once measured.
  'landing page click': { readyMs: 13_500, firebaseRequests: 85 },
} as const;
type Scenario = keyof typeof CEILINGS;

type LoadResult = {
  scenario: Scenario;
  run: number;
  documentLoadedMs: number;
  /** The app's `revisit:*` marks, when the build has them. */
  phases: Record<string, number>;
  /** When static content was rendered; older builds fall back to the usable time. */
  firstContentMs: number;
  /** When the first trial was on screen and usable, in ms since navigation. */
  readyMs: number;
  /** Requests to Firestore, Cloud Storage, and Firebase sign-in and App Check. */
  firebaseRequests: number;
  firestoreRequests: number;
  storageRequests: number;
  /** Response bytes from Firebase, for requests that finished during the load. */
  firebaseKb: number;
};

const FIREBASE_HOSTS = /(firestore|firebasestorage|identitytoolkit|securetoken|firebaseappcheck|content-firebaseappcheck)\.googleapis\.com/;

async function measureLoad(page: Page, scenario: Scenario, run: number, navigate: () => Promise<unknown>): Promise<LoadResult> {
  let requests: Request[] = [];
  let readyMs = 0;
  const bytes = new Map<Request, Promise<number>>();
  const onRequest = (request: Request) => {
    // Count only the measured page's requests. A link click starts from a page
    // whose own Firebase requests may still be going out, so drop anything
    // seen before the new page's navigation.
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) requests = [];
    else if (FIREBASE_HOSTS.test(request.url())) requests.push(request);
  };
  const onFinished = (request: Request) => {
    if (FIREBASE_HOSTS.test(request.url())) bytes.set(request, request.sizes().then((sizes) => sizes.responseBodySize).catch(() => 0));
  };
  page.on('request', onRequest);
  page.on('requestfinished', onFinished);
  try {
    await navigate();
    // Timed in the page on every frame, so it works for builds without the
    // app's marks (such as older branches) and does not include polling delay.
    const visible = await page.waitForFunction(() => {
      const shown = [...document.querySelectorAll('h1')].some((heading) => heading.textContent?.trim() === 'Load performance test');
      const ready = document.querySelector('[data-testid="study-interface"]')?.getAttribute('aria-busy') === 'false';
      return shown && ready ? Math.round(performance.now()) : false;
    }, undefined, { polling: 'raf', timeout: 120_000 });
    readyMs = await visible.jsonValue() as number;
    await expect(page.getByRole('heading', { name: 'Load performance test' })).toBeVisible();
  } finally {
    page.off('request', onRequest);
    page.off('requestfinished', onFinished);
  }

  const timing = await page.evaluate(() => {
    const marks = Object.fromEntries(performance.getEntriesByType('mark')
      .filter((mark) => mark.name.startsWith('revisit:'))
      .map((mark) => [mark.name.slice('revisit:'.length), Math.round(mark.startTime)]));
    const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    const firstPreview = performance.getEntriesByName('revisit:static-preview-ready', 'mark')[0];
    return {
      marks,
      firstContentMs: firstPreview ? Math.round(firstPreview.startTime) : undefined,
      documentLoadedMs: Math.round(navigation?.domContentLoadedEventEnd ?? 0),
    };
  });
  const urls = requests.map((request) => request.url());
  return {
    scenario,
    run,
    documentLoadedMs: timing.documentLoadedMs,
    phases: timing.marks,
    firstContentMs: timing.firstContentMs ?? readyMs,
    readyMs,
    firebaseRequests: requests.length,
    firestoreRequests: urls.filter((url) => url.includes('firestore.googleapis.com')).length,
    storageRequests: urls.filter((url) => url.includes('firebasestorage.googleapis.com')).length,
    firebaseKb: Math.round((await Promise.all(requests.map((request) => bytes.get(request) ?? 0))).reduce((total, size) => total + size, 0) / 1024),
  };
}

function median(values: number[]) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

function formatTable(results: LoadResult[]) {
  const rows = (Object.keys(CEILINGS) as Scenario[]).map((scenario) => {
    const loads = results.filter((result) => result.scenario === scenario);
    // When each phase finished, since the page began loading. Some phases run
    // at the same time (saving the config and loading the sequence array), so
    // gaps between consecutive marks are not durations and can be negative.
    const phaseMedians = PHASES.map((phase) => {
      if (loads.some((load) => load.phases[phase] === undefined)) return '-';
      return median(loads.map((load) => load.phases[phase]));
    });
    return [
      scenario,
      median(loads.map((load) => load.firstContentMs)),
      median(loads.map((load) => load.readyMs - load.firstContentMs)),
      `${median(loads.map((load) => load.readyMs))} (${Math.min(...loads.map((load) => load.readyMs))}-${Math.max(...loads.map((load) => load.readyMs))})`,
      median(loads.map((load) => load.documentLoadedMs)),
      ...phaseMedians,
      median(loads.map((load) => load.firebaseRequests)),
      median(loads.map((load) => load.firebaseKb)),
    ].join(' | ');
  });
  const header = ['scenario', 'first content rendered ms', 'content-to-usable ms', 'usable ms median (min-max)', 'document', ...PHASES, 'firebase requests', 'firebase KB'].join(' | ');
  return [header, ...rows].join('\n');
}

test('study load times on the real network', async ({ browser, browserName }, testInfo) => {
  const results: LoadResult[] = [];
  const token = process.env.REVISIT_APPCHECK_DEBUG_TOKEN;
  if (!token) {
    throw new Error('Set REVISIT_APPCHECK_DEBUG_TOKEN to an App Check debug token registered for the web app in the Firebase console (App Check > Apps > Manage debug tokens). Without one, a local build cannot pass App Check.');
  }
  // Loads run one after another, so they don't compete for the network.
  /* eslint-disable no-await-in-loop */
  for (let run = 1; run <= RUNS; run += 1) {
    // A fresh context has no local storage, so the first load is a new participant.
    const newContext = async () => {
      const context = await browser.newContext();
      await context.addInitScript((debugToken) => {
        (globalThis as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN: string }).FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken;
        // Show the landing page's Tests section, where this study is listed.
        localStorage.setItem('revisit-landing-show-tests', 'true');
      }, token);
      return context;
    };
    // A study whose storage is disconnected, or a build without a working
    // Firebase config, keeps participants in browser storage, which would
    // measure nothing useful and pass every ceiling.
    const expectFirebase = async (page: Page) => expect(
      await page.evaluate((study) => sessionStorage.getItem(`revisit-storage-${study}`), STUDY),
      'participants were stored in the browser, not Firebase: check the Firebase config in .env and that the study is connected',
    ).toBe('firebase');

    let context = await newContext();
    let page = await context.newPage();
    const participantId = `perf-${testInfo.project.name}-${Date.now()}-${run}`;
    try {
      results.push(await measureLoad(page, 'new participant', run, () => page.goto(`/${STUDY}?PROLIFIC_PID=${participantId}`)));
      results.push(await measureLoad(page, 'returning participant', run, () => page.reload()));
      await expectFirebase(page);
    } finally {
      await context.close();
    }

    // As in a demo: open the landing page, then click the study's link. The
    // link loads the study as a new page, so it is timed like the others,
    // from that page's navigation, with the landing page already signed in.
    context = await newContext();
    page = await context.newPage();
    try {
      await page.goto('/');
      const studyLink = page.locator(`a[href$="/${STUDY}"]`, { hasText: 'Go to Study' });
      await expect(studyLink).toBeVisible({ timeout: 60_000 });
      results.push(await measureLoad(page, 'landing page click', run, () => studyLink.click()));
      await expectFirebase(page);
    } finally {
      await context.close();
    }
  }
  /* eslint-enable no-await-in-loop */

  const table = formatTable(results);
  const outputDirectory = 'test-results/perf-real';
  mkdirSync(outputDirectory, { recursive: true });
  const outputFile = `${outputDirectory}/${testInfo.project.name}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  writeFileSync(outputFile, `${JSON.stringify({
    browser: browserName, project: testInfo.project.name, runs: RUNS, results,
  }, null, 2)}\n`);
  await testInfo.attach('load times', { body: table, contentType: 'text/plain' });
  process.stdout.write(`\n${testInfo.project.name}, ${RUNS} runs (ms since page start when each phase finished, medians):\n${table}\nFull results: ${outputFile}\n\n`);

  (Object.keys(CEILINGS) as Scenario[]).forEach((scenario) => {
    const loads = results.filter((result) => result.scenario === scenario);
    const { readyMs, firebaseRequests } = CEILINGS[scenario];
    expect.soft(median(loads.map((load) => load.readyMs)), `${scenario} median ready time`).toBeLessThanOrEqual(readyMs);
    expect.soft(median(loads.map((load) => load.firebaseRequests)), `${scenario} median Firebase requests`).toBeLessThanOrEqual(firebaseRequests);
  });
});
