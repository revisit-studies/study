import {
  cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import {
  afterEach, beforeAll, describe, expect, test, vi,
} from 'vitest';
import ShapeButtons from '../ShapeButtons';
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
  id: 'shape', prompt: 'Click the matching shape.', location: 'belowStimulus', type: 'custom', path: 'demo-custom-form-elements/assets/ShapeButtons.tsx',
};

function renderButtons({
  value = null, disabled = false, isAnalysis = false, error,
}: { value?: string | null; disabled?: boolean; isAnalysis?: boolean; error?: string } = {}) {
  const field = { setValue: vi.fn(), onBlur: vi.fn(), getInputProps: vi.fn() as never };
  render(
    <MantineProvider env="test">
      <ShapeButtons
        response={response}
        value={value}
        error={error}
        disabled={disabled}
        isAnalysis={isAnalysis}
        index={1}
        enumerateQuestions={false}
        field={field}
      />
    </MantineProvider>,
  );
  return field;
}

describe('demo-custom-form-elements ShapeButtons', () => {
  test('stores the clicked shape through the field', () => {
    const field = renderButtons();

    fireEvent.click(screen.getByRole('button', { name: 'Circle' }));
    expect(field.setValue).toHaveBeenLastCalledWith('circle');

    fireEvent.blur(screen.getByRole('button', { name: 'Circle' }));
    expect(field.onBlur).toHaveBeenCalled();
  });

  test('marks only the stored shape as pressed', () => {
    renderButtons({ value: 'square' });

    expect(screen.getByRole('button', { name: 'Square' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Triangle' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Circle' }).getAttribute('aria-pressed')).toBe('false');
  });

  test('shows the prompt and the error reVISit passes in', () => {
    renderButtons({ error: 'Please answer this question.' });

    expect(screen.getByText('Click the matching shape.')).toBeTruthy();
    expect(screen.getByText(/pictured object is a slice of pizza/)).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Please answer this question.');
    expect(screen.getByText('Please answer this question.')).toBeTruthy();
  });

  test('ignores clicks while disabled', () => {
    const field = renderButtons({ disabled: true });

    fireEvent.click(screen.getByRole('button', { name: 'Triangle' }));
    expect(field.setValue).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Triangle' }).style.opacity).toBe('0.5');
  });

  test('stays unclickable but not dimmed in a replay', () => {
    const field = renderButtons({ value: 'circle', disabled: true, isAnalysis: true });

    fireEvent.click(screen.getByRole('button', { name: 'Triangle' }));
    expect(field.setValue).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Circle' }).style.opacity).toBe('1');
    expect(screen.getByRole('button', { name: 'Circle' }).hasAttribute('disabled')).toBe(false);
  });
});
