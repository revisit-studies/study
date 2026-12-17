import { test, expect } from '@playwright/test';
import {
  advanceStudyStep,
  openStudyFromLanding,
  resetClientStudyState,
  waitForStudyEndMessage,
} from './utils';

test('component inspector highlights the active question and stimulus, and supports keyboard controls', async ({ page }) => {
  await page.setViewportSize({
    width: 1200,
    height: 800,
  });

  await resetClientStudyState(page);
  await openStudyFromLanding(page, 'Snippets', 'HTML as a Stimulus');

  const browseComponentsTab = page.getByRole('tab', { name: 'Browse Components' });
  await expect(browseComponentsTab).toBeVisible();
  await browseComponentsTab.click();

  await page.getByLabel('Browse Components').locator('a').filter({ hasText: 'bar-chart-1' }).click();
  const iframe = page.frameLocator('iframe').getByRole('img');
  await expect(iframe).toBeVisible();
  // Hover the response's own config block; the Correct Answer section also names selected-bar but has no highlight.
  const responseConfig = page.getByTestId('component-inspector').getByText(/"type": "reactive"/);
  const question = page.locator('[data-question-id="selected-bar"]');
  const stimulus = page.locator('.stimulus#bar-chart-1');
  await expect(question).toBeVisible();
  await expect(stimulus).toBeVisible();
  const originalQuestionOutline = await question.evaluate((element) => (element as HTMLElement).style.outline);
  const originalStimulusOutline = await stimulus.evaluate((element) => (element as HTMLElement).style.outline);
  await responseConfig.hover();
  await expect.poll(() => question.evaluate((element) => (element as HTMLElement).style.outline)).toContain('var(--mantine-color-blue-5)');
  await expect.poll(() => stimulus.evaluate((element) => (element as HTMLElement).style.outline)).toContain('var(--mantine-color-blue-5)');
  await page.mouse.move(0, 0);
  await expect.poll(() => question.evaluate((element) => (element as HTMLElement).style.outline)).toBe(originalQuestionOutline);
  await expect.poll(() => stimulus.evaluate((element) => (element as HTMLElement).style.outline)).toBe(originalStimulusOutline);

  const componentDetails = page.getByRole('button', { name: 'Component details' });
  await expect(componentDetails).toHaveAttribute('aria-expanded', 'true');
  const panelBounds = await page.getByRole('tabpanel', { name: 'Browse Components' }).boundingBox();
  const inspectorBounds = await page.getByTestId('component-inspector').boundingBox();
  expect(panelBounds).not.toBeNull();
  expect(inspectorBounds).not.toBeNull();
  expect(Math.abs((panelBounds!.y + panelBounds!.height) - (inspectorBounds!.y + inspectorBounds!.height))).toBeLessThan(40);

  await componentDetails.focus();
  await expect(componentDetails).toBeFocused();
  await componentDetails.press('Enter');
  await expect(componentDetails).toHaveAttribute('aria-expanded', 'false');

  await page.getByLabel('Browse Components').locator('a').filter({ hasText: 'introduction' }).click();
  const updatedDetails = page.getByRole('button', { name: 'Component details' });
  await expect(updatedDetails).toHaveAttribute('aria-expanded', 'false');
  await updatedDetails.focus();
  await updatedDetails.press('Enter');
  await expect(updatedDetails).toHaveAttribute('aria-expanded', 'true');
  const parametersSection = page.getByRole('button', { name: 'Parameters' });
  const responsesSection = page.getByRole('button', { name: 'Responses' });
  const correctAnswerSection = page.getByRole('button', { name: 'Correct Answer' });
  await expect(parametersSection).toHaveAttribute('aria-expanded', 'true');
  await expect(responsesSection).toHaveAttribute('aria-expanded', 'true');
  await expect(correctAnswerSection).toHaveAttribute('aria-expanded', 'true');
  await responsesSection.focus();
  await responsesSection.press('Space');
  await expect(responsesSection).toHaveAttribute('aria-expanded', 'false');
  await responsesSection.press('Space');
  await expect(responsesSection).toHaveAttribute('aria-expanded', 'true');
  const introText = page.getByText(/example study.*embed html elements/i);
  await expect(introText).toBeVisible();

  const participantViewTab = page.getByRole('tab', { name: 'Participant View' });
  await expect(participantViewTab).toBeVisible();
  await participantViewTab.click();

  await page.getByLabel('Participant View').locator('a').filter({ hasText: 'end' }).click();
  await waitForStudyEndMessage(page);
});

