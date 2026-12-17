import { ReactNode, useId } from 'react';
import {
  Group, Input, UnstyledButton,
} from '@mantine/core';
import { InputLabel } from '../../../components/response/InputLabel';
import { CustomResponseParams } from '../../../store/types';

// The three blocks of a shape-sorter toy. The stored answer is the shape's value.
const SHAPES: { value: string; label: string; color: string; shape: ReactNode }[] = [
  {
    value: 'triangle', label: 'Triangle', color: '#e03131', shape: <polygon points="40,8 74,70 6,70" />,
  },
  {
    value: 'circle', label: 'Circle', color: '#1c7ed6', shape: <circle cx="40" cy="40" r="32" />,
  },
  {
    value: 'square', label: 'Square', color: '#f59f00', shape: <rect x="10" y="10" width="60" height="60" rx="4" />,
  },
];

export default function ShapeButtons({
  response, value, error, disabled, isAnalysis, index, enumerateQuestions, field,
}: CustomResponseParams<Record<string, never>, string>) {
  const id = useId();
  const describedBy = `${id}-label ${id}-description${error ? ` ${id}-error` : ''}`;
  return (
    // Input.Wrapper and InputLabel give the question the same prompt, required marker and
    // error message as reVISit's built-in responses.
    <Input.Wrapper
      id={id}
      labelElement="div"
      errorProps={{ role: 'alert' }}
      label={<InputLabel prompt={response.prompt} required={response.required !== false} index={index} enumerateQuestions={enumerateQuestions} />}
      description={response.secondaryText ?? 'The pictured object is a slice of pizza. Choose the shape that matches its outline.'}
      error={error}
    >
      <Group gap="md" mt="xs" role="group" aria-label={response.prompt}>
        {SHAPES.map(({
          value: shapeValue, label, color, shape,
        }) => {
          const selected = value === shapeValue;
          return (
            <UnstyledButton
              key={shapeValue}
              // The shapes have no visible text, so the label names them for screen readers.
              aria-label={label}
              aria-describedby={describedBy}
              aria-invalid={!!error}
              aria-pressed={selected}
              // Replays render responses disabled. There, keep the buttons enabled and ignore clicks,
              // so the recorded choice isn't shown greyed out.
              disabled={disabled && !isAnalysis}
              // Store the answer through the field, so validation and provenance see it.
              onClick={() => { if (!disabled) field.setValue(shapeValue); }}
              onBlur={() => field.onBlur()}
              p="sm"
              style={{
                borderRadius: 'var(--mantine-radius-md)',
                // Without a border, the tinted background marks the chosen shape.
                backgroundColor: selected ? 'var(--mantine-primary-color-light)' : undefined,
                opacity: disabled && !isAnalysis ? 0.5 : 1,
              }}
            >
              <svg width={80} height={80} viewBox="0 0 80 80" aria-hidden fill={color} style={{ display: 'block' }}>{shape}</svg>
            </UnstyledButton>
          );
        })}
      </Group>
    </Input.Wrapper>
  );
}
