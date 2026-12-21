import { test, expect } from '@playwright/test';
import type { IndividualComponent, StudyConfig } from '../src/parser/types';
import type { StoredAnswer } from '../src/store/types';
import {
  advanceStudyStep, openStudyFromLanding, readParticipantRecording, readStoredValue, resetClientStudyState, waitForLiveFirstStep,
} from './utils';

const conditionalFallback: IndividualComponent = {
  type: 'questionnaire',
  hideNextButton: true,
  nextOnEnter: false,
  response: [{
    id: 'controller', type: 'shortText', prompt: 'Eligibility', default: 'no',
  }, {
    id: 'conditional',
    type: 'buttons',
    prompt: 'Eligible choice',
    options: ['A', 'B'],
    default: 'B',
    autoAdvanceToNextStep: true,
    visibleIf: { responseId: 'controller', comparison: 'equals', value: 'yes' },
  }],
};

test('a mapped key auto-advances and the locked answer remains resumable after Previous', async ({ page }) => {
  await resetClientStudyState(page);
  await openStudyFromLanding(page, 'Tests', 'Test Keymapper');

  const leftOption = page.getByRole('radio', { name: /Left \(J\)/ });
  await expect(leftOption).toBeVisible();
  await expect(page.getByTestId('study-interface')).toHaveAttribute('aria-busy', 'false');
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeVisible();

  await advanceStudyStep(page, () => page.keyboard.press('j'), page.getByRole('radio', { name: 'A', exact: true }));
  await expect(page.getByRole('radio', { name: 'A', exact: true })).toBeVisible();

  await advanceStudyStep(page, () => page.getByRole('button', { name: 'Previous', exact: true }).click(), leftOption);

  await expect(leftOption).toBeChecked();
  await expect(leftOption).toBeDisabled();
  const nextButton = page.getByRole('button', { name: 'Next', exact: true });
  await expect(nextButton).toBeVisible();
  await expect(nextButton).toBeEnabled();
  await advanceStudyStep(page, () => nextButton.click(), page.getByRole('radio', { name: 'A', exact: true }));
  await expect(page.getByRole('radio', { name: 'A', exact: true })).toBeVisible();

  await page.getByRole('radio', { name: 'A', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(leftOption).toBeChecked();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'A', exact: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'A', exact: true })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);
  await advanceStudyStep(page, () => page.getByRole('radio', { name: 'B', exact: true }).click(), page.getByRole('radio', { name: /First \(1\)/ }));
  await expect(page.getByRole('radio', { name: /First \(1\)/ })).toBeVisible();
});

test('mapped ArrowLeft still selects its option when another radio card is focused', async ({ page }) => {
  await resetClientStudyState(page);
  await openStudyFromLanding(page, 'Tests', 'Test Keymapper');

  const firstOption = page.getByRole('radio', { name: /Left \(J\)/ });
  await expect(firstOption).toBeVisible();
  await expect(page.getByTestId('study-interface')).toHaveAttribute('aria-busy', 'false');
  await advanceStudyStep(page, () => page.keyboard.press('j'), page.getByRole('radio', { name: 'A', exact: true }));
  await expect(page.getByText('Change your answer before it advances', { exact: true })).toBeVisible();
  await advanceStudyStep(page, () => page.getByRole('radio', { name: 'A', exact: true }).click(), page.getByText('Required before continuing', { exact: true }));

  await expect(page.getByText('Required before continuing', { exact: true })).toBeVisible();
  await advanceStudyStep(page, async () => {
    await page.getByRole('textbox').fill('ready');
    await page.getByRole('radio', { name: /First \(1\)/ }).click();
  }, page.getByText('What is 7 × 8?', { exact: true }));

  await expect(page.getByText('What is 7 × 8?', { exact: true })).toBeVisible();
  await advanceStudyStep(page, () => page.getByRole('radio', { name: /56/ }).click(), page.getByRole('radio', { name: 'Left', exact: true }));

  const leftOption = page.getByRole('radio', { name: 'Left' });
  const rightOption = page.getByRole('radio', { name: 'Right' });
  await expect(leftOption).toBeVisible();
  await rightOption.focus();
  await page.keyboard.press('ArrowLeft');

  await expect(leftOption).toBeChecked();
  await expect(rightOption).not.toBeChecked();
});

