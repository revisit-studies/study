import { useId } from 'react';
import {
  Box, Group, Input, Slider, Stack, Text,
} from '@mantine/core';
import { hsl } from 'd3';
import { InputLabel } from '../../../components/response/InputLabel';
import { CustomResponseParams, CustomResponseScore } from '../../../store/types';

// The stored answer: hue in degrees (0-359), saturation and lightness in percent (0-100).
type HslValue = {
  h: number;
  s: number;
  l: number;
};

// Where the sliders start before the participant picks a color.
const START: HslValue = { h: 0, s: 0, l: 50 };
const HUE_NAMES = ['red', 'orange', 'yellow', 'lime green', 'green', 'turquoise', 'cyan', 'azure', 'blue', 'violet', 'magenta', 'pink'];
const hueName = (hue: number) => HUE_NAMES[Math.round(hue / 30) % HUE_NAMES.length];

const css = ({ h, s, l }: HslValue) => `hsl(${h} ${s}% ${l}%)`;
const hex = ({ h, s, l }: HslValue) => hsl(h, s / 100, l / 100).formatHex();

function isHslValue(value: unknown): value is HslValue {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && ['h', 's', 'l'].every((key) => typeof (value as Record<string, unknown>)[key] === 'number');
}

// reVISit calls an exported `score` to grade a custom response against its correct answer.
// An exact match is unlikely with three sliders, so the score falls from 1 for the exact color
// to 0 once the picked color is a quarter of the RGB color space away.
export const score: CustomResponseScore = (value, _values, _response, expected) => {
  if (!isHslValue(value) || !isHslValue(expected)) return null;
  const picked = hsl(value.h, value.s / 100, value.l / 100).rgb();
  const target = hsl(expected.h, expected.s / 100, expected.l / 100).rgb();
  const distance = Math.hypot(picked.r - target.r, picked.g - target.g, picked.b - target.b) / (255 * Math.sqrt(3));
  return Math.round(Math.max(0, 1 - distance / 0.25) * 100) / 100;
};

export default function HslColorPicker({
  response, value, error, disabled, index, enumerateQuestions, field,
}: CustomResponseParams<Record<string, never>, HslValue>) {
  const id = useId();
  const describedBy = `${id}-label ${id}-description${error ? ` ${id}-error` : ''}`;
  const color = value ?? START;
  // Moving any slider stores the full color through the field, so validation and provenance see it.
  const update = (change: Partial<HslValue>) => field.setValue({ ...color, ...change });

  // The saturation and lightness tracks show the colors their slider reaches from the current color.
  // The hue track always shows the full rainbow, so it reads as a hue control even at 0% saturation.
  const sliders: { key: keyof HslValue; label: string; max: number; unit: string; track: string }[] = [
    {
      key: 'h',
      label: 'Hue',
      max: 359,
      unit: '°',
      track: `linear-gradient(to right, ${[0, 60, 120, 180, 240, 300, 360].map((h) => css({ h, s: 100, l: 50 })).join(', ')})`,
    },
    {
      key: 's',
      label: 'Saturation',
      max: 100,
      unit: '%',
      track: `linear-gradient(to right, ${css({ ...color, s: 0 })}, ${css({ ...color, s: 100 })})`,
    },
    {
      key: 'l',
      label: 'Lightness',
      max: 100,
      unit: '%',
      track: `linear-gradient(to right, ${css({ ...color, l: 0 })}, ${css({ ...color, l: 50 })}, ${css({ ...color, l: 100 })})`,
    },
  ];

  return (
    <Input.Wrapper
      id={id}
      labelElement="div"
      errorProps={{ role: 'alert' }}
      label={<InputLabel prompt={response.prompt} required={response.required !== false} index={index} enumerateQuestions={enumerateQuestions} />}
      description={response.secondaryText ?? 'The target is a vivid, warm orange between red and yellow. Hue runs through red, orange, yellow, green, cyan, blue and purple, then back to red. Saturation runs from gray to vivid color; lightness runs from black to white.'}
      error={error}
    >
      <Group gap="xl" mt="xs" align="flex-start">
        <Stack gap={4} align="center">
          <Box
            w={112}
            h={112}
            style={{
              borderRadius: 'var(--mantine-radius-md)',
              border: '1px solid var(--mantine-color-default-border)',
              background: value
                ? css(value)
                : 'repeating-linear-gradient(45deg, var(--mantine-color-default-border) 0 6px, transparent 6px 12px)',
            }}
          />
          <Text size="xs" ff="monospace">{value ? hex(value) : 'No color yet'}</Text>
        </Stack>
        <Stack gap="sm" style={{ flexGrow: 1, minWidth: 200 }}>
          {sliders.map(({
            key, label, max, unit, track,
          }) => (
            <div key={key}>
              <Text size="sm">{`${label}: ${color[key]}${unit}`}</Text>
              <Slider
                attributes={{ thumb: { 'aria-describedby': describedBy, 'aria-invalid': !!error } }}
                thumbLabel={label}
                thumbValueText={key === 'h' ? `${color.h} degrees, ${hueName(color.h)}` : `${color[key]} percent`}
                min={0}
                max={max}
                value={color[key]}
                onChange={(next) => update({ [key]: next })}
                onChangeEnd={() => field.onBlur()}
                disabled={disabled}
                label={null}
                size="lg"
                styles={{
                  // Hide Mantine's own track fill so the gradient shows.
                  root: { '--slider-track-bg': 'transparent' } as Record<string, string>,
                  track: { background: track, borderRadius: 'var(--mantine-radius-xl)' },
                  bar: { backgroundColor: 'transparent' },
                  // Mantine hides a disabled slider's thumb, but replays render responses disabled
                  // and should still show where each slider was.
                  thumb: {
                    display: 'flex', backgroundColor: css(color), borderColor: 'white', borderWidth: 3, boxShadow: 'var(--mantine-shadow-sm)',
                  },
                }}
              />
            </div>
          ))}
        </Stack>
      </Group>
    </Input.Wrapper>
  );
}
