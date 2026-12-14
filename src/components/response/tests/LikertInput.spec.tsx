import { MantineProvider } from '@mantine/core';
import { cleanup, render, screen } from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import type { LikertResponse } from '../../../parser/types';
import { LikertInput } from '../LikertInput';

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

describe('LikertInput', () => {
  test('likert options carry the end labels on the first and last option', () => {
    const response: LikertResponse = {
      id: 'likert',
      prompt: 'How useful was it?',
      type: 'likert',
      numItems: 5,
      leftLabel: 'Not useful',
      rightLabel: 'Very useful',
    };

    render(
      <MantineProvider env="test">
        <LikertInput response={response} disabled={false} answer={{}} index={1} enumerateQuestions={false} />
      </MantineProvider>,
    );

    expect(screen.getByRole('radio', { name: '1, Not useful' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: '3' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: '5, Very useful' })).toBeTruthy();
  });
});
