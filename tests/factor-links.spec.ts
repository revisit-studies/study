import { expect, test } from '@playwright/test';
import { advanceStudyStep } from './utils';

test('launches a study with the between-subject factor selected on its card', async ({ page }) => {
  await page.goto('/?tab=snippets');
  const card = page.getByLabel('Snippets').locator('.mantine-Card-root').filter({
    has: page.getByText('Factors Demo: Stroop Test with Markdown', { exact: true }),
  });
  const selector = card.getByLabel('Study factor fontSize', { exact: true });
  await selector.click();
  await page.getByRole('option', { name: '48px', exact: true }).click();
  const go = card.getByRole('link', { name: 'Go to Study', exact: true });
  await expect(go).toHaveAttribute('href', '/demo-factors-markdown-stroop?fontSize=48px');
  await go.click();

  await expect(page.getByRole('heading', { name: 'Stroop Test with Factors', exact: true })).toBeVisible();
  const stimulus = page.getByRole('main').locator('p').filter({ has: page.locator('b'), hasText: /^(RED|YELLOW|GREEN|BLUE|BLACK)$/ });
  await advanceStudyStep(page, undefined, stimulus);
  await expect(stimulus).toHaveCSS('font-size', '48px');
});