test('fallback Next navigates once on double-click and works after Previous', async ({ page }) => {
  await resetClientStudyState(page);
  await page.route('**/test-keymapping/config.json', async (route) => {
    const response = await route.fetch();
    const config = await response.json() as StudyConfig;
    config.components = {
      fallback: conditionalFallback,
      confirmation: {
        type: 'questionnaire',
        previousButton: true,
        response: [{ id: 'confirmation', type: 'textOnly', prompt: 'Fallback submission complete.' }],
      },
    };
    config.sequence = { order: 'fixed', components: ['fallback', 'confirmation'] };
    await route.fulfill({ response, json: config });
  });
  await page.goto('/test-keymapping');
  await waitForLiveFirstStep(page);

  const controller = page.getByRole('textbox', { name: /Eligibility/ });
  const next = page.getByRole('button', { name: 'Next', exact: true });
  const confirmation = page.getByText('Fallback submission complete.', { exact: true });
  await expect(controller).toHaveValue('no');
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(next).toBeEnabled();
  const initialHistoryLength = await page.evaluate(() => window.history.length);

  await advanceStudyStep(page, () => next.dblclick(), confirmation);
  expect(await page.evaluate(() => window.history.length)).toBe(initialHistoryLength + 1);
  await expect.poll(async () => (await readParticipantRecording(page, 'test-keymapping', 'fallback_0'))?.answer).toEqual({ controller: 'no' });

  await advanceStudyStep(page, () => page.getByRole('button', { name: 'Previous', exact: true }).click(), controller);
  await advanceStudyStep(page, () => next.click(), confirmation);
  expect(await page.evaluate(() => window.history.length)).toBe(initialHistoryLength + 3);
});

test('fallback Next counts a double-click as one training attempt', async ({ page }) => {
  await resetClientStudyState(page);
  await page.route('**/test-keymapping/config.json', async (route) => {
    const response = await route.fetch();
    const config = await response.json() as StudyConfig;
    config.components = {
      fallback: {
        ...conditionalFallback,
        hideCheckAnswerButton: true,
        provideFeedback: true,
        allowFailedTraining: false,
        trainingAttempts: 3,
        correctAnswer: [{ id: 'controller', answer: 'right' }, { id: 'conditional', answer: 'A' }],
      },
    };
    config.sequence = { order: 'fixed', components: ['fallback'] };
    await route.fulfill({ response, json: config });
  });
  await page.goto('/test-keymapping');
  await waitForLiveFirstStep(page);

  const controller = page.getByRole('textbox', { name: /Eligibility/ });
  const next = page.getByRole('button', { name: 'Next', exact: true });
  await expect(controller).toHaveValue('no');
  await expect(page.getByRole('radio')).toHaveCount(0);
  await next.click();
  await expect(page.getByText('Please try again. You have 2 attempts left.')).toBeVisible();

  await controller.fill('still no');
  await next.dblclick();
  await expect(page.getByText('Please try again. You have 1 attempt left.')).toBeVisible();
  await expect(controller).toBeEnabled();

  const participantId = await readStoredValue<string>(page, 'dev-test-keymapping/currentParticipantId');
  const key = `dev-test-keymapping/participants/${participantId}_participantData`;
  await expect.poll(async () => {
    const participant = await readStoredValue<{ answers: Record<string, StoredAnswer> }>(page, key);
    const saved = participant?.answers.fallback_0;
    return { attemptsUsed: saved?.checkAnswer?.attemptsUsed, incorrect: saved?.incorrectAnswers?.controller?.value };
  }).toEqual({ attemptsUsed: 2, incorrect: ['no', 'still no'] });

  // A separate keyboard activation can deliberately grade the same answer again.
  await next.press('Enter');
  await expect(page.getByText(/you are not eligible to participate/i)).toBeVisible({ timeout: 15000 });
});
