/* eslint-disable no-await-in-loop */
import {
  test, expect, Locator, Page,
} from '@playwright/test';
import { resetClientStudyState } from './utils';

// Width available to a question's field: the box minus the accent rule and its padding.
const contentWidth = (locator: Locator) => locator.evaluate((element) => {
  const style = getComputedStyle(element);
  return element.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
});

// Space between the content edge and each column block, and the space a centered 880px column would have.
const columnSpace = (page: Page) => page.locator('.main .study-content').evaluate((content) => {
  const { left, width } = content.getBoundingClientRect();
  const blocks = [...content.querySelectorAll('.responseBlock-belowStimulus, .stimulus, .responseBlock-actions')];
  return { blocks: blocks.map((block) => Math.round(block.getBoundingClientRect().left - left)), centered: Math.round((width - 880) / 2) };
});

test.beforeEach(async ({ page }) => {
  await resetClientStudyState(page);
});

test('Next follows a configured stimulus width', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/demo-style/reviewer-markdown-component');
  const stimulus = page.locator('.stimulus');
  const actions = page.locator('.responseBlock-actions');
  const next = page.getByRole('button', { name: 'Next', exact: true });
  await expect(stimulus).toHaveCSS('width', '800px');
  await expect(actions).toHaveCSS('width', '800px');
  const rightEdges = await Promise.all([
    stimulus.evaluate((element) => element.getBoundingClientRect().right),
    next.evaluate((button) => button.getBoundingClientRect().right),
  ]);
  expect(Math.abs(rightEdges[0] - rightEdges[1])).toBeLessThanOrEqual(1);
});

test('form blocks and stimulus center within the available space and allow study CSS overrides', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/demo-form-elements/reviewer-Form%20Elements');
  const main = page.locator('.main');
  const form = main.locator('.responseBlock-belowStimulus');
  const stimulus = main.locator('.stimulus');
  const actions = main.locator('.responseBlock-actions');
  const next = main.getByRole('button', { name: 'Next', exact: true });
  await page.getByRole('complementary').locator('.mantine-CloseButton-root').click();
  await expect(form).toHaveCSS('width', '880px');
  await expect(stimulus).toHaveCSS('width', '880px');
  await expect(actions).toHaveCSS('width', '880px');
  for (const element of [form, stimulus]) {
    const centered = await element.evaluate((block) => {
      const mainBounds = block.closest('.main')!.getBoundingClientRect();
      const bounds = block.getBoundingClientRect();
      return Math.abs((bounds.left + bounds.right) - (mainBounds.left + mainBounds.right));
    });
    expect(centered).toBeLessThanOrEqual(1);
  }
  const rightEdges = await Promise.all([
    stimulus.evaluate((block) => block.getBoundingClientRect().right),
    next.evaluate((button) => button.getBoundingClientRect().right),
  ]);
  expect(Math.abs(rightEdges[0] - rightEdges[1])).toBeLessThanOrEqual(1);
  await page.addStyleTag({ content: '.responseBlock-belowStimulus, .stimulus, .responseBlock-actions { max-width: 1000px; }' });
  await expect(form).toHaveCSS('width', '1000px');
  await expect(stimulus).toHaveCSS('width', '1000px');
  await expect(actions).toHaveCSS('width', '1000px');

  await page.goto('/demo-form-elements/reviewer-Next%20Button%20Alignment');
  await page.getByRole('complementary').locator('.mantine-CloseButton-root').click();
  const leftEdges = await Promise.all([
    form.evaluate((block) => block.getBoundingClientRect().left),
    next.evaluate((button) => button.getBoundingClientRect().left),
  ]);
  expect(Math.abs(leftEdges[0] - leftEdges[1])).toBeLessThanOrEqual(1);

  await page.goto('/demo-style/reviewer-responses');
  await page.getByRole('complementary').locator('.mantine-CloseButton-root').click();
  await page.setViewportSize({ width: 760, height: 900 });
  await expect(form).toHaveCSS('width', '728px');
});

