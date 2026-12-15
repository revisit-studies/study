import {
  Box,
  Button,
  CloseButton,
  Divider,
  Group,
  Paper,
  Portal,
  Stack,
  Text,
  Tooltip,
  Transition,
} from '@mantine/core';
import {
  IconChevronDown,
  IconChevronUp,
  IconGripHorizontal,
  IconMicrophone,
  IconMicrophoneOff,
  IconPlayerPauseFilled,
  IconPlayerRecordFilled,
  IconPointFilled,
  IconScreenShare,
  IconScreenShareOff,
  IconVideo,
  IconVideoOff,
} from '@tabler/icons-react';
import {
  useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject,
} from 'react';
import { useRecordingContext } from '../../store/hooks/useRecording';
import { RecordingAudioWaveform } from './RecordingAudioWaveform';
import { useDraggablePosition, VIEWPORT_MARGIN } from './useDraggablePosition';
import classes from './RecordingControls.module.css';

export const PANEL_WIDTH = 280;
const PANEL_GAP = 8;
const ICON_STYLE = { width: 16, height: 16 };
/** Matches the delay before the muted-microphone reminder. */
export const PAUSED_REMINDER_DELAY_MS = 5000;
export const PAUSED_REMINDER = 'Recording is paused. Click here, then Resume all recordings to continue.';

