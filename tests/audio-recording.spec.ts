import { expect, test, type Page } from '@playwright/test';
import { advanceStudyStep, disableDevelopmentMode } from './utils';

type MicrophoneWindow = Window & {
  grantMicrophone?: () => void;
  recordingTrack?: MediaStreamTrack;
};

const blockedMessage = 'Your browser blocked the microphone. Click the icon next to the address bar, allow the microphone for this site, then click Try again.';

/** Replaces the microphone with a test tone. `mode` starts as blocked, held (prompt open), or allowed. */
async function stubMicrophone(page: Page, mode: 'blocked' | 'held' | 'allowed', studyId = 'test-audio') {
  await page.addInitScript((initialMode) => {
    if (!sessionStorage.getItem('test-mic-mode')) sessionStorage.setItem('test-mic-mode', initialMode);
    const { start } = MediaRecorder.prototype;
    MediaRecorder.prototype.start = function startRecording(timeslice?: number) {
      (window as MicrophoneWindow).recordingTrack = this.stream.getAudioTracks()[0];
      start.call(this, timeslice);
    };
    navigator.mediaDevices.getUserMedia = async () => {
      const current = sessionStorage.getItem('test-mic-mode');
      if (current === 'blocked') throw new DOMException('Permission denied', 'NotAllowedError');
      if (current === 'held') {
        await new Promise<void>((resolve) => { (window as MicrophoneWindow).grantMicrophone = resolve; });
      }
      const context = new AudioContext();
      const destination = context.createMediaStreamDestination();
      const oscillator = context.createOscillator();
      oscillator.connect(destination);
      oscillator.start();
      return destination.stream;
    };
  }, mode);
  await disableDevelopmentMode(page, studyId);
}

test('blocks an audio task until the participant allows the microphone', async ({ page }) => {
  await stubMicrophone(page, 'blocked');
  await page.goto('/test-audio');

  const main = page.getByRole('main');
  const header = page.getByRole('banner');
  const recovery = page.getByRole('dialog', { name: 'Microphone required' });
  const prolificId = main.getByPlaceholder('Prolific ID');
  await expect(recovery.getByText('Your microphone is needed to continue this task.')).toBeVisible();
  await expect(recovery.getByRole('alert')).toHaveText(blockedMessage);
  const errorControls = header.getByRole('button', { name: 'Recording error. Show recording controls' });
  await expect(errorControls).toBeVisible();
  await expect(prolificId).toBeHidden();

  await recovery.getByRole('button', { name: 'Try again' }).click();
  await expect(recovery.getByRole('alert')).toHaveText('Your microphone is still blocked. Allow it from the icon next to the address bar, then click Try again.');
  await expect(prolificId).toBeHidden();

  await page.evaluate(() => sessionStorage.setItem('test-mic-mode', 'allowed'));
  await recovery.getByRole('button', { name: 'Try again' }).click();
  await expect(prolificId).toBeVisible();
  await expect(header.getByRole('button', { name: 'Recording audio. Show recording controls' })).toBeVisible();
  await expect(errorControls).toHaveCount(0);
});

