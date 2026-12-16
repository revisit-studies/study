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
  IconAlertTriangle,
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
import { ScreenSharePreview } from './ScreenSharePreview';
import { useDraggablePosition, VIEWPORT_MARGIN } from './useDraggablePosition';
import type {
  MediumState, MediumStatus, RecordingMedium, RecordingState, RecordingTone,
} from './recordingState';
import classes from './RecordingControls.module.css';

export const PANEL_WIDTH = 280;
const PANEL_GAP = 8;
const ICON_STYLE = { width: 16, height: 16 };
/** Matches the delay before the muted-microphone reminder. */
export const PAUSED_REMINDER_DELAY_MS = 5000;
export const PAUSED_REMINDER = 'Recording is paused. Click here, then Resume all recordings to continue.';

const MEDIUM_LABELS: Record<RecordingMedium, string> = { screen: 'Screen', webcam: 'Webcam', microphone: 'Microphone' };
const MEDIUM_ICONS: Record<RecordingMedium, { on: typeof IconScreenShare; off: typeof IconScreenShare; testId: string }> = {
  screen: { on: IconScreenShare, off: IconScreenShareOff, testId: 'recording-icon-screen' },
  webcam: { on: IconVideo, off: IconVideoOff, testId: 'recording-icon-webcam' },
  microphone: { on: IconMicrophone, off: IconMicrophoneOff, testId: 'recording-icon-audio' },
};
const PREVIEW_OFF_LABELS: Partial<Record<RecordingMedium, string>> = { screen: 'Screen not shared', webcam: 'Webcam off' };
const TONE_BUTTON: Record<RecordingTone, { color: string; variant: string; className?: string }> = {
  recording: { color: 'red', variant: 'light' },
  paused: { color: 'gray', variant: 'light', className: classes.pausedPulse },
  warning: { color: 'orange', variant: 'light', className: classes.warning },
  error: { color: 'red.9', variant: 'filled', className: classes.errorPulse },
  waiting: { color: 'gray', variant: 'light' },
  idle: { color: 'gray', variant: 'light' },
};
const TONE_TITLE_COLORS: Record<RecordingTone, string> = {
  recording: 'red', paused: 'dimmed', warning: 'orange.8', error: 'red.9', waiting: 'dimmed', idle: 'dimmed',
};
const STATUS_TEXT: Record<MediumStatus, { text: string; color: string }> = {
  recording: { text: 'Recording', color: 'red' },
  paused: { text: 'Paused', color: 'dimmed' },
  muted: { text: 'Muted', color: 'dimmed' },
  missing: { text: 'Not recording', color: 'orange.8' },
  waiting: { text: 'Waiting', color: 'dimmed' },
  error: { text: 'Error', color: 'red.9' },
  off: { text: 'Not recording', color: 'dimmed' },
};
const ACTIVE_STATUSES: MediumStatus[] = ['recording', 'paused', 'muted'];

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

