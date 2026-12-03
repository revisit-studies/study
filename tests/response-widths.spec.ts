/* eslint-disable no-await-in-loop */
import { test, expect } from '@playwright/test';
import { resetClientStudyState } from './utils';

test.beforeEach(async ({ page }) => {
  await resetClientStudyState(page);
});

test('configured stimulus and actions stay within a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['markdown-component'].style = {
      ...config.components['markdown-component'].style,
      width: '800px',
    };
    delete config.components['markdown-component'].style.maxWidth;
    delete config.components['markdown-component'].style.margin;
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-markdown-component');
  await page.getByRole('complementary').locator('.mantine-CloseButton-root').click();

  const main = page.locator('.main');
  const stimulus = main.locator('.stimulus-content');
  const actions = main.locator('.responseBlock-actions');
  await expect(stimulus).toBeVisible();
  for (const [name, element] of [['stimulus', stimulus], ['actions', actions]] as const) {
    const bounds = await element.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      const mainRect = node.closest('.main')!.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        mainLeft: mainRect.left,
        mainRight: mainRect.right,
      };
    });
    expect(bounds.left, `${name} left edge`).toBeGreaterThanOrEqual(bounds.mainLeft - 1);
    expect(bounds.right, `${name} right edge`).toBeLessThanOrEqual(bounds.mainRight + 1);
  }
});

test('study stimulus layout rules apply to the styled component root', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['markdown-component'].style = {};
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-markdown-component');
  await page.addStyleTag({ content: '.stimulus { max-width: 50%; padding: 30px; }' });

  const stimulus = page.locator('.stimulus-content');
  await expect(stimulus).toBeVisible();
  const [width, parentWidth] = await Promise.all([
    stimulus.evaluate((element) => element.getBoundingClientRect().width),
    stimulus.evaluate((element) => element.parentElement!.getBoundingClientRect().width),
  ]);
  expect(width).toBeCloseTo(parentWidth / 2, 0);
  await expect(stimulus).toHaveCSS('padding-left', '30px');
});

test('component ID stylesheet variables resolve on configured stimulus geometry', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['markdown-component'].style = { height: 'var(--study-height)' };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-markdown-component');
  await page.addStyleTag({ content: '#markdown-component { --study-height: 400px; }' });
  const viewport = page.locator('#markdown-component');
  await expect(viewport).toBeVisible();
  await expect(viewport).toHaveCSS('height', '400px');
});

test('component type stylesheet font metrics resolve configured em geometry', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['markdown-component'].style = { height: '20em' };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-markdown-component');
  await page.addStyleTag({ content: '.markdown { font-size: 30px; }' });
  const viewport = page.locator('#markdown-component');
  const content = page.locator('.stimulus-content');
  await expect(viewport).toBeVisible();
  await expect(viewport).toHaveCSS('height', '600px');
  await expect(content).toHaveCSS('font-size', '30px');
});

test('component ID stylesheet positioning is not overridden by inline defaults', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['markdown-component'].style = {};
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-markdown-component');
  await page.addStyleTag({ content: '#markdown-component { position: fixed; top: 100px; left: 200px; }' });
  const viewport = page.locator('#markdown-component');
  await expect(viewport).toHaveCSS('position', 'fixed');
  const bounds = await viewport.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y };
  });
  expect(bounds).toEqual({ x: 200, y: 100 });
});

test('CSS-positioned stimulus keeps its coordinates with the sidebar open', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = true;
    config.components['react-component'].style = {};
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-react-component');
  await expect(page.locator('.main')).toHaveAttribute('data-sidebar-open', 'true');
  await page.addStyleTag({ content: '#react-component { position: fixed; left: 200px; top: 100px; width: 300px; height: 200px; }' });

  const component = page.locator('#react-component');
  const bounds = await component.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      x: rect.x, y: rect.y, width: rect.width, height: rect.height,
    };
  });
  expect(bounds).toEqual({
    x: 200, y: 100, width: 300, height: 200,
  });
});

test('configured width above the default reading cap remains available', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['react-component'].style = { width: '1000px' };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-react-component');
  const closeSidebar = page.getByRole('complementary').locator('.mantine-CloseButton-root');
  if (await closeSidebar.isVisible()) await closeSidebar.click();
  const stimulus = page.locator('.main .stimulus-content');
  const actions = page.locator('.main .responseBlock-actions');
  await expect(stimulus).toHaveCSS('width', '1000px');
  await expect(actions).toHaveCSS('width', '1000px');
  const rightEdges = await Promise.all([
    stimulus.evaluate((element) => element.getBoundingClientRect().right),
    actions.evaluate((element) => element.getBoundingClientRect().right),
  ]);
  expect(Math.abs(rightEdges[0] - rightEdges[1])).toBeLessThanOrEqual(1);
  expect(rightEdges[0]).toBeLessThanOrEqual(1600);
});

test('configured minWidth is bounded by the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['react-component'].style = { minWidth: '1200px' };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-react-component');

  const stimulus = page.locator('.main .stimulus-content');
  await expect(stimulus).toBeVisible();
  await expect.poll(() => stimulus.evaluate((element) => element.getBoundingClientRect().width)).toBeLessThanOrEqual(800);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
});

test('content-box stimulus width includes padding and border when clamped', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['react-component'].style = {
      width: '1200px',
      padding: '30px',
      border: '5px solid black',
    };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-react-component');
  const closeSidebar = page.getByRole('complementary').locator('.mantine-CloseButton-root');
  if (await closeSidebar.isVisible()) await closeSidebar.click();
  await page.addStyleTag({ content: '.stimulus { box-sizing: content-box; }' });

  const stimulus = page.locator('.main .stimulus-content');
  await expect(stimulus).toBeVisible();
  await expect(stimulus).toHaveCSS('box-sizing', 'content-box');
  const bounds = await stimulus.evaluate((element) => {
    const parent = element.parentElement!;
    const parentStyle = getComputedStyle(parent);
    return {
      width: element.getBoundingClientRect().width,
      available: parent.clientWidth - Number.parseFloat(parentStyle.paddingLeft) - Number.parseFloat(parentStyle.paddingRight),
    };
  });
  expect(bounds.width).toBeLessThanOrEqual(bounds.available);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
});