test('keeps Next disabled until audio recording starts', async ({ page }) => {
  await stubMicrophone(page, 'held');
  await page.goto('/test-audio');

  const main = page.getByRole('main');
  const header = page.getByRole('banner');
  await main.getByPlaceholder('Prolific ID').fill('participant-1');
  await expect(header.getByRole('button', { name: 'Waiting for microphone. Show recording controls' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();

  await page.evaluate(() => (window as MicrophoneWindow).grantMicrophone?.());
  await expect(header.getByRole('button', { name: 'Recording audio. Show recording controls' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Next', exact: true })).toBeEnabled();
});

test('preserves an unfinished response when the microphone disconnects', async ({ page }) => {
  await stubMicrophone(page, 'allowed');
  await page.goto('/test-audio');

  const main = page.getByRole('main');
  const response = main.getByPlaceholder('Prolific ID');
  const next = main.getByRole('button', { name: 'Next', exact: true });
  await response.fill('participant-1');
  await expect(next).toBeEnabled();

  await page.evaluate(() => {
    const track = (window as MicrophoneWindow).recordingTrack;
    if (!track) throw new Error('The recorder has no microphone track');
    track.stop();
    track.dispatchEvent(new Event('ended'));
  });
  await expect(response).toBeHidden();
  await page.getByRole('dialog', { name: 'Microphone required' }).getByRole('button', { name: 'Try again' }).click();
  await expect(response).toBeVisible();
  await expect(response).toHaveValue('participant-1');
  await expect(next).toBeEnabled();
});

test('lets the bundled microphone check detect sound after permission is retried', async ({ page }) => {
  const studyId = 'library-mic-check';
  await stubMicrophone(page, 'blocked', studyId);
  await page.addInitScript(() => {
    AnalyserNode.prototype.getByteFrequencyData = (samples) => {
      samples.fill(sessionStorage.getItem('test-mic-sound') === 'on' ? 255 : 0);
    };
  });
  await page.goto(`/${studyId}`);

  const main = page.getByRole('main');
  const retry = page.getByRole('dialog', { name: 'Microphone required' }).getByRole('button', { name: 'Try again' });
  await advanceStudyStep(page, undefined, retry);
  await page.evaluate(() => sessionStorage.setItem('test-mic-mode', 'allowed'));
  await retry.click();
  const continueButton = main.getByRole('button', { name: 'Continue', exact: true });
  await continueButton.click();
  const stimulusError = main.getByText('Please complete the stimulus interaction to continue.');
  await expect(stimulusError).toBeVisible();

  await page.evaluate(() => sessionStorage.setItem('test-mic-sound', 'on'));
  await expect(stimulusError).toBeHidden();
  await advanceStudyStep(page, () => continueButton.click(), main.getByText(/Thank you for completing the study/));
});

test('shows the timed-out page with microphone permission denied', async ({ page }) => {
  await stubMicrophone(page, 'blocked');
  await page.goto('/test-audio/__timedOut');

  const main = page.getByRole('main');
  await expect(main.getByText(/You may close this window now/)).toBeVisible();
  await expect(main.getByRole('button', { name: 'Try again' })).toHaveCount(0);
});

for (const width of [320, 375, 768, 1400]) {
  test(`keeps the recording error readable beside the progress bar at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await stubMicrophone(page, 'blocked');
    await page.goto('/test-audio');

    const header = page.getByRole('banner');
    const badge = header.getByRole('button', { name: 'Recording error. Show recording controls' });
    await expect(header.getByRole('button', { name: 'Study actions' })).toBeInViewport({ ratio: 1 });
    await expect(badge).toBeVisible();
    // The label must keep its full width, not shrink into an empty badge.
    await expect.poll(() => badge.evaluate((element) => element.scrollWidth <= element.clientWidth && element.clientWidth > 0)).toBe(true);

    const progress = page.locator('.progressBar');
    if (width >= 768) {
      await expect(progress).toBeVisible();
      const badgeBox = (await badge.boundingBox())!;
      const progressBox = (await progress.boundingBox())!;
      expect(progressBox.x + progressBox.width).toBeLessThanOrEqual(badgeBox.x);
      expect(Math.abs(progressBox.x + progressBox.width / 2 - width / 2)).toBeLessThanOrEqual(1);

      await page.evaluate(() => sessionStorage.setItem('test-mic-mode', 'allowed'));
      await page.getByRole('dialog', { name: 'Microphone required' }).getByRole('button', { name: 'Try again' }).click();
      await expect(header.getByRole('button', { name: 'Recording audio. Show recording controls' })).toBeVisible();
      const activeProgressBox = (await progress.boundingBox())!;
      expect(Math.abs(activeProgressBox.x + activeProgressBox.width / 2 - width / 2)).toBeLessThanOrEqual(1);
      expect(Math.abs(activeProgressBox.width - progressBox.width)).toBeLessThanOrEqual(1);
    } else {
      await expect(progress).toBeHidden();
    }
  });
}