test('component inspector and component list scroll independently', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await resetClientStudyState(page);
  await openStudyFromLanding(page, 'Snippets', 'Form Elements Demo');
  await page.getByRole('tab', { name: 'Browse Components' }).click();
  await page.getByLabel('Browse Components').locator('a').filter({ hasText: /^Form Elements$/ }).click();

  const inspector = page.getByTestId('component-inspector');
  await expect(inspector).toBeVisible();
  const list = inspector.locator('xpath=..').locator(':scope > div').first();
  const listBefore = await list.evaluate((element) => (element as HTMLElement).scrollTop);
  await inspector.hover({ position: { x: 30, y: 170 } });
  await page.mouse.wheel(0, 250);
  await expect.poll(() => inspector.evaluate((element) => Array.from(element.querySelectorAll<HTMLElement>('*'))
    .some((child) => child.scrollTop > 0))).toBe(true);
  expect(await list.evaluate((element) => (element as HTMLElement).scrollTop)).toBe(listBefore);

  await list.hover({ position: { x: 30, y: 30 } });
  const inspectorScrollTops = await inspector.evaluate((element) => Array.from(element.querySelectorAll<HTMLElement>('*'))
    .map((child) => child.scrollTop));
  await page.mouse.wheel(0, 250);
  await expect.poll(() => list.evaluate((element) => (element as HTMLElement).scrollTop)).toBeGreaterThan(listBefore);
  expect(await inspector.evaluate((element) => Array.from(element.querySelectorAll<HTMLElement>('*'))
    .map((child) => child.scrollTop))).toEqual(inspectorScrollTops);
});

test('analysis trial inspector is anchored to the bottom of its sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await resetClientStudyState(page);
  await openStudyFromLanding(page, 'Snippets', 'HTML as a Stimulus');
  await advanceStudyStep(page);
  const bars = page.frameLocator('#root iframe').locator('rect.bar');
  await bars.nth(3).click();
  await expect(page.getByRole('main').getByText('1.3', { exact: true })).toBeVisible();
  await advanceStudyStep(page);
  await bars.nth(6).click();
  await expect(page.getByRole('main').getByText('-0.3', { exact: true })).toBeVisible();
  await page.locator('[data-question-id="majority"]').getByRole('radio', { name: 'Positive' }).check();
  await advanceStudyStep(page);
  await expect(page.locator('.stimulus#external-website')).toBeVisible();
  await page.locator('#largest-increase').getByRole('combobox').click();
  await page.getByRole('option', { name: 'Solar', exact: true }).click();
  await advanceStudyStep(page);
  await waitForStudyEndMessage(page);

  await page.goto('/analysis/stats/demo-html/stats/bar-chart-1');
  const inspector = page.getByTestId('component-inspector');
  await expect(inspector).toBeVisible();
  const statsSidebar = inspector.locator('xpath=../..');
  const sidebarBounds = await statsSidebar.boundingBox();
  const inspectorBounds = await inspector.boundingBox();
  expect(sidebarBounds).not.toBeNull();
  expect(inspectorBounds).not.toBeNull();
  expect(Math.abs((sidebarBounds!.y + sidebarBounds!.height) - (inspectorBounds!.y + inspectorBounds!.height))).toBeLessThan(8);
});