test('configured width is reclamped after viewport resize', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['react-component'].style = { width: '1200px' };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-react-component');
  const stimulus = page.locator('.main .stimulus-content');
  await expect(stimulus).toHaveCSS('width', '1200px');

  await page.setViewportSize({ width: 800, height: 900 });
  await expect.poll(() => stimulus.evaluate((element) => element.getBoundingClientRect().width)).toBeLessThanOrEqual(800);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 1600, height: 900 });
  await expect(stimulus).toHaveCSS('width', '1200px');
});

test('late stylesheet variable changes are applied after an initial width clamp', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['react-component'].style = { width: 'var(--stimulus-width, 1200px)' };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-react-component');
  const stimulus = page.locator('.main .stimulus-content');
  await expect(stimulus).toBeVisible();
  await expect.poll(() => stimulus.evaluate((element) => element.getBoundingClientRect().width)).toBeLessThanOrEqual(800);

  const closeSidebar = page.getByRole('complementary').locator('.mantine-CloseButton-root');
  if (await closeSidebar.isVisible()) await closeSidebar.click();
  await page.addStyleTag({ content: '.main { --stimulus-width: 600px; }' });
  await expect(stimulus).toHaveCSS('width', '600px');
});

test('a late stylesheet load updates width after an initial clamp', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['react-component'].style = { width: '1200px' };
    await route.fulfill({ response: result, json: config });
  });
  let releaseStylesheet: () => void = () => {};
  const stylesheetGate = new Promise<void>((resolve) => { releaseStylesheet = resolve; });
  await page.route('**/late-stimulus-width.css', async (route) => {
    await stylesheetGate;
    await route.fulfill({ body: '#react-component { max-width: 200px; }' });
  });
  await page.goto('/demo-style/reviewer-react-component');
  const stimulus = page.locator('.main .stimulus-content');
  await expect(stimulus).toBeVisible();
  await expect.poll(() => stimulus.evaluate((element) => element.getBoundingClientRect().width)).toBeLessThanOrEqual(800);
  const closeSidebar = page.getByRole('complementary').locator('.mantine-CloseButton-root');
  if (await closeSidebar.isVisible()) await closeSidebar.click();

  const stylesheetRequested = page.waitForRequest('**/late-stimulus-width.css');
  await page.evaluate(() => {
    const stylesheet = document.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = '/late-stimulus-width.css';
    document.head.append(stylesheet);
  });
  await stylesheetRequested;
  releaseStylesheet();
  await expect(stimulus).toHaveCSS('max-width', '200px');
  await expect(stimulus).toHaveCSS('width', '200px');
});

test('hover styles reapply after a width clamp and the clamp returns on pointer exit', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['react-component'].style = { width: '1200px' };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-react-component');
  const closeSidebar = page.getByRole('complementary').locator('.mantine-CloseButton-root');
  if (await closeSidebar.isVisible()) await closeSidebar.click();
  const stimulus = page.locator('.main .stimulus-content');
  await expect(stimulus).toBeVisible();
  await expect.poll(() => stimulus.evaluate((element) => element.getBoundingClientRect().width)).toBeLessThanOrEqual(800);
  await page.addStyleTag({ content: '#react-component { max-width: none; } #react-component:hover { max-width: 200px; }' });

  await stimulus.hover();
  await expect(stimulus).toHaveCSS('max-width', '200px');
  await expect(stimulus).toHaveCSS('width', '200px');
  await page.mouse.move(1, 1);
  await expect.poll(() => stimulus.evaluate((element) => element.getBoundingClientRect().width)).toBeGreaterThan(200);
  await expect.poll(() => stimulus.evaluate((element) => element.getBoundingClientRect().width)).toBeLessThanOrEqual(800);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
});

test('live descendant mutations do not prevent width reclamping', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['react-component'].style = { width: 'var(--live-width, 400px)' };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-react-component');
  const stimulus = page.locator('.main .stimulus-content');
  await expect(stimulus).toHaveCSS('width', '400px');

  await page.evaluate(() => {
    const stimulusRoot = document.querySelector('.stimulus-content');
    if (!stimulusRoot) throw new Error('Stimulus root is missing');
    const chart = document.createElement('div');
    stimulusRoot.append(chart);
    const targetWindow = window as Window & { __chartMutationFrame?: number; __chartMutationProbe?: HTMLElement };
    targetWindow.__chartMutationProbe = chart;
    const tick = () => {
      chart.toggleAttribute('data-frame');
      targetWindow.__chartMutationFrame = requestAnimationFrame(tick);
    };
    targetWindow.__chartMutationFrame = requestAnimationFrame(tick);
  });

  try {
    await page.addStyleTag({ content: '.main { --live-width: 1200px; }' });
    await expect.poll(() => stimulus.evaluate((element) => element.getBoundingClientRect().width)).toBeGreaterThan(400);
    await expect.poll(() => stimulus.evaluate((element) => element.getBoundingClientRect().width)).toBeLessThanOrEqual(800);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  } finally {
    await page.evaluate(() => {
      const targetWindow = window as Window & { __chartMutationFrame?: number; __chartMutationProbe?: HTMLElement };
      if (targetWindow.__chartMutationFrame !== undefined) cancelAnimationFrame(targetWindow.__chartMutationFrame);
      targetWindow.__chartMutationProbe?.remove();
      delete targetWindow.__chartMutationFrame;
      delete targetWindow.__chartMutationProbe;
    });
  }
});

