import {
  cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import {
  afterEach, beforeAll, describe, expect, test, vi,
} from 'vitest';
import HslColorPicker, { score } from '../HslColorPicker';
import { CustomResponse } from '../../../../parser/types';

// jsdom has no matchMedia, which MantineProvider reads for the color scheme.
beforeAll(() => {
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
});

afterEach(cleanup);

const response: CustomResponse = {
  id: 'color', prompt: 'Pick the matching color.', location: 'belowStimulus', type: 'custom', path: 'demo-custom-form-elements/assets/HslColorPicker.tsx',
};

function renderPicker(value: { h: number; s: number; l: number } | null = null, disabled = false) {
  const field = { setValue: vi.fn(), onBlur: vi.fn(), getInputProps: vi.fn() as never };
  render(
    <MantineProvider env="test">
      <HslColorPicker
        response={response}
        value={value}
        disabled={disabled}
        isAnalysis={false}
        index={1}
        enumerateQuestions={false}
        field={field}
      />
    </MantineProvider>,
  );
  return field;
}

describe('demo-custom-form-elements HslColorPicker', () => {
  test('shows no color until one is picked', () => {
    renderPicker();
    expect(screen.getByText('No color yet')).toBeTruthy();
  });

  test('describes the target color without giving numerical settings', () => {
    renderPicker();
    const hue = screen.getByRole('slider', { name: 'Hue' });
    const description = hue.getAttribute('aria-describedby')!.split(' ')
      .map((id) => document.getElementById(id)!.textContent).join(' ');
    expect(description).toContain('vivid, warm orange');
    expect(description).not.toMatch(/[0-9#]/);
  });

  test.each<[number, string]>([
    [0, 'red'], [30, 'orange'], [60, 'yellow'], [120, 'green'], [180, 'cyan'], [240, 'blue'], [300, 'magenta'], [359, 'red'],
  ])('names hue %s as %s across the spectrum', (hue, name) => {
    renderPicker({ h: hue, s: 85, l: 55 });
    expect(screen.getByRole('slider', { name: 'Hue' }).getAttribute('aria-valuetext')).toBe(`${hue} degrees, ${name}`);
  });

  test('stores the whole color when one slider moves', () => {
    const field = renderPicker({ h: 28, s: 85, l: 55 });

    fireEvent.keyDown(screen.getByRole('slider', { name: 'Hue' }), { key: 'ArrowRight' });
    expect(field.setValue).toHaveBeenLastCalledWith({ h: 29, s: 85, l: 55 });

    fireEvent.keyDown(screen.getByRole('slider', { name: 'Lightness' }), { key: 'ArrowLeft' });
    expect(field.setValue).toHaveBeenLastCalledWith({ h: 28, s: 85, l: 54 });
  });

  test('keeps the slider thumbs visible when disabled, as in a replay', () => {
    renderPicker({ h: 28, s: 85, l: 55 }, true);

    ['Hue', 'Saturation', 'Lightness'].forEach((name, position) => {
      const thumb = screen.getByRole('slider', { name });
      expect(thumb.style.display).toBe('flex');
      expect(thumb.getAttribute('aria-valuenow')).toBe(['28', '85', '55'][position]);
    });
  });

  test('shows the picked color as hex', () => {
    renderPicker({ h: 0, s: 100, l: 50 });
    expect(screen.getByText('#ff0000')).toBeTruthy();
  });
});

describe('demo-custom-form-elements HslColorPicker score', () => {
  const target = { h: 28, s: 85, l: 55 };

  test('gives an exact match full marks', () => {
    expect(score(target, {}, response, target)).toBe(1);
  });

  test('gives a close color partial credit and a far one none', () => {
    const close = score({ h: 30, s: 80, l: 55 }, {}, response, target) as number;
    expect(close).toBeGreaterThan(0.8);
    expect(close).toBeLessThan(1);
    expect(score({ h: 210, s: 85, l: 55 }, {}, response, target)).toBe(0);
  });

  test('treats hue as a circle', () => {
    const nearRed = { h: 2, s: 80, l: 50 };
    expect(score({ h: 358, s: 80, l: 50 }, {}, response, nearRed)).toBeGreaterThan(0.9);
  });

  test('leaves the answer ungraded without a color or a correct answer', () => {
    expect(score(null, {}, response, target)).toBeNull();
    expect(score(target, {}, response, undefined)).toBeNull();
  });
});
