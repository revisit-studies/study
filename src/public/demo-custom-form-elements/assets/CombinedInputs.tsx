import {
  Button, Code, Group, Input, NumberInput, Stack, Text, Textarea,
} from '@mantine/core';
import { InputLabel } from '../../../components/response/InputLabel';
import { CustomResponseParams, CustomResponseValidate } from '../../../store/types';
import { JsonValue } from '../../../parser/types';

// Three standard inputs (chart type buttons, a confidence number, and a rationale) bundled into
// one form element. They are saved together as one answer, checked together by `validate`, and
// added to a study as a single response.

// Settings that come from the response's `parameters` in the config.
interface CombinedInputsParameters {
  chartOptions?: string[];
  minimumConfidence?: number;
}

// The one answer the three inputs share.
interface CombinedInputsValue {
  chartType?: string;
  confidence?: number | null;
  rationale?: string;
}

const EMPTY_VALUE: CombinedInputsValue = {
  chartType: '',
  confidence: null,
  rationale: '',
};

export function normalizeConfidenceValue(value: string | number): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }

  const trimmedValue = value.trim();
  if (trimmedValue.length === 0) {
    return null;
  }

  const parsedValue = Number(trimmedValue);
  return Number.isFinite(parsedValue) ? parsedValue : null;
}

function getStructuredValue(value: JsonValue | null): CombinedInputsValue {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return {
      chartType: typeof value.chartType === 'string' ? value.chartType : '',
      confidence: typeof value.confidence === 'number' ? value.confidence : null,
      rationale: typeof value.rationale === 'string' ? value.rationale : '',
    };
  }

  return EMPTY_VALUE;
}

// reVISit calls an exported `validate` when the participant tries to continue. Because the inputs
// share one answer, one rule can check them together: pick a chart type, then give a confidence
// of at least the configured minimum.
export const validate: CustomResponseValidate = (value, _values, response) => {
  const structuredValue = getStructuredValue(value);
  const minimumConfidence = typeof response.parameters?.minimumConfidence === 'number'
    ? response.parameters.minimumConfidence
    : 70;

  if (!structuredValue.chartType) {
    return 'Select a chart type to continue.';
  }

  if (structuredValue.confidence == null || structuredValue.confidence < minimumConfidence) {
    return `Set confidence to at least ${minimumConfidence} to continue.`;
  }

  if (structuredValue.confidence > 100) {
    return 'Set confidence to 100 or less to continue.';
  }

  return null;
};

export default function CombinedInputs({
  response,
  parameters,
  value,
  error,
  disabled,
  isAnalysis,
  index,
  enumerateQuestions,
  field,
}: CustomResponseParams<CombinedInputsParameters>) {
  const structuredValue = getStructuredValue(value);
  const chartOptions = parameters?.chartOptions || ['Bar', 'Line', 'Scatter'];
  const minimumConfidence = parameters?.minimumConfidence ?? 70;
  // Replays render responses disabled. There, make the inputs read-only instead of greyed out,
  // so the recorded answer stays easy to read.
  const greyedOut = disabled && !isAnalysis;

  // Every input updates its part of the shared answer and stores the whole answer.
  const updateValue = (partial: Partial<CombinedInputsValue>) => {
    field.setValue({
      ...structuredValue,
      ...partial,
    });
  };

  return (
    <Input.Wrapper
      label={<InputLabel prompt={response.prompt} required={response.required !== false} index={index} enumerateQuestions={enumerateQuestions} />}
      description={response.secondaryText}
      error={error}
    >
      <Stack gap="md" mt="xs">
        <Group gap="sm">
          {chartOptions.map((option) => (
            <Button
              key={option}
              variant={structuredValue.chartType === option ? 'filled' : 'default'}
              onClick={() => { if (!disabled) updateValue({ chartType: option }); }}
              disabled={greyedOut}
            >
              {option}
            </Button>
          ))}
        </Group>

        <NumberInput
          label="Confidence"
          description={`Choose a confidence of at least ${minimumConfidence}.`}
          min={0}
          max={100}
          clampBehavior="none"
          value={structuredValue.confidence ?? undefined}
          onChange={(nextValue) => updateValue({ confidence: normalizeConfidenceValue(nextValue) })}
          onBlur={() => field.onBlur()}
          disabled={greyedOut}
          readOnly={disabled}
        />

        <Textarea
          label="Rationale"
          placeholder="Optional notes about your choice"
          value={structuredValue.rationale}
          onChange={(event) => updateValue({ rationale: event.currentTarget.value })}
          onBlur={() => field.onBlur()}
          disabled={greyedOut}
          readOnly={disabled}
        />

        {/* Shows the single answer reVISit saves for all three inputs. */}
        <Group gap="xs">
          <Text size="sm" c="dimmed">Saved as one answer:</Text>
          <Code>{JSON.stringify(structuredValue)}</Code>
        </Group>
      </Stack>
    </Input.Wrapper>
  );
}
