import {
  cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import {
  afterEach, beforeAll, describe, expect, test, vi,
} from 'vitest';
import PointsSplit, { validate } from '../PointsSplit';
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

const parameters = { options: ['Data source', 'Design', 'Author'], total: 10 };
const response: CustomResponse = {
  id: 'trust-points',
  prompt: 'Split 10 points across the factors.',
  location: 'belowStimulus',
  type: 'custom',
  path: 'demo-custom-form-elements/assets/PointsSplit.tsx',
  parameters,
};

function renderSplit(value: Record<string, number> | null = null, { disabled = false, isAnalysis = false, error = undefined as string | undefined } = {}) {
  const field = { setValue: vi.fn(), onBlur: vi.fn(), getInputProps: vi.fn() as never };
  render(
    <MantineProvider env="test">
      <PointsSplit
        response={response}
        parameters={parameters}
        value={value}
        disabled={disabled}
        isAnalysis={isAnalysis}
        error={error}
        index={1}
        enumerateQuestions={false}
        field={field}
      />
    </MantineProvider>,
  );
  return field;
}

const input = (option: string) => screen.getByLabelText(option) as HTMLInputElement;

describe('demo-custom-form-elements PointsSplit', () => {
  test('shows one input per option from parameters and the running total', () => {
    renderSplit({ 'Data source': 6 });

    expect(input('Data source').value).toBe('6');
    expect(input('Author').value).toBe('');
    expect(screen.getByText('6 of 10 points assigned.')).toBeTruthy();
  });

  test('stores the whole split when one option changes', () => {
    const field = renderSplit({ 'Data source': 6 });

    fireEvent.change(input('Design'), { target: { value: '4' } });
    expect(field.setValue).toHaveBeenLastCalledWith({ 'Data source': 6, Design: 4 });
  });

  test('removes an option when its input is cleared', () => {
    const field = renderSplit({ 'Data source': 6, Design: 4 });

    fireEvent.change(input('Design'), { target: { value: '' } });
    expect(field.setValue).toHaveBeenLastCalledWith({ 'Data source': 6 });
  });

  test('is read-only but not greyed out in a replay', () => {
    renderSplit({ 'Data source': 10 }, { disabled: true, isAnalysis: true });

    expect(input('Data source').disabled).toBe(false);
    expect(input('Data source').readOnly).toBe(true);
    expect(screen.getByText('All 10 points assigned.')).toBeTruthy();
  });

  test('announces the error and links it to every input', () => {
    renderSplit({ 'Data source': 6 }, { error: 'Assign all 10 points: 4 left.' });

    expect(screen.getByRole('alert').textContent).toBe('Assign all 10 points: 4 left.');
    parameters.options.forEach((option) => {
      const description = input(option).getAttribute('aria-describedby')!.split(' ')
        .map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      expect(description).toContain('Assign all 10 points: 4 left.');
      expect(input(option).getAttribute('aria-invalid')).toBe('true');
    });
  });

  test('validate requires the points to add up to the total', () => {
    expect(validate(null, {}, response)).toBe('Assign all 10 points: 10 left.');
    expect(validate({ 'Data source': 6 }, {}, response)).toBe('Assign all 10 points: 4 left.');
    expect(validate({ 'Data source': 6, Design: 7 }, {}, response)).toBe('Remove 3 points: the total is 13.');
    expect(validate({ 'Data source': 6, Design: 4 }, {}, response)).toBeNull();
  });
});
