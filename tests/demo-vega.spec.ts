/* eslint-disable no-await-in-loop */
import { expect, test } from '@playwright/test';
import {
  nextClick,
  readParticipantRecording,
  readStoredValue,
  resetClientStudyState,
  seekReplay,
  waitForStudyEndMessage,
} from './utils';

test('Test vega component with reactive response', async ({ page }) => {
  await resetClientStudyState(page);
  await page.goto('/demo-vega');

  await expect(page.getByRole('heading', { name: 'Vega Stimuli Demo' })).toBeVisible();
  await expect(page.getByText(/demo study.*stimuli.*vega/i)).toBeVisible();

  await nextClick(page);

  await expect(page.getByText('Click on the bar with the highest value.')).toBeVisible();

  const nextButton = page.getByRole('button', { name: 'Next', exact: true });
  await expect(nextButton).toBeEnabled();

  const firstSelectedAnswer = page.locator('[class*="mantine-InputWrapper-root"]').filter({ hasText: 'You selected:' }).locator('li').first();
  const firstChart = page.locator('main .vega-embed:visible canvas.marks').first();
  await expect(firstChart).toBeVisible();

  // Get the dimensions of the first chart to calculate click positions
  const firstBox = await firstChart.boundingBox();
  expect(firstBox).not.toBeNull();
  const firstWidth = firstBox!.width;
  const firstHeight = firstBox!.height;

  // Vega renders on canvas, so try a grid of clicks until any answer is selected.
  const firstChartPositions = [];
  for (let x = 12; x <= Math.floor(firstWidth) - 12; x += 16) {
    for (let y = 12; y <= Math.floor(firstHeight) - 12; y += 16) {
      firstChartPositions.push({ x, y });
    }
  }
  for (let x = 20; x <= Math.floor(firstWidth) - 20; x += 16) {
    for (let y = 20; y <= Math.floor(firstHeight) - 20; y += 16) {
      firstChartPositions.push({ x, y });
    }
  }

  let firstSelection = '';
  for (const position of firstChartPositions) {
    await firstChart.click({ position, force: true });
    if (await firstSelectedAnswer.count()) {
      firstSelection = (await firstSelectedAnswer.innerText()).trim();
      if (firstSelection.length > 0) {
        break;
      }
    }
  }

  expect(firstSelection.length).toBeGreaterThan(0);
  await expect(firstSelectedAnswer).toBeVisible();

  const firstConfidenceSlider = page.getByRole('slider').first();
  await firstConfidenceSlider.focus();
  await firstConfidenceSlider.press('ArrowRight');

  await expect(nextButton).toBeEnabled();
  await nextClick(page);

  await expect(page.getByText('Select the movie with the highest Worldwide Gross.')).toBeVisible();
  const replayPath = new URL(page.url()).pathname;

  const fieldSelects = page.locator('main select');
  await expect(fieldSelects.nth(0)).toBeVisible();
  await fieldSelects.nth(0).selectOption({ label: 'US Gross' });
  await expect(fieldSelects.nth(0)).toHaveValue('US Gross');
  await fieldSelects.nth(1).selectOption({ label: 'Worldwide Gross' });
  await expect(fieldSelects.nth(1)).toHaveValue('Worldwide Gross');

  // Get the dimensions of the second chart to calculate click positions
  const secondChart = page.locator('main .vega-embed:visible canvas.marks').first();
  await expect(secondChart).toBeVisible();
  const secondBox = await secondChart.boundingBox();
  expect(secondBox).not.toBeNull();
  const secondWidth = secondBox!.width;
  const secondHeight = secondBox!.height;

  // Vega renders on canvas, so try a grid of clicks until any answer is selected.
  const pointPositions = [];
  for (let x = 15; x <= Math.floor(secondWidth) - 15; x += 18) {
    for (let y = 15; y <= Math.floor(secondHeight) - 15; y += 18) {
      pointPositions.push({ x, y });
    }
  }
  for (let x = 24; x <= Math.floor(secondWidth) - 24; x += 18) {
    for (let y = 24; y <= Math.floor(secondHeight) - 24; y += 18) {
      pointPositions.push({ x, y });
    }
  }

  const secondSelectedAnswer = page.locator('[class*="mantine-InputWrapper-root"]').filter({ hasText: 'You selected:' }).locator('li').first();
  let secondSelection = '';

  for (const position of pointPositions) {
    await secondChart.click({ position, force: true });
    if (await secondSelectedAnswer.count()) {
      secondSelection = (await secondSelectedAnswer.innerText()).trim();
      if (secondSelection.length > 0) {
        break;
      }
    }
  }

  expect(secondSelection.length).toBeGreaterThan(0);

  const secondConfidenceSlider = page.getByRole('slider').first();
  await secondConfidenceSlider.focus();
  await secondConfidenceSlider.press('ArrowRight');

  await expect(nextButton).toBeEnabled();
  await nextClick(page);

  await waitForStudyEndMessage(page);

  await expect.poll(async () => (
    await readParticipantRecording(page, 'demo-vega', 'vegademo2_2')
  )?.participantId ?? '', { timeout: 15000 }).not.toBe('');
  const recording = await readParticipantRecording(page, 'demo-vega', 'vegademo2_2');
  if (!recording) {
    throw new Error('No recorded Vega replay found');
  }

  const provenanceKey = `dev-demo-vega/provenance/${recording.participantId}_vegademo2_2`;
  await expect.poll(
    async () => await readStoredValue(page, provenanceKey),
    { timeout: 15000 },
  ).not.toBeNull();
  const provenanceBeforeReplay = await readStoredValue(page, provenanceKey);
  await page.goto(`${replayPath}?participantId=${recording.participantId}&revisitPageId=e2e-vega-replay`);

  const replaySelects = page.locator('main select');
  await expect(replaySelects).toHaveCount(2);
  await expect(page.getByTestId('task-provenance-baseline')).toHaveCount(1, { timeout: 15000 });
  await expect(replaySelects.nth(0)).toHaveValue('IMDB Rating', { timeout: 15000 });
  await expect(replaySelects.nth(1)).toHaveValue('Rotten Tomatoes Rating', { timeout: 15000 });
  await seekReplay(page, recording.startTime, recording.endTime, recording.endTime, async () => (
    await replaySelects.nth(0).inputValue() === 'US Gross'
    && await replaySelects.nth(1).inputValue() === 'Worldwide Gross'
  ));
  await expect(replaySelects.nth(0)).toHaveValue('US Gross', { timeout: 15000 });
  await expect(replaySelects.nth(1)).toHaveValue('Worldwide Gross', { timeout: 15000 });
  expect(await replaySelects.nth(0).evaluate((element) => element.closest('[inert]') !== null)).toBe(true);

  await seekReplay(page, recording.startTime, recording.endTime, recording.startTime, async () => (
    await replaySelects.nth(0).inputValue() === 'IMDB Rating'
    && await replaySelects.nth(1).inputValue() === 'Rotten Tomatoes Rating'
  ));
  await expect(replaySelects.nth(0)).toHaveValue('IMDB Rating', { timeout: 15000 });
  await expect(replaySelects.nth(1)).toHaveValue('Rotten Tomatoes Rating', { timeout: 15000 });

  await seekReplay(page, recording.startTime, recording.endTime, recording.endTime, async () => (
    await replaySelects.nth(0).inputValue() === 'US Gross'
    && await replaySelects.nth(1).inputValue() === 'Worldwide Gross'
  ));
  await expect(replaySelects.nth(0)).toHaveValue('US Gross', { timeout: 15000 });
  await expect(replaySelects.nth(1)).toHaveValue('Worldwide Gross', { timeout: 15000 });
  expect(await readStoredValue(page, provenanceKey)).toEqual(provenanceBeforeReplay);
});

