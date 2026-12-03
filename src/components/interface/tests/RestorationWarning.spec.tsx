import { cleanup, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import {
  afterEach, beforeEach, expect, test, vi,
} from 'vitest';
import { RestorationWarning } from '../RestorationWarning';

beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function mount(url: string, developmentModeEnabled: boolean, visible = true) {
  const store = configureStore({ reducer: () => ({ modes: { developmentModeEnabled } }) });
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[url]}>
        <MantineProvider forceColorScheme="light">
          <RestorationWarning component="trial_1" visible={visible} />
        </MantineProvider>
      </MemoryRouter>
    </Provider>,
  );
}

test('warns on the normal study route when Development Mode is enabled', () => {
  mount('/study', true);
  expect(screen.getByRole('alert').textContent).toContain('trial_1');
  expect(screen.getByRole('alert').textContent).toContain('useStudyState');
});

test('never warns when Development Mode is disabled', () => {
  mount('/study', false);
  expect(screen.queryByRole('alert')).toBeNull();
});

test('never warns in analysis even when Development Mode is enabled', () => {
  mount('/study?participantId=person', true);
  expect(screen.queryByRole('alert')).toBeNull();
});

test('suppresses diagnostics while loading or after support registers', () => {
  mount('/study', true, false);
  expect(screen.queryByRole('alert')).toBeNull();
});
