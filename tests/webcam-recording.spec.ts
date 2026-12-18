import { expect, test, type Page } from '@playwright/test';
import { advanceStudyStep, disableDevelopmentMode } from './utils';

const studyId = 'library-webcam-recording';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.getContext('2d')?.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.captureStream();
    };
  });
});

/** Turns on the webcam on the permission page and opens the recorded task. */
async function openRecordedTask(page: Page) {
  await page.goto(`/${studyId}`);
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'WCR: Webcam Recording' })).toBeVisible();
  const start = main.getByRole('button', { name: 'Start Recording' });
  await advanceStudyStep(page, undefined, start);
  await start.click();
  const continueButton = page.getByRole('button', { name: 'Continue', exact: true });
  await expect(continueButton).toBeEnabled();
  const task = main.getByRole('heading', { name: 'Demo Page' });
  await advanceStudyStep(page, () => continueButton.click(), task);
  return task;
}

test('requires the webcam again when a recorded task is reloaded', async ({ page }) => {
  await disableDevelopmentMode(page, studyId);
  const task = await openRecordedTask(page);

  await page.reload();
  const main = page.getByRole('main');
  const required = main.getByRole('heading', { name: 'Recording required' });
  await expect(required).toBeVisible();
  await expect(main.getByText('Turn on your webcam to continue this task.')).toBeVisible();
  await expect(task).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);

  const banner = page.getByRole('banner');
  await banner.getByRole('button', { name: 'Waiting for webcam. Show recording controls' }).click();
  const panel = page.getByRole('dialog', { name: 'Recording controls' });
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'Hide recording controls' }).click();

  await main.getByRole('button', { name: 'Turn on webcam' }).click();
  await expect(required).toHaveCount(0);
  await expect(task).toBeVisible();
});

test('Development Mode keeps a reloaded webcam task browsable and warns that it is not recording', async ({ page }) => {
  const task = await openRecordedTask(page);

  await page.reload();
  await expect(task).toBeVisible();
  await expect(page.getByRole('main').getByRole('heading', { name: 'Recording required' })).toHaveCount(0);
  await expect(page.getByRole('banner').getByRole('button', { name: 'Webcam not recording. Show recording controls' })).toBeVisible();
});
