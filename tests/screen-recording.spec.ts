import { expect, test, type Page } from '@playwright/test';
import type { StudyConfig } from '../src/parser/types';
import type { StoredAnswer } from '../src/store/types';
import {
  advanceStudyStep, disableDevelopmentMode, readParticipantRecording, readStoredValue, waitForStudyEndMessage,
} from './utils';

const studyId = 'demo-entire-screen-recording';
const taskId = 'recorded_task_2';
type CaptureWindow = Window & {
  stopTestShare?: () => void;
  testShareTrack?: MediaStreamTrack;
  testMicTrack?: MediaStreamTrack;
};
type FocusFixtureWindow = Window & { focusFixture: { focused: boolean; readFocus: boolean; relayed: boolean[] } };

// The recorded task shows demo-html's bar chart, and the clicked bar is the answer.
const LARGEST_BAR = { index: 4, value: 1.3 };
const OTHER_BAR = { index: 3, value: 1.2 };

function chartBars(page: Page) {
  return page.locator('main iframe').contentFrame().locator('rect.bar');
}

// Clicks a bar in the chart and waits until reVISit shows the value the chart posted back.
async function selectBar(page: Page, bar: { index: number; value: number }) {
  const target = chartBars(page).nth(bar.index - 1);
  await expect(target).toBeVisible();
  await target.click();
  await expect(page.getByText(String(bar.value), { exact: true })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d')!;
      const paint = () => {
        context.fillStyle = `hsl(${Date.now() % 360}, 60%, 70%)`;
        context.fillRect(0, 0, canvas.width, canvas.height);
      };
      paint();
      const stream = canvas.captureStream(10);
      const [track] = stream.getVideoTracks();
      const painting = window.setInterval(paint, 100);
      const stop = track.stop.bind(track);
      track.stop = () => {
        window.clearInterval(painting);
        stop();
      };
      const surface = sessionStorage.getItem('test-display-surface');
      track.getSettings = () => ({ displaySurface: surface === 'unknown' ? undefined : surface ?? 'monitor' });
      (window as CaptureWindow).testShareTrack = track;
      (window as CaptureWindow).stopTestShare = () => {
        track.stop();
        track.dispatchEvent(new Event('ended'));
      };
      return stream;
    };
  });
});

async function openRecordingTrial(page: Page, configure: (config: StudyConfig) => void) {
  await page.route(`**/${studyId}/config.json`, async (route) => {
    const config: StudyConfig = await (await route.fetch()).json();
    config.uiConfig.allowPauseRecording = true;
    config.sequence = { order: 'fixed', components: ['introduction', 'recorded_task'] };
    config.components.introduction = { ...config.components.introduction, recordWebcam: false, recordAudio: false };
    configure(config);
    await route.fulfill({ json: config });
  });
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      if (constraints?.video) {
        const canvas = document.createElement('canvas');
        canvas.getContext('2d')?.fillRect(0, 0, canvas.width, canvas.height);
        return canvas.captureStream();
      }
      const audioContext = new AudioContext();
      const { stream } = audioContext.createMediaStreamDestination();
      const [track] = stream.getAudioTracks();
      (window as CaptureWindow).testMicTrack ??= track;
      return stream;
    };
  });

  await disableDevelopmentMode(page, studyId);
  await page.goto(`/${studyId}`);
  await expect(page.getByRole('main').getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
  const share = page.getByRole('button', { name: 'Share entire monitor' });
  await advanceStudyStep(page, undefined, share);
  await share.click();
  await expect(chartBars(page).first()).toBeVisible();
}

