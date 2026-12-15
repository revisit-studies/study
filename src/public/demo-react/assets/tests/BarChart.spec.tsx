import { fireEvent, render } from '@testing-library/react';
import {
  describe, expect, test, vi,
} from 'vitest';
import BarChart from '../BarChart';

function renderChart(barData: number[]) {
  const setAnswer = vi.fn();
  const { container } = render(
    <BarChart
      globalVariables={{}}
      registerGlobalStoreUpdater={() => () => undefined}
      parameters={{ barData }}
      answers={{}}
      provenanceState={undefined}
      setAnswer={setAnswer}
      useTrrack={vi.fn() as never}
    />,
  );
  const bars = Array.from(container.querySelectorAll<SVGRectElement>('rect.bar'));
  return { container, bars, setAnswer };
}

describe('demo-react BarChart', () => {
  test('draws one bar per value from its parameters', () => {
    expect(renderChart([0.32, 0.01, 1.2, 1.3, 0.82, 0.4, 0.3]).bars).toHaveLength(7);
    expect(renderChart([1.2, 1.2, 1.2, 1.3, 0.82, 0.4, -0.3, 0.3]).bars).toHaveLength(8);
  });

  test('draws negative values to the left of zero', () => {
    const { bars } = renderChart([1, -1]);
    const positiveX = Number(bars[0].getAttribute('x'));
    const negativeX = Number(bars[1].getAttribute('x'));
    const negativeWidth = Number(bars[1].getAttribute('width'));

    expect(negativeX).toBeLessThan(positiveX);
    expect(negativeX + negativeWidth).toBeCloseTo(positiveX);
  });

  test('sends the clicked value as the answer and outlines only that bar', () => {
    const { bars, setAnswer } = renderChart([0.32, 0.01, 1.2, 1.3]);

    fireEvent.click(bars[3]);
    expect(setAnswer).toHaveBeenLastCalledWith({ status: true, answers: { 'selected-bar': 1.3 } });
    expect(bars.map((bar) => bar.getAttribute('stroke'))).toEqual(['none', 'none', 'none', 'currentColor']);

    // A later click replaces the answer and moves the outline.
    fireEvent.click(bars[0]);
    expect(setAnswer).toHaveBeenLastCalledWith({ status: true, answers: { 'selected-bar': 0.32 } });
    expect(bars.map((bar) => bar.getAttribute('stroke'))).toEqual(['currentColor', 'none', 'none', 'none']);
  });

  test('formats axis labels like a D3 axis', () => {
    const { container } = renderChart([-0.3, 1.3]);
    const labels = Array.from(container.querySelectorAll('text')).map((label) => label.textContent);

    expect(labels).toContain('0.0');
    expect(labels).toContain('1.0');
    expect(labels).toContain('−0.2');
  });
});
