import { ComponentPropsWithoutRef } from 'react';
import { render, cleanup, screen } from '@testing-library/react';
import { useSearchParams } from 'react-router';
import {
  afterEach, beforeEach, describe, expect, test, vi,
} from 'vitest';
import type { IndividualComponent, JsonValue, Response } from '../../../parser/types';
import * as responseErrors from '../responseErrors';
import { ResponseSwitcher } from '../ResponseSwitcher';

// ── mocks ────────────────────────────────────────────────────────────────────

const {
  capturedStringInputProps, capturedCustomInputProps, mockIsAnalysis, mockStoreState, mockCurrentComponent,
} = vi.hoisted(() => ({
  capturedStringInputProps: {
    disabled: undefined as boolean | undefined,
    readOnly: undefined as boolean | undefined,
    answer: undefined as { value?: unknown; readOnly?: boolean } | undefined,
  },
  capturedCustomInputProps: { disabled: undefined as boolean | undefined },
  mockIsAnalysis: { value: false },
  mockStoreState: {
    sequence: {
      order: 'fixed', orderPath: 'root', components: ['trial1'], skip: [],
    },
    completed: false,
    answers: {},
  },
  mockCurrentComponent: { value: '' },
}));

vi.mock('@mantine/core', () => ({
  Box: ({ children, ...props }: ComponentPropsWithoutRef<'div'>) => <div {...props}>{children}</div>,
  Checkbox: ({ disabled, label }: { disabled?: boolean; label?: string }) => <input type="checkbox" disabled={disabled} aria-label={label} />,
  Divider: () => <hr />,
}));

vi.mock('react-router', () => ({
  useSearchParams: vi.fn(() => [new URLSearchParams()]),
  useParams: vi.fn(() => ({})),
}));

vi.mock('../../../store/hooks/useStudyConfig', () => ({
  useStudyConfig: vi.fn(() => ({ uiConfig: {}, components: {} })),
}));

vi.mock('../../../store/hooks/useIsAnalysis', () => ({
  useIsAnalysis: vi.fn(() => mockIsAnalysis.value),
}));

vi.mock('../../../routes/utils', () => ({
  useCurrentStep: vi.fn(() => 0),
  useCurrentComponent: vi.fn(() => mockCurrentComponent.value),
}));

vi.mock('../../../utils/fetchStylesheet', () => ({
  useFetchStylesheet: vi.fn(),
}));

vi.mock('../../../store/store', () => ({
  useStoreSelector: vi.fn((selector: (state: unknown) => unknown) => selector(mockStoreState)),
  useFlatSequence: vi.fn(() => []),
}));

vi.mock('../CustomResponseInput', () => ({
  CustomResponseInput: ({ disabled }: { disabled: boolean }) => {
    capturedCustomInputProps.disabled = disabled;
    return null;
  },
}));

vi.mock('../StringInput', () => ({
  StringInput: ({ disabled, readOnly, answer }: { disabled: boolean; readOnly?: boolean; answer: { value?: unknown; readOnly?: boolean } }) => {
    capturedStringInputProps.disabled = disabled;
    capturedStringInputProps.readOnly = readOnly;
    capturedStringInputProps.answer = answer;
    return <input data-testid="string-input" />;
  },
}));

vi.mock('../DateInput', () => ({
  DateResponseInput: ({ response: value }: { response: Response }) => (
    <div data-testid="templated-input">
      {value.prompt}
      |
      {value.secondaryText}
      |
      {value.infoText}
    </div>
  ),
}));
vi.mock('../TimeInput', () => ({
  TimeResponseInput: ({ response: value }: { response: Response }) => (
    <div data-testid="templated-input">
      {value.prompt}
      |
      {value.secondaryText}
      |
      {value.infoText}
    </div>
  ),
}));

// ── fixtures ──────────────────────────────────────────────────────────────────