test('configured maxWidth remains effective when the sidebar is open', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = true;
    config.components['react-component'].style = { width: '800px', maxWidth: '200px' };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-react-component');
  await expect(page.locator('.main')).toHaveAttribute('data-sidebar-open', 'true');
  await page.addStyleTag({ content: '.main[data-sidebar-open="true"] { --sidebar-content-offset: 650px; }' });
  await expect(page.locator('#react-component')).toHaveCSS('width', '200px');
});

const websiteHeightCases = [
  { name: '100%', style: { height: '100%' }, minimumIframeHeight: 700 },
  { name: 'default website fills available height', style: {}, minimumIframeHeight: 700 },
  { name: '50%', style: { height: '50%' }, minimumIframeHeight: 350 },
  { name: 'calc height', style: { height: 'calc(100% - 100px)' }, minimumIframeHeight: 600 },
  {
    name: 'maxHeight only', style: { maxHeight: '50%' }, maximumIframeHeight: 400,
  },
  { name: 'minHeight only', style: { minHeight: '50%' }, minimumIframeHeight: 350 },
  {
    name: 'fixed height with margin and box styling',
    style: {
      height: '400px', margin: '20px auto', padding: '30px', border: '5px solid black',
    },
    expectedStimulusHeight: 400,
    expectedStimulusWidth: 880,
  },
  {
    name: 'configured width remains centered when height and margin are set',
    style: { width: '700px', height: '400px', margin: '20px auto' },
    expectedStimulusHeight: 400,
    expectedStimulusWidth: 700,
    expectedCentered: true,
  },
  {
    name: 'stimulus stylesheet variable',
    style: { height: 'var(--study-height)' },
    stylesheet: '.stimulus { --study-height: 400px; }',
    expectedStimulusHeight: 400,
  },
  {
    name: 'percentage from stimulus stylesheet variable',
    style: { height: 'var(--study-height)' },
    stylesheet: '.stimulus { --study-height: 50%; }',
    expectedStimulusHeightRatio: 0.5,
  },
  {
    name: 'em height with configured font size',
    style: { height: '20em', fontSize: '30px' },
    expectedStimulusHeight: 600,
  },
  {
    name: 'em height with relative font size',
    style: { height: '20em', fontSize: '1.5em' },
    expectedStimulusHeight: 480,
  },
] as const;

for (const {
  name, style, stylesheet, minimumIframeHeight, maximumIframeHeight, expectedStimulusHeight, expectedStimulusWidth, expectedStimulusHeightRatio, expectedCentered,
} of websiteHeightCases) {
  test(`website stimulus preserves ${name} sizing within its viewport`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route('**/demo-style/config.json', async (route) => {
      const result = await route.fetch();
      const config = await result.json();
      config.uiConfig.withSidebar = false;
      config.components['website-component'].path = 'demo-html/assets/bar-chart.html';
      config.components['website-component'].style = style;
      config.components['website-component'].response = [];
      await route.fulfill({ response: result, json: config });
    });
    await page.goto('/demo-style/reviewer-website-component');
    if (stylesheet) await page.addStyleTag({ content: stylesheet });

    const viewport = page.locator('.study-content');
    const stimulus = page.locator('.stimulus-content');
    const iframe = stimulus.locator('iframe');
    await expect(iframe).toBeVisible();
    const heights = await Promise.all([
      viewport.evaluate((element) => element.getBoundingClientRect().height),
      stimulus.evaluate((element) => element.getBoundingClientRect().height),
      iframe.evaluate((element) => element.getBoundingClientRect().height),
    ]);
    expect(heights[1]).toBeLessThanOrEqual(heights[0]);
    if (minimumIframeHeight !== undefined) expect(heights[2]).toBeGreaterThan(minimumIframeHeight);
    if (maximumIframeHeight !== undefined) expect(heights[2]).toBeLessThanOrEqual(maximumIframeHeight);
    if (expectedStimulusHeight !== undefined) expect(heights[1]).toBe(expectedStimulusHeight);
    if (expectedStimulusHeightRatio !== undefined) {
      const containingBlockHeight = await page.locator('.study-content').evaluate((element) => element.getBoundingClientRect().height);
      expect(Math.abs(heights[1] / containingBlockHeight - expectedStimulusHeightRatio)).toBeLessThan(0.01);
    }
    if (expectedStimulusWidth !== undefined) {
      const width = await stimulus.evaluate((element) => element.getBoundingClientRect().width);
      expect(width).toBe(expectedStimulusWidth);
    }
    if (expectedCentered) {
      const centers = await Promise.all([
        viewport.evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          return (bounds.left + bounds.right) / 2;
        }),
        stimulus.evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          return (bounds.left + bounds.right) / 2;
        }),
      ]);
      expect(Math.abs(centers[0] - centers[1])).toBeLessThanOrEqual(1);
    }
  });
}

test('sticky stimulus remains attached to the page scrollport', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = true;
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-markdown-component');
  await expect(page.locator('.main')).toHaveAttribute('data-sidebar-open', 'true');
  const stimulus = page.locator('.stimulus-content');
  await expect(stimulus).toBeVisible();
  await page.addStyleTag({ content: '.markdown { position: sticky; top: 60px; } .study-content { min-height: 1800px; }' });
  await expect(stimulus).toHaveCSS('position', 'sticky');
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  const top = await stimulus.evaluate((element) => element.getBoundingClientRect().top);
  expect(Math.abs(top - 60)).toBeLessThanOrEqual(1);
});

test('stylesheet sticky positioning stays attached to the page scrollport', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['markdown-component'].path = 'demo-style/assets/short.md';
    config.components['markdown-component'].style = {};
    config.components['markdown-component'].response = [{
      id: 'below-stimulus-content',
      type: 'textOnly',
      location: 'belowStimulus',
      prompt: 'Scroll below the sticky stimulus.',
    }];
    await route.fulfill({ response: result, json: config });
  });
  await page.route('**/short.md', async (route) => route.fulfill({ body: 'Short' }));
  await page.goto('/demo-style/reviewer-markdown-component');
  await expect(page.locator('.main')).toHaveAttribute('data-sidebar-open', 'false');
  await expect(page.locator('.stimulus-content')).toBeVisible();
  await expect(page.locator('.responseBlock-belowStimulus')).toBeAttached();
  await page.addStyleTag({ content: '.stimulus { position: sticky; top: 100px; }' });
  await page.addStyleTag({ content: '.responseBlock-belowStimulus { min-height: 1500px; }' });
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  const top = await page.locator('.stimulus-content').evaluate((element) => element.getBoundingClientRect().top);
  expect(Math.abs(top - 100)).toBeLessThanOrEqual(1);
});

