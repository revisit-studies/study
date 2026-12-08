import { expect, test } from '@playwright/test';
import { disableDevelopmentMode } from './utils';

test('blocks an audio task until the participant allows the microphone', async ({ page }) => {
  await page.addInitScript(() => {
    // Start with the microphone blocked; the test unblocks it later.
    if (!sessionStorage.getItem('test-mic-initialized')) {
      sessionStorage.setItem('test-mic-initialized', 'true');
      sessionStorage.setItem('test-mic-blocked', 'true');
    }
    navigator.mediaDevices.getUserMedia = async () => {
      if (sessionStorage.getItem('test-mic-blocked')) {
        throw new DOMException('Permission denied', 'NotAllowedError');
      }
      const context = new AudioContext();
      const destination = context.createMediaStreamDestination();
      const oscillator = context.createOscillator();
      oscillator.connect(destination);
      oscillator.start();
      return destination.stream;
    };
  });
  await disableDevelopmentMode(page, 'test-audio');
  await page.goto('/test-audio');

  const main = page.getByRole('main');
  const header = page.getByRole('banner');
  const prolificId = main.getByPlaceholder('Prolific ID');
  await expect(main.getByText('Allow your microphone to continue this task.')).toBeVisible();
  await expect(main.getByRole('alert')).toHaveText('Microphone permission denied');
  await expect(header.getByText('Recording error')).toBeVisible();
  await expect(prolificId).toHaveCount(0);

  await main.getByRole('button', { name: 'Try again' }).click();
  await expect(main.getByRole('alert')).toHaveText('Your microphone is still blocked. Allow it for this site, then try again.');
  await expect(prolificId).toHaveCount(0);

  await page.evaluate(() => sessionStorage.removeItem('test-mic-blocked'));
  await main.getByRole('button', { name: 'Try again' }).click();
  await expect(prolificId).toBeVisible();
  await expect(header.getByText('Recording', { exact: true })).toBeVisible();
  await expect(header.getByText('Recording error')).toHaveCount(0);
});
