import { MantineProvider } from '@mantine/core';
import { cleanup, render, screen } from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import type { SliderResponse } from '../../../parser/types';
import { SliderInput } from '../SliderInput';

beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal('ResizeObserver', class {
    observe() {}

    unobserve() {}

    disconnect() {}
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('SliderInput', () => {
  test('the slider is named by its question and reads the end labels', () => {
    const response: SliderResponse = {
      id: 'performance',
      prompt: 'Performance',
      type: 'slider',
      options: [
        { label: 'Good', value: 0 },
        { label: 'Middle', value: 50 },
        { label: 'Poor', value: 100 },
      ],
      startingValue: 0,
    };

    render(
      <MantineProvider env="test">
        <SliderInput response={response} disabled={false} answer={{ value: 0 }} index={1} enumerateQuestions={false} />
      </MantineProvider>,
    );

    const slider = screen.getByRole('slider');
    expect(slider.getAttribute('aria-valuetext')).toBe('0, Good');
    expect(document.getElementById(slider.getAttribute('aria-labelledby')!)?.textContent).toBe('Performance');
  });
});