test('sticky top values resolve stylesheet variables on the stimulus', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['markdown-component'].path = 'demo-style/assets/short.md';
    config.components['markdown-component'].style = { position: 'sticky', top: 'var(--sticky-top)' };
    config.components['markdown-component'].response = [{
      id: 'below-stimulus-content',
      type: 'textOnly',
      location: 'belowStimulus',
      prompt: 'Scroll below the sticky stimulus.',
    }];
    await route.fulfill({ response: result, json: config });
  });
  await page.route('**/short.md', async (route) => route.fulfill({ body: 'Short' }));
  await page.goto('/demo-style/reviewer-markdown-component');
  await expect(page.locator('.stimulus-content')).toBeVisible();
  await expect(page.locator('.responseBlock-belowStimulus')).toBeAttached();
  await page.addStyleTag({ content: '.stimulus { --sticky-top: 100px; }' });
  await page.addStyleTag({ content: '.responseBlock-belowStimulus { min-height: 1500px; }' });
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  const top = await page.locator('.stimulus-content').evaluate((element) => element.getBoundingClientRect().top);
  expect(Math.abs(top - 100)).toBeLessThanOrEqual(1);
});

test('short max-content stimulus stays intrinsic with a CSS-wide maxWidth and closed sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.route('**/short.md', async (route) => route.fulfill({ body: 'Short' }));
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['markdown-component'].path = 'demo-style/assets/short.md';
    config.components['markdown-component'].style = {
      width: 'max-content',
      maxWidth: 'initial',
    };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-markdown-component');
  const closeSidebar = page.getByRole('complementary').locator('.mantine-CloseButton-root');
  if (await closeSidebar.isVisible()) await closeSidebar.click();

  const stimulus = page.locator('.main .stimulus-content');
  await expect(stimulus).toBeVisible();
  const width = await stimulus.evaluate((element) => element.getBoundingClientRect().width);
  expect(width).toBeLessThan(200);
});

test('short max-content stimulus stays intrinsic with a numeric variable maxWidth fallback', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.route('**/short.md', async (route) => route.fulfill({ body: 'Short' }));
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['markdown-component'].path = 'demo-style/assets/short.md';
    config.components['markdown-component'].style = {
      width: 'max-content',
      maxWidth: 'var(--my-cap, 500px)',
    };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-markdown-component');
  const closeSidebar = page.getByRole('complementary').locator('.mantine-CloseButton-root');
  if (await closeSidebar.isVisible()) await closeSidebar.click();

  const stimulus = page.locator('.main .stimulus-content');
  await expect(stimulus).toBeVisible();
  const bounds = await stimulus.evaluate((element) => ({
    width: element.getBoundingClientRect().width,
    widthStyle: (element as HTMLElement).style.width,
  }));
  expect(bounds.widthStyle).toBe('max-content');
  expect(bounds.width).toBeLessThan(200);
});

test('short max-content stimulus stays intrinsic when variable maxWidth resolves to a number', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.route('**/short.md', async (route) => route.fulfill({ body: 'Short' }));
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['markdown-component'].path = 'demo-style/assets/short.md';
    config.components['markdown-component'].style = {
      width: 'max-content',
      maxWidth: 'var(--my-cap, max-content)',
    };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-markdown-component');
  const closeSidebar = page.getByRole('complementary').locator('.mantine-CloseButton-root');
  if (await closeSidebar.isVisible()) await closeSidebar.click();
  await page.addStyleTag({ content: '.main { --my-cap: 500px; }' });

  const stimulus = page.locator('.main .stimulus-content');
  await expect(stimulus).toBeVisible();
  const bounds = await stimulus.evaluate((element) => ({
    width: element.getBoundingClientRect().width,
    widthStyle: (element as HTMLElement).style.width,
  }));
  expect(bounds.widthStyle).toBe('max-content');
  expect(bounds.width).toBeLessThan(200);
});

for (const maxWidthFallback of ['max-content', 'none'] as const) {
  test(`variable width stays within sidebar space when variable maxWidth falls back to ${maxWidthFallback}`, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.route('**/demo-style/config.json', async (route) => {
      const result = await route.fetch();
      const config = await result.json();
      config.uiConfig.withSidebar = true;
      config.components['react-component'].style = {
        ...config.components['react-component'].style,
        width: 'var(--w, max-content)',
        maxWidth: `var(--cap, ${maxWidthFallback})`,
      };
      delete config.components['react-component'].style.margin;
      await route.fulfill({ response: result, json: config });
    });
    await page.goto('/demo-style/reviewer-react-component');
    await expect(page.locator('.main')).toHaveAttribute('data-sidebar-open', 'true');
    await page.addStyleTag({ content: '.main[data-sidebar-open="true"] { --sidebar-content-offset: calc(100% - 500px); }' });

    const stimulus = page.locator('.main .stimulus-content');
    await expect(stimulus).toBeVisible();
    await expect.poll(() => stimulus.evaluate((element) => element.getBoundingClientRect().width)).toBeLessThanOrEqual(500);
    const bounds = await stimulus.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const parent = element.parentElement!;
      const parentStyle = getComputedStyle(parent);
      return {
        width: rect.width,
        right: rect.right,
        available: parent.clientWidth - Number.parseFloat(parentStyle.paddingLeft) - Number.parseFloat(parentStyle.paddingRight),
      };
    });
    expect(bounds.width).toBeLessThanOrEqual(bounds.available);
    expect(bounds.right).toBeLessThanOrEqual(1600);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  });
}

