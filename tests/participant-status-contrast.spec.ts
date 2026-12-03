import { expect, test } from '@playwright/test';
import { readStoredValue } from './utils';

for (const scheme of ['light', 'dark'] as const) {
  test(`participant status badges have readable text in ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.route('**/global.json', (route) => route.fulfill({
      json: { $schema: '', configsList: ['demo-html'], configs: { 'demo-html': { path: 'demo-html/config.json' } } },
    }));
    await page.goto('/');
    const modesKey = 'dev-demo-html/modes';
    await expect.poll(() => readStoredValue(page, modesKey)).toMatchObject({ dataSharingEnabled: true });
    // Seed a study that displays all five statuses. The settings UI has its own persistence test.
    await page.evaluate((key) => new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('revisit');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('keyvaluepairs', 'readwrite');
        const store = tx.objectStore('keyvaluepairs');
        const get = store.get(key);
        get.onsuccess = () => store.put({ ...get.result, autoTimeoutMinutes: 30 }, key);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    }), modesKey);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', scheme);
    const card = page.getByRole('region', { name: 'Studies', exact: true });
    const statuses = ['Completed', 'In Progress', 'Rejected', 'Timed Out', 'Completed Late'];
    await Promise.all(statuses.map(async (label) => {
      const badge = card.locator('.mantine-Badge-root').filter({ hasText: new RegExp(`^${label}:`) });
      await expect(badge).toBeVisible();
      const ratio = await badge.evaluate((element) => {
        // Canvas resolves CSS colors and composites translucent fills over the actual card footer.
        const context = document.createElement('canvas').getContext('2d')!;
        const paint = (color: string) => {
          context.fillStyle = color;
          context.fillRect(0, 0, 1, 1);
        };
        const luminance = () => {
          const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data, (channel) => {
            const value = channel / 255;
            return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const surfaces = [];
        for (let node: Element | null = element; node; node = node.parentElement) {
          surfaces.unshift(getComputedStyle(node).backgroundColor);
        }
        paint('white');
        surfaces.forEach(paint);
        const background = luminance();
        paint(getComputedStyle(element).color);
        const foreground = luminance();
        return (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05);
      });
      expect(ratio, label).toBeGreaterThanOrEqual(4.5);
    }));
  });
}
