import { expect, test } from '@playwright/test';

for (const baseName of ['training', 'phase__training']) {
  const ambiguous = baseName === 'phase__training';
  test(`an unresolved assigned answer blocks the trial and provides a copyable report for ${baseName}`, async ({ context, page }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.route('**/demo-html/config.json', async (route) => {
      const response = await route.fetch();
      const config = await response.json();
      await route.fulfill({
        response,
        json: {
          ...config,
          studyMetadata: { ...config.studyMetadata, title: 'Grading test' },
          uiConfig: { ...config.uiConfig, contactEmail: 'team@example.org' },
          factors: {
            mapping: ['private-assignment'],
            arm: [{ expected: '{{missing}}' }],
          },
          betweenSubjects: ['arm'],
          components: {},
          baseComponents: {
            ...(ambiguous ? { training: { type: 'questionnaire', response: [] } } : {}),
            [baseName]: {
              type: 'questionnaire',
              response: [{ id: 'estimate-{{mapping}}', type: 'numerical', prompt: 'Enter your estimate' }],
              correctAnswer: [{ id: 'estimate-{{mapping}}', answer: '{{expected}}' }],
            },
          },
          sequence: {
            type: 'factor', id: 'trainingBlock', factor: 'mapping', components: baseName,
          },
        },
      });
    });
    await page.goto('/demo-html');
    await expect(page.getByRole('heading', { name: 'This study can’t continue' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'team@example.org' })).toBeVisible();
    await expect(page.getByText('Enter your estimate')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Next' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Copy error details' }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe([
      'Study: Grading test',
      'Block: trainingBlock',
      ...(ambiguous ? [] : ['Response: estimate-{{mapping}}']),
      `Config field: ${ambiguous ? '' : '/baseComponents/training'}/correctAnswer/0/answer`,
      'Unresolved parameter: {{missing}}',
      'Available parameter names: arm, expected, mapping',
    ].join('\n'));
  });
}
