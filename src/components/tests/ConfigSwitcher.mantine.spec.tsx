import { fireEvent, render, screen } from '@testing-library/react';
import {
  afterEach, describe, expect, test, vi,
} from 'vitest';
import { MantineProvider, MultiSelect } from '@mantine/core';
import { getDefaultConditionOptionValue } from '../ConfigSwitcher';

vi.mock('../../utils/useDeviceRules', () => ({
  useDeviceRules: () => ({
    isBrowserAllowed: true,
    isDeviceAllowed: true,
    isInputAllowed: true,
    isDisplayAllowed: true,
  }),
}));

class ResizeObserverStub {
  observe() {}

  unobserve() {}

  disconnect() {}
}

afterEach(() => vi.unstubAllGlobals());

describe('condition selector with Mantine MultiSelect', () => {
  test('renders a real condition named default beside the all-conditions option', async () => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    vi.stubGlobal('matchMedia', (media: string) => ({
      matches: false,
      media,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    const defaultConditionOptionValue = getDefaultConditionOptionValue(['default']);
    const data = [
      { value: defaultConditionOptionValue, label: 'All conditions' },
      { value: 'default', label: 'default' },
    ];
    const view = render(
      <MantineProvider env="test">
        <MultiSelect data={data} value={[defaultConditionOptionValue]} onChange={vi.fn()} />
      </MantineProvider>,
    );

    fireEvent.click(view.container.querySelector('.mantine-MultiSelect-input') as HTMLElement);

    expect(await screen.findByRole('option', { name: 'default' })).not.toBeNull();
    expect(new Set(data.map(({ value }) => value)).size).toBe(2);
  });
});