const response = {
  id: 'q1', type: 'shortText', prompt: 'Q1', required: false,
} as Response;

const form = { value: 'live', onChange: vi.fn() } as Parameters<typeof ResponseSwitcher>[0]['form'];

function renderSwitcher({ storedAnswer, answerFinalized, isDelayedDisabled }: {
  storedAnswer?: Record<string, JsonValue>;
  answerFinalized?: boolean;
  isDelayedDisabled?: boolean;
}) {
  return render(
    <ResponseSwitcher
      response={response}
      form={form}
      index={1}
      config={{} as IndividualComponent}
      storedAnswer={storedAnswer}
      answerFinalized={answerFinalized}
      isDelayedDisabled={isDelayedDisabled}
    />,
  );
}

// ── setup ─────────────────────────────────────────────────────────────────────

beforeEach(() => {
  capturedStringInputProps.disabled = undefined;
  capturedStringInputProps.readOnly = undefined;
  capturedStringInputProps.answer = undefined;
  capturedCustomInputProps.disabled = undefined;
  mockIsAnalysis.value = false;
  mockCurrentComponent.value = '';
  mockStoreState.completed = false;
});

afterEach(() => cleanup());

test.each([true, false])('uses semantic validation defaults while preserving custom colors (required=%s)', (required) => {
  const errorColor = required ? 'red' : 'orange';
  const styledResponse: Response = {
    id: 'q1',
    type: 'shortText',
    prompt: 'Q1',
    required,
    minCharLength: 5,
    style: { margin: '12px' },
  };
  const content = (value: string, responseConfig = styledResponse) => (
    <ResponseSwitcher response={responseConfig} form={{ ...form, value }} index={1} config={{} as IndividualComponent} errors />
  );
  const view = render(content('bad'));
  const wrapper = view.container.querySelector<HTMLElement>('.response')!;
  expect(wrapper.style.backgroundColor).toBe(`var(--mantine-color-${errorColor}-light)`);
  expect(wrapper.style.color).toBe(`var(--mantine-color-${errorColor}-light-color)`);
  expect(wrapper.style.border).toBe(`1px solid var(--mantine-color-${errorColor}-outline)`);
  expect(wrapper.style.margin).toBe('12px');

  const customResponse: Response = {
    ...styledResponse,
    style: { ...styledResponse.style, color: 'navy', backgroundColor: 'beige' },
  };
  view.rerender(content('bad', customResponse));
  expect(wrapper.style.backgroundColor).toBe('beige');
  expect(wrapper.style.color).toBe('navy');
  expect(wrapper.style.border).toBe(`1px solid var(--mantine-color-${errorColor}-outline)`);

  view.rerender(content('valid answer', customResponse));
  expect(wrapper.style.backgroundColor).toBe('beige');
  expect(wrapper.style.color).toBe('navy');
  expect(wrapper.style.border).toBe('');
});

test.each([
  ['shortText', 'response--shortText'],
  ['divider', 'response--divider'],
] as const)('adds a response type class for %s', (type, expectedClass) => {
  const typedResponse = type === 'divider'
    ? { id: 'section-break', type }
    : response;
  const view = render(
    <ResponseSwitcher
      response={typedResponse as Response}
      form={form}
      index={1}
      config={{} as IndividualComponent}
    />,
  );
  expect(view.container.querySelector('.response')?.classList.contains(expectedClass)).toBe(true);
});

// ── ResponseSwitcher stored answer locking ────────────────────────────────────

