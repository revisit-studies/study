import {
  CSSProperties, forwardRef, MouseEvent as ReactMouseEvent, ReactNode,
} from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  render, act, cleanup, fireEvent,
} from '@testing-library/react';
import {
  afterEach, describe, expect, test, vi,
} from 'vitest';
import { useMove } from '@mantine/hooks';
import { HorizontalHandler } from '../HorizontalHandler';
import { OptionLabel, OptionTextTemplateContext } from '../OptionLabel';
import { InputLabel } from '../InputLabel';
import { TextOnlyInput } from '../TextOnlyInput';
import { StringInput } from '../StringInput';
import { TextAreaInput } from '../TextAreaInput';
import { NumericInput } from '../NumericInput';
import { ReactiveInput } from '../ReactiveInput';
import { DropdownInput } from '../DropdownInput';
import { CheckBoxInput } from '../CheckBoxInput';
import { ButtonsInput } from '../ButtonsInput';
import { RadioInput } from '../RadioInput';
import { LikertInput } from '../LikertInput';
import { SliderInput } from '../SliderInput';
import { MatrixInput } from '../MatrixInput';
import { RankingInput } from '../RankingInput';
import { ResponseSwitcher } from '../ResponseSwitcher';
import { useStoredAnswer } from '../../../store/hooks/useStoredAnswer';
import { FeedbackAlert } from '../FeedbackAlert';
import { NextButton } from '../../NextButton';
import type {
  ButtonsResponse,
  CheckboxResponse,
  DropdownResponse,
  IndividualComponent,
  MatrixRadioResponse,
  RadioResponse,
  ReactiveResponse,
  Response,
  ShortTextResponse,
  SliderResponse,
} from '../../../parser/types';

// ── mocks ────────────────────────────────────────────────────────────────────

vi.mock('@mantine/core', () => {
  const Div = forwardRef<HTMLDivElement, { children?: ReactNode; style?: CSSProperties }>(function Div({ children, style }, ref) { // eslint-disable-line prefer-arrow-callback
    return <div ref={ref} style={style}>{children}</div>;
  });
  function Span({ children, size }: { children?: ReactNode; size?: string }) {
    return <span data-size={size}>{children}</span>;
  }
  const Input = Object.assign(
    ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    {
      Wrapper: ({
        children, label, description, error,
      }: { children?: ReactNode; label?: ReactNode; description?: ReactNode; error?: ReactNode }) => (
        <div>
          {label}
          {description}
          {children}
          {error}
        </div>
      ),
      Placeholder: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
    },
  );
  const List = Object.assign(
    ({ children }: { children?: ReactNode }) => <ul>{children}</ul>,
    { Item: ({ children }: { children?: ReactNode }) => <li>{children}</li> },
  );
  let radioGroupOnChange: ((value: string) => void) | undefined;
  let radioGroupValue: string | undefined;
  function RadioGroup({
    children, label, description, onChange, value,
  }: {
    children?: ReactNode;
    label?: ReactNode;
    description?: ReactNode;
    onChange?: (value: string) => void;
    value?: string;
  }) {
    radioGroupOnChange = onChange;
    radioGroupValue = value;
    return (
      <div role="radiogroup" data-group-value={value}>
        {label}
        {description}
        {children}
      </div>
    );
  }
  type RadioCardProps = {
    children?: ReactNode;
    value?: string;
    disabled?: boolean;
    onClick?: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  };
  const RadioCard = forwardRef<HTMLButtonElement, RadioCardProps>(
    ({
      children, value, disabled, onClick,
    }, ref) => (
      <button
        ref={ref}
        type="button"
        role="radio"
        data-value={value}
        aria-checked={radioGroupValue === value}
        disabled={disabled}
        onClick={(event) => {
          onClick?.(event);
          radioGroupOnChange?.(value ?? '');
        }}
      >
        {children}
      </button>
    ),
  );
  RadioCard.displayName = 'RadioCard';
  const Radio = Object.assign(
    ({ label, value, children }: { label?: ReactNode; value?: string; children?: ReactNode }) => (
      <div data-value={value}>
        {label}
        {children}
      </div>
    ),
    {
      Group: RadioGroup,
      Card: RadioCard,
    },
  );
  const Checkbox = Object.assign(
    ({ label, value, checked }: { label?: ReactNode; value?: string; checked?: boolean }) => (
      <div data-value={value} data-checked={checked}>{label}</div>
    ),
    {
      Group: ({
        children, label, description, value,
      }: {
        children?: ReactNode;
        label?: ReactNode;
        description?: ReactNode;
        value?: string[];
      }) => (
        <div data-group-value={JSON.stringify(value)}>
          {label}
          {description}
          {children}
        </div>
      ),
    },
  );
  return {
    Group: Div,
    Stack: Div,
    Flex: Div,
    Box: Div,
    Text: Span,
    VisuallyHidden: Span,
    Kbd: ({ children }: { children?: ReactNode }) => <kbd>{children}</kbd>,
    Tooltip: ({ children, label }: { children?: ReactNode; label?: ReactNode }) => (
      <div title={String(label)}>{children}</div>
    ),
    Alert: ({ children, title, style }: { children?: ReactNode; title?: ReactNode; style?: CSSProperties }) => (
      <div data-alert style={style}>
        <div data-title>{title}</div>
        {children}
      </div>
    ),
    Anchor: ({ children, onClick }: { children?: ReactNode; onClick?: () => void }) => (
      <a onClick={onClick}>{children}</a>
    ),
    Divider: () => <hr />,
    Input,
    List,
    Radio,
    Checkbox,
    FocusTrap: Div,
    NumberInput: ({ label, placeholder, description }: { label?: ReactNode; placeholder?: string; description?: ReactNode }) => (
      <div>
        {label}
        {description}
        <input type="number" placeholder={placeholder} />
      </div>
    ),
    TextInput: ({ label, placeholder, description }: { label?: ReactNode; placeholder?: string; description?: ReactNode }) => (
      <div>
        {label}
        {description}
        <input type="text" placeholder={placeholder} />
      </div>
    ),
    Textarea: ({ label, placeholder, description }: { label?: ReactNode; placeholder?: string; description?: ReactNode }) => (
      <div>
        {label}
        {description}
        <textarea placeholder={placeholder} />
      </div>
    ),
    Select: ({
      label, description, data, searchable, error,
    }: { label?: ReactNode; description?: ReactNode; data?: { label: string; value: string }[]; searchable?: boolean; error?: string }) => (
      <div data-searchable={searchable || undefined}>
        {label}
        {description}
        <select>{data?.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}</select>
        {error}
      </div>
    ),
    MultiSelect: ({
      label, description, data, searchable,
    }: { label?: ReactNode; description?: ReactNode; data?: { label: string; value: string }[]; searchable?: boolean }) => (
      <div data-multiselect data-searchable={searchable || undefined}>
        {label}
        {description}
        <select multiple>{data?.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}</select>
      </div>
    ),
    Slider: ({
      classNames, disabled, max, min, precision, step, value,
    }: {
      classNames?: { thumb?: string };
      disabled?: boolean;
      max?: number;
      min?: number;
      precision?: number;
      step?: number;
      value?: number;
    }) => (
      <div
        data-slider
        data-disabled={disabled}
        data-min={min}
        data-max={max}
        data-precision={precision}
        data-step={step}
        data-value={value}
        data-thumb-class={classNames?.thumb}
      />
    ),
    Paper: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    Button: ({ children }: { children?: ReactNode }) => <button type="button">{children}</button>,
    rem: (v: unknown) => String(v),
  };
});

