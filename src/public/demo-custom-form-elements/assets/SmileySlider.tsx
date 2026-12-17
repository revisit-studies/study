import { Input, Slider } from '@mantine/core';
import { InputLabel } from '../../../components/response/InputLabel';
import { CustomResponseParams } from '../../../store/types';

// A 5-point Likert scale whose thumb is a face, from super sad (1) to very happy (5).
// The stored answer is the point's number.
const FACES = [
  { emoji: '😭', name: 'super sad' },
  { emoji: '🙁', name: 'sad' },
  { emoji: '😐', name: 'neutral' },
  { emoji: '🙂', name: 'slightly happy' },
  { emoji: '😄', name: 'very happy' },
];
const MIDDLE = 3;

export default function SmileySlider({
  response, value, error, disabled, isAnalysis, index, enumerateQuestions, field,
}: CustomResponseParams<Record<string, never>, number>) {
  // Before an answer, the thumb waits in the middle, like reVISit's built-in slider.
  const point = value ?? MIDDLE;
  const face = FACES[point - 1];

  return (
    <Input.Wrapper
      label={<InputLabel prompt={response.prompt} required={response.required !== false} index={index} enumerateQuestions={enumerateQuestions} />}
      description={response.secondaryText}
      error={error}
    >
      <Slider
        mt="lg"
        maw={480}
        min={1}
        max={FACES.length}
        step={1}
        value={point}
        // Store the answer through the field, so validation and provenance see it.
        onChange={(next) => { if (!disabled) field.setValue(next); }}
        // A click on the middle point changes nothing, so store it here when there is no answer yet.
        onChangeEnd={(next) => {
          if (disabled) return;
          if (value === null) field.setValue(next);
          field.onBlur();
        }}
        // Replays render responses disabled. There, keep the slider enabled and ignore changes,
        // so the recorded rating isn't shown greyed out.
        disabled={disabled && !isAnalysis}
        thumbLabel="Fun"
        thumbSize={40}
        thumbChildren={<span aria-hidden style={{ fontSize: 30, lineHeight: 1 }}>{face.emoji}</span>}
        label={null}
        marks={[
          { value: 1, label: 'Sad' },
          { value: 2 },
          { value: 3 },
          { value: 4 },
          { value: FACES.length, label: 'Super fun' },
        ]}
        // Screen readers hear the face's name instead of the number.
        thumbValueText={value === null ? 'Not rated yet' : face.name}
        styles={{
          // Mantine hides a disabled slider's thumb, but a disabled response should still show the
          // chosen face.
          thumb: { display: 'flex', backgroundColor: 'transparent', border: 'none' },
          // Mantine places the mark labels outside the slider's box. Pad the box so the 40px thumb
          // and the end labels fit inside it instead of overflowing the response block.
          root: { paddingInline: 40, paddingBottom: 40 },
          markLabel: { marginTop: 'var(--mantine-spacing-md)' },
        }}
      />
    </Input.Wrapper>
  );
}
