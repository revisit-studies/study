import {
  act, cleanup, render, screen,
} from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import type { ResponseBlockLocation } from '../../parser/types';
import { useNextButtonWidth } from '../useNextButtonWidth';

let notifyResize: () => void;
const disconnect = vi.fn();
const observe = vi.fn();

function Actions({ identifier, location }: { identifier: string; location?: ResponseBlockLocation }) {
  const { ref, width } = useNextButtonWidth(identifier, location);
  return <div ref={ref} data-testid="actions" data-width={width} />;
}

function Trial({
  identifier = 'trial-0', stimulusWidth = 240, responseWidth = 880, showResponse = true,
  location, responseLocation = 'belowStimulus',
}: {
  identifier?: string;
  stimulusWidth?: number;
  responseWidth?: number;
  showResponse?: boolean;
  location?: ResponseBlockLocation;
  responseLocation?: 'aboveStimulus' | 'belowStimulus';
}) {
  return (
    <div className="study-content">
      <div className="stimulus" data-width={stimulusWidth} />
      <div className={`responseBlock-${responseLocation}`} data-width={responseWidth} data-height={showResponse ? 100 : 0}>
        {showResponse && <div>Question</div>}
      </div>
      <Actions identifier={identifier} location={location} />
    </div>
  );
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function getBounds(this: HTMLElement) {
    return { width: Number(this.dataset.width), height: Number(this.dataset.height ?? 0) } as DOMRect;
  });
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) {
      notifyResize = callback;
    }

    observe = observe;

    disconnect = disconnect;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('useNextButtonWidth', () => {
  it('uses the wider rendered response block and follows size changes', () => {
    const { rerender } = render(<Trial />);
    expect(screen.getByTestId('actions').dataset.width).toBe('880');

    rerender(<Trial responseWidth={700} />);
    act(() => notifyResize());
    expect(screen.getByTestId('actions').dataset.width).toBe('700');

    rerender(<Trial stimulusWidth={1000} responseWidth={700} />);
    act(() => notifyResize());
    expect(screen.getByTestId('actions').dataset.width).toBe('1000');
  });

  it('ignores empty response blocks and updates when questions appear or disappear', () => {
    const { rerender } = render(<Trial showResponse={false} />);
    expect(screen.getByTestId('actions').dataset.width).toBe('240');
    expect(observe).toHaveBeenCalledTimes(2);

    rerender(<Trial />);
    act(() => notifyResize());
    expect(screen.getByTestId('actions').dataset.width).toBe('880');

    rerender(<Trial showResponse={false} />);
    act(() => notifyResize());
    expect(screen.getByTestId('actions').dataset.width).toBe('240');
  });

  it('includes responses above the stimulus', () => {
    render(<Trial responseLocation="aboveStimulus" />);
    expect(screen.getByTestId('actions').dataset.width).toBe('880');
  });

  it('leaves sidebar sizing independent', () => {
    render(<Trial location="sidebar" />);
    expect(screen.getByTestId('actions').dataset.width).toBeUndefined();
    expect(observe).not.toHaveBeenCalled();
  });

  it('reconnects for a different trial and disconnects on unmount', () => {
    const { rerender, unmount } = render(<Trial />);
    rerender(<Trial identifier="trial-1" showResponse={false} stimulusWidth={320} />);
    expect(screen.getByTestId('actions').dataset.width).toBe('320');
    expect(disconnect).toHaveBeenCalledTimes(1);
    unmount();
    expect(disconnect).toHaveBeenCalledTimes(2);
  });
});
