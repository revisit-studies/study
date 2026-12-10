import { expect, test } from '@playwright/test';

type StartupWindow = Window & { releaseStartupHash: () => void };

test('renders the static first page before participant sequence setup finishes', async ({ page }) => {
  await page.addInitScript(() => {
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    const pending = new Promise<void>((resolve) => { (window as StartupWindow).releaseStartupHash = resolve; });
    crypto.subtle.digest = async (algorithm, data) => {
      await pending;
      return digest(algorithm, data);
    };
  });
  await page.route('**/demo-html/config.json', async (route) => {
    const config = await (await route.fetch()).json();
    config.components = {
      introduction: { type: 'markdown', path: 'demo-html/assets/introduction.md', response: [] },
    };
    config.sequence = { order: 'fixed', components: ['introduction'] };
    await route.fulfill({ json: config });
  });
  await page.route('**/demo-html/assets/introduction.md', (route) => route.fulfill({
    contentType: 'text/markdown', body: '# Startup preview',
  }));

  try {
    await page.goto('/demo-html', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Startup preview', { exact: true })).toBeVisible();
    await expect(page.getByText('Preparing your study…')).toBeVisible();
    await expect(page.getByTestId('study-interface')).toHaveAttribute('inert', '');
    await expect(page.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);

    await page.evaluate(() => (window as StartupWindow).releaseStartupHash());
    await expect(page.getByTestId('study-loading-barrier')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Startup preview' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeVisible();
  } finally {
    await page.evaluate(() => (window as StartupWindow).releaseStartupHash());
  }
});
