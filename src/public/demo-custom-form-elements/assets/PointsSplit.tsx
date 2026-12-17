import { useId } from 'react';
import {
  Group, Input, NumberInput, Progress, Stack, Text,
} from '@mantine/core';
import { InputLabel } from '../../../components/response/InputLabel';
import { CustomResponseParams, CustomResponseValidate } from '../../../store/types';
import { JsonValue } from '../../../parser/types';

// A points split (constant-sum scale): the participant divides a fixed number of points across
// options. One number input per option, bundled into one form element, so the points are saved
// together as one answer, such as { "Data source": 50, "Design": 30, ... }, and one `validate`
// function can check that they add up to the total.

// Settings from the response's `parameters` in the config.
interface PointsSplitParameters {
  options?: string[];
  total?: number;
}

type PointsSplitValue = Record<string, number>;

const DEFAULT_TOTAL = 100;

function getPoints(value: JsonValue | null): PointsSplitValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, number] => typeof entry[1] === 'number'));
}

function getTotal(parameters: { total?: unknown } | undefined) {
  return typeof parameters?.total === 'number' ? parameters.total : DEFAULT_TOTAL;
}

const sum = (points: PointsSplitValue) => Object.values(points).reduce((total, value) => total + value, 0);

// reVISit calls an exported `validate` when the participant tries to continue. Because all inputs
// share one answer, it can check them together: the points must add up to the total.
export const validate: CustomResponseValidate = (value, _values, response) => {
  const total = getTotal(response.parameters as PointsSplitParameters | undefined);
  const assigned = sum(getPoints(value));
  if (assigned < total) return `Assign all ${total} points: ${total - assigned} left.`;
  if (assigned > total) return `Remove ${assigned - total} points: the total is ${assigned}.`;
  return null;
};

export default function PointsSplit({
  response, parameters, value, error, disabled, isAnalysis, index, enumerateQuestions, field,
}: CustomResponseParams<PointsSplitParameters>) {
  const id = useId();
  const describedBy = `${id}-label ${id}-description${error ? ` ${id}-error` : ''}`;
  const options = parameters?.options ?? [];
  const total = getTotal(parameters);
  const points = getPoints(value);
  const assigned = sum(points);
  // Replays render responses disabled. There, make the inputs read-only instead of greyed out,
  // so the recorded answer stays easy to read.
  const greyedOut = disabled && !isAnalysis;

  // Every input updates its option and stores the whole split; clearing an input removes the option.
  const setPoints = (option: string, next: string | number) => {
    const { [option]: _removed, ...rest } = points;
    field.setValue(typeof next === 'number' ? { ...rest, [option]: next } : rest);
  };

  return (
    <Input.Wrapper
      id={id}
      labelElement="div"
      errorProps={{ role: 'alert' }}
      label={<InputLabel prompt={response.prompt} required={response.required !== false} index={index} enumerateQuestions={enumerateQuestions} />}
      description={response.secondaryText}
      error={error}
    >
      <Stack gap="xs" mt="xs" maw={480}>
        {options.map((option) => (
          <Group key={option} gap="sm" wrap="nowrap">
            <Text size="sm" w={120}>{option}</Text>
            <NumberInput
              aria-label={option}
              // Each NumberInput has its own wrapper, which would replace a plain aria-describedby.
              attributes={{ input: { 'aria-describedby': describedBy, 'aria-invalid': !!error } }}
              w={90}
              min={0}
              max={total}
              allowDecimal={false}
              allowNegative={false}
              value={points[option] ?? ''}
              onChange={(next) => setPoints(option, next)}
              onBlur={() => field.onBlur()}
              disabled={greyedOut}
              readOnly={disabled}
            />
            {/* Each option's share of the total. */}
            <Progress value={((points[option] ?? 0) / total) * 100} style={{ flexGrow: 1 }} aria-hidden />
          </Group>
        ))}
        <Text size="sm" fw={500} c={assigned > total ? 'red' : undefined}>
          {assigned === total ? `All ${total} points assigned.` : `${assigned} of ${total} points assigned.`}
        </Text>
      </Stack>
    </Input.Wrapper>
  );
}