test('an open sidebar caps the space left of the centered column on wide screens', async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  await page.route('**/demo-form-elements/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = true;
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-form-elements/reviewer-Form%20Elements');
  await page.getByRole('complementary').locator('.mantine-CloseButton-root').click();
  await expect(page.locator('.main')).toHaveAttribute('data-sidebar-open', 'true');
  await expect.poll(async () => (await columnSpace(page)).blocks).toEqual([120, 120, 120]);
});

test('without a sidebar, wide screens keep the column centered', async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  await page.goto('/demo-form-elements/reviewer-Form%20Elements');
  await page.getByRole('complementary').locator('.mantine-CloseButton-root').click();
  await expect(page.locator('.main')).toHaveAttribute('data-sidebar-open', 'false');
  await expect.poll(async () => {
    const { blocks, centered } = await columnSpace(page);
    return blocks.map((space) => space - centered);
  }).toEqual([0, 0, 0]);
});

test('questions share the markdown edge and carry an accent rule that text does not', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/demo-form-elements/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.components.Introduction.instruction = 'An instruction above the stimulus.';
    config.components.Introduction.instructionLocation = 'aboveStimulus';
    config.components.Introduction.response = [
      {
        id: 'intro-note', type: 'textOnly', location: 'belowStimulus', prompt: 'A note between the stimulus and the questions.',
      },
      { id: 'intro-divider', type: 'divider', location: 'belowStimulus' },
      {
        id: 'intro-age', type: 'shortText', location: 'belowStimulus', prompt: 'How old are you?',
      },
    ];
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-form-elements/reviewer-Introduction');
  await page.getByRole('complementary').locator('.mantine-CloseButton-root').click();

  const main = page.locator('.main');
  const stimulus = main.locator('.stimulus.markdown');
  const instruction = main.locator('.stimulus-instruction');
  const note = main.locator('#intro-note');
  const divider = main.locator('#intro-divider');
  const question = main.locator('#intro-age');
  await expect(question.getByRole('textbox')).toBeVisible();

  await expect(question).toHaveCSS('border-left-width', '3px');
  for (const nonQuestion of [note, divider]) {
    await expect(nonQuestion).toHaveCSS('border-left-width', '0px');
  }
  await expect.poll(async () => {
    const [stimulusLeft, ...lefts] = await Promise.all(
      [stimulus, instruction, note, question].map((element) => element.evaluate((node) => Math.round(node.getBoundingClientRect().left))),
    );
    return lefts.map((left) => left - stimulusLeft);
  }).toEqual([0, 0, 0]);
});

