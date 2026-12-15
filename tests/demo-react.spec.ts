import { expect, Page, test } from '@playwright/test';
import { checkSavedAnswers } from './checkSavedAnswers';
import {
  advanceStudyStep,
  nextClick,
  openStudyFromLanding,
  resetClientStudyState,
  waitForStudyEndMessage,
} from './utils';

// Clicks a bar in the React stimulus and waits until reVISit shows the value the stimulus sent back.
async function selectBar(page: Page, barNumber: number, expectedValue: string) {
  const bars = page.getByRole('main').locator('rect.bar');
  await expect(bars.nth(barNumber - 1)).toBeVisible();
  await bars.nth(barNumber - 1).click();
  // The chart renders in the page, so scope to the answer: its axis labels can show the same numbers.
  await expect(page.locator('[data-question-id="selected-bar"]').getByText(expectedValue, { exact: true })).toBeVisible();
}

test('React stimulus receives trial data and sends answers back', async ({ page }) => {
  await page.setViewportSize({
    width: 1200,
    height: 800,
  });

  await resetClientStudyState(page);
  await openStudyFromLanding(page, 'Snippets', 'React as a Stimulus');

  await expect(page.getByText(/example study.*react component as a stimulus/i)).toBeVisible();

  // The chart draws the bar data passed in from the config's parameters.
  await advanceStudyStep(page);
  await expect(page.getByText('Click on the largest bar.')).toBeVisible();
  await expect(page.getByRole('main').locator('rect.bar')).toHaveCount(7);
  await selectBar(page, 4, '1.3');

  await advanceStudyStep(page);
  await expect(page.getByText('Click on the smallest bar.')).toBeVisible();
  await expect(page.getByRole('main').locator('rect.bar')).toHaveCount(8);
  await selectBar(page, 7, '-0.3');
  // A regular reVISit question can sit below the React stimulus on the same trial.
  const positive = page.locator('[data-question-id="majority"]').getByRole('radio', { name: 'Positive' });
  await positive.check();
  await expect(positive).toBeChecked();

  await nextClick(page);
  await waitForStudyEndMessage(page);

  await checkSavedAnswers(page, 'demo-react');
});
