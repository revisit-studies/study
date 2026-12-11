import { expect, test } from '@playwright/test';

test('shows a new participant the static first page before startup finishes, then hands it off', async ({ page }) => {
  let releaseModule!: () => void;
  const moduleReleased = new Promise<void>((resolve) => { releaseModule = resolve; });
  await page.route('**/demo-html/config.json', async (route) => {
    const config = await (await route.fetch()).json();
    config.components = {
      introduction: { type: 'markdown', path: 'demo-html/assets/introduction.md', response: [] },
      trial: { type: 'react-component', path: 'test-step-logic/Example.tsx', response: [] },
    };
    config.sequence = { order: 'fixed', components: ['introduction', 'trial'] };
    await route.fulfill({ json: config });
  });
  await page.route('**/demo-html/assets/introduction.md', (route) => route.fulfill({
    contentType: 'text/markdown', body: '# Startup preview',
  }));
  // Startup waits for the study's code after the participant joins, so holding it keeps startup blocked.
  await page.route('**/src/public/test-step-logic/Example.tsx*', async (route) => {
    await moduleReleased;
    await route.continue();
  });

  try {
    await page.goto('/demo-html', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Startup preview', { exact: true })).toBeVisible();
    await expect(page.getByText('Preparing your study…')).toBeVisible();
    await expect(page.getByTestId('study-interface')).toHaveAttribute('inert', '');
    await expect(page.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);

    // A click while startup is blocked is acknowledged instead of silently ignored.
    await page.mouse.click(10, 10);
    await expect(page.getByText('Almost ready. Next will unlock in a moment.')).toBeVisible();

    releaseModule();
    await expect(page.getByTestId('study-loading-barrier')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Startup preview' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeVisible();
  } finally {
    releaseModule();
  }
});
