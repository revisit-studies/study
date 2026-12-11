import { expect, test } from '@playwright/test';
import { checkSavedAnswers } from './checkSavedAnswers';
import {
  nextClick,
  openStudyFromLanding,
  resetClientStudyState,
  waitForStudyEndMessage,
} from './utils';

test('Test website component with previous button', async ({ page }) => {
  await page.setViewportSize({
    width: 1200,
    height: 800,
  });

  await resetClientStudyState(page);
  await openStudyFromLanding(page, 'Snippets', 'HTML as a Stimulus');

  await expect(page.getByText(/example study.*embed html elements/i)).toBeVisible();

  // Click on the next button
  await nextClick(page);

  // Check the page contains the question
  const questionText = await page.getByText('How many bars have a value greater than 1?');
  await expect(questionText).toBeVisible();

  // Check the page contains the visualization
  const vis = await page.frameLocator('#root iframe').getByRole('img');
  await expect(vis).toBeVisible();

  // Fill the response
  const input = await page.locator('input[data-path="html-response"]');
  await expect(input).toBeVisible();
  await input.fill('2');
  await expect(input).toHaveValue('2');

  // Click on the next button
  await nextClick(page);

  const iframeContent = await page.frameLocator('iframe').getByRole('link', { name: 'Try The Demo' });
  await expect(iframeContent).toBeVisible();

  // Go to previous page
  await page.getByRole('button', { name: 'Previous', exact: true }).click();

  // Check answer is correctly saved
  await expect(input).toBeVisible();
  await expect(input).toHaveValue('2');

  // Update answer to 4
  await input.fill('4');
  await expect(input).toHaveValue('4');

  // Click on the next button
  await nextClick(page);
  await expect(iframeContent).toBeVisible();

  // Go to previous page
  await page.getByRole('button', { name: 'Previous', exact: true }).click();

  // Check answer is correctly saved
  await expect(input).toBeVisible();
  await expect(input).toHaveValue('4');

  await nextClick(page);
  await expect(iframeContent).toBeVisible();

  await nextClick(page);

  // Check that the end of study text renders
  await waitForStudyEndMessage(page);

  const uploaded = await page.getByText('Thank you for completing the study. You may close this window now.');
  await expect(uploaded).toBeVisible();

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

  await nextClick(page);
  await expect(page.getByText('How many bars have a value greater than 1?')).toBeVisible();
  await expect(page.frameLocator('#root iframe').getByRole('img')).toBeVisible();

  expect(deferredRequests).toEqual([]);
});
