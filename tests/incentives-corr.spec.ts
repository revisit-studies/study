/* eslint-disable no-await-in-loop */
import { expect, Page, test } from '@playwright/test';
import {
  advanceStudyStep,
  nextClick,
  openStudyFromLanding,
  readStoredValue,
  resetClientStudyState,
} from './utils';

type RecordedAnswer = { answer: Record<string, unknown>; endTime: number };

async function readCompletedAnswers(page: Page) {
  const studyId = 'dev-incentives-corr';
  const participantId = await readStoredValue<string>(page, `${studyId}/currentParticipantId`);
  const participant = await readStoredValue<{ answers: Record<string, RecordedAnswer> }>(
    page,
    `${studyId}/participants/${participantId}_participantData`,
  );
  return Object.values(participant?.answers ?? {}).filter(({ endTime }) => endTime > 0);
}

test('correlation trials accept intentional choices and persist matching response IDs', async ({ page }) => {
  test.setTimeout(120000);
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await resetClientStudyState(page);
  await openStudyFromLanding(page, 'Example Studies', 'Correlation Judgements using Visualization');
  await expect(page.getByTestId('study-interface')).toHaveAttribute('aria-busy', 'false', { timeout: 30000 });
  await advanceStudyStep(page);
  await page.getByRole('radio', { name: 'Yes', exact: true }).check();
  await advanceStudyStep(page);
  await expect(page.getByRole('heading', { name: 'Tutorial', exact: true })).toBeVisible();
  await advanceStudyStep(page);

  const frame = page.frameLocator('#root iframe');
  const next = page.getByRole('button', { name: 'Next', exact: true });
  const expectedPractice: Record<string, unknown>[] = [];
  const replayPaths: { path: string; practice: boolean }[] = [];

  for (let trialIndex = 0; trialIndex < 9; trialIndex += 1) {
    await expect(frame.locator('#stimuli-left')).toHaveAttribute('src', /training\/.*\.jpg$/);
    if (trialIndex === 0) {
      replayPaths.push({ path: new URL(page.url()).pathname, practice: true });
    }
    const leftSource = await frame.locator('#stimuli-left').getAttribute('src');
    const rightSource = await frame.locator('#stimuli-right').getAttribute('src');
    const corrLeft = Number(leftSource?.match(/-r1-([\d.]+)-/)?.[1]);
    const corrRight = Number(rightSource?.match(/-r2-([\d.]+)-/)?.[1]);
    expect(Number.isFinite(corrLeft) && Number.isFinite(corrRight)).toBe(true);
    const correct = corrLeft > corrRight ? 'left' : 'right';
    const isCorrect = trialIndex !== 1;
    const selected = isCorrect ? correct : (correct === 'left' ? 'right' : 'left');

    if (trialIndex === 1) {
      await frame.locator('.questionPrompt').click();
      for (const key of ['Tab', 'a', 'ArrowUp', 'ArrowDown', 'Shift+ArrowLeft']) {
        await frame.getByRole('button', { name: 'A', exact: true }).press(key);
      }
      await frame.locator('body').dispatchEvent('keydown', { key: 'ArrowRight', repeat: true });
      await next.click();
      await expect(page.getByText('Please finish the embedded activity to continue.', { exact: true })).toBeVisible();
      await expect(frame.getByRole('status')).toBeEmpty();
      await frame.getByRole('button', { name: selected === 'left' ? 'A' : 'B', exact: true }).click();
    } else {
      await page.keyboard.press(selected === 'left' ? 'ArrowLeft' : 'ArrowRight');
    }
    await expect(frame.getByRole('status')).toHaveText(`${isCorrect ? 'Correct' : 'Incorrect'} — A is ${corrLeft}, B is ${corrRight}`);
    await expect(next).toBeEnabled();
    await frame.locator(`#stimuli-${selected === 'left' ? 'right' : 'left'}`).click();
    await frame.locator('body').dispatchEvent('keydown', { key: selected === 'left' ? 'ArrowRight' : 'ArrowLeft' });
    expectedPractice.push({
      training: isCorrect, selected, corrLeft, corrRight,
    });
    const previousFrame = await page.locator('#root iframe').elementHandle();
    await nextClick(page);
    await previousFrame?.waitForElementState('hidden');
  }

  await expect.poll(async () => (await readCompletedAnswers(page))
    .filter(({ answer }) => typeof answer.training === 'boolean')
    .map(({ answer }) => answer)).toEqual(expectedPractice.map((answer) => expect.objectContaining(answer)));
  await nextClick(page);

  const expectedTest: Record<string, unknown>[] = [];
  for (let trialIndex = 0; trialIndex < 2; trialIndex += 1) {
    await expect(frame.locator('#stimuli-left')).toHaveAttribute('src', /stimuli\/.*\.jpg$/);
    for (const key of ['x', 'ArrowUp', 'ArrowDown', 'Control+ArrowRight']) {
      await page.keyboard.press(key);
    }
    await expect(frame.getByRole('button', { name: 'A', exact: true })).toBeEnabled();
    if (trialIndex === 0) {
      replayPaths.push({ path: new URL(page.url()).pathname, practice: false });
    }
    const leftSource = await frame.locator('#stimuli-left').getAttribute('src');
    const correct = leftSource?.includes('-r2-') ? 'left' : 'right';
    const isCorrect = trialIndex === 1;
    const selected = isCorrect ? correct : (correct === 'left' ? 'right' : 'left');
    await page.keyboard.press(selected === 'left' ? 'ArrowLeft' : 'ArrowRight');
    await expect(frame.getByRole('button', { name: 'A', exact: true })).toBeDisabled();
    await expect(next).toBeEnabled();
    await frame.locator(`#stimuli-${selected === 'left' ? 'right' : 'left'}`).click();
    const previousFrame = await page.locator('#root iframe').elementHandle();
    await nextClick(page);
    await previousFrame?.waitForElementState('hidden');
    expectedTest.push({ test: isCorrect, selected });
  }
  await expect(frame.locator('#stimuli-left')).toHaveAttribute('src', /stimuli\/.*\.jpg$/);
  await expect.poll(async () => (await readCompletedAnswers(page))
    .filter(({ answer }) => typeof answer.test === 'boolean')
    .map(({ answer }) => answer)).toEqual(expectedTest.map((answer) => expect.objectContaining(answer)));
  const participantId = await readStoredValue<string>(page, 'dev-incentives-corr/currentParticipantId');
  expect(participantId).toBeTruthy();
  const participantKey = `dev-incentives-corr/participants/${participantId}_participantData`;
  const participantBeforeReplay = await readStoredValue(page, participantKey);
  for (const { path, practice } of replayPaths) {
    await page.goto(`${path}?participantId=${participantId}&revisitPageId=e2e-correlation-replay`);
    await expect(page.locator('#root iframe')).toHaveAttribute('inert', '');
    await expect(frame.locator('#stimuli-left')).toHaveAttribute('src', practice ? /training\/.*\.jpg$/ : /stimuli\/.*\.jpg$/);
    const leftButton = frame.getByRole('button', { name: 'A', exact: true });
    await expect(leftButton).not.toBeFocused();
    await expect(page.locator('#root iframe')).not.toBeFocused();
    for (const forceFocus of [false, true]) {
      if (forceFocus) {
        await leftButton.evaluate((button) => button.focus());
        await expect(leftButton).toBeFocused();
      }
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowRight');
      await expect(leftButton).toBeEnabled();
      await expect(frame.getByRole('button', { name: 'B', exact: true })).toBeEnabled();
      await expect(frame.getByRole('status')).toBeEmpty();
      expect(await readStoredValue(page, participantKey)).toEqual(participantBeforeReplay);
    }
  }
  expect(pageErrors).toEqual([]);
});