describe('ResponseSwitcher stored answer locking', () => {
  test('keeps in-progress stored answers editable', () => {
    renderSwitcher({ storedAnswer: { q1: 'stored' }, answerFinalized: false });
    expect(capturedStringInputProps.disabled).toBe(false);
    expect(capturedStringInputProps.answer).toMatchObject({ value: 'live' });
  });

  test('locks the input once the trial is completed', () => {
    renderSwitcher({ storedAnswer: { q1: 'stored' }, answerFinalized: true });
    expect(capturedStringInputProps.disabled).toBe(true);
    expect(capturedStringInputProps.answer).toMatchObject({ value: 'stored', readOnly: true });
  });

  test('renders in-progress stored answers in analysis mode', () => {
    mockIsAnalysis.value = true;
    renderSwitcher({ storedAnswer: { q1: 'stored' }, answerFinalized: false });
    expect(capturedStringInputProps.disabled).toBe(true);
    expect(capturedStringInputProps.answer).toMatchObject({ value: 'stored', readOnly: true });
  });

  test('locks the input for a completed participant even when the answer is not finalized', () => {
    mockStoreState.completed = true;
    renderSwitcher({ storedAnswer: { q1: 'stored' }, answerFinalized: false });
    expect(capturedStringInputProps.disabled).toBe(true);
    expect(capturedStringInputProps.answer).toMatchObject({ value: 'stored', readOnly: true });
  });

  test('does not crash for a completed participant without a stored answer', () => {
    mockStoreState.completed = true;
    expect(() => renderSwitcher({ storedAnswer: undefined, answerFinalized: false })).not.toThrow();
    expect(capturedStringInputProps.disabled).toBe(true);
    expect(capturedStringInputProps.answer).toMatchObject({ value: undefined, readOnly: true });
  });
});

test('keeps a captured text field readable and its "I don\'t know" option locked', () => {
  vi.mocked(useSearchParams).mockReturnValue([new URLSearchParams('PROLIFIC_PID=abc'), vi.fn()]);
  const capturedResponse = {
    ...response, paramCapture: 'PROLIFIC_PID', withDontKnow: true,
  } as Response;

  render(
    <ResponseSwitcher
      response={capturedResponse}
      form={form}
      index={1}
      config={{} as IndividualComponent}
    />,
  );

  expect(capturedStringInputProps.disabled).toBe(false);
  expect(capturedStringInputProps.readOnly).toBe(true);
  expect((screen.getByRole('checkbox', { name: "I don't know" }) as HTMLInputElement).disabled).toBe(true);
  vi.mocked(useSearchParams).mockReturnValue([new URLSearchParams(), vi.fn()]);
});

test('does not replace sibling response values with unsupported auxiliary fields', () => {
  const generateErrorMessage = vi.spyOn(responseErrors, 'generateErrorMessage');
  const config: IndividualComponent = {
    type: 'questionnaire',
    response: [
      response,
      { id: 'q1-other', type: 'shortText', prompt: '' },
      { id: 'q1-dontKnow', type: 'shortText', prompt: '' },
    ],
  };

  render(
    <ResponseSwitcher
      response={response}
      form={form}
      index={1}
      config={config}
      validationContext={{ 'q1-other': 'sibling other', 'q1-dontKnow': 'sibling don’t know' }}
    />,
  );

  expect(generateErrorMessage).toHaveBeenCalledWith(
    response,
    expect.anything(),
    undefined,
    expect.objectContaining({
      values: expect.objectContaining({
        'q1-other': 'sibling other',
        'q1-dontKnow': 'sibling don’t know',
      }),
    }),
  );
  generateErrorMessage.mockRestore();
});

describe('ResponseSwitcher style overrides', () => {
  test('lets an explicit width control the response and releases the input cap', () => {
    const { container } = render(
      <ResponseSwitcher
        response={{ ...response, style: { width: '600px' } } as Response}
        form={form}
        index={1}
        config={{} as IndividualComponent}
      />,
    );
    const wrapper = container.querySelector<HTMLElement>('.response');
    expect(wrapper?.style.width).toBe('600px');
    expect(wrapper?.dataset.answerWidth).toBeUndefined();
  });

  test('keeps user styles when displaying a validation error', () => {
    const { container } = render(
      <ResponseSwitcher
        response={{
          ...response,
          type: 'custom',
          style: {
            padding: '0', border: '0', borderRadius: '0', backgroundColor: 'white',
          },
        } as Response}
        customError="Required answer"
        form={form}
        index={1}
        config={{} as IndividualComponent}
      />,
    );
    const wrapper = container.querySelector<HTMLElement>('.response');
    expect(wrapper?.style.padding).toBe('0px');
    expect(wrapper?.style.borderWidth).toBe('0px');
    expect(wrapper?.style.borderRadius).toBe('0px');
    expect(wrapper?.style.backgroundColor).toBe('white');
  });
});

