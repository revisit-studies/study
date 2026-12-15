import { expect, Page, test } from '@playwright/test';
import { checkSavedAnswers } from './checkSavedAnswers';
import {
  advanceStudyStep,
  nextClick,
  openStudyFromLanding,
  resetClientStudyState,
  waitForStudyEndMessage,
} from './utils';

// Clicks a bar in the HTML stimulus and waits until reVISit shows the value the stimulus posted back.
async function selectBar(page: Page, barNumber: number, expectedValue: string) {
  const bars = page.frameLocator('#root iframe').locator('rect.bar');
  await expect(bars.nth(barNumber - 1)).toBeVisible();
  await bars.nth(barNumber - 1).click();
  await expect(page.getByRole('main').getByText(expectedValue, { exact: true })).toBeVisible();
}

test('HTML stimulus receives trial data, posts answers back, and embeds an external website', async ({ page }) => {
  await page.setViewportSize({
    width: 1200,
    height: 800,
  });

  await resetClientStudyState(page);
  await openStudyFromLanding(page, 'Snippets', 'HTML as a Stimulus');

  await expect(page.getByText(/example study.*embed html elements/i)).toBeVisible();

  // The chart draws the bar data passed in from the config's parameters.
  await advanceStudyStep(page);
  await expect(page.getByText('Click on the largest bar.')).toBeVisible();
  await expect(page.frameLocator('#root iframe').locator('rect.bar')).toHaveCount(7);
  await selectBar(page, 4, '1.3');

  await advanceStudyStep(page);
  await expect(page.getByText('Click on the smallest bar.')).toBeVisible();
  await expect(page.frameLocator('#root iframe').locator('rect.bar')).toHaveCount(8);
  await selectBar(page, 7, '-0.3');
  // A regular reVISit question can sit below the HTML stimulus on the same trial.
  const positive = page.locator('[data-question-id="majority"]').getByRole('radio', { name: 'Positive' });
  await positive.check();
  await expect(positive).toBeChecked();

  await advanceStudyStep(page);
  const externalPage = page.locator('iframe[src^="https://ourworldindata.org/grapher/"]');
  await expect(externalPage).toBeVisible();
  // The external website renders its chart inside the iframe.
  await expect(externalPage.contentFrame().getByRole('heading', { name: /electricity production by source/i })).toBeVisible();

  // Going back keeps the posted answer, and a new click replaces it.
  await advanceStudyStep(page, () => page.getByRole('button', { name: 'Previous', exact: true }).click());
  await expect(page.getByText('Click on the smallest bar.')).toBeVisible();
  await expect(page.getByRole('main').getByText('-0.3', { exact: true })).toBeVisible();
  await expect(positive).toBeChecked();
  await selectBar(page, 1, '1.2');

  await advanceStudyStep(page);
  await expect(externalPage).toBeVisible();

  await advanceStudyStep(page, () => page.getByRole('button', { name: 'Previous', exact: true }).click());
  await expect(page.getByRole('main').getByText('1.2', { exact: true })).toBeVisible();

  await advanceStudyStep(page);
  await expect(externalPage).toBeVisible();

  // A regular reVISit dropdown question sits below the external website.
  const largestIncrease = page.locator('#largest-increase').getByRole('combobox');
  await largestIncrease.click();
  await page.getByRole('option', { name: 'Solar', exact: true }).click();
  await expect(largestIncrease).toHaveValue('Solar');

  await nextClick(page);
  await waitForStudyEndMessage(page);

  await checkSavedAnswers(page, 'demo-html');
});

// Modules deferred out of a participant's first page load (src/utils/deferredModules.ts and
// src/components/deferredComponents.ts). Matches dev-server module paths and build chunk names.
const DEFERRED_MODULE_PATTERN = /\/(StudyAnalysisTabs|AnalysisFooter|VegaController|VideoController|pdfExport)[.-]|\/node_modules\/\.vite\/deps\/(html2pdf|html2canvas|jszip|yaml|react-vega|vega|plyr|wavesurfer|mantine-react-table)/;

test('participant route does not download analysis, PDF, Vega, video, zip or YAML code', async ({ page }) => {
  const deferredRequests: string[] = [];
  page.on('request', (request) => {
    if (DEFERRED_MODULE_PATTERN.test(new URL(request.url()).pathname)) {
      deferredRequests.push(request.url());
    }
  });

  await page.goto('/demo-html');
  await expect(page.getByText(/example study.*embed html elements/i)).toBeVisible();

  await advanceStudyStep(page);
  await expect(page.getByText('Click on the largest bar.')).toBeVisible();
  await expect(page.frameLocator('#root iframe').locator('rect.bar')).toHaveCount(7);

  expect(deferredRequests).toEqual([]);
});