vi.mock('@tabler/icons-react', () => ({
  IconInfoCircle: () => <span>icon-info</span>,
}));

vi.mock('../../ReactMarkdownWrapper', () => ({
  ReactMarkdownWrapper: ({ text }: { text: string }) => <span>{text}</span>,
}));

vi.mock('@mantine/hooks', () => ({
  useMove: vi.fn(() => ({ ref: () => undefined, active: false })),
}));

vi.mock('../../../store/store', () => ({
  useStoreDispatch: vi.fn(() => vi.fn()),
  useStoreActions: vi.fn(() => ({
    setMatrixAnswersRadio: vi.fn(),
    setMatrixAnswersCheckbox: vi.fn(),
    setRankingAnswers: vi.fn(),
    toggleShowHelpText: vi.fn(),
    incrementHelpCounter: vi.fn(),
  })),
  useStoreSelector: vi.fn((selector: (s: Record<string, unknown>) => unknown) => selector({
    sequence: { order: 'fixed', components: [] },
    completed: false,
    answers: {},
  })),
  useFlatSequence: vi.fn(() => []),
}));

vi.mock('../../../utils/responseOptions', () => ({
  getMatrixAnswerOptions: vi.fn((response) => (response.answerOptions || []).map((option: string | { label: string; value: string }) => (
    typeof option === 'string' ? { label: option, value: option } : option
  ))),
  isMatrixDontKnowValue: vi.fn(() => false),
  MATRIX_DONT_KNOW_OPTION: { value: '__dontKnow', label: "I don't know" },
}));

vi.mock('@dnd-kit/core', () => ({
  DndContext: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DragOverlay: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  useDroppable: () => ({ setNodeRef: vi.fn(), isOver: false }),
  useSensor: vi.fn(),
  useSensors: vi.fn(() => []),
  PointerSensor: class { },
  KeyboardSensor: class { },
  rectIntersection: vi.fn(),
}));

vi.mock('@dnd-kit/sortable', () => ({
  SortableContext: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  useSortable: () => ({
    attributes: {}, listeners: {}, setNodeRef: vi.fn(), transform: null, transition: null, isDragging: false,
  }),
  arrayMove: vi.fn((arr: unknown[], from: number, to: number) => {
    const result = [...arr];
    result.splice(to, 0, result.splice(from, 1)[0]);
    return result;
  }),
  verticalListSortingStrategy: {},
}));

vi.mock('@dnd-kit/utilities', () => ({
  CSS: { Transform: { toString: vi.fn(() => '') } },
}));

vi.mock('clsx', () => ({ default: vi.fn((...args: unknown[]) => args.filter(Boolean).join(' ')) }));

vi.mock('../../../store/hooks/useStoredAnswer', () => ({
  useStoredAnswer: vi.fn(() => ({})),
}));

vi.mock('../utils', () => ({
  generateErrorMessage: vi.fn(() => null),
  DONT_KNOW_DEFAULT_VALUE: "I don't know",
  normalizeCheckboxDontKnowValue: vi.fn((v: string[]) => v),
  normalizeCheckboxValue: vi.fn((v: unknown) => (typeof v === 'string' && v.length > 0 ? [v] : [])),
  usesStandaloneDontKnowField: vi.fn(() => false),
  getDefaultFieldValue: vi.fn(() => null),
  getResponseWidth: vi.fn(() => 'full'),
}));

vi.mock('../../../utils/stringOptions', () => ({
  parseStringOptions: vi.fn((options: (string | { label: string; value: string })[]) => options.map((o) => (typeof o === 'string' ? { label: o, value: o } : o))),
  parseStringOptionValue: vi.fn((o: string | { value: string }) => (typeof o === 'string' ? o : o.value)),
}));

vi.mock('react-router', () => ({
  useSearchParams: vi.fn(() => [new URLSearchParams(), vi.fn()]),
  useParams: vi.fn(() => ({})),
  useNavigate: vi.fn(() => vi.fn()),
}));

vi.mock('../../../store/hooks/useStudyConfig', () => ({
  useStudyConfig: vi.fn(() => ({
    uiConfig: { enumerateQuestions: false, responseDividers: false, nextOnEnter: true },
    components: {},
  })),
}));

vi.mock('../../../store/hooks/useNextStep', () => ({
  useNextStep: vi.fn(() => ({ isNextDisabled: false, goToNextStep: vi.fn() })),
}));

vi.mock('../../../store/hooks/useIsAnalysis', () => ({
  useIsAnalysis: vi.fn(() => false),
}));

vi.mock('../../../routes/utils', () => ({
  useCurrentStep: vi.fn(() => 0),
  useCurrentComponent: vi.fn(() => ''),
  useCurrentIdentifier: vi.fn(() => 'test_0'),
}));

vi.mock('../../../utils/fetchStylesheet', () => ({
  useFetchStylesheet: vi.fn(),
}));

vi.mock('../../../utils/getSequenceFlatMap', () => ({
  getSequenceFlatMap: vi.fn(() => []),
}));

vi.mock('../customResponseModules', async (importOriginal) => ({
  ...await importOriginal(),
  getCustomResponseModule: vi.fn(() => null),
  getCustomResponseModuleLoadError: vi.fn(() => null),
}));

// ── HorizontalHandler ─────────────────────────────────────────────────────────

describe('HorizontalHandler', () => {
  test('renders Group (horizontal) when horizontal=true', () => {
    const html = renderToStaticMarkup(
      <HorizontalHandler horizontal style={{}}>
        <span>item</span>
      </HorizontalHandler>,
    );
    // Group mock renders a <div>; Stack also renders a <div> — content is present either way
    expect(html).toContain('item');
  });

  test('renders Stack (vertical) when horizontal=false', () => {
    const html = renderToStaticMarkup(
      <HorizontalHandler horizontal={false} style={{}}>
        <span>item</span>
      </HorizontalHandler>,
    );
    expect(html).toContain('item');
  });
});

// ── OptionLabel ───────────────────────────────────────────────────────────────

describe('OptionLabel', () => {
  test('renders label text', () => {
    const html = renderToStaticMarkup(<OptionLabel label="Option A" />);
    expect(html).toContain('Option A');
  });

  test('button mode renders label in Text component', () => {
    const html = renderToStaticMarkup(<OptionLabel label="Click me" button />);
    expect(html).toContain('Click me');
  });

  test('shows info icon when infoText is provided', () => {
    const html = renderToStaticMarkup(<OptionLabel label="A" infoText="Extra info" />);
    expect(html).toContain('icon-info');
    expect(html).toContain('Extra info');
  });

  test('no info icon when infoText is absent', () => {
    const html = renderToStaticMarkup(<OptionLabel label="A" />);
    expect(html).not.toContain('icon-info');
  });

  test('templates labels and tooltips with parameters and prior answers', () => {
    const html = renderToStaticMarkup(
      <OptionTextTemplateContext.Provider value={{
        parameters: { name: 'Rome' },
        data: { flatSequence: ['intro', 'end'], answers: { intro_0: { answer: { city: 'Paris' } } } },
      }}
      >
        <OptionLabel label='{{name}} after {{lookupAnswers -1 "city"}}' infoText="Hint for {{name}}" />
      </OptionTextTemplateContext.Provider>,
    );
    expect(html).toContain('Rome after Paris');
    expect(html).toContain('Hint for Rome');
  });

  test('escapes inserted markup in markdown labels but shows plain button text', () => {
    const content = (button: boolean) => renderToStaticMarkup(
      <OptionTextTemplateContext.Provider value={{ parameters: { name: 'A & B' }, data: {} }}>
        <OptionLabel label="{{name}}" button={button} />
      </OptionTextTemplateContext.Provider>,
    );
    expect(content(false)).toContain('A &amp;amp; B');
    expect(content(true)).toContain('A &amp; B');
  });
});

