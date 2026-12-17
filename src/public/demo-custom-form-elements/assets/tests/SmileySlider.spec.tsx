import {
  cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import {
  afterEach, beforeAll, describe, expect, test, vi,
} from 'vitest';
import SmileySlider from '../SmileySlider';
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
  id: 'fun', prompt: 'How fun was this task?', location: 'belowStimulus', type: 'custom', path: 'demo-custom-form-elements/assets/SmileySlider.tsx',
};

function renderSlider(value: number | null = null, disabled = false, isAnalysis = false) {
  const field = { setValue: vi.fn(), onBlur: vi.fn(), getInputProps: vi.fn() as never };
  render(
    <MantineProvider env="test">
      <SmileySlider
        response={response}
        value={value}
        disabled={disabled}
        isAnalysis={isAnalysis}
        index={1}
        enumerateQuestions={false}
        field={field}
      />
    </MantineProvider>,
  );
  return { field, slider: screen.getByRole('slider', { name: 'Fun' }) };
}

describe('demo-custom-form-elements SmileySlider', () => {
  test('waits in the middle with a neutral face before an answer', () => {
    const { slider } = renderSlider();

    expect(slider.textContent).toBe('😐');
    expect(slider.getAttribute('aria-valuetext')).toBe('Not rated yet');
    expect(screen.getByText('Sad')).toBeTruthy();
    expect(screen.getByText('Super fun')).toBeTruthy();
  });

  test('shows the face for the stored point', () => {
    const faces = ['😭', '🙁', '😐', '🙂', '😄'];
    faces.forEach((face, point) => {
      const { slider } = renderSlider(point + 1);
      expect(slider.textContent).toBe(face);
      cleanup();
    });
  });

  test('stores the point through the field with the arrow keys', () => {
    const { field, slider } = renderSlider(4);

    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(field.setValue).toHaveBeenLastCalledWith(5);
  });

  test('keeps the face visible when disabled', () => {
    const { slider } = renderSlider(1, true);

    expect(slider.style.display).toBe('flex');
    expect(slider.textContent).toBe('😭');
    expect(slider.getAttribute('aria-valuetext')).toBe('super sad');
  });

  test('is not greyed out in a replay and ignores changes there', () => {
    const { field, slider } = renderSlider(2, true, true);

    expect(slider.closest('[data-disabled]')).toBeNull();
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(field.setValue).not.toHaveBeenCalled();
    expect(field.onBlur).not.toHaveBeenCalled();
  });
});