test('Vega Previous restores and keeps chart selections and confidence edits', async ({ page }) => {
  await resetClientStudyState(page);
  await page.goto('/demo-vega');
  await nextClick(page);
  const chart = page.locator('main .vega-embed:visible canvas.marks').first();
  const selected = page.locator('[class*="mantine-InputWrapper-root"]').filter({ hasText: 'You selected:' }).locator('li').first();
  const confidence = page.getByRole('slider').first();
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeEnabled();
  await expect(chart).toBeVisible();
  const bounds = await chart.boundingBox();
  if (!bounds) throw new Error('Vega bar chart has no bounds');
  await chart.click({ position: { x: bounds.width * 0.46, y: bounds.height * 0.45 } });
  await expect(selected).toHaveText('D');
  await confidence.press('Home');
  await confidence.press('ArrowRight');
  await expect(confidence).toHaveAttribute('aria-valuenow', '1');
  await nextClick(page);
  await expect(page.getByText('Select the movie with the highest Worldwide Gross.')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(selected).toHaveText('D');
  await expect(confidence).toHaveAttribute('aria-valuenow', '1');

  await chart.click({ position: { x: bounds.width * 0.575, y: bounds.height * 0.45 } });
  await expect(selected).toHaveText('E');
  await confidence.press('End');
  await expect(confidence).toHaveAttribute('aria-valuenow', '100');
  await nextClick(page);
  await expect(page.getByText('Select the movie with the highest Worldwide Gross.')).toBeVisible();
  await page.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(selected).toHaveText('E');
  await expect(confidence).toHaveAttribute('aria-valuenow', '100');
});

test('offers a reload when the Vega stimulus code fails to download', async ({ page }) => {
  const vegaControllerModule = /\/VegaController[.-][^/]*$/;
  await page.route(vegaControllerModule, (route) => route.abort('failed'));

  await page.goto('/demo-vega');
  await expect(page.getByRole('heading', { name: 'Vega Stimuli Demo' })).toBeVisible();
  await nextClick(page);

  const alert = page.getByRole('alert').filter({ has: page.getByRole('heading', { name: 'ReVISit could not load' }) });
  await expect(alert).toBeVisible();

  await page.unroute(vegaControllerModule);
  await alert.getByRole('button', { name: 'Reload' }).click();

  await expect(page.getByText('Click on the bar with the highest value.')).toBeVisible();
  await expect(page.locator('main .vega-embed:visible canvas.marks').first()).toBeVisible();
  await expect(alert).toHaveCount(0);
});

test('keeps Next disabled while the Vega stimulus code downloads', async ({ page }) => {
  let releaseVegaController: () => void = () => {};
  const vegaControllerReleased = new Promise<void>((resolve) => { releaseVegaController = resolve; });
  await page.route(/\/VegaController[.-][^/]*$/, async (route) => {
    await vegaControllerReleased;
    await route.continue();
  });

  await page.goto('/demo-vega');
  await expect(page.getByRole('heading', { name: 'Vega Stimuli Demo' })).toBeVisible();
  await nextClick(page);

  const nextButton = page.getByRole('button', { name: 'Next', exact: true });
  await expect(page.getByRole('main').getByLabel('Loading')).toBeVisible();
  await expect(nextButton).toBeDisabled();

  releaseVegaController();
  await expect(page.locator('main .vega-embed:visible canvas.marks').first()).toBeVisible();
  await expect(nextButton).toBeEnabled();
});
