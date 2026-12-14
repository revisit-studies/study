import { MantineProvider } from '@mantine/core';
import { cleanup, render, screen } from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import type { ShortTextResponse } from '../../../parser/types';
import { StringInput } from '../StringInput';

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

describe('StringInput', () => {
  test('question info text is part of the field description', () => {
    const response: ShortTextResponse = {
      id: 'age',
      prompt: 'Age',
      type: 'shortText',
      infoText: 'Count only full years',
    };

    render(
      <MantineProvider env="test">
        <StringInput response={response} disabled={false} answer={{}} index={1} enumerateQuestions={false} />
      </MantineProvider>,
    );

    const describedBy = screen.getByRole('textbox').getAttribute('aria-describedby');
    expect(document.getElementById(describedBy!)?.textContent).toBe('Count only full years');
  });

  test('a field filled from a URL parameter can be read only', () => {
    const response: ShortTextResponse = {
      id: 'prolificId',
      prompt: 'Prolific ID',
      type: 'shortText',
      paramCapture: 'PROLIFIC_PID',
    };

    render(
      <MantineProvider env="test">
        <StringInput response={response} disabled={false} readOnly answer={{ value: 'abc' }} index={1} enumerateQuestions={false} />
      </MantineProvider>,
    );

    const input = screen.getByRole('textbox') as HTMLInputElement;
    expect(input.readOnly).toBe(true);
    expect(input.disabled).toBe(false);
  });
});
