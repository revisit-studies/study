import { expect, test } from '@playwright/test';
import { nextClick } from './utils';

test('loads a study from a YAML config', async ({ page }) => {
  const yamlParserRequests: string[] = [];
  page.on('request', (request) => {
    if (/\/node_modules\/\.vite\/deps\/yaml[.-]|\/browser-[^/]+\.js$/.test(new URL(request.url()).pathname)) {
      yamlParserRequests.push(request.url());
    }
  });

  await page.goto('/demo-yaml');

  await expect(page.getByText(/example study to show how to use YAML/i)).toBeVisible();
  await expect.poll(() => yamlParserRequests.length).toBeGreaterThan(0);

  await nextClick(page);
  await expect(page.getByText('How many bars have a value greater than 1?')).toBeVisible();
  await expect(page.frameLocator('#root iframe').getByRole('img')).toBeVisible();
});
