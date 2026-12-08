import { expect, test, type Page } from '@playwright/test';
import { disableDevelopmentMode } from './utils';

type MicrophoneWindow = Window & { grantMicrophone?: () => void };

const blockedMessage = 'Your browser blocked the microphone. Click the icon next to the address bar, allow the microphone for this site, then click Try again.';

/** Replaces the microphone with a test tone. `mode` starts as blocked, held (prompt open), or allowed. */
async function stubMicrophone(page: Page, mode: 'blocked' | 'held' | 'allowed') {
  await page.addInitScript((initialMode) => {
    if (!sessionStorage.getItem('test-mic-mode')) sessionStorage.setItem('test-mic-mode', initialMode);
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
  await disableDevelopmentMode(page, 'test-audio');
}

test('blocks an audio task until the participant allows the microphone', async ({ page }) => {
  await stubMicrophone(page, 'blocked');
  await page.goto('/test-audio');

  const main = page.getByRole('main');
  const header = page.getByRole('banner');
  const prolificId = main.getByPlaceholder('Prolific ID');
  await expect(main.getByText('Your microphone is needed to continue this task.')).toBeVisible();
  await expect(main.getByRole('alert')).toHaveText(blockedMessage);
  await expect(header.getByText('Recording error')).toBeVisible();
  await expect(prolificId).toHaveCount(0);

  await main.getByRole('button', { name: 'Try again' }).click();
  await expect(main.getByRole('alert')).toHaveText('Your microphone is still blocked. Allow it from the icon next to the address bar, then click Try again.');
  await expect(prolificId).toHaveCount(0);

  await page.evaluate(() => sessionStorage.setItem('test-mic-mode', 'allowed'));
  await main.getByRole('button', { name: 'Try again' }).click();
  await expect(prolificId).toBeVisible();
  await expect(header.getByText('Recording', { exact: true })).toBeVisible();
  await expect(header.getByText('Recording error')).toHaveCount(0);
});

test('keeps Next disabled until audio recording starts', async ({ page }) => {
  await stubMicrophone(page, 'held');
  await page.goto('/test-audio');

  const main = page.getByRole('main');
  const header = page.getByRole('banner');
  await main.getByPlaceholder('Prolific ID').fill('participant-1');
  await expect(header.getByRole('img', { name: 'Waiting for microphone permission' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();

  await page.evaluate(() => (window as MicrophoneWindow).grantMicrophone?.());
  await expect(header.getByRole('img', { name: 'Your audio is being recorded' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Next', exact: true })).toBeEnabled();
});

for (const width of [375, 768, 1400]) {
  test(`keeps the recording error readable beside the progress bar at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await stubMicrophone(page, 'blocked');
    await page.goto('/test-audio');

    const badge = page.getByRole('banner').getByText('Recording error');
    await expect(badge).toBeVisible();
    // The label must keep its full width, not shrink into an empty badge.
    await expect.poll(() => badge.evaluate((element) => element.scrollWidth <= element.clientWidth && element.clientWidth > 0)).toBe(true);

    const progress = page.locator('.progressBar');
    if (await progress.isVisible()) {
      const badgeBox = (await badge.boundingBox())!;
      const progressBox = (await progress.boundingBox())!;
      expect(progressBox.x + progressBox.width).toBeLessThanOrEqual(badgeBox.x);
    }
  });
}