// ── InputLabel ────────────────────────────────────────────────────────────────

describe('InputLabel', () => {
  test('renders prompt text', () => {
    const html = renderToStaticMarkup(
      <InputLabel prompt="What is your name?" enumerateQuestions={false} />,
    );
    expect(html).toContain('What is your name?');
  });

  test('shows index prefix when enumerateQuestions=true', () => {
    const html = renderToStaticMarkup(
      <InputLabel prompt="Q" index={3} enumerateQuestions />,
    );
    expect(html).toContain('3.');
  });

  test('no index prefix when enumerateQuestions=false', () => {
    const html = renderToStaticMarkup(
      <InputLabel prompt="Q" index={3} enumerateQuestions={false} />,
    );
    expect(html).not.toContain('3.');
  });

  test('shows info icon when infoText provided', () => {
    const html = renderToStaticMarkup(
      <InputLabel prompt="Q" enumerateQuestions={false} infoText="Hint" />,
    );
    expect(html).toContain('icon-info');
  });
});

// ── TextOnlyInput ─────────────────────────────────────────────────────────────

describe('TextOnlyInput', () => {
  test('renders the response prompt', () => {
    const html = renderToStaticMarkup(
      <TextOnlyInput
        response={{ type: 'textOnly', id: 'q1', prompt: 'Read this carefully.' } as Parameters<typeof TextOnlyInput>[0]['response']}
      />,
    );
    expect(html).toContain('Read this carefully.');
  });
});

// ── StringInput ───────────────────────────────────────────────────────────────

describe('StringInput', () => {
  const base: ShortTextResponse = {
    type: 'shortText',
    id: 'q1',
    prompt: 'Enter your name',
    required: false,
    placeholder: 'Name here',
  };

  test('renders prompt label and text input', () => {
    const html = renderToStaticMarkup(
      <StringInput response={base} disabled={false} answer={{}} index={1} enumerateQuestions={false} />,
    );
    expect(html).toContain('Enter your name');
    expect(html).toContain('Name here');
  });

  test('renders without prompt when prompt is empty', () => {
    const html = renderToStaticMarkup(
      <StringInput response={{ ...base, prompt: '' }} disabled={false} answer={{}} index={1} enumerateQuestions={false} />,
    );
    // No label rendered
    expect(html).not.toContain('Enter your name');
  });
});

// ── TextAreaInput ─────────────────────────────────────────────────────────────

