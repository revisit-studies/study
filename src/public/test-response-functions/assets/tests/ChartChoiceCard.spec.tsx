import {
  cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import {
  afterEach, beforeAll, describe, expect, test, vi,
} from 'vitest';
import ChartChoiceCard, { validate } from '../ChartChoiceCard';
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
  id: 'chart-choice',
  prompt: 'Pick a chart type, then rate your confidence.',
  location: 'belowStimulus',
  type: 'custom',
  path: 'test-response-functions/assets/ChartChoiceCard.tsx',
  parameters: { chartOptions: ['Bar', 'Line'], minimumConfidence: 80 },
};

function renderInputs(
  value: { chartType?: string; confidence?: number | null; rationale?: string } | null = null,
  error?: string,
  { disabled = false, isAnalysis = false } = {},
) {
  const field = { setValue: vi.fn(), onBlur: vi.fn(), getInputProps: vi.fn() as never };
  render(
    <MantineProvider env="test">
      <ChartChoiceCard
        response={response}
        parameters={response.parameters as { chartOptions: string[]; minimumConfidence: number }}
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

describe('test-response-functions ChartChoiceCard', () => {
  test('stores the whole shared answer when one input changes', () => {
    const field = renderInputs({ chartType: 'Bar', confidence: 90, rationale: 'Compare' });

    fireEvent.click(screen.getByRole('button', { name: 'Line' }));
    expect(field.setValue).toHaveBeenLastCalledWith({ chartType: 'Line', confidence: 90, rationale: 'Compare' });
  });

  test('uses the chart options and minimum from parameters', () => {
    renderInputs();

    expect(screen.queryByRole('button', { name: 'Scatter' })).toBeNull();
    expect(screen.getByText('Choose a confidence of at least 80.')).toBeTruthy();
  });

  test('shows the prompt, the error and the saved answer', () => {
    renderInputs({ chartType: 'Bar', confidence: 50, rationale: '' }, 'Set confidence to at least 80 to continue.');

    expect(screen.getByText('Pick a chart type, then rate your confidence.')).toBeTruthy();
    expect(screen.getByText('Set confidence to at least 80 to continue.')).toBeTruthy();
    expect(screen.getByText('{"chartType":"Bar","confidence":50,"rationale":""}')).toBeTruthy();
  });

  test('is read-only but not greyed out in a replay', () => {
    const field = renderInputs({ chartType: 'Bar', confidence: 90, rationale: 'Compare' }, undefined, { disabled: true, isAnalysis: true });

    const line = screen.getByRole('button', { name: 'Line' });
    expect(line.hasAttribute('disabled')).toBe(false);
    fireEvent.click(line);
    expect(field.setValue).not.toHaveBeenCalled();
    const confidence = screen.getByLabelText('Confidence') as HTMLInputElement;
    expect(confidence.disabled).toBe(false);
    expect(confidence.readOnly).toBe(true);
  });

  test('is greyed out when disabled outside a replay', () => {
    renderInputs(null, undefined, { disabled: true });

    expect(screen.getByRole('button', { name: 'Line' }).hasAttribute('disabled')).toBe(true);
    expect((screen.getByLabelText('Confidence') as HTMLInputElement).disabled).toBe(true);
  });

  test('validate checks the inputs together against parameters', () => {
    expect(validate(null, {}, response)).toBe('Select a chart type to continue.');
    expect(validate({ chartType: 'Bar', confidence: 70 }, {}, response)).toBe('Set confidence to at least 80 to continue.');
    expect(validate({ chartType: 'Bar', confidence: 120 }, {}, response)).toBe('Set confidence to 100 or less to continue.');
    expect(validate({ chartType: 'Bar', confidence: 85 }, {}, response)).toBeNull();
  });
});
