import { MantineProvider } from '@mantine/core';
import { cleanup, render, screen } from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import type { RadioResponse } from '../../../parser/types';
import { RadioInput } from '../RadioInput';

vi.mock('../../../store/hooks/useStoredAnswer', () => ({
  useStoredAnswer: () => ({}),
}));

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

describe('RadioInput', () => {
  test('option info text is the description of the option', () => {
    const response: RadioResponse = {
      id: 'workload',
      prompt: 'What contributed more?',
      type: 'radio',
      options: [
        { label: 'Mental demand', value: 'mental', infoText: 'How much thinking was required?' },
        { label: 'Physical demand', value: 'physical' },
      ],
    };

    render(
      <MantineProvider env="test">
        <RadioInput response={response} disabled={false} answer={{}} index={1} enumerateQuestions={false} />
      </MantineProvider>,
    );

    const describedBy = screen.getByRole('radio', { name: 'Mental demand' }).getAttribute('aria-describedby');
    expect(document.getElementById(describedBy!)?.textContent).toBe('How much thinking was required?');
    expect(screen.getByRole('radio', { name: 'Physical demand' }).getAttribute('aria-describedby')).toBeNull();
  });

  test('horizontal options are named by their rendered label, not the raw text', () => {
    const response: RadioResponse = {
      id: 'pleasure',
      prompt: 'How do you feel?',
      type: 'radio',
      horizontal: true,
      options: [
        { label: '![pleasure1](pleasure1.png)', value: '1' },
        { label: '![pleasure2](pleasure2.png)', value: '2' },
      ],
    };

    render(
      <MantineProvider env="test">
        <RadioInput response={response} disabled={false} answer={{}} index={1} enumerateQuestions={false} />
      </MantineProvider>,
    );

    expect(screen.getByRole('radio', { name: 'pleasure1' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'pleasure2' })).toBeTruthy();
  });
});
