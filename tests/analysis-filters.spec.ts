import { expect, test } from '@playwright/test';
import { readStoredValue } from './utils';

test('keeps participant filters and sorting on reload and resets them on a fresh visit', async ({ page }) => {
  await page.goto('/demo-html');
  await expect(page.getByTestId('study-interface')).toHaveAttribute('aria-busy', 'false', { timeout: 30000 });
  await expect.poll(async () => {
    const assignments = await readStoredValue<Record<string, { timestamp: number }>>(page, 'dev-demo-html/sequenceAssignment');
    return Object.values(assignments ?? {}).some(({ timestamp }) => timestamp > 0);
  }).toBe(true);
  await page.goto('/analysis/stats/demo-html/table');
  const table = page.getByRole('tabpanel', { name: 'Participant View', exact: true });
  const sort = table.getByRole('button', { name: 'Sort by ID ascending', exact: true });
  await expect(sort).toBeVisible({ timeout: 15000 });
  const rejected = page.getByRole('checkbox', { name: /^Rejected \(/ });
  await rejected.uncheck();
  await sort.click();
  await expect(table.getByRole('button', { name: 'Sorted by ID ascending', exact: true })).toBeVisible();
  await page.reload();
  await expect(table.getByRole('button', { name: 'Sorted by ID ascending', exact: true })).toBeVisible({ timeout: 15000 });
  await expect(rejected).not.toBeChecked();
  await table.getByRole('button', { name: 'Show/Hide search' }).click();
  const search = table.getByPlaceholder('Search');
  await expect(table.getByText('No results found')).not.toBeVisible();
  await search.fill('no-matching-participant');
  await expect(table.getByText('No results found')).toBeVisible();

  await page.reload();
  await expect(search).toHaveValue('no-matching-participant', { timeout: 15000 });
  await expect(rejected).not.toBeChecked();
  await expect(table.getByText('No results found')).toBeVisible();

  // A fresh navigation must reset the controls after a reloaded visit.
  await page.getByRole('link', { name: 'reVISit home' }).click();
  await expect(page).toHaveURL('/');
  await page.goto('/analysis/stats/demo-html/table');
  await expect(sort).toBeVisible({ timeout: 15000 });
  await expect(rejected).toBeChecked();
  await table.getByRole('button', { name: 'Show/Hide search' }).click();
  await expect(search).toHaveValue('');
});
