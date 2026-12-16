import { Button } from '@mantine/core';
import { useEffect, useState } from 'react';
import { useRecordingContext } from '../../store/hooks/useRecording';

export function ScreenSharePreview() {
  const {
    recordVideoRef, screenMediaStream, entireScreenConfirmationPending, confirmEntireScreen,
  } = useRecordingContext();
  const [size, setSize] = useState<{ width: number; height: number }>();
  // Show a share that started before this preview mounted, such as when the recording controls panel is reopened.
  useEffect(() => {
    const video = recordVideoRef.current;
    if (video && !video.srcObject && screenMediaStream.current) {
      video.srcObject = screenMediaStream.current;
      video.play().catch(() => undefined);
    }
  }, [recordVideoRef, screenMediaStream]);
  const { width: screenWidth, height: screenHeight } = window.screen;
  // The track can report logical or device pixels. A mismatch is advisory.
  const sizeMismatch = size && screenWidth > 0 && screenHeight > 0
    && ![1, window.devicePixelRatio].some((scale) => (
      Math.abs(size.width / (screenWidth * scale) - 1) <= 0.05
      && Math.abs(size.height / (screenHeight * scale) - 1) <= 0.05
    ));

  return (
    <>
      <p><strong>Screen Preview</strong></p>
      <video
        ref={recordVideoRef}
        autoPlay
        playsInline
        muted
        style={{ width: 400, maxWidth: '100%', border: '1px solid var(--mantine-color-default-border)' }}
        onEmptied={() => setSize(undefined)}
        onLoadedMetadata={({ currentTarget: { videoWidth, videoHeight } }) => {
          setSize(videoWidth > 0 && videoHeight > 0 ? { width: videoWidth, height: videoHeight } : undefined);
        }}
      />
      {entireScreenConfirmationPending && (
        <>
          <p>Check that the preview shows your entire monitor.</p>
          {sizeMismatch && <p role="status">The preview size differs from this display. Double-check that you shared the intended entire monitor.</p>}
          <Button type="button" disabled={!size} onClick={confirmEntireScreen}>I shared my entire monitor</Button>
        </>
      )}
    </>
  );
}