/** Describes what is being recorded, for the header tooltip and screen readers. */
export function getRecordingLabel({
  isScreenRecording, isWebcamRecording, isAudioActivelyRecording, isRecordingPaused,
}: {
  isScreenRecording: boolean;
  isWebcamRecording: boolean;
  isAudioActivelyRecording: boolean;
  isRecordingPaused: boolean;
}) {
  if (isRecordingPaused) return 'Recording paused';
  const parts = [
    isScreenRecording && 'screen',
    isWebcamRecording && 'webcam',
    isAudioActivelyRecording && 'audio',
  ].filter((part): part is string => !!part);
  if (parts.length === 0) return '';
  const list = parts.length < 3 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`;
  return `Recording ${list}`;
}

function StatusRow({
  icon, label, children,
}: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <Group justify="space-between" wrap="nowrap" gap="xs" mih={28}>
      <Group gap={6} wrap="nowrap">
        {icon}
        <Text size="sm">{label}</Text>
      </Group>
      {children}
    </Group>
  );
}

/** Plays a live capture stream, with an overlay while recording is paused. */
function LivePreview({
  streamRef, active, paused, label, className,
}: {
  streamRef: RefObject<MediaStream | null>;
  active: boolean;
  paused: boolean;
  label: string;
  className: string;
}) {
  const attachStream = useCallback((video: HTMLVideoElement | null) => {
    const stream = active ? streamRef.current : null;
    if (video && video.srcObject !== stream) {
      video.srcObject = stream;
      if (stream) {
        Promise.resolve().then(() => video.play()).catch(() => undefined);
      }
    }
  }, [active, streamRef]);

  return (
    <Box pos="relative">
      <video ref={attachStream} className={className} autoPlay playsInline muted aria-label={label} />
      {paused && (
        <div className={classes.previewOverlay}>
          <IconPlayerPauseFilled style={ICON_STYLE} />
          <Text size="sm">Paused</Text>
        </div>
      )}
    </Box>
  );
}

/**
 * Header indicator showing an icon for each active recording, which opens a draggable floating panel
 * with a webcam self-view, the status of each recording, and the pause control.
 */
export function RecordingControls() {
  const {
    isScreenRecording,
    isWebcamRecording,
    isAudioRecording,
    isMuted,
    clickToRecord,
    isRecordingPaused,
    setIsRecordingPaused,
    allowPauseRecording,
    webcamMediaStream,
    isWebcamCapturing,
    screenMediaStream,
    isScreenCapturing,
  } = useRecordingContext();

  const [opened, setOpened] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [panel, setPanel] = useState<HTMLDivElement | null>(null);
  const attachPanel = useCallback((element: HTMLDivElement | null) => {
    panelRef.current = element;
    setPanel(element);
  }, []);
  const {
    position, setPosition, clamp, handleProps,
  } = useDraggablePosition(panelRef);

  useLayoutEffect(() => {
    if (!panel) return undefined;
    const keepPanelInView = () => setPosition((current) => {
      if (!current) return current;
      const next = clamp(current);
      return next.x === current.x && next.y === current.y ? current : next;
    });

    keepPanelInView();
    const observer = new ResizeObserver(keepPanelInView);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [clamp, panel, setPosition]);

  const hasActiveRecording = isScreenRecording || isWebcamRecording || isAudioRecording;
  const isAudioActivelyRecording = isAudioRecording && !isMuted && !isRecordingPaused;
  const label = getRecordingLabel({
    isScreenRecording, isWebcamRecording, isAudioActivelyRecording, isRecordingPaused,
  });
  const activeColor = isRecordingPaused ? 'gray' : 'red';
  const ScreenIcon = isRecordingPaused ? IconScreenShareOff : IconScreenShare;
  const WebcamIcon = isRecordingPaused ? IconVideoOff : IconVideo;
  const [showPausedReminder, setShowPausedReminder] = useState(false);

  useEffect(() => {
    if (!isRecordingPaused || !hasActiveRecording) {
      setShowPausedReminder(false);
      return undefined;
    }
    const timeout = setTimeout(() => setShowPausedReminder(true), PAUSED_REMINDER_DELAY_MS);
    return () => clearTimeout(timeout);
  }, [hasActiveRecording, isRecordingPaused]);

  const togglePanel = useCallback(() => {
    if (!opened && !position) {
      // Open the panel right under the header button the first time. Afterwards, keep where the participant dragged it.
      const rect = anchorRef.current?.getBoundingClientRect();
      if (rect) {
        const width = Math.min(PANEL_WIDTH, window.innerWidth - 2 * VIEWPORT_MARGIN);
        setPosition(clamp({ x: rect.right - width, y: rect.bottom + PANEL_GAP }, { width, height: 0 }));
      }
    }
    setOpened(!opened);
  }, [clamp, opened, position, setPosition]);

  if (!hasActiveRecording) {
    return null;
  }

  let audioStatus: ReactNode;
  if (isRecordingPaused) {
    audioStatus = <Text size="xs" c="dimmed">Paused</Text>;
  } else if (isMuted) {
    audioStatus = <Text size="xs" c="dimmed">{clickToRecord ? 'Hold mic button to talk' : 'Muted'}</Text>;
  } else {
    audioStatus = <Text size="xs" c="red">Recording</Text>;
  }
  const recordingStatus = (
    <Text size="xs" c={isRecordingPaused ? 'dimmed' : 'red'}>{isRecordingPaused ? 'Paused' : 'Recording'}</Text>
  );

  return (
    <>
      <Tooltip
        label={showPausedReminder ? PAUSED_REMINDER : label}
        disabled={opened}
        opened={(showPausedReminder && !opened) || undefined}
        multiline={showPausedReminder}
        w={showPausedReminder ? 240 : undefined}
        withArrow={showPausedReminder}
      >
        <Button
          ref={anchorRef}
          className={isRecordingPaused ? classes.pausedPulse : undefined}
          variant="light"
          color={activeColor}
          size="compact-sm"
          px={8}
          onClick={togglePanel}
          aria-label={`${label}. ${opened ? 'Hide' : 'Show'} recording controls`}
          aria-expanded={opened}
          aria-haspopup="dialog"
          rightSection={opened ? <IconChevronUp style={ICON_STYLE} /> : <IconChevronDown style={ICON_STYLE} />}
        >
          <Group gap={4} wrap="nowrap">
            {isRecordingPaused ? <IconPlayerPauseFilled style={ICON_STYLE} /> : <IconPointFilled style={ICON_STYLE} />}
            {isScreenRecording && <ScreenIcon style={ICON_STYLE} aria-hidden data-testid="recording-icon-screen" />}
            {isWebcamRecording && <WebcamIcon style={ICON_STYLE} aria-hidden data-testid="recording-icon-webcam" />}
            {isAudioRecording && (isAudioActivelyRecording
              ? <IconMicrophone style={ICON_STYLE} data-testid="recording-icon-audio" />
              : <IconMicrophoneOff style={ICON_STYLE} data-testid="recording-icon-audio" />)}
            {isAudioActivelyRecording && <RecordingAudioWaveform width={32} height={16} />}
          </Group>
        </Button>
      </Tooltip>

      <Portal>
        <Transition mounted={opened && !!position} transition="pop-top-right" duration={150}>
          {(transitionStyles) => (
            <Paper
              ref={attachPanel}
              className={classes.panel}
              role="dialog"
              aria-label="Recording controls"
              shadow="md"
              radius="md"
              withBorder
              style={{
                ...transitionStyles,
                position: 'fixed',
                left: position?.x,
                top: position?.y,
                width: `min(${PANEL_WIDTH}px, calc(100vw - ${2 * VIEWPORT_MARGIN}px))`,
                maxHeight: `calc(100dvh - ${2 * VIEWPORT_MARGIN}px)`,
                zIndex: 300,
              }}
            >
              <Group
                {...handleProps}
                className={classes.dragHandle}
                justify="space-between"
                wrap="nowrap"
                px="sm"
                py={6}
                tabIndex={0}
                aria-label="Move recording controls with the arrow keys"
              >
                <Group gap={6} wrap="nowrap">
                  <IconGripHorizontal style={ICON_STYLE} color="var(--mantine-color-dimmed)" />
                  <Text size="sm" fw={600} c={isRecordingPaused ? 'dimmed' : 'red'}>
                    {isRecordingPaused ? 'Recording paused' : 'Recording'}
                  </Text>
                </Group>
                <CloseButton size="sm" aria-label="Hide recording controls" onClick={() => setOpened(false)} />
              </Group>
              <Divider />
              <Stack p="sm" gap={6} className={classes.panelContent}>
                {isWebcamRecording && (
                  <LivePreview
                    streamRef={webcamMediaStream}
                    active={isWebcamCapturing}
                    paused={isRecordingPaused}
                    label="Webcam preview"
                    className={classes.webcamPreview}
                  />
                )}
                {isScreenRecording && (
                  <LivePreview
                    streamRef={screenMediaStream}
                    active={isScreenCapturing}
                    paused={isRecordingPaused}
                    label="Screen preview"
                    className={classes.screenPreview}
                  />
                )}
                {isScreenRecording && (
                  <StatusRow icon={<ScreenIcon style={ICON_STYLE} aria-hidden />} label="Screen">{recordingStatus}</StatusRow>
                )}
                {isWebcamRecording && (
                  <StatusRow icon={<WebcamIcon style={ICON_STYLE} aria-hidden />} label="Webcam">{recordingStatus}</StatusRow>
                )}
                {isAudioRecording && (
                  <StatusRow
                    icon={isAudioActivelyRecording ? <IconMicrophone style={ICON_STYLE} /> : <IconMicrophoneOff style={ICON_STYLE} />}
                    label="Microphone"
                  >
                    {audioStatus}
                  </StatusRow>
                )}
              </Stack>
              {allowPauseRecording && (
                <Box p="sm" pt={4} className={classes.panelFooter}>
                  <Button
                    fullWidth
                    variant={isRecordingPaused ? 'filled' : 'light'}
                    color={isRecordingPaused ? 'red' : 'gray'}
                    leftSection={isRecordingPaused ? <IconPlayerRecordFilled style={ICON_STYLE} /> : <IconPlayerPauseFilled style={ICON_STYLE} />}
                    aria-pressed={isRecordingPaused}
                    onClick={() => setIsRecordingPaused(!isRecordingPaused)}
                  >
                    {isRecordingPaused ? 'Resume all recordings' : 'Pause all recordings'}
                  </Button>
                </Box>
              )}
            </Paper>
          )}
        </Transition>
      </Portal>
    </>
  );
}
