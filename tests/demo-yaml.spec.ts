import { expect, test } from '@playwright/test';
import { checkSavedAnswers } from './checkSavedAnswers';
import { advanceStudyStep, nextClick, waitForStudyEndMessage } from './utils';

test('loads a study from a YAML config', async ({ page }) => {
  const yamlParserRequests: string[] = [];
  page.on('request', (request) => {
    if (/\/node_modules\/\.vite\/deps\/yaml[.-]|\/browser-[^/]+\.js$/.test(new URL(request.url()).pathname)) {
      yamlParserRequests.push(request.url());
    }
  });

  await page.goto('/demo-yaml');

  await expect(page.getByText(/example study to show how to use YAML/i)).toBeVisible();
  await expect.poll(() => yamlParserRequests.length).toBeGreaterThan(0);

  // Parameters, base components, and correct answers from the YAML config reach the HTML stimulus.
  await advanceStudyStep(page);
  await expect(page.getByText('Click on the largest bar.')).toBeVisible();
  const bars = page.frameLocator('#root iframe').locator('rect.bar');
  await expect(bars).toHaveCount(7);
  await bars.nth(3).click();
  await expect(page.getByRole('main').getByText('1.3', { exact: true })).toBeVisible();

  await advanceStudyStep(page);
  await expect(page.getByText('Click on the smallest bar.')).toBeVisible();
  await expect(bars).toHaveCount(8);
  await bars.nth(6).click();
  await expect(page.getByRole('main').getByText('-0.3', { exact: true })).toBeVisible();
  const positive = page.locator('[data-question-id="majority"]').getByRole('radio', { name: 'Positive' });
  await positive.check();
  await expect(positive).toBeChecked();

  await advanceStudyStep(page);
  await expect(page.locator('iframe[src^="https://ourworldindata.org/grapher/"]')).toBeVisible();
  const largestIncrease = page.locator('#largest-increase').getByRole('combobox');
  await largestIncrease.click();
  await page.getByRole('option', { name: 'Solar', exact: true }).click();
  await expect(largestIncrease).toHaveValue('Solar');

  await nextClick(page);
  await waitForStudyEndMessage(page);

  await checkSavedAnswers(page, 'demo-yaml');
});