function MediumIcon({ state, tone }: { state: MediumState; tone: RecordingTone }) {
  const { on, off, testId } = MEDIUM_ICONS[state.medium];
  const Icon = state.status === 'recording' ? on : off;
  // Inside a warning, media that do record stay red; media this page does not record stay gray.
  let color: string | undefined;
  if (tone === 'warning' && ACTIVE_STATUSES.includes(state.status)) color = 'var(--mantine-color-red-6)';
  else if ((tone === 'warning' || tone === 'recording') && state.status === 'off') color = 'var(--mantine-color-dimmed)';
  return <Icon style={{ ...ICON_STYLE, color }} aria-hidden data-testid={testId} />;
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
 * Header button showing the state of each recording medium, which opens a draggable floating panel
 * with previews, the status of each medium, ways to fix missing recordings, and the pause control.
 */
export function RecordingControls({ state }: { state: RecordingState }) {
  const {
    clickToRecord,
    isRecordingPaused,
    setIsRecordingPaused,
    allowPauseRecording,
    webcamMediaStream,
    isWebcamCapturing,
    screenMediaStream,
    isScreenCapturing,
    studyHasScreenRecording,
    startScreenCapture,
    startWebcamCapture,
    retryAudioRecording,
    entireScreenConfirmationPending,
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

  const { tone, media } = state;
  const statusOf = (medium: RecordingMedium) => media.find((entry) => entry.medium === medium)?.status;
  const isActive = (medium: RecordingMedium) => ACTIVE_STATUSES.includes(statusOf(medium) as MediumStatus);
  const hasActiveRecording = media.some((entry) => ACTIVE_STATUSES.includes(entry.status));
  const label = (tone === 'recording' || tone === 'paused') ? getRecordingLabel({
    isScreenRecording: isActive('screen'),
    isWebcamRecording: isActive('webcam'),
    isAudioActivelyRecording: statusOf('microphone') === 'recording',
    isRecordingPaused: tone === 'paused',
  }) || state.title : state.title;
  const toneButton = TONE_BUTTON[tone];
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

  // Capture restarts every medium the study records, so a screen study always restarts through the screen share.
  const restartCapture = studyHasScreenRecording ? startScreenCapture : startWebcamCapture;
  const preview = (medium: 'screen' | 'webcam') => {
    const status = statusOf(medium);
    // Development Mode has no recording blocker, so a whole-monitor share restarted here is confirmed here.
    if (medium === 'screen' && entireScreenConfirmationPending && status === 'missing') return <ScreenSharePreview />;
    if (status === 'missing' || status === 'error') {
      const OffIcon = MEDIUM_ICONS[medium].off;
      return (
        <Box className={status === 'error' ? `${classes.previewOff} ${classes.previewError}` : classes.previewOff}>
          <OffIcon style={ICON_STYLE} aria-hidden />
          <Text size="xs">{PREVIEW_OFF_LABELS[medium]}</Text>
        </Box>
      );
    }
    if (!isActive(medium)) return null;
    return medium === 'webcam' ? (
      <LivePreview streamRef={webcamMediaStream} active={isWebcamCapturing} paused={isRecordingPaused} label="Webcam preview" className={classes.webcamPreview} />
    ) : (
      <LivePreview streamRef={screenMediaStream} active={isScreenCapturing} paused={isRecordingPaused} label="Screen preview" className={classes.screenPreview} />
    );
  };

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
          className={toneButton.className}
          variant={toneButton.variant}
          color={toneButton.color}
          size="compact-sm"
          px={8}
          onClick={togglePanel}
          aria-label={`${label}. ${opened ? 'Hide' : 'Show'} recording controls`}
          aria-expanded={opened}
          aria-haspopup="dialog"
          rightSection={opened ? <IconChevronUp style={ICON_STYLE} /> : <IconChevronDown style={ICON_STYLE} />}
        >
          <Group gap={4} wrap="nowrap">
            {tone === 'recording' && <IconPointFilled style={ICON_STYLE} />}
            {tone === 'paused' && <IconPlayerPauseFilled style={ICON_STYLE} />}
            {tone === 'warning' && <IconAlertTriangle style={ICON_STYLE} />}
            {media.map((entry) => (
              <MediumIcon key={entry.medium} state={entry} tone={tone} />
            ))}
            {statusOf('microphone') === 'recording' && <RecordingAudioWaveform width={32} height={16} />}
            {state.pillText && <Text span inherit fw={600}>{state.pillText}</Text>}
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
                  <Text size="sm" fw={600} c={TONE_TITLE_COLORS[tone]}>
                    {tone === 'warning' && <IconAlertTriangle style={{ ...ICON_STYLE, verticalAlign: 'text-bottom', marginRight: 4 }} />}
                    {state.title}
                  </Text>
                </Group>
                <CloseButton size="sm" aria-label="Hide recording controls" onClick={() => setOpened(false)} />
              </Group>
              <Divider />
              <Stack p="sm" gap={6} className={classes.panelContent}>
                {preview('webcam')}
                {preview('screen')}
                {media.map((entry) => {
                  const Icon = MEDIUM_ICONS[entry.medium][entry.status === 'recording' ? 'on' : 'off'];
                  const status = entry.status === 'muted' && clickToRecord ? { text: 'Hold to talk', color: 'dimmed' } : STATUS_TEXT[entry.status];
                  return (
                    <Box key={entry.medium}>
                      <StatusRow icon={<Icon style={ICON_STYLE} aria-hidden />} label={MEDIUM_LABELS[entry.medium]}>
                        <Group gap={6} justify="flex-end">
                          <Text size="xs" c={status.color} fw={entry.status === 'missing' || entry.status === 'error' ? 600 : undefined}>{status.text}</Text>
                          {/* A pending whole-monitor share is confirmed in its preview, not shared again. */}
                          {entry.action && !(entry.medium === 'screen' && entireScreenConfirmationPending) && (
                            <Button size="compact-xs" onClick={entry.action === 'retry' ? retryAudioRecording : restartCapture}>
                              {entry.action === 'retry' ? 'Try again' : entry.medium === 'screen' ? 'Share screen' : 'Turn on'}
                            </Button>
                          )}
                        </Group>
                      </StatusRow>
                      {entry.error && <Text size="xs" c="red.9" pl={22}>{entry.error}</Text>}
                    </Box>
                  );
                })}
                {state.help && <Text size="xs" className={classes.help}>{state.help}</Text>}
              </Stack>
              {allowPauseRecording && hasActiveRecording && (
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
