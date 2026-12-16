import { KeyboardEvent, PointerEvent } from 'react';
import { Input, Stack, Text } from '@mantine/core';
import { InputLabel } from '../../../components/response/InputLabel';
import { CustomResponseParams } from '../../../store/types';

// A 12-hour dial with one hand that snaps to 15-minute steps. The stored answer is the time as a
// string, such as "4:30", so the config's correct answer is a plain string too.
const STEPS = 48;
const SIZE = 220;
const CENTER = SIZE / 2;
const RING = 90;

function timeFromStep(step: number) {
  const minutes = step * 15;
  return `${Math.floor(minutes / 60) || 12}:${String(minutes % 60).padStart(2, '0')}`;
}

function stepFromTime(time: string | null) {
  const match = time?.match(/^(\d{1,2}):(\d{2})$/);
  return match ? (Number(match[1]) % 12) * 4 + Number(match[2]) / 15 : null;
}

// A point on the dial, `turn` steps clockwise from 12 o'clock.
function point(turn: number, radius: number) {
  const angle = (turn / STEPS) * 2 * Math.PI;
  return { x: CENTER + radius * Math.sin(angle), y: CENTER - radius * Math.cos(angle) };
}

export default function ClockDial({
  response, value, error, disabled, isAnalysis, index, enumerateQuestions, field,
}: CustomResponseParams<Record<string, never>, string>) {
  const step = stepFromTime(value);

  // Store the answer through the field, so validation and provenance see it. Skip repeats so a drag
  // only records the steps it passes.
  const setStep = (next: number) => {
    const time = timeFromStep(((next % STEPS) + STEPS) % STEPS);
    if (time !== value) field.setValue(time);
  };

  // Turn the pointer position into the nearest step, measured clockwise from 12 o'clock.
  const setStepFromPointer = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const dx = event.clientX - (box.left + box.width / 2);
    const dy = event.clientY - (box.top + box.height / 2);
    const turn = (Math.atan2(dx, -dy) + 2 * Math.PI) % (2 * Math.PI);
    setStep(Math.round((turn / (2 * Math.PI)) * STEPS));
  };

  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    const change = {
      ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1,
    }[event.key];
    if (!change || disabled) return;
    event.preventDefault();
    setStep((step ?? 0) + change);
  };

  const knob = step === null ? null : point(step, RING);

  return (
    <Input.Wrapper
      label={<InputLabel prompt={response.prompt} required={response.required !== false} index={index} enumerateQuestions={enumerateQuestions} />}
      description={response.secondaryText}
      error={error}
    >
      <Stack gap={4} mt="xs" align="flex-start">
        <svg
          width={SIZE}
          height={SIZE}
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          // The dial is a slider for keyboards and screen readers: arrow keys move the hand by 15 minutes.
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label="Time"
          aria-valuemin={0}
          aria-valuemax={STEPS - 1}
          aria-valuenow={step ?? undefined}
          aria-valuetext={value ?? 'No time yet'}
          aria-disabled={disabled}
          onKeyDown={onKeyDown}
          onBlur={() => field.onBlur()}
          // Capture the pointer so a drag keeps turning the hand even when it leaves the dial.
          onPointerDown={(event) => {
            if (disabled) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            setStepFromPointer(event);
          }}
          onPointerMove={(event) => {
            if (!disabled && event.currentTarget.hasPointerCapture(event.pointerId)) setStepFromPointer(event);
          }}
          onPointerUp={() => field.onBlur()}
          style={{
            // Without this, dragging on a touch screen scrolls the page.
            touchAction: 'none',
            // Round the keyboard focus ring to match the dial.
            borderRadius: '50%',
            cursor: disabled ? 'default' : 'pointer',
            // Replays render responses disabled; keep the dial at full strength so the recorded time stays easy to see.
            opacity: disabled && !isAnalysis ? 0.5 : 1,
          }}
        >
          <circle cx={CENTER} cy={CENTER} r={RING} fill="none" stroke="var(--mantine-color-default-border)" strokeWidth={22} />
          {Array.from({ length: STEPS }, (_, tick) => {
            const hour = tick % 4 === 0;
            const outer = point(tick, RING + 6);
            const inner = point(tick, RING - (hour ? 10 : 4));
            return <line key={tick} x1={outer.x} y1={outer.y} x2={inner.x} y2={inner.y} stroke="var(--mantine-color-dimmed)" strokeWidth={hour ? 2 : 1} />;
          })}
          {Array.from({ length: 12 }, (_, hour) => {
            const { x, y } = point(hour * 4, RING - 28);
            return (
              <text key={hour} x={x} y={y} textAnchor="middle" dominantBaseline="central" fontSize={16} fill="var(--mantine-color-text)">
                {hour || 12}
              </text>
            );
          })}
          {knob && (
            <g>
              <line x1={CENTER} y1={CENTER} x2={knob.x} y2={knob.y} stroke="var(--mantine-primary-color-filled)" strokeWidth={4} strokeLinecap="round" />
              <circle cx={knob.x} cy={knob.y} r={12} fill="var(--mantine-primary-color-filled)" stroke="white" strokeWidth={3} />
            </g>
          )}
          <circle cx={CENTER} cy={CENTER} r={5} fill={knob ? 'var(--mantine-primary-color-filled)' : 'var(--mantine-color-dimmed)'} />
        </svg>
        <Text size="sm" ff="monospace" w={SIZE} ta="center">{value ?? 'No time yet'}</Text>
      </Stack>
    </Input.Wrapper>
  );
}