test('wide matrix choices stay scrollable inside the form', async ({ page }) => {
  await page.setViewportSize({ width: 500, height: 900 });
  await page.route('**/demo-form-elements/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-form-elements/reviewer-Form%20Elements');
  await page.getByRole('complementary').locator('.mantine-CloseButton-root').click();
  const matrix = page.locator('#q-multi-satisfaction');
  const scrollRegion = matrix.locator('..');
  expect(await scrollRegion.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await matrix.getByRole('radio').first().check();
  await expect(matrix.getByRole('radio').first()).toBeChecked();
});

test('default answer widths leave questions and long text full width', async ({ page }) => {
  await page.goto('/demo-form-elements/reviewer-Form%20Elements');
  await page.getByRole('complementary').locator('.mantine-CloseButton-root').click();
  await expect(page.locator('#q-numerical input[type="text"]')).toHaveCSS('width', '150px');
  await expect(page.locator('#q-short-text input')).toHaveCSS('width', '280px');
  await expect(page.locator('#q-dropdown .mantine-Input-wrapper')).toHaveCSS('width', '280px');
  const longText = page.locator('#q-long-text');
  const widths = await longText.evaluate((response) => ({
    field: response.querySelector('textarea')!.getBoundingClientRect().width,
    numericalQuestion: document.querySelector('#q-numerical')!.getBoundingClientRect().width,
  }));
  expect(widths.field).toBeCloseTo(await contentWidth(longText), 0);
  expect(widths.numericalQuestion).toBeGreaterThan(240);
});

test('date and telephone inputs use the xs width', async ({ page }) => {
  await page.goto('/demo-form-elements/reviewer-Text%20Validation');
  for (const id of ['date-range-response', 'month-picker-response', 'year-picker-response', 'built-in-validation-phone-number', 'built-in-validation-us-phone-number']) {
    await expect(page.locator(`#${id} .mantine-Input-wrapper`)).toHaveCSS('width', '150px');
  }
});

test('compact multiselect avoids an idle blank row and supports searching, wrapping, and clearing', async ({ page }) => {
  await page.route('**/demo-form-elements/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.components['Default Values'].response.find((response: { id: string }) => response.id === 'default-dropdown-multiselect').style = { width: '280px' };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-form-elements/reviewer-Default%20Values');
  const response = page.locator('#default-dropdown-multiselect');
  const wrapper = response.locator('.mantine-Input-wrapper');
  const search = response.locator('input:not([type="hidden"])');
  await expect(response).toHaveCSS('width', '280px');
  const fieldWidth = await contentWidth(response);
  await expect.poll(() => wrapper.evaluate((field) => field.getBoundingClientRect().width)).toBeCloseTo(fieldWidth, 0);
  await expect(response.locator('.mantine-Pill-label')).toHaveText(['Line']);
  await expect(search).not.toBeFocused();
  await expect(search).toHaveCSS('opacity', '0');
  const idleGeometry = await wrapper.evaluate((field) => {
    const bounds = field.getBoundingClientRect();
    const pill = field.querySelector('.mantine-Pill-root')!.getBoundingClientRect();
    return { height: bounds.height, centerOffset: pill.top + pill.height / 2 - (bounds.top + bounds.height / 2) };
  });
  expect(Math.abs(idleGeometry.centerOffset)).toBeLessThanOrEqual(1);

  await response.locator('label').click();
  await expect(search).toBeFocused();
  await expect(search).toHaveCSS('opacity', '1');
  const geometry = await wrapper.evaluate((field) => {
    const pill = field.querySelector('.mantine-Pill-root')!.getBoundingClientRect();
    const input = field.querySelector('input:not([type="hidden"])')!.getBoundingClientRect();
    return { pillCenter: pill.top + pill.height / 2, searchCenter: input.top + input.height / 2, height: field.getBoundingClientRect().height };
  });
  expect(Math.abs(geometry.pillCenter - geometry.searchCenter)).toBeLessThanOrEqual(1);
  expect(geometry.height).toBeCloseTo(idleGeometry.height, 0);

  await search.fill('Bar');
  await expect(page.getByRole('option', { name: 'Pie', exact: true })).toHaveCount(0);
  await page.getByRole('option', { name: 'Bar', exact: true }).click();
  await search.fill('Scatter');
  await page.getByRole('option', { name: 'Scatter', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(response.locator('.mantine-Pill-label')).toHaveText(['Line', 'Bar', 'Scatter']);
  expect((await wrapper.boundingBox())!.height).toBeGreaterThan(geometry.height);
  await response.locator('.mantine-Pill-root').filter({ hasText: 'Bar' }).locator('.mantine-Pill-remove').click();
  await expect(response.locator('.mantine-Pill-label')).toHaveText(['Line', 'Scatter']);
  await wrapper.locator('[data-position="right"] button').click();
  await expect(response.locator('.mantine-Pill-label')).toHaveCount(0);
  await expect(search).toHaveValue('');
  await search.blur();
  await expect(search).toHaveCSS('opacity', '1');
  await expect.poll(async () => (await wrapper.boundingBox())!.height).toBeCloseTo(idleGeometry.height, 0);
});

test('full responses fit the form column while explicit widths remain scrollable', async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 1000 });
  await page.route('**/demo-form-elements/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    for (const id of ['q-long-text', 'q-numerical']) {
      config.components['Form Elements'].response.find((response: { id: string }) => response.id === id).style = { width: '1800px' };
    }
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-form-elements/reviewer-Form%20Elements');
  await page.getByRole('complementary').locator('.mantine-CloseButton-root').click();
  for (const id of ['q-slider', 'q-likert', 'q-multi-satisfaction', 'multi-custom']) {
    await expect(page.locator(`#${id}`)).toHaveCSS('width', '880px');
  }
  for (const id of ['q-long-text', 'q-numerical']) {
    await expect(page.locator(`#${id}`)).toHaveCSS('width', '1800px');
    await expect(page.locator(`#${id} .mantine-Input-wrapper`)).toHaveCSS('width', `${await contentWidth(page.locator(`#${id}`))}px`);
    const wrapper = page.locator(`#${id}`).locator('..');
    expect(await wrapper.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeGreaterThan(0);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  // A clone outside any response detects accidental global Input wrapper rules.
  const unrelatedWidth = await page.locator('#q-numerical .mantine-Input-wrapper').evaluate((field) => {
    const unrelated = field.cloneNode(true) as HTMLElement;
    unrelated.style.width = '1800px';
    document.body.appendChild(unrelated);
    const { width } = unrelated.getBoundingClientRect();
    unrelated.remove();
    return width;
  });
  expect(unrelatedWidth).toBe(1800);

  await page.goto('/demo-form-elements/reviewer-Custom%20Response');
  await expect(page.locator('#custom-response-demo')).toHaveCSS('width', '880px');
});

for (const example of [
  { id: 'time-standard-response', format: '24h', seconds: false },
  { id: 'time-12-hour-response', format: '12h', seconds: false },
  { id: 'time-seconds-response', format: '24h', seconds: true },
  { id: 'time-seconds-response', format: '12h', seconds: true },
]) {
  test(`180px time input fits ${example.format} with seconds ${example.seconds}`, async ({ page }) => {
    if (example.format === '12h' && example.seconds) {
      await page.route('**/demo-form-elements/config.json', async (route) => {
        const result = await route.fetch();
        const config = await result.json();
        config.components['Text Validation'].response.find((response: { id: string }) => response.id === example.id).format = '12h';
        await route.fulfill({ response: result, json: config });
      });
    }
    await page.goto('/demo-form-elements/reviewer-Text%20Validation');
    const response = page.locator(`#${example.id}`);
    const wrapper = response.locator('.mantine-Input-wrapper');
    await expect(wrapper).toHaveCSS('width', '180px');
    const inputs = response.locator('input:not([type="hidden"])');
    await expect(inputs).toHaveCount(2 + Number(example.seconds) + Number(example.format === '12h'));
    await inputs.nth(0).fill('02');
    await inputs.nth(1).fill('28');
    if (example.seconds) {
      await inputs.nth(2).fill('30');
    }
    if (example.format === '12h') {
      await inputs.last().fill('PM');
    }
    await response.locator('label').click();
    await page.keyboard.press('Tab');
    const geometry = await wrapper.evaluate((field) => {
      const bounds = field.getBoundingClientRect();
      const clear = field.querySelector('button')!.getBoundingClientRect();
      const lastInput = Array.from(field.querySelectorAll('input:not([type="hidden"])')).at(-1)!.getBoundingClientRect();
      return {
        lastInputRight: lastInput.right, clearLeft: clear.left, clearRight: clear.right, fieldRight: bounds.right,
      };
    });
    // Allow subpixel layout differences between local and CI font rendering.
    const pixelTolerance = 1;
    expect(geometry.lastInputRight).toBeLessThanOrEqual(geometry.clearLeft + pixelTolerance);
    expect(geometry.clearRight).toBeLessThanOrEqual(geometry.fieldRight + pixelTolerance);
    await expect(inputs.nth(1)).toHaveValue('28');
    await wrapper.locator('button').click();
    await expect(inputs.nth(0)).toHaveValue('');
  });
}
