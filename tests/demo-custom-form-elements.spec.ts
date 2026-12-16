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

test('custom form elements store shape and color answers', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await resetClientStudyState(page);
  await openStudyFromLanding(page, 'Snippets', 'Custom Form Elements');
  await expect(page.getByText(/build your own form elements/i)).toBeVisible();

  const trials = [
    { image: 'pizza', shape: 'Triangle' },
    { image: 'clock', shape: 'Circle' },
    { image: 'gift', shape: 'Square' },
  ];
  for (const { image, shape } of trials) {
    await advanceStudyStep(page);
    await expect(page.getByText('Which shape does this object have?')).toBeVisible();
    await expect(page.locator(`img[src$="${image}.svg"]`)).toBeVisible();
    await pickShape(page, shape);
  }

  await advanceStudyStep(page);
  await expect(page.getByText('Match this color as closely as you can.')).toBeVisible();
  const swatchLabel = page.locator('[data-question-id="color"]').getByText(/^(No color yet|#[0-9a-f]{6})$/);
  await expect(swatchLabel).toHaveText('No color yet');
  // The sliders start at hue 0, saturation 0, lightness 50; the target is hsl(28 85% 55%).
  await setSlider(page, 'Hue', 28);
  await setSlider(page, 'Saturation', 85);
  await setSlider(page, 'Lightness', 5);
  await expect(swatchLabel).toHaveText('#ee862b');

  await nextClick(page);
  await waitForStudyEndMessage(page);
  await checkSavedAnswers(page, STUDY_ID);

  await expect.poll(async () => (await readParticipantRecording(page, STUDY_ID, 'shape-pizza_1'))?.answer).toEqual({ shape: 'triangle' });
  await expect.poll(async () => (await readParticipantRecording(page, STUDY_ID, 'shape-gift_3'))?.answer).toEqual({ shape: 'square' });
  await expect.poll(async () => (await readParticipantRecording(page, STUDY_ID, 'color-match_4'))?.answer)
    .toEqual({ color: { h: 28, s: 85, l: 55 } });
});