describe('ResponseSwitcher delay state', () => {
  test('applies inert and delay styling to the response root only while delayed', () => {
    const delayedResponse = { ...response, delay: 5000 } as Response;
    const { container, rerender } = render(
      <ResponseSwitcher
        response={delayedResponse}
        form={form}
        index={1}
        config={{} as IndividualComponent}
        isDelayedDisabled
      />,
    );
    const responseElement = container.querySelector('.response') as HTMLDivElement;

    expect(responseElement.getAttribute('data-testid')).toBe('delay-wrapper-q1');
    expect(responseElement.hasAttribute('inert')).toBe(true);
    expect(responseElement.getAttribute('tabindex')).toBe('-1');
    expect(responseElement.style.pointerEvents).toBe('none');
    expect(responseElement.style.opacity).toBe('0.4');
    expect(capturedStringInputProps.disabled).toBe(true);

    rerender(
      <ResponseSwitcher
        response={delayedResponse}
        form={form}
        index={1}
        config={{} as IndividualComponent}
        isDelayedDisabled={false}
      />,
    );

    expect(responseElement.hasAttribute('inert')).toBe(false);
    expect(responseElement.style.pointerEvents).toBe('');
    expect(responseElement.style.opacity).toBe('');
    expect(capturedStringInputProps.disabled).toBe(false);
  });

  test.each([true, false])('passes timer-disabled state %s to custom responses', (isDelayedDisabled) => {
    render(
      <ResponseSwitcher
        response={{ id: 'custom', type: 'custom', path: 'custom.tsx' } as Response}
        form={form}
        field={{ getInputProps: () => form, setValue: vi.fn(), onBlur: vi.fn() }}
        index={1}
        config={{} as IndividualComponent}
        isDelayedDisabled={isDelayedDisabled}
      />,
    );

    expect(capturedCustomInputProps.disabled).toBe(isDelayedDisabled);
  });
});

describe('ResponseSwitcher dynamic loading', () => {
  test('does not render raw templated response text while the component is resolving', () => {
    mockCurrentComponent.value = '__dynamicLoading';
    const { container } = render(
      <ResponseSwitcher
        response={{ ...response, prompt: 'Question: {{value}}' } as Response}
        form={form}
        index={1}
        config={{ parameters: { value: 'static' } } as unknown as IndividualComponent}
      />,
    );

    expect(container.textContent).not.toContain('{{value}}');
    expect(container.querySelector('[data-testid="string-input"]')).toBeNull();
  });
});

vi.mock('../../../store/hooks/useGlobalStore', () => ({ useGlobalStore: () => ({}), useGlobalStoreUpdaterRegistration: () => () => () => undefined }));

test.each(['date', 'time'] as const)('release regression: templates every display field for %s responses', (type) => {
  const view = render(<ResponseSwitcher
    response={{
      id: 'visit', type, prompt: 'Visit {{visit}}', secondaryText: 'Date for {{visit}}', infoText: 'Help for {{visit}}',
    }}
    form={{ value: '', onChange: vi.fn() }}
    index={1}
    config={{ type: 'questionnaire', response: [], parameters: { visit: 'Follow-up' } }}
  />);
  expect(view.getByTestId('templated-input').textContent).toBe('Visit Follow-up|Date for Follow-up|Help for Follow-up');
});
