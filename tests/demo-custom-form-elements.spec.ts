/* eslint-disable no-await-in-loop -- study steps and key presses must run in order */
import { expect, Page, test } from '@playwright/test';
import { checkSavedAnswers } from './checkSavedAnswers';
import {
  advanceStudyStep,
  nextClick,
  openStudyFromLanding,
  readParticipantRecording,
  resetClientStudyState,
  waitForStudyEndMessage,
} from './utils';

const STUDY_ID = 'demo-custom-form-elements';

async function pickShape(page: Page, shape: string) {
  const button = page.locator('[data-question-id="shape"]').getByRole('button', { name: shape });
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

// Moves a color slider from its start to a value with the keyboard, one step per key press.
async function setSlider(page: Page, label: string, steps: number) {
  const slider = page.locator('[data-question-id="color"]').getByRole('slider', { name: label });
  await slider.focus();
  for (let step = 0; step < steps; step += 1) {
    await slider.press('ArrowRight');
  }
}

test('Form Elements links to the custom form elements demo in the current deployment', async ({ page }) => {
  await resetClientStudyState(page);
  await page.goto('/demo-form-elements/reviewer-Validate%20and%20Score');
  const link = page.getByRole('link', { name: 'Custom Form Elements demo', exact: true });
  await expect(link).toHaveAttribute('href', '../demo-custom-form-elements');
  await link.click();
  await expect(page.getByText(/build your own form elements/i)).toBeVisible();
});

test('custom form elements store shape, rating, color, time and points answers', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await resetClientStudyState(page);
  await openStudyFromLanding(page, 'Snippets', 'Custom Form Elements');
  await expect(page.getByText(/build your own form elements/i)).toBeVisible();

  await advanceStudyStep(page);
  await expect(page.getByText('Which shape does this object have?')).toBeVisible();
  await expect(page.locator('img[src$="pizza.svg"]')).toBeVisible();
  await expect(page.locator('[data-question-id="shape"]').getByRole('button', { name: 'Triangle' }))
    .toHaveAccessibleDescription(/slice of pizza/);
  await pickShape(page, 'Triangle');
  // The rating starts unanswered in the middle; one step right is "slightly happy".
  const fun = page.locator('[data-question-id="fun"]').getByRole('slider', { name: 'Fun' });
  await expect(fun).toHaveAttribute('aria-valuetext', 'Not rated yet');
  await fun.focus();
  await fun.press('ArrowRight');
  await expect(fun).toHaveAttribute('aria-valuetext', 'slightly happy');
  await expect(fun).toHaveText('🙂');

  await advanceStudyStep(page);
  await expect(page.getByText('Match this color as closely as you can.')).toBeVisible();
  await expect(page.locator('[data-question-id="color"]').getByRole('slider', { name: 'Hue' }))
    .toHaveAccessibleDescription(/vivid, warm orange/);
  const swatchLabel = page.locator('[data-question-id="color"]').getByText(/^(No color yet|#[0-9a-f]{6})$/);
  await expect(swatchLabel).toHaveText('No color yet');
  // The sliders start at hue 0, saturation 0, lightness 50; the target is hsl(28 85% 55%).
  await setSlider(page, 'Hue', 28);
  await expect(page.locator('[data-question-id="color"]').getByRole('slider', { name: 'Hue' }))
    .toHaveAttribute('aria-valuetext', '28 degrees, orange');
  await setSlider(page, 'Saturation', 85);
  await setSlider(page, 'Lightness', 5);
  await expect(swatchLabel).toHaveText('#ee862b');
  // The trial gives feedback: Check Answer grades the color with the score function before Next.
  await page.getByRole('button', { name: 'Check Answer', exact: true }).click();
  await expect(page.getByText('You have answered the question correctly.')).toBeVisible();

  await advanceStudyStep(page);
  await expect(page.getByText('Set the dial to this time.')).toBeVisible();
  const dial = page.locator('[data-question-id="time"]').getByRole('slider', { name: 'Time' });
  await expect(dial).toHaveAccessibleDescription(/digital clock shows 4:30/);
  await expect(dial).toHaveAttribute('aria-valuetext', 'No hand position selected');
  // Click straight right of the center for 3:00, then step on to 4:30 with the keyboard.
  const box = await dial.boundingBox();
  if (!box) throw new Error('The clock dial has no bounding box');
  await page.mouse.click(box.x + box.width * 0.9, box.y + box.height / 2);
  await expect(dial).toHaveAttribute('aria-valuetext', 'Hand at 90 degrees clockwise from the top');
  await dial.focus();
  for (let step = 0; step < 6; step += 1) {
    await dial.press('ArrowRight');
  }
  await expect(dial).toHaveAttribute('aria-valuetext', 'Hand at 135 degrees clockwise from the top');

  // A points split: several inputs, one answer, and one validate that checks they add up to 100.
  await advanceStudyStep(page);
  const split = page.locator('[data-question-id="trust-points"]');
  await expect(split.getByText('Split 100 points across the factors.')).toBeVisible();
  await split.getByLabel('Data source', { exact: true }).fill('50');
  await split.getByLabel('Design', { exact: true }).fill('30');
  await nextClick(page);
  await expect(split.getByText('Assign all 100 points: 20 left.')).toBeVisible();
  await split.getByLabel('Author', { exact: true }).fill('20');
  await expect(split.getByText('All 100 points assigned.')).toBeVisible();

  await nextClick(page);
  await waitForStudyEndMessage(page);
  await checkSavedAnswers(page, STUDY_ID);

  await expect.poll(async () => (await readParticipantRecording(page, STUDY_ID, 'shape-pizza_1'))?.answer).toEqual({ shape: 'triangle', fun: 4 });
  await expect.poll(async () => (await readParticipantRecording(page, STUDY_ID, 'color-match_2'))?.answer)
    .toEqual({ color: { h: 28, s: 85, l: 55 } });
  await expect.poll(async () => (await readParticipantRecording(page, STUDY_ID, 'time-match_3'))?.answer).toEqual({ time: '4:30' });
  await expect.poll(async () => (await readParticipantRecording(page, STUDY_ID, 'points-split_4'))?.answer)
    .toEqual({ 'trust-points': { 'Data source': 50, Design: 30, Author: 20 } });
});