test('preserves a numeric variable maxWidth and caps it to available sidebar space', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = true;
    config.components['react-component'].style = {
      ...config.components['react-component'].style,
      width: 'var(--w, 1200px)',
      maxWidth: 'var(--cap, 200px)',
    };
    delete config.components['react-component'].style.margin;
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-react-component');
  await expect(page.locator('.main')).toHaveAttribute('data-sidebar-open', 'true');
  await page.addStyleTag({ content: '.main[data-sidebar-open="true"] { --sidebar-content-offset: 500px; }' });

  const stimulus = page.locator('.main .stimulus-content');
  await expect(stimulus).toBeVisible();
  const width = await stimulus.evaluate((element) => element.getBoundingClientRect().width);
  expect(width).toBeLessThanOrEqual(200);
});

test('intrinsic content with a variable maxWidth fallback to none scrolls within sidebar space', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.route('**/unbroken.md', async (route) => route.fulfill({ body: 'W'.repeat(1000) }));
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = true;
    config.components['markdown-component'].path = 'demo-style/assets/unbroken.md';
    config.components['markdown-component'].style = {
      width: 'max-content',
      maxWidth: 'var(--cap, none)',
    };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-markdown-component');
  await expect(page.locator('.main')).toHaveAttribute('data-sidebar-open', 'true');
  await page.addStyleTag({ content: '.main[data-sidebar-open="true"] { --sidebar-content-offset: calc(100% - 500px); }' });

  const stimulus = page.locator('.main .stimulus-content');
  await expect(stimulus).toBeVisible();
  const bounds = await page.locator('.main .study-content').evaluate((element) => ({
    width: element.getBoundingClientRect().width,
    paddingLeft: Number.parseFloat(getComputedStyle(element).paddingLeft),
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }));
  expect(bounds.width - bounds.paddingLeft).toBeLessThanOrEqual(500);
});

test('min-content sizing scrolls inside the independently capped stimulus viewport', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.route('**/unbroken.md', async (route) => route.fulfill({ body: 'W'.repeat(1000) }));
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = true;
    config.components['markdown-component'].path = 'demo-style/assets/unbroken.md';
    config.components['markdown-component'].style = {
      width: 'min-content',
      maxWidth: 'min-content',
      padding: '0',
    };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-markdown-component');
  await expect(page.locator('.main')).toHaveAttribute('data-sidebar-open', 'true');

  const stimulus = page.locator('.main .stimulus-content');
  await expect(stimulus).toBeVisible();
  const bounds = await stimulus.evaluate((element) => ({
    width: element.getBoundingClientRect().width,
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }));
  expect(bounds.width).toBeLessThanOrEqual(880);
  expect(bounds.scrollWidth).toBeGreaterThan(bounds.clientWidth);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
});

for (const width of ['var(--w, min-content)', 'var(--w, 0)'] as const) {
  test(`variable width ${width} stays valid with a CSS-wide maxWidth`, async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 900 });
    await page.route('**/short.md', async (route) => route.fulfill({ body: 'Short' }));
    await page.route('**/demo-style/config.json', async (route) => {
      const result = await route.fetch();
      const config = await result.json();
      config.uiConfig.withSidebar = false;
      config.components['markdown-component'].path = 'demo-style/assets/short.md';
      config.components['markdown-component'].style = {
        width,
        maxWidth: 'initial',
        padding: '0',
      };
      await route.fulfill({ response: result, json: config });
    });
    await page.goto('/demo-style/reviewer-markdown-component');
    const closeSidebar = page.getByRole('complementary').locator('.mantine-CloseButton-root');
    if (await closeSidebar.isVisible()) await closeSidebar.click();

    const stimulus = page.locator('.main .stimulus-content');
    if (width !== 'var(--w, 0)') await expect(stimulus).toBeVisible();
    const bounds = await stimulus.evaluate((element) => ({
      width: element.getBoundingClientRect().width,
      widthStyle: (element as HTMLElement).style.width,
    }));
    expect(bounds.widthStyle).toBe(width);
    if (width === 'var(--w, 0)') expect(bounds.width).toBe(0);
    else expect(bounds.width).toBeLessThan(100);
  });
}

test('short stretch stimulus keeps its configured width with a CSS-wide maxWidth', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.route('**/short.md', async (route) => route.fulfill({ body: 'Short' }));
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['markdown-component'].path = 'demo-style/assets/short.md';
    config.components['markdown-component'].style = {
      width: 'stretch',
      maxWidth: 'initial',
    };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-markdown-component');
  const closeSidebar = page.getByRole('complementary').locator('.mantine-CloseButton-root');
  if (await closeSidebar.isVisible()) await closeSidebar.click();

  const stimulus = page.locator('.main .stimulus-content');
  await expect(stimulus).toBeVisible();
  const bounds = await stimulus.evaluate((element) => ({
    width: element.getBoundingClientRect().width,
    configuredWidth: (element as HTMLElement).style.width,
  }));
  expect(bounds.configuredWidth).toBe('stretch');
  expect(bounds.width).toBeGreaterThan(400);
});

test('short fill-available stimulus keeps its configured width with a CSS-wide maxWidth', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.route('**/short.md', async (route) => route.fulfill({ body: 'Short' }));
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['markdown-component'].path = 'demo-style/assets/short.md';
    config.components['markdown-component'].style = {
      width: '-webkit-fill-available',
      maxWidth: 'initial',
    };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-markdown-component');
  const closeSidebar = page.getByRole('complementary').locator('.mantine-CloseButton-root');
  if (await closeSidebar.isVisible()) await closeSidebar.click();

  const stimulus = page.locator('.main .stimulus-content');
  await expect(stimulus).toBeVisible();
  const bounds = await stimulus.evaluate((element) => ({
    width: element.getBoundingClientRect().width,
    configuredWidth: (element as HTMLElement).style.width,
  }));
  expect(bounds.configuredWidth).toBe('-webkit-fill-available');
  expect(bounds.width).toBeGreaterThan(300);
});

