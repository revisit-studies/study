import { MantineProvider } from '@mantine/core';
import { cleanup, render } from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import { InputLabel } from '../InputLabel';

beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('InputLabel', () => {
  test('hides the asterisk from screen readers and says required after the question', () => {
    const { container } = render(
      <MantineProvider env="test">
        <InputLabel prompt="Enter a number" required enumerateQuestions={false} />
      </MantineProvider>,
    );

    expect(container.querySelector('.required-asterisk')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.textContent).toMatch(/Enter a number[\s\S]*required/);
  });

  test('does not say required for optional questions', () => {
    const { container } = render(
      <MantineProvider env="test">
        <InputLabel prompt="Enter a number" enumerateQuestions={false} />
      </MantineProvider>,
    );

    expect(container.querySelector('.required-asterisk')).toBeNull();
    expect(container.textContent).not.toContain('required');
  });
});
