import { expect, test, type Page } from '@playwright/test';
import {
  advanceStudyStep, readParticipantRecording, readStoredValue, waitForStudyEndMessage,
} from './utils';

const studyId = 'demo-entire-screen-recording';
const taskId = 'recorded_task_2';
type CaptureWindow = Window & { stopTestShare?: () => void; testShareTrack?: MediaStreamTrack };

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

async function disableDevelopmentMode(page: Page, id: string) {
  await page.goto(`/analysis/stats/${id}/manage`);
  const developmentMode = page.getByLabel('Development Mode', { exact: true });
  await expect(developmentMode).toBeChecked();
  await page.locator(`label[for="${await developmentMode.getAttribute('id')}"]`).click();
  await expect(developmentMode).not.toBeChecked();
  await page.reload();
  await expect(developmentMode).not.toBeChecked();
}

test('rejects a window share, blocks on reload, and preserves an interrupted recording', async ({ page }) => {
  await disableDevelopmentMode(page, studyId);
  await page.goto(`/${studyId}`);
  await expect(page.getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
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
  const answer = page.getByRole('textbox', { name: 'Answer:' });
  await expect(answer).toBeVisible();
  await answer.fill('4');
  await page.evaluate(() => (window as CaptureWindow).stopTestShare?.());
  await expect(page.getByRole('heading', { name: 'Recording Stopped' })).toBeVisible();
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
  await expect(answer).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);
  await share.click();
  await expect(answer).toBeVisible();
  await answer.fill('5');
  await advanceStudyStep(page);
  await waitForStudyEndMessage(page);
  await expect.poll(async () => (await readParticipantRecording(page, studyId, taskId))?.answer).toEqual({ answer: 5 });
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
  await expect(page.getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
  await advanceStudyStep(page);
  await page.getByRole('button', { name: 'Share entire monitor' }).click();
  const continueButton = page.getByRole('button', { name: 'Continue', exact: true });
  await expect(continueButton).toBeEnabled();
  await advanceStudyStep(page, () => continueButton.click());

  const answer = page.getByRole('textbox', { name: 'Answer:' });
  await expect(answer).toBeVisible();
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

  await answer.fill('4');
  await advanceStudyStep(page);
  await waitForStudyEndMessage(page);
  await expect.poll(async () => (await readParticipantRecording(page, studyId, taskId))?.answer).toEqual({ answer: 4 });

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
  await expect(page.getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
  const share = page.getByRole('button', { name: 'Share entire monitor' });
  await advanceStudyStep(page, undefined, share);

  const answer = page.getByRole('textbox', { name: 'Answer:' });
  await expect(answer).toHaveCount(0);

  await page.reload();
  await expect(share).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);
  await share.click();
  await expect(answer).toBeVisible();
});

test('requires confirmation for each unverified share and saves the confirmation with the recording', async ({ page }) => {
  await page.addInitScript(() => {
    const getSupportedConstraints = navigator.mediaDevices.getSupportedConstraints.bind(navigator.mediaDevices);
    navigator.mediaDevices.getSupportedConstraints = () => ({ ...getSupportedConstraints(), displaySurface: undefined });
  });
  await disableDevelopmentMode(page, studyId);
  await page.goto(`/${studyId}`);
  await expect(page.getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
  const share = page.getByRole('button', { name: 'Share entire monitor' });
  const confirm = page.getByRole('button', { name: 'I shared my entire monitor' });
  const continueButton = page.getByRole('button', { name: 'Continue', exact: true });
  const answer = page.getByRole('textbox', { name: 'Answer:' });
  await advanceStudyStep(page, undefined, share);
  await expect(page.getByText(/cannot verify that you are sharing an entire monitor\. Make sure you choose an entire monitor/i)).toBeVisible();

  await page.evaluate(() => sessionStorage.setItem('test-display-surface', 'unknown'));
  await share.click();
  await expect(confirm).toBeEnabled();
  await expect(page.getByRole('status').filter({ hasText: 'The preview size differs' })).toBeVisible();
  await expect(continueButton).toBeDisabled();
  await confirm.click();
  await expect(continueButton).toBeEnabled();
  await advanceStudyStep(page, () => continueButton.click(), answer);

  await page.reload();
  await expect(share).toBeVisible();
  await share.click();
  await expect(confirm).toBeEnabled();
  await expect(answer).toHaveCount(0);
  await page.getByRole('button', { name: 'Stop sharing', exact: true }).click();
  await expect(share).toBeVisible();
  await share.click();
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(answer).toBeVisible();
  await answer.fill('5');
  await advanceStudyStep(page);
  await waitForStudyEndMessage(page);
  await expect.poll(async () => {
    const accepted = await readParticipantRecording(page, studyId, taskId);
    if (!accepted?.participantId) return undefined;
    const saved = await readStoredValue<{ answers: Record<string, { entireScreenVerification?: string }> }>(page, `dev-${studyId}/participants/${accepted.participantId}_participantData`);
    return saved?.answers[taskId]?.entireScreenVerification;
  }).toBe('participant-confirmed');
});

test('records intentional edits and opens a saved question after reload without sharing', async ({ page }) => {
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
  await expect(page.getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
  const share = page.getByRole('button', { name: 'Share entire monitor' });
  await advanceStudyStep(page, undefined, share);
  await share.click();

  const answer = page.getByRole('textbox', { name: 'Answer:' });
  const followUp = page.getByText('Follow-up task', { exact: true });
  const id = 'recorded_task_1';
  await expect(answer).toBeVisible();
  const recordedTaskUrl = page.url();
  await answer.fill('4');
  await advanceStudyStep(page, undefined, followUp);
  await expect.poll(async () => (await readParticipantRecording(page, studyId, id))?.answer).toEqual({ answer: 4 });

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
  await expect(answer).toHaveCount(0);
  await share.click();
  await answer.fill('5');
  await advanceStudyStep(page, undefined, followUp);
  await expect.poll(async () => (await readParticipantRecording(page, studyId, id))?.answer).toEqual({ answer: 5 });
  const editedAsset = await assetKey();
  if (!editedAsset) throw new Error('The edited answer is missing its recording');
  expect(editedAsset).not.toBe(firstAsset);
  await expect.poll(() => readClip(editedAsset)).not.toBeNull();
  expect(await readClip(firstAsset)).not.toBeNull();

  await page.goto(recordedTaskUrl);
  await expect(answer).toBeDisabled();
  await expect(share).toHaveCount(0);
  await advanceStudyStep(page, undefined, followUp);
  expect(await assetKey()).toBe(editedAsset);
});

test('Development Mode can skip sharing through the Study Browser', async ({ page }) => {
  await page.goto(`/${studyId}`);
  await expect(page.getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
  const task = page.getByText('recorded_task', { exact: true });
  await expect(task).toBeVisible();
  await advanceStudyStep(page, () => task.click());
  await expect(page.getByRole('textbox', { name: 'Answer:' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share entire monitor' })).toHaveCount(0);
});

test('requires tab sharing again after reload and keeps the initial permission step', async ({ page }) => {
  await disableDevelopmentMode(page, 'demo-gamepad');
  await page.goto('/demo-gamepad');
  await expect(page.getByRole('heading', { name: 'Gamepad Input with Provenance' })).toBeVisible();
  await advanceStudyStep(page);

  await page.evaluate(() => sessionStorage.setItem('test-display-surface', 'browser'));
  await page.getByRole('button', { name: 'Start Recording' }).click();
  const continueButton = page.getByRole('button', { name: 'Continue', exact: true });
  await expect(continueButton).toBeEnabled();
  await advanceStudyStep(page, () => continueButton.click());

  const task = page.getByText('Press any button on your controller');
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
  await expect(page.getByRole('heading', { name: 'Entire Screen Recording' })).toBeVisible();
  await advanceStudyStep(page);
  const share = page.getByRole('button', { name: 'Share entire monitor' });
  await share.click();
  const continueButton = page.getByRole('button', { name: 'Continue', exact: true });
  await expect(continueButton).toBeEnabled();
  await advanceStudyStep(page, () => continueButton.click());

  const answer = page.getByRole('textbox', { name: 'Answer:' });
  await expect(answer).toBeVisible();
  await page.reload();
  await expect(answer).toBeVisible();
  await expect(share).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Recording Stopped' })).toHaveCount(0);
});
