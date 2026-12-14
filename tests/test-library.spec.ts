import { expect, test } from '@playwright/test';
import {
  nextClick,
  resetClientStudyState,
  showOptionalLandingSections,
} from './utils';

test('library components and sequences are imported correctly', async ({ page }) => {
  await resetClientStudyState(page);
  await showOptionalLandingSections(page);
  await page.goto('/');

  await page.getByLabel('Tests').locator('.mantine-Card-root').filter({ hasText: 'Using library imports' })
    .getByText('Go to Study')
    .click();

  await page.waitForSelector('text=test md file', { state: 'visible', timeout: 15000 });
  const testText = page.getByText('test md file');
  const feedback = page.getByRole('textbox', { name: 'What did you think of the test?' });
  await expect(testText).toBeVisible({ timeout: 15000 });
  await nextClick(page);
  await page.waitForTimeout(100);

  await expect(page.getByText('test react file')).toBeVisible();
  await nextClick(page);
  await page.waitForTimeout(100);

  await expect(page.getByText('test md file')).toBeVisible();
  await nextClick(page);
  await page.waitForTimeout(100);

  await expect(page.getByText('test md file')).toBeVisible();
  await expect(feedback).toBeVisible();
  await nextClick(page);
  await page.waitForTimeout(100);

  await expect(page.getByText('test md file')).toBeVisible();
  await nextClick(page);
  await page.waitForTimeout(100);

  await expect(page.getByText('test react file')).toBeVisible();
  await nextClick(page);
  await page.waitForTimeout(100);

  await expect(page.getByText('test md file')).toBeVisible();
  await expect(feedback).toBeVisible();
  await feedback.fill('123');
  await nextClick(page);
  await page.waitForTimeout(100);

  await expect(page.getByText('test md file')).toBeVisible();
  await expect(feedback).toBeVisible();
  await feedback.fill('123');
  await nextClick(page);
  await page.waitForTimeout(100);

  await expect(page.getByText('test md file')).toBeVisible();
  await expect(feedback).toBeVisible();
  await nextClick(page);
  await page.waitForTimeout(100);

  await expect(page.getByText('new instruction.')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'True' })).toBeVisible();
});
