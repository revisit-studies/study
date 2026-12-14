import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { readStoredValue } from './utils';

test('downloads selected study configs as a zip, loading the zip code on demand', async ({ page }, testInfo) => {
  const zipModuleRequests: string[] = [];
  page.on('request', (request) => {
    if (/\/node_modules\/\.vite\/deps\/jszip[.-]|\/jszip[^/]*\.js$/.test(new URL(request.url()).pathname)) {
      zipModuleRequests.push(request.url());
    }
  });

  // A participant session stores the config the analysis page lists.
  await page.goto('/demo-html');
  await expect(page.getByTestId('study-interface')).toHaveAttribute('aria-busy', 'false', { timeout: 30000 });
  await expect.poll(async () => {
    const assignments = await readStoredValue<Record<string, { timestamp: number }>>(page, 'dev-demo-html/sequenceAssignment');
    return Object.values(assignments ?? {}).some(({ timestamp }) => timestamp > 0);
  }, { timeout: 15000 }).toBe(true);

  await page.goto('/analysis/stats/demo-html/config');
  const configPanel = page.getByRole('tabpanel', { name: 'Config', exact: true });
  const rowCheckbox = configPanel.getByRole('checkbox', { name: 'Toggle select row' }).first();
  await expect(rowCheckbox).toBeVisible({ timeout: 15000 });
  expect(zipModuleRequests).toEqual([]);

  await rowCheckbox.check();
  const downloadPromise = page.waitForEvent('download');
  await configPanel.getByRole('button', { name: 'Download Config (1)' }).click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toBe('demo-html_config.zip');
  const zipPath = testInfo.outputPath('configs.zip');
  await download.saveAs(zipPath);
  const zip = await readFile(zipPath);
  // Zip local file header signature.
  expect(zip.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  await expect.poll(() => zipModuleRequests.length).toBeGreaterThan(0);
});