describe('TextAreaInput', () => {
  test('renders prompt and textarea', () => {
    const html = renderToStaticMarkup(
      <TextAreaInput
        response={{
          type: 'longText', id: 'q1', prompt: 'Describe your experience', required: false, placeholder: 'Write here',
        } as Parameters<typeof TextAreaInput>[0]['response']}
        disabled={false}
        answer={{}}
        index={1}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('Describe your experience');
    expect(html).toContain('Write here');
  });
});

// ── NumericInput ──────────────────────────────────────────────────────────────

describe('NumericInput', () => {
  test('renders prompt and number input', () => {
    const html = renderToStaticMarkup(
      <NumericInput
        response={{
          type: 'numerical', id: 'q1', prompt: 'Enter your age', required: false, placeholder: 'Age',
        } as Parameters<typeof NumericInput>[0]['response']}
        disabled={false}
        answer={{}}
        index={1}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('Enter your age');
    expect(html).toContain('Age');
  });
});

// ── ReactiveInput ─────────────────────────────────────────────────────────────

describe('ReactiveInput', () => {
  const base: ReactiveResponse = {
    type: 'reactive',
    id: 'q1',
    prompt: 'Selected items',
    required: false,
  };

  test('renders list items from answer.value array', () => {
    const html = renderToStaticMarkup(
      <ReactiveInput
        response={base}
        answer={{ value: ['apple', 'banana'] }}
        index={1}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('apple');
    expect(html).toContain('banana');
  });

  test('renders key:value pairs from object answer', () => {
    const html = renderToStaticMarkup(
      <ReactiveInput
        response={base}
        answer={{ value: { key1: 'val1' } as unknown as string[] }}
        index={1}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('key1: val1');
  });

  test('renders nothing when answer.value is undefined', () => {
    const html = renderToStaticMarkup(
      <ReactiveInput
        response={base}
        answer={{}}
        index={1}
        enumerateQuestions={false}
      />,
    );
    // Prompt still shows but no list
    expect(html).toContain('Selected items');
    expect(html).not.toContain('<li');
  });
});

// ── DropdownInput ─────────────────────────────────────────────────────────────

describe('DropdownInput', () => {
  const base: DropdownResponse = {
    type: 'dropdown',
    id: 'q1',
    prompt: 'Choose a color',
    required: false,
    options: ['Red', 'Blue', 'Green'],
    placeholder: 'Pick one',
  };

  test('renders single Select with options', () => {
    const html = renderToStaticMarkup(
      <DropdownInput
        response={base}
        disabled={false}
        answer={{ value: '' }}
        index={1}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('Choose a color');
    expect(html).toContain('Red');
    expect(html).toContain('Blue');
    expect(html).not.toContain('data-searchable');
  });

  test('renders MultiSelect when maxSelections > 1', () => {
    const html = renderToStaticMarkup(
      <DropdownInput
        response={{ ...base, maxSelections: 2 } as Parameters<typeof DropdownInput>[0]['response']}
        disabled={false}
        answer={{ value: '' }}
        index={1}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('data-multiselect');
    expect(html).toContain('data-searchable="true"');
  });

  test('renders the countries option preset with emoji labels', () => {
    const html = renderToStaticMarkup(
      <DropdownInput
        response={{
          id: 'country', prompt: 'Select a country', type: 'dropdown', options: 'countries',
        }}
        disabled={false}
        answer={{ value: '' }}
        index={1}
        enumerateQuestions={false}
      />,
    );

    expect(html).toContain('🇺🇸 United States');
    expect(html).toContain('data-searchable="true"');
  });
});

// ── CheckBoxInput ─────────────────────────────────────────────────────────────

describe('CheckBoxInput', () => {
  const base: CheckboxResponse = {
    type: 'checkbox',
    id: 'q1',
    prompt: 'Select all that apply',
    required: false,
    options: ['A', 'B', 'C'],
    horizontal: false,
  };

  test('renders prompt and checkbox options', () => {
    const html = renderToStaticMarkup(
      <CheckBoxInput
        response={base}
        disabled={false}
        answer={{ value: [] }}
        index={1}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('Select all that apply');
    expect(html).toContain('A');
    expect(html).toContain('B');
    expect(html).toContain('C');
  });

  test('renders a malformed scalar answer as a selected checkbox', () => {
    const html = renderToStaticMarkup(
      <CheckBoxInput
        response={base}
        disabled={false}
        answer={{ value: 'A' } as unknown as { value: string[] }}
        index={1}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('data-group-value="[&quot;A&quot;]"');
  });

  test('renders "Other" checkbox label when withOther=true and horizontal=true', () => {
    const html = renderToStaticMarkup(
      <CheckBoxInput
        response={{ ...base, withOther: true, horizontal: true } as Parameters<typeof CheckBoxInput>[0]['response']}
        disabled={false}
        answer={{ value: [] }}
        index={1}
        enumerateQuestions={false}
      />,
    );
    // horizontal=true → label is the literal string 'Other'
    expect(html).toContain('Other');
  });

  test('clears selected checkboxes and the dont-know answer', () => {
    const onChange = vi.fn();
    const onDontKnowChange = vi.fn();
    const view = render(
      <CheckBoxInput
        response={{ ...base, withDontKnow: true }}
        disabled
        clearDisabled={false}
        answer={{ value: ['A'], onChange }}
        dontKnowCheckbox={{ checked: true, onChange: onDontKnowChange }}
        index={1}
        enumerateQuestions={false}
      />,
    );

    fireEvent.click(view.getByRole('button', { name: 'Clear selection' }));
    expect(onChange).toHaveBeenCalledWith([]);
    expect(onDontKnowChange).toHaveBeenCalledWith(false);
    cleanup();
  });
});

// ── ButtonsInput ──────────────────────────────────────────────────────────────

describe('ButtonsInput', () => {
  afterEach(() => { cleanup(); });

  const base: ButtonsResponse = {
    type: 'buttons',
    id: 'q1',
    prompt: 'Pick one',
    required: false,
    options: ['Yes', 'No', 'Maybe'],
  };

  test('renders prompt and button options', () => {
    const html = renderToStaticMarkup(
      <ButtonsInput
        response={base}
        disabled={false}
        answer={{ value: '' }}
        index={1}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('Pick one');
    expect(html).toContain('Yes');
    expect(html).toContain('No');
    expect(html).toContain('Maybe');
  });

  test('focuses and selects the first option when arrow navigation starts from the page', () => {
    const onChange = vi.fn();
    const { container } = render(
      <ButtonsInput
        response={base}
        disabled={false}
        answer={{ value: '', onChange }}
        index={1}
        enumerateQuestions={false}
      />,
    );

    const firstOption = container.querySelector('[role="radio"]');
    expect(document.activeElement).toBe(document.body);

    fireEvent.keyDown(document.body, { key: 'ArrowRight', bubbles: true });

    expect(document.activeElement).toBe(firstOption);
    expect(onChange).toHaveBeenCalledWith('Yes', 'keyboard');
  });

  test('returns focus to the selected option without changing the answer', () => {
    const onChange = vi.fn();
    const { container } = render(
      <ButtonsInput
        response={base}
        disabled={false}
        answer={{ value: 'No', onChange }}
        index={1}
        enumerateQuestions={false}
      />,
    );

    const selectedOption = container.querySelector('[role="radio"][data-value="No"]');
    fireEvent.keyDown(document.body, { key: 'ArrowLeft', bubbles: true });

    expect(document.activeElement).toBe(selectedOption);
    expect(onChange).not.toHaveBeenCalled();
  });

  test('mapped key selects a button configured for auto-advance', () => {
    const onChange = vi.fn();
    const response = {
      ...base,
      autoAdvanceToNextStep: true,
      autoAdvanceDelay: 300,
      options: [
        { label: 'Yes', value: 'yes', key: 'Enter' },
        { label: 'No', value: 'no', key: 'n' },
      ],
    } as ButtonsResponse;
    const { container } = render(
      <ButtonsInput
        response={response}
        disabled={false}
        answer={{ value: '', onChange }}
        index={1}
        enumerateQuestions={false}
      />,
    );

    const option = container.querySelector('[role="radio"]') as HTMLElement;
    option.focus();
    fireEvent.keyDown(option, { key: 'Enter', bubbles: true, cancelable: true });

    expect(onChange).toHaveBeenCalledWith('yes', 'keyboard');
  });

  test('reports a click when clearing a button response', () => {
    const onChange = vi.fn();
    const { getByRole } = render(
      <ButtonsInput
        response={base}
        disabled={false}
        answer={{ value: 'Yes', onChange }}
        index={1}
        enumerateQuestions={false}
      />,
    );

    fireEvent.click(getByRole('button', { name: 'Clear selection' }));
    expect(onChange).toHaveBeenCalledWith('', 'click');
  });

  test('locks a selected button against mapped keys and clearing when response changes are disabled', () => {
    const onChange = vi.fn();
    const response = {
      ...base,
      allowResponseChange: false,
      options: [
        { label: 'Yes', value: 'yes', key: 'y' },
        { label: 'No', value: 'no', key: 'n' },
      ],
    } as ButtonsResponse;
    const { getByRole } = render(
      <ButtonsInput
        response={response}
        disabled={false}
        answer={{ value: '', onChange }}
        previousAnswer={{ q1: 'yes' }}
        responseLocked
        index={1}
        enumerateQuestions={false}
      />,
    );

    fireEvent.keyDown(document.body, { key: 'n', bubbles: true });
    fireEvent.click(getByRole('button', { name: 'Clear selection' }));

    expect(onChange).not.toHaveBeenCalled();
    expect((getByRole('button', { name: 'Clear selection' }) as HTMLButtonElement).disabled).toBe(true);
  });

  test('does not lock a configured default before the participant selects an option', () => {
    const response = {
      ...base,
      allowResponseChange: false,
      default: 'yes',
      options: [
        { label: 'Yes', value: 'yes', key: 'y' },
        { label: 'No', value: 'no', key: 'n' },
      ],
    } as ButtonsResponse;
    const { getByRole } = render(
      <ButtonsInput
        response={response}
        disabled={false}
        answer={{ value: '', onChange: vi.fn() }}
        previousAnswer={{ q1: 'yes' }}
        index={1}
        enumerateQuestions={false}
      />,
    );

    expect((getByRole('radio', { name: /Yes/ }) as HTMLButtonElement).disabled).toBe(false);
    expect((getByRole('radio', { name: /No/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  test('does not restore a stale previous answer after the response is unlocked', () => {
    const onChange = vi.fn();
    const response = {
      ...base,
      allowResponseChange: false,
      options: [
        { label: 'Yes', value: 'yes' },
        { label: 'No', value: 'no' },
      ],
    } as ButtonsResponse;
    const { getByRole, rerender } = render(
      <ButtonsInput
        response={response}
        disabled={false}
        answer={{ value: '', onChange }}
        previousAnswer={{ q1: 'yes' }}
        responseLocked={false}
        index={1}
        enumerateQuestions={false}
      />,
    );

    expect(getByRole('radiogroup').getAttribute('data-group-value')).toBe('');
    expect((getByRole('radio', { name: /Yes/ }) as HTMLElement).getAttribute('aria-checked')).toBe('false');

    rerender(
      <ButtonsInput
        response={response}
        disabled={false}
        answer={{ value: 'yes', onChange }}
        previousAnswer={{ q1: 'yes' }}
        responseLocked={false}
        index={1}
        enumerateQuestions={false}
      />,
    );
    fireEvent.click(getByRole('button', { name: 'Clear selection' }));
    expect(onChange).toHaveBeenCalledWith('', 'click');

    rerender(
      <ButtonsInput
        response={response}
        disabled={false}
        answer={{ value: '', onChange }}
        previousAnswer={{ q1: 'yes' }}
        responseLocked={false}
        index={1}
        enumerateQuestions={false}
      />,
    );
    expect(getByRole('radiogroup').getAttribute('data-group-value')).toBe('');
    expect((getByRole('radio', { name: /Yes/ }) as HTMLElement).getAttribute('aria-checked')).toBe('false');
  });

  test('reselecting an auto-advance card reports one selection change', () => {
    const onChange = vi.fn();
    const response = {
      ...base,
      autoAdvanceToNextStep: true,
      options: [
        { label: 'Yes', value: 'yes' },
        { label: 'No', value: 'no' },
      ],
    } as ButtonsResponse;
    const { getByRole } = render(
      <ButtonsInput
        response={response}
        disabled={false}
        answer={{ value: 'yes', onChange }}
        index={1}
        enumerateQuestions={false}
      />,
    );

    fireEvent.click(getByRole('radio', { name: 'Yes' }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('yes', 'click');
  });

  test('mapped Enter does not also trigger NextButton', () => {
    const onChange = vi.fn();
    const onNext = vi.fn();
    const response = {
      ...base,
      options: [{ label: 'Yes', value: 'yes', key: 'Enter' }],
    } as ButtonsResponse;
    const { container } = render(
      <>
        <ButtonsInput
          response={response}
          disabled={false}
          answer={{ value: '', onChange }}
          index={1}
          enumerateQuestions={false}
        />
        <NextButton onNext={onNext} />
      </>,
    );

    const option = container.querySelector('[role="radio"]') as HTMLElement;
    option.focus();
    fireEvent.keyDown(option, { key: 'Enter', bubbles: true, cancelable: true });

    expect(onChange).toHaveBeenCalledWith('yes', 'keyboard');
    expect(onNext).not.toHaveBeenCalled();
  });
});

// ── RadioInput ────────────────────────────────────────────────────────────────

describe('RadioInput', () => {
  const base: RadioResponse = {
    type: 'radio',
    id: 'q1',
    prompt: 'How satisfied are you?',
    required: false,
    options: ['Very', 'Somewhat', 'Not at all'],
    horizontal: false,
  };

  test('renders prompt and radio options', () => {
    const html = renderToStaticMarkup(
      <RadioInput
        response={base}
        disabled={false}
        answer={{}}
        index={1}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('How satisfied are you?');
    expect(html).toContain('Very');
    expect(html).toContain('Somewhat');
    expect(html).toContain('Not at all');
  });

  test('renders "Other" option when withOther=true and horizontal=true', () => {
    const html = renderToStaticMarkup(
      <RadioInput
        response={{ ...base, withOther: true, horizontal: true } as Parameters<typeof RadioInput>[0]['response']}
        disabled={false}
        answer={{}}
        index={1}
        enumerateQuestions={false}
      />,
    );
    // horizontal=true → "Other" text rendered via <Text size="sm">Other</Text>
    expect(html).toContain('Other');
  });
});

// ── LikertInput ───────────────────────────────────────────────────────────────

describe('LikertInput', () => {
  test('generates numeric options from numItems', () => {
    const html = renderToStaticMarkup(
      <LikertInput
        response={{
          type: 'likert',
          id: 'q1',
          prompt: 'Rate your experience',
          required: false,
          numItems: 5,
        } as Parameters<typeof LikertInput>[0]['response']}
        disabled={false}
        answer={{}}
        index={1}
        enumerateQuestions={false}
      />,
    );
    // Options 1-5 should be rendered
    expect(html).toContain('1');
    expect(html).toContain('5');
  });

  test('respects start and spacing values', () => {
    const html = renderToStaticMarkup(
      <LikertInput
        response={{
          type: 'likert',
          id: 'q1',
          prompt: 'Rate',
          required: false,
          numItems: 3,
          start: 0,
          spacing: 2,
        } as Parameters<typeof LikertInput>[0]['response']}
        disabled={false}
        answer={{}}
        index={1}
        enumerateQuestions={false}
      />,
    );
    // 0, 2, 4
    expect(html).toContain('0');
    expect(html).toContain('2');
    expect(html).toContain('4');
  });
});

// ── SliderInput ───────────────────────────────────────────────────────────────

describe('SliderInput', () => {
  const baseOptions = [{ label: 'Low', value: 0 }, { label: 'High', value: 100 }];

  const base: SliderResponse = {
    type: 'slider',
    id: 'q1',
    prompt: 'Rate your effort',
    required: false,
    options: baseOptions,
  };

  test('renders prompt label', () => {
    const html = renderToStaticMarkup(
      <SliderInput
        response={base}
        disabled={false}
        answer={{}}
        index={1}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('Rate your effort');
  });

  test('renders standard Slider component when smeqStyle is false', () => {
    const html = renderToStaticMarkup(
      <SliderInput
        response={base}
        disabled={false}
        answer={{}}
        index={1}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('data-slider');
  });

  test('passes fractional minimum precision to the horizontal slider', () => {
    const html = renderToStaticMarkup(
      <SliderInput
        response={{
          ...base,
          options: [{ label: 'Low', value: 0.05 }, { label: 'High', value: 1.05 }],
          step: 0.1,
          tlxStyle: true,
        }}
        disabled={false}
        answer={{}}
        index={1}
        enumerateQuestions={false}
      />,
    );

    expect(html).toContain('data-step="0.1"');
    expect(html).toContain('data-precision="2"');
  });

  test('renders smeq vertical layout with option labels when smeqStyle=true', () => {
    const html = renderToStaticMarkup(
      <SliderInput
        response={{ ...base, smeqStyle: true } as Parameters<typeof SliderInput>[0]['response']}
        disabled={false}
        answer={{}}
        index={1}
        enumerateQuestions={false}
      />,
    );
    // smeq renders option labels as text boxes
    expect(html).toContain('Low');
    expect(html).toContain('High');
    // no standard Slider mock rendered
    expect(html).not.toContain('data-slider');
  });

  test('renders SMEQ numeric labels including both endpoints', () => {
    const html = renderToStaticMarkup(
      <SliderInput
        response={{
          ...base,
          smeqStyle: true,
          options: [{ label: '', value: 0 }, { label: '', value: 150 }],
          spacing: 10,
        }}
        disabled={false}
        answer={{}}
        index={1}
        enumerateQuestions={false}
      />,
    );

    for (let value = 0; value <= 150; value += 10) {
      expect(html).toContain(`>${value}</div>`);
    }
  });

  test('covers useMove callback body when it is invoked during render', async () => {
    afterEach(() => { cleanup(); });
    // Override useMove to call the callback synchronously after component mounts
    let capturedCallback: ((pos: { x: number; y: number }) => void) | null = null;
    vi.mocked(useMove).mockImplementationOnce((fn: (pos: { x: number; y: number }) => void) => {
      capturedCallback = fn;
      return { ref: () => undefined, active: false };
    });
    const mockOnChange = vi.fn();
    await act(async () => render(
      <SliderInput
        response={{ ...base, smeqStyle: true, step: 1 } as Parameters<typeof SliderInput>[0]['response']}
        disabled={false}
        answer={{ onChange: mockOnChange } as Parameters<typeof SliderInput>[0]['answer']}
        index={1}
        enumerateQuestions={false}
      />,
    ));
    // Call the captured callback to exercise the drag handler
    act(() => { capturedCallback?.({ x: 0, y: 0.5 }); });
    expect(mockOnChange).toHaveBeenCalled();
    cleanup();
  });

  test('rehydrates the SMEQ thumb when the replayed answer changes', () => {
    const { container, rerender } = render(
      <SliderInput
        response={{ ...base, smeqStyle: true } as Parameters<typeof SliderInput>[0]['response']}
        disabled
        answer={{ value: 20 }}
        index={1}
        enumerateQuestions={false}
      />,
    );
    const getThumb = () => Array.from(container.querySelectorAll('div')).find(
      (element) => element.style.backgroundColor === 'var(--mantine-color-red-text)'
        && element.style.width === '20px',
    );
    expect(getThumb()?.style.bottom).toContain('20%');

    rerender(
      <SliderInput
        response={{ ...base, smeqStyle: true } as Parameters<typeof SliderInput>[0]['response']}
        disabled
        answer={{ value: 80 }}
        index={1}
        enumerateQuestions={false}
      />,
    );
    expect(getThumb()?.style.bottom).toContain('80%');
    cleanup();
  });

  test('rehydrates a read-only NASA-TLX slider when the replayed answer changes', () => {
    const { container, rerender } = render(
      <SliderInput
        response={{ ...base, tlxStyle: true } as Parameters<typeof SliderInput>[0]['response']}
        disabled
        answer={{ value: 25 }}
        index={1}
        enumerateQuestions={false}
      />,
    );
    expect(container.querySelector('[data-slider]')?.getAttribute('data-value')).toBe('25');
    expect(container.querySelector('[data-slider]')?.getAttribute('data-disabled')).toBe('true');
    expect(container.querySelector('[data-slider]')?.getAttribute('data-thumb-class')).toBeTruthy();

    rerender(
      <SliderInput
        response={{ ...base, tlxStyle: true } as Parameters<typeof SliderInput>[0]['response']}
        disabled
        answer={{ value: 75 }}
        index={1}
        enumerateQuestions={false}
      />,
    );
    expect(container.querySelector('[data-slider]')?.getAttribute('data-value')).toBe('75');
    cleanup();
  });

  test('does not update a disabled SMEQ slider', () => {
    let capturedCallback: ((pos: { x: number; y: number }) => void) | null = null;
    vi.mocked(useMove).mockImplementationOnce((fn: (pos: { x: number; y: number }) => void) => {
      capturedCallback = fn;
      return { ref: () => undefined, active: false };
    });
    const mockOnChange = vi.fn();
    render(
      <SliderInput
        response={{ ...base, smeqStyle: true } as Parameters<typeof SliderInput>[0]['response']}
        disabled
        answer={{ value: 40, onChange: mockOnChange }}
        index={1}
        enumerateQuestions={false}
      />,
    );

    act(() => { capturedCallback?.({ x: 0, y: 0.5 }); });
    expect(mockOnChange).not.toHaveBeenCalled();
    cleanup();
  });
});

// ── MatrixInput ───────────────────────────────────────────────────────────────

describe('MatrixInput', () => {
  const base: MatrixRadioResponse = {
    type: 'matrix-radio',
    id: 'q1',
    prompt: 'Please rate each item',
    required: false,
    questionOptions: ['Q1', 'Q2'],
    answerOptions: ['Agree', 'Disagree'],
  };

  test('renders prompt', () => {
    const html = renderToStaticMarkup(
      <MatrixInput
        response={base}
        answer={{ value: {} }}
        index={1}
        disabled={false}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('Please rate each item');
  });

  test('renders column header labels (answer options)', () => {
    const html = renderToStaticMarkup(
      <MatrixInput
        response={base}
        answer={{ value: {} }}
        index={1}
        disabled={false}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('Agree');
    expect(html).toContain('Disagree');
  });

  test('renders row labels (question options)', () => {
    const html = renderToStaticMarkup(
      <MatrixInput
        response={base}
        answer={{ value: {} }}
        index={1}
        disabled={false}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('Q1');
    expect(html).toContain('Q2');
  });

  test('renders matrix-checkbox type using Checkbox cells', () => {
    const html = renderToStaticMarkup(
      <MatrixInput
        response={{ ...base, type: 'matrix-checkbox' } as Parameters<typeof MatrixInput>[0]['response']}
        answer={{ value: {} }}
        index={1}
        disabled={false}
        enumerateQuestions={false}
      />,
    );
    // matrix-checkbox uses Checkbox cells, matrix-radio uses Radio.Group
    expect(html).toContain('Q1');
  });
});

// ── RankingInput ──────────────────────────────────────────────────────────────

describe('RankingInput', () => {
  const baseOptions = ['Item A', 'Item B', 'Item C'];

  const makeRankingResponse = (type: 'ranking-sublist' | 'ranking-categorical' | 'ranking-pairwise') => ({
    type,
    id: 'q1',
    prompt: 'Rank these items',
    required: false,
    options: baseOptions,
  });

  test('renders prompt for ranking-sublist', () => {
    const html = renderToStaticMarkup(
      <RankingInput
        response={makeRankingResponse('ranking-sublist') as Parameters<typeof RankingInput>[0]['response']}
        answer={{ value: {} }}
        index={1}
        disabled={false}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('Rank these items');
  });

  test('renders options in ranking-sublist', () => {
    const html = renderToStaticMarkup(
      <RankingInput
        response={makeRankingResponse('ranking-sublist') as Parameters<typeof RankingInput>[0]['response']}
        answer={{ value: {} }}
        index={1}
        disabled={false}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('Item A');
    expect(html).toContain('Item B');
    expect(html).toContain('Item C');
  });

  test('renders ranking-categorical with options', () => {
    const html = renderToStaticMarkup(
      <RankingInput
        response={makeRankingResponse('ranking-categorical') as Parameters<typeof RankingInput>[0]['response']}
        answer={{ value: {} }}
        index={1}
        disabled={false}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('Item A');
  });

  test('renders ranking-pairwise with Add New Pair button', () => {
    const html = renderToStaticMarkup(
      <RankingInput
        response={makeRankingResponse('ranking-pairwise') as Parameters<typeof RankingInput>[0]['response']}
        answer={{ value: {} }}
        index={1}
        disabled={false}
        enumerateQuestions={false}
      />,
    );
    expect(html).toContain('Add New Pair');
  });
});

// ── FeedbackAlert ─────────────────────────────────────────────────────────────

describe('FeedbackAlert', () => {
  const baseResponse = { type: 'shortText', id: 'q1', prompt: 'Q' } as Response;
  const baseAlertConfig = {
    q1: {
      visible: true,
      title: 'Incorrect Answer',
      message: 'Please try again. You have 1 attempt left.',
      color: 'red',
    },
  };

  test('returns null when visible is false', () => {
    const html = renderToStaticMarkup(
      <FeedbackAlert
        response={baseResponse}
        correctAnswer={undefined}
        alertConfig={{ q1: { ...baseAlertConfig.q1, visible: false } }}
        identifier="trial1_0"
        attemptsUsed={0}
        trainingAttempts={2}
      />,
    );
    expect(html).toBe('');
  });

  test('renders alert title and message when visible', () => {
    const html = renderToStaticMarkup(
      <FeedbackAlert
        response={baseResponse}
        correctAnswer={undefined}
        alertConfig={baseAlertConfig}
        identifier="trial1_0"
        attemptsUsed={0}
        trainingAttempts={2}
      />,
    );
    expect(html).toContain('Incorrect Answer');
    expect(html).toContain('Please try again');
  });

  test('shows "review the help text" link when message contains "Please try again"', () => {
    const html = renderToStaticMarkup(
      <FeedbackAlert
        response={baseResponse}
        correctAnswer={undefined}
        alertConfig={baseAlertConfig}
        identifier="trial1_0"
        attemptsUsed={0}
        trainingAttempts={2}
      />,
    );
    expect(html).toContain('review the help text');
  });

  test('does not show "review the help text" for other messages', () => {
    const html = renderToStaticMarkup(
      <FeedbackAlert
        response={baseResponse}
        correctAnswer={undefined}
        alertConfig={{ q1: { ...baseAlertConfig.q1, message: 'You answered correctly.' } }}
        identifier="trial1_0"
        attemptsUsed={0}
        trainingAttempts={2}
      />,
    );
    expect(html).not.toContain('review the help text');
    expect(html).not.toContain('<br/>');
  });

  test.each([true, false])('uses explicit retry state %s for custom feedback', (retryAllowed) => {
    const html = renderToStaticMarkup(
      <FeedbackAlert
        response={baseResponse}
        correctAnswer={undefined}
        alertConfig={{ q1: { ...baseAlertConfig.q1, message: 'Custom hint', retryAllowed } }}
        identifier="trial1_0"
        attemptsUsed={1}
        trainingAttempts={2}
      />,
    );
    expect(html.includes('review the help text')).toBe(retryAllowed);
  });

  test('hides the help text link when individual feedback is provided', () => {
    const html = renderToStaticMarkup(
      <FeedbackAlert
        response={baseResponse}
        correctAnswer={undefined}
        alertConfig={{ q1: { ...baseAlertConfig.q1, retryAllowed: true, showHelpTextLink: false } }}
        identifier="trial1_0"
        attemptsUsed={1}
        trainingAttempts={3}
      />,
    );
    expect(html).not.toContain('review the help text');
  });

  test('renders an answer hint alongside its incorrect feedback', () => {
    const html = renderToStaticMarkup(
      <FeedbackAlert
        response={baseResponse}
        correctAnswer={undefined}
        alertConfig={{ q1: { ...baseAlertConfig.q1, message: 'Not quite.', hint: 'Think about two groups of two.' } }}
        identifier="trial1_0"
        attemptsUsed={1}
        trainingAttempts={3}
      />,
    );
    expect(html).toContain('Not quite.');
    expect(html).toContain('Think about two groups of two.');
    expect(html).toContain('data-size="lg"');
    expect((html.match(/data-size="md"/g) ?? [])).toHaveLength(2);
    expect(html).toContain('data-size="md"');
    expect(html).not.toContain('data-size="sm"');
  });

  test('sizes custom feedback alert vertically without changing its width', () => {
    const html = renderToStaticMarkup(
      <FeedbackAlert
        response={baseResponse}
        correctAnswer={undefined}
        alertConfig={{ q1: { ...baseAlertConfig.q1, fitHeight: true } }}
        identifier="trial1_0"
        attemptsUsed={1}
        trainingAttempts={3}
      />,
    );
    expect(html).toContain('height:fit-content');
    expect(html).not.toContain('width:fit-content');
  });

  test('shows correct answer when attemptsUsed >= trainingAttempts and correctAnswer provided', () => {
    const html = renderToStaticMarkup(
      <FeedbackAlert
        response={baseResponse}
        correctAnswer="42"
        alertConfig={baseAlertConfig}
        identifier="trial1_0"
        attemptsUsed={2}
        trainingAttempts={2}
      />,
    );
    expect(html).toContain('The correct answer was: 42');
  });

  test('hides correct answer when trainingAttempts is -1 (unlimited)', () => {
    const html = renderToStaticMarkup(
      <FeedbackAlert
        response={baseResponse}
        correctAnswer="42"
        alertConfig={baseAlertConfig}
        identifier="trial1_0"
        attemptsUsed={5}
        trainingAttempts={-1}
      />,
    );
    expect(html).not.toContain('The correct answer was');
  });

  test('hides correct answer when correctAnswer is undefined even after all attempts', () => {
    const html = renderToStaticMarkup(
      <FeedbackAlert
        response={baseResponse}
        correctAnswer={undefined}
        alertConfig={baseAlertConfig}
        identifier="trial1_0"
        attemptsUsed={2}
        trainingAttempts={2}
      />,
    );
    expect(html).not.toContain('The correct answer was');
  });
});

// ── ResponseSwitcher ──────────────────────────────────────────────────────────

describe('ResponseSwitcher', () => {
  function makeSwitcherProps(response: Response): Parameters<typeof ResponseSwitcher>[0] {
    return {
      response,
      form: { value: '' } as Parameters<typeof ResponseSwitcher>[0]['form'],
      storedAnswer: {},
      index: 1,
      config: { type: 'questionnaire', response: [] } as IndividualComponent,
      disabled: false,
    };
  }

  test('numerical type renders NumericInput', () => {
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps({
          type: 'numerical', id: 'q1', prompt: 'Enter age', required: false,
        } as Response)}
      />,
    );
    expect(html).toContain('Enter age');
  });

  test('shortText type renders StringInput', () => {
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps({
          type: 'shortText', id: 'q1', prompt: 'Your name', required: false,
        } as Response)}
      />,
    );
    expect(html).toContain('Your name');
  });

  test('longText type renders TextAreaInput', () => {
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps({
          type: 'longText', id: 'q1', prompt: 'Describe it', required: false,
        } as Response)}
      />,
    );
    expect(html).toContain('Describe it');
  });

  test('likert type renders LikertInput', () => {
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps({
          type: 'likert', id: 'q1', prompt: 'Rate', required: false, numItems: 5,
        } as Response)}
      />,
    );
    expect(html).toContain('Rate');
  });

  test('dropdown type renders DropdownInput', () => {
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps({
          type: 'dropdown', id: 'q1', prompt: 'Pick color', required: false, options: ['Red', 'Blue'],
        } as Response)}
      />,
    );
    expect(html).toContain('Pick color');
    expect(html).toContain('Red');
  });

  test('dropdown shows templated option text while retaining its answer value', () => {
    const response = {
      type: 'dropdown', id: 'q1', prompt: 'Pick one', options: [{ label: '{{name}}', value: 'fixed', infoText: 'About {{name}}' }],
    } as DropdownResponse;
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps(response)}
        config={{ type: 'questionnaire', response: [], parameters: { name: 'A & B' } } as IndividualComponent}
      />,
    );
    expect(html).toContain('<option value="fixed">A &amp; B</option>');
    expect(html).not.toContain('{{name}}');
  });

  test('required-value errors use the displayed option label', () => {
    const response = {
      type: 'dropdown',
      id: 'q1',
      prompt: 'Pick one',
      required: true,
      requiredValue: 'fixed',
      options: [{ label: '{{name}}', value: 'fixed' }, { label: 'Other', value: 'other' }],
    } as DropdownResponse;
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps(response)}
        form={{ value: 'other' } as Parameters<typeof ResponseSwitcher>[0]['form']}
        config={{ type: 'questionnaire', response: [], parameters: { name: 'Pear' } } as IndividualComponent}
        errors
      />,
    );
    expect(html).toContain('Please select Pear to continue.');
    expect(html).not.toContain('Please select {{name}}');
  });

  test('slider type renders SliderInput with data-slider', () => {
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps({
          type: 'slider', id: 'q1', prompt: 'Effort', required: false, options: [{ label: 'Low', value: 0 }, { label: 'High', value: 100 }],
        } as Response)}
      />,
    );
    expect(html).toContain('data-slider');
  });

  test('slider labels use component parameters without changing numeric values', () => {
    const response = {
      type: 'slider',
      id: 'q1',
      prompt: 'Effort',
      smeqStyle: true,
      options: [{ label: '{{low}}', value: 0 }, { label: '{{high}}', value: 100 }],
    } as SliderResponse;
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps(response)}
        config={{ type: 'questionnaire', response: [], parameters: { low: 'Easy', high: 'Hard' } } as IndividualComponent}
      />,
    );
    expect(html).toContain('Easy');
    expect(html).toContain('Hard');
    expect(html).not.toContain('{{low}}');
  });

  test('radio type renders RadioInput', () => {
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps({
          type: 'radio', id: 'q1', prompt: 'Agree?', required: false, options: ['Yes', 'No'],
        } as Response)}
      />,
    );
    expect(html).toContain('Agree?');
    expect(html).toContain('Yes');
  });

  test.each(['radio', 'checkbox', 'buttons'] as const)('%s renders option labels and tooltips from component parameters', (type) => {
    const response = {
      type, id: 'q1', prompt: 'Pick one', options: [{ label: '{{name}}', value: 'fixed', infoText: 'About {{name}}' }],
    } as RadioResponse | CheckboxResponse | ButtonsResponse;
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps(response)}
        config={{ type: 'questionnaire', response: [], parameters: { name: 'Pear' } } as IndividualComponent}
      />,
    );
    expect(html).toContain('Pear');
    expect(html).toContain('About Pear');
    expect(html).toContain('data-value="fixed"');
    expect(html).not.toContain('{{name}}');
  });

  test('templates a persisted radio option without changing its saved order or value', () => {
    vi.mocked(useStoredAnswer).mockReturnValueOnce({
      optionOrders: { q1: [{ label: '{{name}}', value: 'fixed' }] },
    } as unknown as ReturnType<typeof useStoredAnswer>);
    const response = {
      type: 'radio', id: 'q1', prompt: 'Pick one', options: [{ label: '{{name}}', value: 'fixed' }],
    } as RadioResponse;
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps(response)}
        config={{ type: 'questionnaire', response: [], parameters: { name: 'Pear' } } as IndividualComponent}
      />,
    );
    expect(html).toContain('Pear');
    expect(html).toContain('data-value="fixed"');
    expect(html).not.toContain('{{name}}');
  });

  test('checkbox type renders CheckBoxInput', () => {
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps({
          type: 'checkbox', id: 'q1', prompt: 'Select all', required: false, options: ['A', 'B'],
        } as Response)}
      />,
    );
    expect(html).toContain('Select all');
    expect(html).toContain('A');
  });

  test('ranking-sublist type renders RankingInput', () => {
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps({
          type: 'ranking-sublist', id: 'q1', prompt: 'Rank items', required: false, options: ['X', 'Y'],
        } as Response)}
      />,
    );
    expect(html).toContain('Rank items');
  });

  test('ranking labels use component parameters', () => {
    const response = {
      type: 'ranking-sublist', id: 'q1', prompt: 'Rank items', options: [{ label: '{{name}}', value: 'fixed' }],
    } as Response;
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps(response)}
        config={{ type: 'questionnaire', response: [], parameters: { name: 'Pear' } } as IndividualComponent}
      />,
    );
    expect(html).toContain('Pear');
    expect(html).not.toContain('{{name}}');
  });

  test('reactive type renders ReactiveInput', () => {
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps({
          type: 'reactive', id: 'q1', prompt: 'Selected', required: false,
        } as Response)}
      />,
    );
    expect(html).toContain('Selected');
  });

  test('reactive type displays requiredLabel for a requiredValue mismatch', () => {
    const response = {
      type: 'reactive',
      id: 'q1',
      prompt: 'Selected',
      required: true,
      requiredValue: 'complete',
      requiredLabel: 'the completed state',
    } as Response;
    const props = makeSwitcherProps(response);

    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...props}
        form={{ value: 'incomplete' } as Parameters<typeof ResponseSwitcher>[0]['form']}
        errors
      />,
    );

    expect(html).toContain('Please enter the completed state to continue.');
  });

  test('matrix-radio type renders MatrixInput', () => {
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps({
          type: 'matrix-radio',
          id: 'q1',
          prompt: 'Rate each',
          required: false,
          questionOptions: ['Q1', 'Q2'],
          answerOptions: ['Yes', 'No'],
        } as Response)}
      />,
    );
    expect(html).toContain('Rate each');
  });

  test('matrix row and column option text uses component parameters', () => {
    const response = {
      type: 'matrix-radio',
      id: 'q1',
      prompt: 'Rate each',
      questionOptions: [{ label: '{{row}}', value: 'fixed-row', infoText: 'About {{row}}' }],
      answerOptions: [{ label: '{{column}}', value: 'fixed-column' }],
    } as MatrixRadioResponse;
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps(response)}
        config={{ type: 'questionnaire', response: [], parameters: { row: 'Fruit', column: 'Yes' } } as IndividualComponent}
      />,
    );
    expect(html).toContain('Fruit');
    expect(html).toContain('About Fruit');
    expect(html).toContain('Yes');
    expect(html).toContain('data-value="fixed-column"');
    expect(html).not.toContain('{{row}}');
  });

  test('buttons type renders ButtonsInput', () => {
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps({
          type: 'buttons', id: 'q1', prompt: 'Choose', required: false, options: ['OK', 'Cancel'],
        } as Response)}
      />,
    );
    expect(html).toContain('Choose');
    expect(html).toContain('OK');
  });

  test('textOnly type renders TextOnlyInput', () => {
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps({
          type: 'textOnly', id: 'q1', prompt: 'Read this',
        } as Response)}
      />,
    );
    expect(html).toContain('Read this');
  });

  test('divider type renders hr element', () => {
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps({
          type: 'divider', id: 'q1',
        } as Response)}
      />,
    );
    expect(html).toContain('<hr');
  });

  test('shows "I don\'t know" checkbox when usesStandaloneDontKnow', () => {
    const html = renderToStaticMarkup(
      <ResponseSwitcher
        {...makeSwitcherProps({
          type: 'shortText', id: 'q1', prompt: 'Q', required: false, withDontKnow: true,
        } as Response)}
        dontKnowCheckbox={{ checked: false } as Parameters<typeof ResponseSwitcher>[0]['dontKnowCheckbox']}
      />,
    );
    expect(html).toContain('I don&#x27;t know');
  });
});

vi.mock('../../../store/hooks/useGlobalStore', () => ({ useGlobalStore: () => ({}) }));