test('zero width stays zero with a CSS-wide maxWidth', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.route('**/short.md', async (route) => route.fulfill({ body: 'Short' }));
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['markdown-component'].path = 'demo-style/assets/short.md';
    config.components['markdown-component'].style = {
      width: '0',
      maxWidth: 'initial',
      padding: '0',
    };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-markdown-component');
  const stimulus = page.locator('.main .stimulus-content');
  const width = await stimulus.evaluate((element) => element.getBoundingClientRect().width);
  expect(width).toBe(0);
});

test('revert-layer maxWidth retains the stylesheet cap with a wide configured width', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['react-component'].style = {
      ...config.components['react-component'].style,
      width: '1200px',
      maxWidth: 'revert-layer',
    };
    delete config.components['react-component'].style.margin;
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-react-component');
  const closeSidebar = page.getByRole('complementary').locator('.mantine-CloseButton-root');
  if (await closeSidebar.isVisible()) await closeSidebar.click();

  const stimulus = page.locator('.main .stimulus-content');
  await expect(stimulus).toBeVisible();
  const width = await stimulus.evaluate((element) => element.getBoundingClientRect().width);
  expect(width).toBeLessThanOrEqual(880);
});

test('fixed stimulus positioning keeps configured geometry with the sidebar open', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = true;
    config.components['react-component'].style = {
      position: 'fixed',
      left: '50%',
      top: '100px',
      width: '300px',
      height: '200px',
      transform: 'translateX(-50%)',
      padding: '0',
    };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-react-component');
  const main = page.locator('.main');
  const stimulus = main.locator('.stimulus-content');
  await expect(main).toHaveAttribute('data-sidebar-open', 'true');
  await expect(stimulus).toBeVisible();
  const bounds = await stimulus.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      x: rect.x, y: rect.y, width: rect.width, height: rect.height,
    };
  });
  expect(bounds.x).toBe(650);
  expect(bounds.y).toBe(100);
  expect(bounds.width).toBe(300);
  expect(bounds.height).toBe(200);
});

test('relative stimulus keeps its content box as the containing block for positioned descendants', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = false;
    config.components['react-component'].style = {
      position: 'relative',
      width: '300px',
      padding: '0',
    };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-react-component');
  const content = page.locator('.main .stimulus-content');
  await expect(content).toBeVisible();
  const bounds = await content.evaluate((element) => {
    const descendant = document.createElement('div');
    Object.assign(descendant.style, {
      position: 'absolute', right: '0', width: '10px', height: '10px',
    });
    element.appendChild(descendant);
    return {
      contentRight: element.getBoundingClientRect().right,
      descendantRight: descendant.getBoundingClientRect().right,
      position: getComputedStyle(element).position,
    };
  });
  expect(bounds.position).toBe('relative');
  expect(bounds.descendantRight).toBe(bounds.contentRight);
});

for (const maxWidth of ['100%', 'max-content', 'fit-content']) {
  test(`configured stimulus remains clamped to sidebar content with maxWidth ${maxWidth}`, async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 900 });
    await page.route('**/demo-style/config.json', async (route) => {
      const result = await route.fetch();
      const config = await result.json();
      config.uiConfig.withSidebar = true;
      config.components['markdown-component'].style = {
        ...config.components['markdown-component'].style,
        width: '100%',
        maxWidth,
      };
      delete config.components['markdown-component'].style.margin;
      await route.fulfill({ response: result, json: config });
    });
    await page.goto('/demo-style/reviewer-markdown-component');

    const main = page.locator('.main');
    const stimulus = main.locator('.stimulus-content');
    await expect(main).toHaveAttribute('data-sidebar-open', 'true');
    await expect(stimulus).toBeVisible();
    const bounds = await stimulus.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      const mainElement = node.closest('.main')!;
      const mainRect = mainElement.getBoundingClientRect();
      const mainStyle = getComputedStyle(mainElement);
      const contentRight = mainRect.right - Number.parseFloat(mainStyle.paddingRight);
      return { right: rect.right, contentRight };
    });
    expect(bounds.right).toBeLessThanOrEqual(bounds.contentRight + 1);
  });
}

for (const [width, maxWidth] of [['min-content', 'max-content'], ['max-content', 'min-content']] as const) {
  test(`intrinsic configured width ${width} respects maxWidth ${maxWidth} in sidebar space`, async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 900 });
    await page.route('**/demo-style/config.json', async (route) => {
      const result = await route.fetch();
      const config = await result.json();
      config.uiConfig.withSidebar = true;
      config.components['react-component'].style = {
        ...config.components['react-component'].style,
        width,
        maxWidth,
      };
      delete config.components['react-component'].style.margin;
      await route.fulfill({ response: result, json: config });
    });
    await page.goto('/demo-style/reviewer-react-component');

    const main = page.locator('.main');
    const stimulus = main.locator('.stimulus-content');
    const content = main.locator('.stimulus-content');
    await expect(main).toHaveAttribute('data-sidebar-open', 'true');
    await expect(stimulus).toBeVisible();
    const bounds = await content.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const parent = element.parentElement!;
      const parentStyle = getComputedStyle(parent);
      return {
        width: rect.width,
        widthStyle: (element as HTMLElement).style.width,
        available: parent.clientWidth - Number.parseFloat(parentStyle.paddingLeft) - Number.parseFloat(parentStyle.paddingRight),
      };
    });
    expect(bounds.widthStyle).toBe(width);
    expect(bounds.width).toBeLessThanOrEqual(bounds.available);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  });
}

