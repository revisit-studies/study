import { MantineProvider } from '@mantine/core';
import {
  cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import {
  afterEach, expect, test, vi,
} from 'vitest';
import { ScreenSharePreview } from '../ScreenSharePreview';

const sharedStream = {} as MediaStream;
const screenMediaStream = { current: sharedStream };
const confirmEntireScreen = vi.fn();

vi.mock('../../../store/hooks/useRecording', () => ({
  useRecordingContext: () => ({
    screenMediaStream,
    isScreenCapturing: true,
    entireScreenConfirmationPending: true,
    confirmEntireScreen,
  }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('closing one preview leaves the other preview attached and able to confirm', () => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  const previews = (showPanel: boolean) => (
    <MantineProvider env="test" forceColorScheme="light">
      <div>
        <ScreenSharePreview />
        {showPanel && <ScreenSharePreview />}
      </div>
    </MantineProvider>
  );
  const { container, rerender } = render(previews(true));
  const [permission, panel] = container.querySelectorAll('video');
  expect(permission.srcObject).toBe(sharedStream);
  expect(panel.srcObject).toBe(sharedStream);

  rerender(previews(false));
  expect(panel.srcObject).toBeNull();
  expect(permission.srcObject).toBe(sharedStream);

  Object.defineProperties(permission, { videoWidth: { value: 1920 }, videoHeight: { value: 1080 } });
  fireEvent.loadedMetadata(permission);
  fireEvent.click(screen.getByRole('button', { name: 'I shared my entire monitor' }));
  expect(confirmEntireScreen).toHaveBeenCalledOnce();
});