for (const surface of ['monitor', 'browser'] as const) {
  test(`saves attention events when submitting immediately after returning during ${surface} capture`, async ({ page }) => {
    if (surface === 'browser') {
      await page.route(`**/${studyId}/config.json`, async (route) => {
        const config: StudyConfig = await (await route.fetch()).json();
        config.uiConfig.requireEntireScreen = false;
        await route.fulfill({ json: config });
      });
    }
    await disableDevelopmentMode(page, studyId);
    await page.goto(`/${studyId}`);
    const share = page.getByRole('button', { name: surface === 'monitor' ? 'Share entire monitor' : 'Start Recording', exact: true });
    await advanceStudyStep(page, undefined, share);
    await page.evaluate((displaySurface) => sessionStorage.setItem('test-display-surface', displaySurface), surface);
    await share.click();
    const continueButton = page.getByRole('button', { name: 'Continue', exact: true });
    await advanceStudyStep(page, () => continueButton.click(), chartBars(page).first());
    await selectBar(page, LARGEST_BAR);
    const next = page.getByRole('button', { name: 'Next', exact: true });
    await expect(next).toBeEnabled();

    await advanceStudyStep(page, () => next.evaluate((button, displaySurface) => {
      if (displaySurface === 'monitor') {
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
        document.dispatchEvent(new Event('visibilitychange'));
        Reflect.deleteProperty(document, 'visibilityState');
      } else {
        Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false });
        window.dispatchEvent(new FocusEvent('blur'));
        Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => true });
        window.dispatchEvent(new FocusEvent('focus'));
        Reflect.deleteProperty(document, 'hasFocus');
      }
      button.click();
    }, surface));
    await waitForStudyEndMessage(page);

    await expect.poll(async () => {
      const participant = await readParticipantRecording(page, studyId, taskId);
      if (!participant) return undefined;
      const saved = await readStoredValue<{ answers: Record<string, StoredAnswer> }>(
        page,
        `dev-${studyId}/participants/${participant.participantId}_participantData`,
      );
      const events = saved?.answers[taskId].windowEvents ?? [];
      if (surface === 'monitor') {
        return events.filter((event) => event[1] === 'visibility').map((event) => event[2]).slice(-2);
      }
      return {
        focus: events.filter((event) => event[1] === 'windowfocus').map((event) => event[2]).slice(-3),
        captured: events.some((event) => event[1] === 'tabcapture'),
      };
    }).toEqual(surface === 'monitor'
      ? ['hidden', 'visible']
      : { focus: ['blurred', 'focused', 'visit-end'], captured: true });
  });
}

async function openRecordingControls(page: Page) {
  await page.getByRole('button', { name: /Show recording controls$/ }).click({ timeout: 5000 });
  const panel = page.getByRole('dialog', { name: 'Recording controls' });
  await expect(panel).toBeVisible();
  return panel;
}