for (const maxWidth of ['initial', 'unset', 'inherit'] as const) {
  test(`max-content width with maxWidth ${maxWidth} stays within sidebar space`, async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 900 });
    await page.route('**/demo-style/config.json', async (route) => {
      const result = await route.fetch();
      const config = await result.json();
      config.uiConfig.withSidebar = true;
      config.components['react-component'].style = {
        ...config.components['react-component'].style,
        width: 'max-content',
        maxWidth,
      };
      delete config.components['react-component'].style.margin;
      await route.fulfill({ response: result, json: config });
    });
    await page.goto('/demo-style/reviewer-react-component');
    await expect(page.locator('.main')).toHaveAttribute('data-sidebar-open', 'true');
    const stimulus = page.locator('.main .stimulus-content');
    const viewport = page.locator('.main .study-content');
    const content = stimulus;
    await expect(stimulus).toBeVisible();
    await page.addStyleTag({ content: '.main[data-sidebar-open="true"] { --sidebar-content-offset: calc(100% - 200px); }' });
    await expect.poll(() => content.evaluate((element) => element.getBoundingClientRect().width)).toBeLessThanOrEqual(350);
    const bounds = await content.evaluate((element) => ({
      width: element.getBoundingClientRect().width,
      widthStyle: (element as HTMLElement).style.width,
    }));
    expect(bounds.widthStyle).toBe('max-content');
    const available = await viewport.evaluate((element) => element.clientWidth - Number.parseFloat(getComputedStyle(element).paddingLeft) - Number.parseFloat(getComputedStyle(element).paddingRight));
    expect(bounds.width).toBeLessThanOrEqual(available);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  });
}

for (const maxWidth of ['none', 'NONE', ' none '] as const) {
  test(`maxWidth ${JSON.stringify(maxWidth)} is capped by sidebar space`, async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 900 });
    await page.route('**/demo-style/config.json', async (route) => {
      const result = await route.fetch();
      const config = await result.json();
      config.uiConfig.withSidebar = true;
      config.components['react-component'].style = {
        ...config.components['react-component'].style,
        width: '800px',
        maxWidth,
      };
      delete config.components['react-component'].style.margin;
      await route.fulfill({ response: result, json: config });
    });
    await page.goto('/demo-style/reviewer-react-component');
    await expect(page.locator('.main')).toHaveAttribute('data-sidebar-open', 'true');
    const stimulus = page.locator('.main .stimulus-content');
    await expect(stimulus).toBeVisible();
    await page.addStyleTag({ content: '.main[data-sidebar-open="true"] { --sidebar-content-offset: calc(100% - 200px); }' });
    await expect.poll(() => stimulus.evaluate((element) => element.getBoundingClientRect().width)).toBeLessThanOrEqual(350);
    const bounds = await stimulus.evaluate((element) => {
      const parent = element.parentElement!;
      const parentStyle = getComputedStyle(parent);
      return {
        width: element.getBoundingClientRect().width,
        available: parent.clientWidth - Number.parseFloat(parentStyle.paddingLeft) - Number.parseFloat(parentStyle.paddingRight),
      };
    });
    expect(bounds.width).toBeLessThanOrEqual(bounds.available);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  });
}

for (const maxWidth of ['-webkit-fill-available', '0', '0e0', 'var(--my-cap, max-content)'] as const) {
  test(`valid maxWidth ${maxWidth} is preserved and constrained in sidebar space`, async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 900 });
    await page.route('**/demo-style/config.json', async (route) => {
      const result = await route.fetch();
      const config = await result.json();
      config.uiConfig.withSidebar = true;
      config.components['react-component'].style = {
        width: '1200px',
        maxWidth,
      };
      delete config.components['react-component'].style.margin;
      await route.fulfill({ response: result, json: config });
    });
    await page.goto('/demo-style/reviewer-react-component');
    await expect(page.locator('.main')).toHaveAttribute('data-sidebar-open', 'true');
    const stimulus = page.locator('.main .stimulus-content');
    const content = page.locator('.main .stimulus-content');
    if (maxWidth !== '0' && maxWidth !== '0e0') await expect(stimulus).toBeVisible();
    await page.addStyleTag({ content: '.main[data-sidebar-open="true"] { --sidebar-content-offset: calc(100% - 200px); }' });
    const bounds = await content.evaluate((element) => {
      const parent = element.parentElement!;
      const parentStyle = getComputedStyle(parent);
      return {
        width: element.getBoundingClientRect().width,
        available: parent.clientWidth - Number.parseFloat(parentStyle.paddingLeft) - Number.parseFloat(parentStyle.paddingRight),
      };
    });
    if (maxWidth === '0' || maxWidth === '0e0') expect(bounds.width).toBe(0);
    else expect(bounds.width).toBeLessThanOrEqual(bounds.available);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  });
}

test('max-content width with fit-content maxWidth stays inside available sidebar space', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = true;
    config.components['react-component'].style = {
      ...config.components['react-component'].style,
      width: 'max-content',
      maxWidth: 'fit-content',
    };
    delete config.components['react-component'].style.margin;
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-react-component');
  await expect(page.locator('.main')).toHaveAttribute('data-sidebar-open', 'true');
  const stimulus = page.locator('.main .stimulus-content');
  const content = page.locator('.main .stimulus-content');
  await expect(stimulus).toBeVisible();
  await page.addStyleTag({ content: '.main[data-sidebar-open="true"] { --sidebar-content-offset: calc(100% - 200px); }' });
  await expect.poll(() => content.evaluate((element) => element.getBoundingClientRect().width)).toBeLessThanOrEqual(200);
  const bounds = await content.evaluate((element) => {
    const parent = element.parentElement!;
    const parentStyle = getComputedStyle(parent);
    return {
      width: element.getBoundingClientRect().width,
      widthStyle: (element as HTMLElement).style.width,
      available: parent.clientWidth - Number.parseFloat(parentStyle.paddingLeft) - Number.parseFloat(parentStyle.paddingRight),
    };
  });
  expect(bounds.widthStyle).toBe('max-content');
  expect(bounds.width).toBeLessThanOrEqual(bounds.available);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
});

