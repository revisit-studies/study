import {
  cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import {
  afterEach, beforeAll, describe, expect, test, vi,
} from 'vitest';
import ClockDial from '../ClockDial';
import { CustomResponse } from '../../../../parser/types';

// jsdom has no matchMedia, which MantineProvider reads for the color scheme, and no pointer capture.
beforeAll(() => {
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => true);
  // A 220px dial at the top left of the page, so its center is (110, 110).
  Element.prototype.getBoundingClientRect = vi.fn(() => ({
    left: 0, top: 0, width: 220, height: 220, right: 220, bottom: 220, x: 0, y: 0, toJSON: () => ({}),
  }));
});

afterEach(cleanup);

const response: CustomResponse = {
  id: 'time', prompt: 'Drag the hand to the time.', location: 'belowStimulus', type: 'custom', path: 'demo-custom-form-elements/assets/ClockDial.tsx',
};

function renderDial({ value = null, disabled = false, isAnalysis = false }: { value?: string | null; disabled?: boolean; isAnalysis?: boolean } = {}) {
  const field = { setValue: vi.fn(), onBlur: vi.fn(), getInputProps: vi.fn() as never };
  render(
    <MantineProvider env="test">
      <ClockDial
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
  return { field, dial: screen.getByRole('slider', { name: 'Time' }) };
}

describe('demo-custom-form-elements ClockDial', () => {
  test('has no hand and describes the target time', () => {
    const { dial } = renderDial();

    expect(dial.getAttribute('aria-valuetext')).toBe('No hand position selected');
    const description = dial.getAttribute('aria-describedby')!.split(' ')
      .map((id) => document.getElementById(id)!.textContent).join(' ');
    expect(description).toContain('The digital clock shows 4:30.');
    expect(dial.querySelectorAll('line')).toHaveLength(0);
  });

  test('describes the hand angle without reading out the selected time', () => {
    const { dial } = renderDial({ value: '3:00' });
    expect(dial.getAttribute('aria-valuetext')).toBe('Hand at 90 degrees clockwise from the top');
    expect(dial.getAttribute('aria-valuetext')).not.toContain('3:00');
  });

  test('gives neighbouring steps distinct descriptions, including across 12', () => {
    const descriptions = ['4:15', '4:30', '4:45', '11:45', '12:00', '12:15'].map((time) => {
      const text = renderDial({ value: time }).dial.getAttribute('aria-valuetext');
      cleanup();
      return text;
    });
    expect(descriptions).toEqual([127.5, 135, 142.5, 352.5, 0, 7.5].map((angle) => `Hand at ${angle} degrees clockwise from the top`));
  });

  test('moves the hand by 15 minutes per arrow key and wraps around 12', () => {
    const { field, dial } = renderDial({ value: '4:15' });

    fireEvent.keyDown(dial, { key: 'ArrowRight' });
    expect(field.setValue).toHaveBeenLastCalledWith('4:30');

    cleanup();
    const atTwelve = renderDial({ value: '12:00' });
    fireEvent.keyDown(atTwelve.dial, { key: 'ArrowLeft' });
    expect(atTwelve.field.setValue).toHaveBeenLastCalledWith('11:45');
  });

  test('sets the time from where the pointer touches the dial', () => {
    const { field, dial } = renderDial();

    // Straight right of the center is 3 o'clock, straight below is 6.
    fireEvent.pointerDown(dial, { clientX: 200, clientY: 110, pointerId: 1 });
    expect(field.setValue).toHaveBeenLastCalledWith('3:00');
    fireEvent.pointerMove(dial, { clientX: 110, clientY: 200, pointerId: 1 });
    expect(field.setValue).toHaveBeenLastCalledWith('6:00');
    fireEvent.pointerUp(dial, { pointerId: 1 });
    expect(field.onBlur).toHaveBeenCalled();
  });

  test('ignores input while disabled and is not dimmed in a replay', () => {
    const { field, dial } = renderDial({ value: '4:30', disabled: true, isAnalysis: true });

    fireEvent.keyDown(dial, { key: 'ArrowRight' });
    fireEvent.pointerDown(dial, { clientX: 200, clientY: 110, pointerId: 1 });
    expect(field.setValue).not.toHaveBeenCalled();
    expect(dial.getAttribute('aria-valuetext')).toBe('Hand at 135 degrees clockwise from the top');
    expect(dial.style.opacity).toBe('1');
  });
});