for (const mode of ['same-origin', 'bridged', 'sampled'] as const) {
  test(`tracks focused iframe departures during tab capture (${mode})`, async ({ page }) => {
    const path = mode === 'same-origin'
      ? 'demo-entire-screen-recording/focus-fixture.html'
      : 'https://focus-fixture.example/focus-fixture.html';
    await page.route('**/focus-fixture.html*', (route) => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><input aria-label="Embedded answer">${mode === 'bridged' ? '<script src="/revisit-communicate.js"></script>' : ''}`,
    }));
    if (mode === 'bridged') {
      await page.route('https://focus-fixture.example/revisit-communicate.js', (route) => route.fulfill({
        path: 'public/revisitUtilities/revisit-communicate.js',
        contentType: 'text/javascript',
      }));
    }
    await page.route(`**/${studyId}/config.json`, async (route) => {
      const config: StudyConfig = await (await route.fetch()).json();
      config.uiConfig.requireEntireScreen = false;
      // The fixture page replaces the chart, so the task takes a typed answer instead of a clicked bar.
      config.components.recorded_task = {
        ...config.components.recorded_task,
        type: 'website',
        path,
        response: [{
          id: 'answer', prompt: 'Answer:', location: 'sidebar', type: 'numerical',
        }],
        correctAnswer: undefined,
      };
      await route.fulfill({ json: config });
    });
    await disableDevelopmentMode(page, studyId);
    await page.goto(`/${studyId}`);
    const share = page.getByRole('button', { name: 'Start Recording', exact: true });
    await advanceStudyStep(page, undefined, share);
    await page.evaluate(() => sessionStorage.setItem('test-display-surface', 'browser'));
    await share.click();
    const answer = page.getByRole('textbox', { name: 'Answer:' });
    await advanceStudyStep(page, () => page.getByRole('button', { name: 'Continue', exact: true }).click(), answer);
    await answer.fill('4');

    const frame = page.frameLocator('main iframe');
    const input = frame.getByRole('textbox', { name: 'Embedded answer' });
    await page.evaluate(() => {
      const trace: { focused: boolean; readFocus: boolean; relayed: boolean[] } = { focused: true, readFocus: false, relayed: [] };
      Object.assign(window, { focusFixture: trace });
      Object.defineProperty(document, 'hasFocus', {
        configurable: true,
        value: () => {
          trace.readFocus = true;
          return trace.focused;
        },
      });
      window.addEventListener('message', (event) => {
        if (event.data?.type === '@REVISIT_COMMS/FOCUS_STATE') trace.relayed.push(event.data.message.focused);
      });
    });
    await input.click();
    await expect(input).toBeFocused();
    const readTrace = () => page.evaluate(() => (window as FocusFixtureWindow).focusFixture);
    if (mode === 'bridged') await expect.poll(async () => (await readTrace()).relayed).toContain(true);

    const observeFocus = async (focused: boolean) => {
      await page.evaluate((state) => {
        const trace = (window as FocusFixtureWindow).focusFixture;
        trace.focused = state;
        trace.readFocus = false;
        trace.relayed = [];
      }, focused);
      if (mode !== 'sampled') {
        await input.evaluate((element, state) => {
          const doc = element.ownerDocument;
          Object.defineProperty(doc, 'hasFocus', { configurable: true, value: () => state });
          doc.defaultView?.dispatchEvent(new FocusEvent(state ? 'focus' : 'blur'));
        }, focused);
      }
      if (mode === 'bridged') await expect.poll(async () => (await readTrace()).relayed).toContain(focused);
      else await expect.poll(async () => (await readTrace()).readFocus).toBe(true);
    };
    await observeFocus(false);
    await observeFocus(true);

    await advanceStudyStep(page);
    await waitForStudyEndMessage(page);
    await expect.poll(async () => {
      const participant = await readParticipantRecording(page, studyId, taskId);
      if (!participant) return undefined;
      const saved = await readStoredValue<{ answers: Record<string, StoredAnswer> }>(page, `dev-${studyId}/participants/${participant.participantId}_participantData`);
      return saved?.answers[taskId].windowEvents.filter((event) => event[1] === 'windowfocus' && event[2] === 'blurred')
        .map((event) => event[3] ?? 'event');
    }).toEqual([mode === 'sampled' ? 'estimated' : 'event']);
  });
}

test('keeps Pause and Resume visible in a short viewport with both previews', async ({ page }) => {
  await openRecordingTrial(page, (config) => { config.uiConfig.recordWebcam = true; });
  await page.setViewportSize({ width: 1000, height: 440 });
  const panel = await openRecordingControls(page);
  await expect(panel.getByLabel('Screen preview')).toBeVisible();
  await expect(panel.getByLabel('Webcam preview')).toBeVisible();

  const pause = panel.getByRole('button', { name: 'Pause all recordings' });
  await expect(pause).toBeInViewport({ ratio: 1 });
  await pause.click();
  const resume = panel.getByRole('button', { name: 'Resume all recordings' });
  await expect(resume).toBeInViewport({ ratio: 1 });
  await resume.click();
  await expect.poll(() => page.evaluate(() => (window as CaptureWindow).testShareTrack?.enabled)).toBe(true);
});

test('keeps Resume available when the next recorded trial hides the title bar', async ({ page }) => {
  await openRecordingTrial(page, (config) => {
    config.components.second_task = { ...config.components.recorded_task, showTitleBar: false };
    config.sequence = { order: 'fixed', components: ['introduction', 'recorded_task', 'second_task'] };
  });
  const trackEnabled = () => page.evaluate(() => (window as CaptureWindow).testShareTrack?.enabled);
  const panel = await openRecordingControls(page);
  await panel.getByRole('button', { name: 'Pause all recordings' }).click();
  await expect.poll(trackEnabled).toBe(false);
  await panel.getByRole('button', { name: 'Hide recording controls' }).click();
  await selectBar(page, LARGEST_BAR);
  await advanceStudyStep(page);
  await expect(page.getByRole('banner')).toHaveCount(0);
  await expect.poll(trackEnabled).toBe(false);

  const headerlessPanel = await openRecordingControls(page);
  await headerlessPanel.getByRole('button', { name: 'Resume all recordings' }).click();
  await expect.poll(trackEnabled).toBe(true);
});

test('requires a fresh push-to-talk hold after pausing during a hold', async ({ page }) => {
  await openRecordingTrial(page, (config) => {
    config.uiConfig.recordAudio = true;
    config.uiConfig.clickToRecord = true;
  });
  const microphoneEnabled = () => page.evaluate(() => (window as CaptureWindow).testMicTrack?.enabled);
  const panel = await openRecordingControls(page);
  const holdMic = page.getByRole('button', { name: 'Hold to talk' });
  await expect.poll(microphoneEnabled).toBe(false);
  await holdMic.hover();
  await page.mouse.down();
  await expect.poll(microphoneEnabled).toBe(true);
  await panel.getByRole('button', { name: 'Pause all recordings' }).press('Space');
  await expect.poll(microphoneEnabled).toBe(false);
  await page.mouse.up();

  await panel.getByRole('button', { name: 'Resume all recordings' }).click();
  await expect(holdMic).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as CaptureWindow).testShareTrack?.enabled)).toBe(true);
  await expect.poll(microphoneEnabled).toBe(false);
  await holdMic.hover();
  await page.mouse.down();
  await expect.poll(microphoneEnabled).toBe(true);
  await page.mouse.up();
  await expect.poll(microphoneEnabled).toBe(false);
});

test('keeps recording events from an abandoned trial out of the previous trial', async ({ page }) => {
  await openRecordingTrial(page, (config) => {
    config.components.second_task = { ...config.components.recorded_task, previousButton: true };
    config.sequence = { order: 'fixed', components: ['introduction', 'recorded_task', 'second_task'] };
  });
  const previous = page.getByRole('button', { name: 'Previous', exact: true });
  await selectBar(page, LARGEST_BAR);
  await advanceStudyStep(page, undefined, previous);

  const panel = await openRecordingControls(page);
  await panel.getByRole('button', { name: 'Pause all recordings' }).click();
  await panel.getByRole('button', { name: 'Resume all recordings' }).click();
  await panel.getByRole('button', { name: 'Hide recording controls' }).click();
  await advanceStudyStep(page, () => previous.click());
  await selectBar(page, OTHER_BAR);
  await advanceStudyStep(page, undefined, previous);

  const firstTrialId = 'recorded_task_1';
  const readFirstTrial = () => readParticipantRecording(page, studyId, firstTrialId);
  await expect.poll(async () => (await readFirstTrial())?.answer).toEqual({ 'selected-bar': OTHER_BAR.value });
  const participantId = (await readFirstTrial())?.participantId;
  const saved = await readStoredValue<{ answers: Record<string, { windowEvents: [number, string, unknown][] }> }>(
    page,
    `dev-${studyId}/participants/${participantId}_participantData`,
  );
  expect(saved?.answers[firstTrialId].windowEvents.filter(([, type]) => type === 'recording')).toEqual([]);
});

test('rejects a window share, blocks on reload, and preserves an interrupted recording', async ({ page }) => {
  await disableDevelopmentMode(page, studyId);
  await page.goto(`/${studyId}`);
  await expect(page.getByRole('main').getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
  await advanceStudyStep(page);
  const share = page.getByRole('button', { name: 'Share entire monitor' });
  const continueButton = page.getByRole('button', { name: 'Continue', exact: true });
  await page.evaluate(() => sessionStorage.setItem('test-display-surface', 'window'));
  await share.click();
  await expect(page.getByRole('main').getByText(/a tab or window cannot be used/i)).toBeVisible();
  await expect(continueButton).toBeDisabled();

  await page.evaluate(() => sessionStorage.removeItem('test-display-surface'));
  await share.click();
  await expect(continueButton).toBeEnabled();
  await advanceStudyStep(page, () => continueButton.click());
  const chart = chartBars(page).first();
  await selectBar(page, LARGEST_BAR);
  await page.evaluate(() => (window as CaptureWindow).stopTestShare?.());
  await expect(page.getByRole('main').getByRole('heading', { name: 'Recording Stopped' })).toBeVisible();
  // The header stays visible beside the stopped task and explains what happened.
  await page.getByRole('button', { name: 'Recording error. Show recording controls' }).click();
  const stoppedPanel = page.getByRole('dialog', { name: 'Recording controls' });
  await expect(stoppedPanel.getByText('Screen sharing stopped.')).toBeVisible();
  await stoppedPanel.getByRole('button', { name: 'Hide recording controls' }).click();
  expect(await readParticipantRecording(page, studyId, taskId)).toBeNull();

  const readRecordings = () => page.evaluate((task) => new Promise<{ key: string; size: number }[]>((resolve, reject) => {
    const open = indexedDB.open('revisit');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('keyvaluepairs');
      const store = tx.objectStore('keyvaluepairs');
      const keys = store.getAllKeys();
      const recordings = store.getAll();
      tx.onerror = () => reject(tx.error);
      tx.oncomplete = () => {
        db.close();
        resolve(keys.result
          .map((key, index) => ({ key: String(key), size: (recordings.result[index] as Blob).size }))
          .filter(({ key }) => key.includes('/screenRecording/') && key.includes(`${task}__screen_`)));
      };
    };
  }), taskId);
  await expect.poll(async () => (await readRecordings()).map(({ size }) => size)).toEqual([expect.any(Number)]);
  const [interruptedRecording] = await readRecordings();
  expect(interruptedRecording.size).toBeGreaterThan(0);

  await page.reload();
  await expect(share).toBeVisible();
  await expect(chart).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);
  await share.click();
  await selectBar(page, OTHER_BAR);
  await advanceStudyStep(page);
  await waitForStudyEndMessage(page);
  await expect.poll(async () => (await readParticipantRecording(page, studyId, taskId))?.answer).toEqual({ 'selected-bar': OTHER_BAR.value });
  await expect.poll(readRecordings).toHaveLength(2);
  expect(await readRecordings()).toContainEqual(interruptedRecording);
  const participantId = (await readParticipantRecording(page, studyId, taskId))?.participantId;
  const saved = await readStoredValue<{ answers: Record<string, { assetIdentifier?: string }> }>(page, `dev-${studyId}/participants/${participantId}_participantData`);
  const acceptedAsset = saved?.answers[taskId].assetIdentifier;
  const acceptedRecording = (await readRecordings()).find(({ key }) => key.endsWith(`_${acceptedAsset}`));
  expect(acceptedRecording?.key).not.toBe(interruptedRecording.key);
  expect(acceptedRecording?.size).toBeGreaterThan(0);
});

test('pauses and resumes the screen recording from the header without ending capture', async ({ page }) => {
  await page.route(`**/${studyId}/config.json`, async (route) => {
    const config = await (await route.fetch()).json();
    config.uiConfig.allowPauseRecording = true;
    await route.fulfill({ json: config });
  });
  await disableDevelopmentMode(page, studyId);
  await page.goto(`/${studyId}`);
  await expect(page.getByRole('main').getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
  await advanceStudyStep(page);
  await page.getByRole('button', { name: 'Share entire monitor' }).click();
  const continueButton = page.getByRole('button', { name: 'Continue', exact: true });
  await expect(continueButton).toBeEnabled();
  await advanceStudyStep(page, () => continueButton.click());

  await expect(chartBars(page).first()).toBeVisible();
  const header = page.getByRole('banner');
  const trackEnabled = () => page.evaluate(() => (window as CaptureWindow).testShareTrack?.enabled);
  // The indicator's name changes with the recording state and whether the panel is open.
  const indicator = header.getByRole('button', { name: /\. (Show|Hide) recording controls$/ });
  await expect(indicator).toHaveAccessibleName('Recording screen. Show recording controls');
  await expect.poll(trackEnabled).toBe(true);

  // The panel opens right under the header indicator.
  await indicator.click();
  const panel = page.getByRole('dialog', { name: 'Recording controls' });
  await expect(panel).toBeVisible();
  const screenPreview = panel.getByLabel('Screen preview');
  await expect(screenPreview).toBeVisible();
  await expect.poll(() => screenPreview.evaluate((video: HTMLVideoElement) => video.srcObject !== null && video.videoWidth > 0)).toBe(true);
  const indicatorBox = (await indicator.boundingBox())!;
  await expect.poll(async () => {
    const box = (await panel.boundingBox())!;
    return [Math.round(box.x + box.width), Math.round(box.y)];
  }).toEqual([Math.round(indicatorBox.x + indicatorBox.width), Math.round(indicatorBox.y + indicatorBox.height + 8)]);

  // Drag the panel by its title bar.
  const handle = panel.getByLabel('Move recording controls with the arrow keys');
  const before = (await panel.boundingBox())!;
  const grip = (await handle.boundingBox())!;
  const grabX = grip.x + 20;
  const grabY = grip.y + grip.height / 2;
  await page.mouse.move(grabX, grabY);
  await page.mouse.down();
  await page.mouse.move(grabX - 200, grabY + 150, { steps: 5 });
  await page.mouse.up();
  // Browsers may round fractional pointer coordinates, so allow a pixel of difference.
  await expect.poll(async () => {
    const box = (await panel.boundingBox())!;
    return Math.abs(box.x - before.x + 200) <= 1 && Math.abs(box.y - before.y - 150) <= 1;
  }, { message: 'panel moved by the drag distance' }).toBe(true);

  await panel.getByRole('button', { name: 'Pause all recordings' }).click();
  await expect(panel.getByText('Recording paused')).toBeVisible();
  await expect(indicator).toHaveAccessibleName('Recording paused. Hide recording controls');
  await expect.poll(trackEnabled).toBe(false);
  await expect(page.getByRole('heading', { name: 'Recording Stopped' })).toHaveCount(0);

  await panel.getByRole('button', { name: 'Resume all recordings' }).click();
  await expect(indicator).toHaveAccessibleName('Recording screen. Hide recording controls');
  await expect.poll(trackEnabled).toBe(true);

  await panel.getByRole('button', { name: 'Hide recording controls' }).click();
  await expect(panel).toHaveCount(0);

  await selectBar(page, LARGEST_BAR);
  await advanceStudyStep(page);
  await waitForStudyEndMessage(page);
  await expect.poll(async () => (await readParticipantRecording(page, studyId, taskId))?.answer).toEqual({ 'selected-bar': LARGEST_BAR.value });

  // The pause and resume are saved with the trial for the replay timeline.
  const participantId = (await readParticipantRecording(page, studyId, taskId))?.participantId;
  const saved = await readStoredValue<{ answers: Record<string, { startTime: number; endTime: number; windowEvents: [number, string, unknown][] }> }>(
    page,
    `dev-${studyId}/participants/${participantId}_participantData`,
  );
  const trial = saved!.answers[taskId];
  const recordingEvents = trial.windowEvents.filter(([, type]) => type === 'recording');
  expect(recordingEvents.map(([, , state]) => state)).toEqual(['paused', 'resumed']);
  expect(recordingEvents[0][0]).toBeGreaterThanOrEqual(trial.startTime);
  expect(recordingEvents[1][0]).toBeGreaterThanOrEqual(recordingEvents[0][0]);
  expect(recordingEvents[1][0]).toBeLessThanOrEqual(trial.endTime);
});

test('shows paused, browsed-away and out-of-focus stretches on the replay timeline', async ({ page }) => {
  await page.route(`**/${studyId}/config.json`, async (route) => {
    const config: StudyConfig = await (await route.fetch()).json();
    config.uiConfig.allowPauseRecording = true;
    // Capture a tab, where switching tabs does not hide the page, so leaving is tracked through window focus.
    config.uiConfig.requireEntireScreen = false;
    // Save each visibility change right away instead of after the default debounce.
    config.uiConfig.windowEventDebounceTime = 0;
    await route.fulfill({ json: config });
  });
  await disableDevelopmentMode(page, studyId);
  await page.goto(`/${studyId}`);
  const share = page.getByRole('button', { name: 'Start Recording', exact: true });
  await advanceStudyStep(page, undefined, share);
  await page.evaluate(() => sessionStorage.setItem('test-display-surface', 'browser'));
  await share.click();
  await advanceStudyStep(page, () => page.getByRole('button', { name: 'Continue', exact: true }).click(), chartBars(page).first());
  const replayPath = new URL(page.url()).pathname;

  const setVisibility = (state: DocumentVisibilityState) => page.evaluate((visibility) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
  const setWindowFocus = (focused: boolean) => page.evaluate((hasFocus) => {
    Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => hasFocus });
    window.dispatchEvent(new FocusEvent(hasFocus ? 'focus' : 'blur'));
  }, focused);

  // Hide the page while pausing and resuming, then leave the window without hiding the page.
  await setVisibility('hidden');
  const panel = await openRecordingControls(page);
  await panel.getByRole('button', { name: 'Pause all recordings' }).click();
  await panel.getByRole('button', { name: 'Resume all recordings' }).click();
  await expect(panel.getByRole('button', { name: 'Pause all recordings' })).toBeVisible();
  await setVisibility('visible');
  await setWindowFocus(false);
  await selectBar(page, LARGEST_BAR);
  await setWindowFocus(true);

  await advanceStudyStep(page);
  await waitForStudyEndMessage(page);
  await expect.poll(async () => (await readParticipantRecording(page, studyId, taskId))?.answer).toEqual({ 'selected-bar': LARGEST_BAR.value });
  const { participantId } = (await readParticipantRecording(page, studyId, taskId))!;
  await expect.poll(async () => {
    const saved = await readStoredValue<{ answers: Record<string, StoredAnswer> }>(
      page,
      `dev-${studyId}/participants/${participantId}_participantData`,
    );
    return saved?.answers[taskId]?.windowEvents
      .filter(([, type, value]) => type === 'visibility' || type === 'recording' || (type === 'windowfocus' && value === 'blurred'))
      .map(([, , value]) => value);
  }).toEqual(['hidden', 'paused', 'resumed', 'visible', 'blurred']);

  await page.goto(`${replayPath}?participantId=${participantId}&revisitPageId=e2e-replay-intervals`);
  await expect(page.getByRole('img', { name: /^Recordings paused from / })).toHaveCount(1, { timeout: 15000 });
  await expect(page.getByRole('img', { name: /^Browsed away from / })).toHaveCount(1);
  await expect(page.getByRole('img', { name: /^Study out of focus from / })).toHaveCount(1);
  await expect(page.getByTestId('task-provenance-baseline')).toHaveCount(1);
});

test('warns in Development Mode when a task explicitly records before permission', async ({ page }) => {
  await page.route(`**/${studyId}/config.json`, async (route) => {
    const config: StudyConfig = await (await route.fetch()).json();
    Object.assign(config.uiConfig, { recordAudio: true, recordWebcam: true });
    config.components.introduction = { ...config.components.introduction, recordScreen: true };
    await route.fulfill({ json: config });
  });

  await page.goto(`/${studyId}`);
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Next', exact: true })).toBeEnabled();
  await expect(page.getByRole('banner').getByRole('button', { name: 'Screen not recording. Show recording controls' })).toBeVisible();
});

for (const [setting, source] of [['recordWebcam', 'webcam'], ['recordAudio', 'microphone']] as const) {
  test(`requires an explicitly recorded ${source} before the later screen permission task`, async ({ page }) => {
    await page.route(`**/${studyId}/config.json`, async (route) => {
      const config: StudyConfig = await (await route.fetch()).json();
      config.components.introduction = { ...config.components.introduction, [setting]: true };
      await route.fulfill({ json: config });
    });
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        if (constraints?.video) return document.createElement('canvas').captureStream();
        const audioContext = new AudioContext();
        return audioContext.createMediaStreamDestination().stream;
      };
    });

    await disableDevelopmentMode(page, studyId);
    await page.goto(`/${studyId}`);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { name: 'Recording required' })).toBeVisible();
    await expect(main.getByText(`Turn on your ${source} to continue this task.`)).toBeVisible();
    await expect(main.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);
    await main.getByRole('button', { name: `Turn on ${source}` }).click();
    await expect(main.getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
    await expect(main.getByRole('button', { name: 'Next', exact: true })).toBeEnabled();
  });
}

test('shows inherited webcam and microphone requirements in Browse Components', async ({ page }) => {
  await page.route(`**/${studyId}/config.json`, async (route) => {
    const config: StudyConfig = await (await route.fetch()).json();
    Object.assign(config.uiConfig, { recordAudio: true, recordWebcam: true });
    await route.fulfill({ json: config });
  });

  await page.goto(`/${studyId}/reviewer-introduction`);
  await expect(page.getByRole('main').getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
  await expect(page.getByRole('banner').getByRole('button', { name: 'Webcam and microphone not recording. Show recording controls' })).toBeVisible();
});

test('prompts on the first recorded task when the assigned sequence has no permission step', async ({ page }) => {
  await page.route(`**/${studyId}/config.json`, async (route) => {
    const config = await (await route.fetch()).json();
    // Keep the permission library imported, with a dynamic block unrelated to permission.
    config.sequence.components = [
      'introduction',
      'recorded_task',
      { id: 'follow-up', order: 'dynamic', functionPath: 'demo-dynamic/assets/dynamic.tsx' },
    ];
    await route.fulfill({ json: config });
  });
  await disableDevelopmentMode(page, studyId);
  await page.goto(`/${studyId}`);
  await expect(page.getByRole('main').getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
  const share = page.getByRole('button', { name: 'Share entire monitor' });
  await advanceStudyStep(page, undefined, share);

  const chart = chartBars(page).first();
  await expect(chart).toHaveCount(0);

  await page.reload();
  await expect(share).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);
  await share.click();
  await expect(chart).toBeVisible();
});

test('requires confirmation for each unverified share and saves the confirmation with the recording', async ({ page }) => {
  await page.addInitScript(() => {
    const getSupportedConstraints = navigator.mediaDevices.getSupportedConstraints.bind(navigator.mediaDevices);
    navigator.mediaDevices.getSupportedConstraints = () => ({ ...getSupportedConstraints(), displaySurface: undefined });
  });
  await disableDevelopmentMode(page, studyId);
  await page.goto(`/${studyId}`);
  await expect(page.getByRole('main').getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
  const share = page.getByRole('button', { name: 'Share entire monitor' });
  const confirm = page.getByRole('button', { name: 'I shared my entire monitor' });
  const continueButton = page.getByRole('button', { name: 'Continue', exact: true });
  const chart = chartBars(page).first();
  await advanceStudyStep(page, undefined, share);
  await expect(page.getByText(/cannot verify that you are sharing an entire monitor\. Make sure you choose an entire monitor/i)).toBeVisible();

  await page.evaluate(() => sessionStorage.setItem('test-display-surface', 'unknown'));
  await share.click();
  await expect(confirm).toBeEnabled();
  await expect(page.getByRole('status').filter({ hasText: 'The preview size differs' })).toBeVisible();
  await expect(continueButton).toBeDisabled();
  await confirm.click();
  await expect(continueButton).toBeEnabled();
  await advanceStudyStep(page, () => continueButton.click(), chart);

  await page.reload();
  await expect(share).toBeVisible();
  await share.click();
  await expect(confirm).toBeEnabled();
  await expect(chart).toHaveCount(0);
  await page.getByRole('button', { name: 'Stop sharing', exact: true }).click();
  await expect(share).toBeVisible();
  await share.click();
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await selectBar(page, OTHER_BAR);
  await advanceStudyStep(page);
  await waitForStudyEndMessage(page);
  await expect.poll(async () => {
    const accepted = await readParticipantRecording(page, studyId, taskId);
    if (!accepted?.participantId) return undefined;
    const saved = await readStoredValue<{ answers: Record<string, { entireScreenVerification?: string }> }>(page, `dev-${studyId}/participants/${accepted.participantId}_participantData`);
    return saved?.answers[taskId]?.entireScreenVerification;
  }).toBe('participant-confirmed');
});

test('records intentional edits and resumes past a saved question after reload without sharing', async ({ page }) => {
  await page.route(`**/${studyId}/config.json`, async (route) => {
    const config = await (await route.fetch()).json();
    config.components.follow_up = {
      type: 'questionnaire',
      instruction: 'Follow-up task',
      instructionLocation: 'aboveStimulus',
      recordScreen: false,
      previousButton: true,
      response: [],
    };
    config.sequence.components = ['introduction', 'recorded_task', 'follow_up'];
    await route.fulfill({ json: config });
  });
  await disableDevelopmentMode(page, studyId);
  await page.goto(`/${studyId}`);
  await expect(page.getByRole('main').getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
  const share = page.getByRole('button', { name: 'Share entire monitor' });
  await advanceStudyStep(page, undefined, share);
  await share.click();

  const chart = chartBars(page).first();
  const followUp = page.getByText('Follow-up task', { exact: true });
  const id = 'recorded_task_1';
  await expect(chart).toBeVisible();
  const recordedTaskUrl = page.url();
  await selectBar(page, LARGEST_BAR);
  await advanceStudyStep(page, undefined, followUp);
  await expect.poll(async () => (await readParticipantRecording(page, studyId, id))?.answer).toEqual({ 'selected-bar': LARGEST_BAR.value });

  const participantId = (await readParticipantRecording(page, studyId, id))?.participantId;
  const assetKey = async () => {
    const saved = await readStoredValue<{ answers: Record<string, { assetIdentifier?: string }> }>(page, `dev-${studyId}/participants/${participantId}_participantData`);
    return saved?.answers[id].assetIdentifier;
  };
  const readClip = (key: string) => readStoredValue(page, `dev-${studyId}/screenRecording/${participantId}_${key}`);
  const firstAsset = await assetKey();
  if (!firstAsset) throw new Error('The first answer is missing its recording');
  await expect.poll(() => readClip(firstAsset)).not.toBeNull();

  await page.reload();
  await expect(followUp).toBeVisible();
  await advanceStudyStep(page, () => page.getByRole('button', { name: 'Previous', exact: true }).click(), share);
  await expect(chart).toHaveCount(0);
  await share.click();
  await selectBar(page, OTHER_BAR);
  await advanceStudyStep(page, undefined, followUp);
  await expect.poll(async () => (await readParticipantRecording(page, studyId, id))?.answer).toEqual({ 'selected-bar': OTHER_BAR.value });
  const editedAsset = await assetKey();
  if (!editedAsset) throw new Error('The edited answer is missing its recording');
  expect(editedAsset).not.toBe(firstAsset);
  await expect.poll(() => readClip(editedAsset)).not.toBeNull();
  expect(await readClip(firstAsset)).not.toBeNull();

  const followUpUrl = page.url();
  // Reopening the submitted task resumes at the next unanswered task before any share prompt.
  await page.goto(recordedTaskUrl);
  await expect(followUp).toBeVisible();
  await expect(page).toHaveURL(followUpUrl);
  await expect(share).toHaveCount(0);
  await expect(chart).toHaveCount(0);
  expect(await assetKey()).toBe(editedAsset);
});

test('Development Mode can skip sharing through the Study Browser', async ({ page }) => {
  await page.goto(`/${studyId}`);
  await expect(page.getByRole('main').getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
  const recordingWarning = page.getByRole('banner').getByRole('button', { name: /not recording\. Show recording controls$/ });
  await expect(recordingWarning).toHaveCount(0);
  const task = page.getByText('recorded_task', { exact: true });
  await expect(task).toBeVisible();
  await advanceStudyStep(page, () => task.click());
  await expect(chartBars(page).first()).toBeVisible();
  await expect(recordingWarning).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share entire monitor' })).toHaveCount(0);
});

test('requires tab sharing again after reload and keeps the initial permission step', async ({ page }) => {
  // Allow any surface, so that sharing a tab is accepted.
  await page.route(`**/${studyId}/config.json`, async (route) => {
    const config: StudyConfig = await (await route.fetch()).json();
    config.uiConfig.requireEntireScreen = false;
    await route.fulfill({ json: config });
  });
  await disableDevelopmentMode(page, studyId);
  await page.goto(`/${studyId}`);
  await expect(page.getByRole('main').getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
  await advanceStudyStep(page);

  await page.evaluate(() => sessionStorage.setItem('test-display-surface', 'browser'));
  await page.getByRole('button', { name: 'Start Recording' }).click();
  const continueButton = page.getByRole('button', { name: 'Continue', exact: true });
  await expect(continueButton).toBeEnabled();
  await advanceStudyStep(page, () => continueButton.click());

  const task = chartBars(page).first();
  await expect(task).toBeVisible();
  await page.reload();
  const share = page.getByRole('button', { name: 'Share screen', exact: true });
  await expect(share).toBeVisible();
  await expect(task).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);
  await share.click();
  await expect(task).toBeVisible();
});

test('Development Mode opens a recorded task after reload without prompting to share again', async ({ page }) => {
  await page.goto(`/${studyId}`);
  await expect(page.getByRole('main').getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
  await advanceStudyStep(page);
  const share = page.getByRole('button', { name: 'Share entire monitor' });
  await share.click();
  const continueButton = page.getByRole('button', { name: 'Continue', exact: true });
  await expect(continueButton).toBeEnabled();
  await advanceStudyStep(page, () => continueButton.click());

  const chart = chartBars(page).first();
  await expect(chart).toBeVisible();
  await page.reload();
  await expect(chart).toBeVisible();
  await expect(share).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Recording Stopped' })).toHaveCount(0);
});