test('fixed-width stimulus aligns with above-stimulus content in the sidebar layout', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.route('**/demo-style/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = true;
    config.components['react-component'].style = {
      ...config.components['react-component'].style,
      width: '700px',
      margin: '20px auto',
    };
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-style/reviewer-react-component');

  const main = page.locator('.main');
  const stimulus = main.locator('.stimulus-content');
  const content = main.locator('.stimulus-content');
  const aboveStimulus = main.locator('.responseBlock-aboveStimulus');
  await expect(main).toHaveAttribute('data-sidebar-open', 'true');
  await expect(content).toHaveCSS('width', '700px');
  await expect(stimulus).toHaveCSS('margin-top', '20px');
  await expect(aboveStimulus).toBeVisible();
  const leftEdges = await Promise.all([
    stimulus.evaluate((element) => element.getBoundingClientRect().left),
    aboveStimulus.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return rect.left + Number.parseFloat(getComputedStyle(element).paddingLeft);
    }),
  ]);
  expect(Math.abs(leftEdges[0] - leftEdges[1])).toBeLessThanOrEqual(1);
});

test('form blocks and stimulus center within the available space and allow study CSS overrides', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/demo-form-elements/reviewer-Form%20Elements');
  const main = page.locator('.main');
  const form = main.locator('.responseBlock-belowStimulus');
  const stimulus = main.locator('.stimulus-content');
  const stimulusContent = main.locator('.stimulus-content');
  const actions = main.locator('.responseBlock-actions');
  const next = main.getByRole('button', { name: 'Next', exact: true });
  const sidebar = page.locator('.responseBlock-sidebar');
  await page.getByRole('complementary').locator('.mantine-CloseButton-root').click();
  await expect(form).toHaveCSS('width', '880px');
  await expect(stimulus).toHaveCSS('width', '880px');
  await expect(actions).toHaveCSS('width', '880px');
  await expect(form).toHaveCSS('padding-left', '40px');
  await expect(sidebar).toHaveCSS('padding-left', '0px');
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
  await expect(stimulusContent).toHaveCSS('width', '1000px');
  await expect(actions).toHaveCSS('width', '1000px');

  await page.goto('/demo-form-elements/reviewer-Next%20Button%20Alignment');
  await page.getByRole('complementary').locator('.mantine-CloseButton-root').click();
  await expect(actions).toHaveCSS('padding-left', '40px');
  const leftEdges = await Promise.all([
    form.evaluate((block) => block.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(block).paddingLeft)),
    next.evaluate((button) => button.getBoundingClientRect().left),
  ]);
  expect(Math.abs(leftEdges[0] - leftEdges[1])).toBeLessThanOrEqual(1);

  await page.goto('/demo-style/reviewer-responses');
  await page.getByRole('complementary').locator('.mantine-CloseButton-root').click();
  await page.setViewportSize({ width: 760, height: 900 });
  await expect(form).toHaveCSS('width', '728px');
  const padding = await form.evaluate((block) => Number.parseFloat(getComputedStyle(block).paddingLeft));
  expect(padding).toBeGreaterThanOrEqual(16);
  expect(padding).toBeLessThan(40);
});

test('study CSS max-width overrides apply when the sidebar is open', async ({ page }) => {
  await page.setViewportSize({ width: 1800, height: 900 });
  await page.route('**/demo-form-elements/config.json', async (route) => {
    const result = await route.fetch();
    const config = await result.json();
    config.uiConfig.withSidebar = true;
    config.components['Form Elements'].withSidebar = true;
    await route.fulfill({ response: result, json: config });
  });
  await page.goto('/demo-form-elements/reviewer-Form%20Elements');

  const main = page.locator('.main');
  const form = main.locator('.responseBlock-belowStimulus');
  const stimulus = main.locator('.stimulus-content');
  const stimulusContent = main.locator('.stimulus-content');
  const actions = main.locator('.responseBlock-actions');
  await expect(main).toHaveAttribute('data-sidebar-open', 'true');
  await page.addStyleTag({ content: '.responseBlock-belowStimulus, .stimulus, .responseBlock-actions { max-width: 1000px; }' });
  const widths = await Promise.all([
    form.evaluate((block) => block.getBoundingClientRect().width),
    stimulus.evaluate((block) => block.getBoundingClientRect().width),
    stimulusContent.evaluate((block) => block.getBoundingClientRect().width),
    actions.evaluate((block) => block.getBoundingClientRect().width),
  ]);
  expect(widths).toEqual([1000, 1000, 1000, 1000]);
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
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/demo-form-elements/reviewer-Form%20Elements');
  await page.getByRole('complementary').locator('.mantine-CloseButton-root').click();
  await expect(page.locator('#q-numerical input[type="text"]')).toHaveCSS('width', '150px');
  await expect(page.locator('#q-short-text input')).toHaveCSS('width', '280px');
  await expect(page.locator('#q-dropdown .mantine-Input-wrapper')).toHaveCSS('width', '280px');
  const widths = await page.locator('#q-long-text').evaluate((response) => ({
    response: response.getBoundingClientRect().width,
    field: response.querySelector('textarea')!.getBoundingClientRect().width,
    numericalQuestion: document.querySelector('#q-numerical')!.getBoundingClientRect().width,
  }));
  expect(widths.response).toBeCloseTo(800, 0);
  expect(widths.field).toBeCloseTo(widths.response, 0);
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
  await expect(wrapper).toHaveCSS('width', '280px');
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
    await expect(page.locator(`#${id}`)).toHaveCSS('width', '800px');
  }
  for (const id of ['q-long-text', 'q-numerical']) {
    await expect(page.locator(`#${id}`)).toHaveCSS('width', '1800px');
    await expect(page.locator(`#${id} .mantine-Input-wrapper`)).toHaveCSS('width', '1800px');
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
  await expect(page.locator('#custom-response-demo')).toHaveCSS('width', '800px');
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
