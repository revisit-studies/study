import {
  Box, Radio, Text, Checkbox, Group,
} from '@mantine/core';
import { IconArrowsHorizontal } from '@tabler/icons-react';
import {
  ChangeEvent, CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState,
} from 'react';
import ClearSelectionButton from './ClearSelectionButton';
import { MatrixResponse, ParsedMatrixQuestionOption, ParsedStringOption } from '../../parser/types';
import { useStoreDispatch, useStoreActions } from '../../store/store';
import checkboxClasses from './css/Checkbox.module.css';
import radioClasses from './css/Radio.module.css';
import { useStoredAnswer } from '../../store/hooks/useStoredAnswer';
import { InputLabel } from './InputLabel';
import { OptionLabel } from './OptionLabel';
import { parseStringOptions } from '../../utils/stringOptions';
import { getMatrixAnswerOptions, isMatrixDontKnowValue, MATRIX_DONT_KNOW_OPTION } from '../../utils/responseOptions';
import { AnswerStatus } from '../../utils/correctAnswer';

function CheckboxComponent({
  _choices,
  _n,
  idx,
  question,
  answer,
  onChange,
  disabled,
}: {
  _choices: ParsedStringOption[],
  _n: number,
  idx: number,
  question: string,
  answer: { value?: Record<string, string> },
  onChange: (event: ChangeEvent<HTMLInputElement>, questionKey: string, option: ParsedStringOption) => void
  disabled: boolean
}) {
  return (
    <div
      style={{
        flex: 1,
        display: 'grid',
        gridTemplateColumns: `repeat(${_n}, 1fr)`,
        justifyItems: 'center',
      }}
    >
      {_choices.map((checkbox: ParsedStringOption) => (
        <Checkbox
          disabled={disabled}
          key={`${checkbox.label}-${idx}`}
          checked={(answer.value?.[question] || '').split('|').includes(checkbox.value)}
          onChange={(event) => onChange(event, question, checkbox)}
          value={checkbox.value}
          classNames={{ input: checkboxClasses.fixDisabled, icon: checkboxClasses.fixDisabledIcon }}
        />
      ))}
    </div>
  );
}
function RadioGroupComponent({
  _choices,
  _n,
  idx,
  question,
  response,
  answer,
  onChange,
  disabled,
}: {
  _choices: ParsedStringOption[],
  _n: number,
  idx: number,
  question: string,
  response: MatrixResponse,
  answer: { value?: Record<string, string> },
  onChange: (val: string, questionKey: string) => void,
  disabled: boolean
}) {
  return (
    <Radio.Group
      name={`radioInput${response.id}-${idx}`}
      key={`${response.id}-${idx}`}
      style={{
        '--input-description-size': 'calc(var(--mantine-font-size-md) - calc(0.125rem * var(--mantine-scale)))',
        flex: 1,
      }}
      onChange={(val) => onChange(val, question)}
      value={answer.value?.[question] || ''}
    >
      <div
        style={{
          flex: 1,
          display: 'grid',
          gridTemplateColumns: `repeat(${_n}, 1fr)`,
          justifyItems: 'center',
        }}
      >
        {_choices.map((radio: ParsedStringOption) => (
          <Radio
            disabled={disabled}
            value={radio.value}
            key={`${radio.label}-${idx}`}
            classNames={{ radio: radioClasses.fixDisabled, icon: radioClasses.fixDisabledIcon }}
            onClick={() => {
              if (answer.value?.[question] === radio.value) {
                onChange('', question);
              }
            }}
          />
        ))}
      </div>
    </Radio.Group>
  );
}

export function MatrixInput({
  response,
  answer,
  index,
  disabled,
  error,
  enumerateQuestions,
  rowFeedback,
}: {
  response: MatrixResponse;
  answer: { value?: Record<string, string> };
  index: number;
  disabled: boolean;
  error?: string | null;
  enumerateQuestions: boolean;
  rowFeedback?: Record<string, AnswerStatus>;
}) {
  const { setMatrixAnswersRadio, setMatrixAnswersCheckbox } = useStoreActions();
  const storeDispatch = useStoreDispatch();

  const {
    prompt,
    secondaryText,
    required,
    infoText,
  } = response;

  const _choices = useMemo<ParsedStringOption[]>(
    () => getMatrixAnswerOptions(response),
    [response],
  );

  const questions = useMemo<ParsedMatrixQuestionOption[]>(
    () => parseStringOptions(response.questionOptions) as ParsedMatrixQuestionOption[],
    [response.questionOptions],
  );
  const questionsByValue = useMemo(
    () => Object.fromEntries(questions.map((question) => [question.value, question])),
    [questions],
  );

  const storedAnswer = useStoredAnswer();
  const questionOrders = useMemo(() => storedAnswer?.questionOrders ?? {}, [storedAnswer]);
  const orderedQuestions = useMemo(() => questionOrders[response.id] || questions.map((question) => question.value), [questionOrders, questions, response.id]);
  const answerValue = useMemo(
    () => (answer.value && typeof answer.value === 'object' && !Array.isArray(answer.value) ? answer.value : {}),
    [answer.value],
  );
  const normalizedAnswer = useMemo(
    () => ({ ...answer, value: answerValue }),
    [answer, answerValue],
  );

  // Re-define on change functions. Dispatch answers to store.
  const onChangeRadio = (val: string, questionKey: string) => {
    const payload = {
      type: 'radio',
      questionKey,
      val,
      responseId: response.id,
    };
    storeDispatch(setMatrixAnswersRadio(payload));
  };

  const clearMatrix = () => {
    orderedQuestions.forEach((q) => {
      storeDispatch(setMatrixAnswersRadio({ responseId: response.id, questionKey: q, val: '' }));
    });
  };

  const onChangeCheckbox = (event: ChangeEvent<HTMLInputElement>, questionKey: string, option: ParsedStringOption) => {
    const isChecked = event.target.checked;
    const currentValues = (answerValue[questionKey] || '').split('|').filter((entry) => entry !== '');
    const dispatchCheckboxUpdate = (value: string, checked: boolean) => storeDispatch(setMatrixAnswersCheckbox({
      questionKey,
      responseId: response.id,
      value,
      label: _choices.find((choice) => choice.value === value)?.label || value,
      isChecked: checked,
      choiceOptions: _choices,
    }));

    if (response.withDontKnow && isMatrixDontKnowValue(option.value) && isChecked) {
      currentValues
        .filter((entry) => !isMatrixDontKnowValue(entry))
        .forEach((value) => dispatchCheckboxUpdate(value, false));
    } else if (response.withDontKnow && !isMatrixDontKnowValue(option.value) && isChecked && currentValues.some(isMatrixDontKnowValue)) {
      dispatchCheckboxUpdate(MATRIX_DONT_KNOW_OPTION.value, false);
    }

    dispatchCheckboxUpdate(option.value, isChecked);
  };

  const _n = _choices.length;
  const _m = orderedQuestions.length;
  const hasRightQuestionLabels = questions.some((question) => question.rightLabel);
  const dontKnowIndex = _choices.findIndex(
    (choice) => isMatrixDontKnowValue(choice.value) || isMatrixDontKnowValue(choice.label),
  );
  const separatorAfterIndex = dontKnowIndex > 0 ? dontKnowIndex - 1 : -1;
  const questionColumn = 1;
  const answerColumn = 2;
  const rightLabelColumn = 3;
  const columns = hasRightQuestionLabels ? 'auto 1fr auto' : 'auto 1fr';
  const headerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const questionColumnRef = useRef<HTMLDivElement>(null);
  const [columnMinWidth, setColumnMinWidth] = useState(0);
  const [hiddenLeft, setHiddenLeft] = useState(false);
  const [hiddenRight, setHiddenRight] = useState(false);
  const [questionColumnWidth, setQuestionColumnWidth] = useState(0);
  const [pinQuestionColumn, setPinQuestionColumn] = useState(true);

  // Answer columns share one width so headers stay aligned with the separate radio/checkbox rows.
  // Size them to the widest header's unbreakable content so labels only wrap between words; wider matrices scroll.
  useLayoutEffect(() => {
    const measureColumns = () => {
      const cells = Array.from(headerRef.current?.querySelectorAll<HTMLElement>('[data-matrix-header-cell]') ?? []);
      const minContentWidths = cells.map((cell) => {
        const { width } = cell.style;
        cell.style.width = 'min-content';
        const minContentWidth = cell.getBoundingClientRect().width;
        cell.style.width = width;
        return minContentWidth;
      });
      setColumnMinWidth(Math.ceil(Math.max(0, ...minContentWidths)));
    };
    measureColumns();
    // Web fonts can widen header words after the first measurement.
    document.fonts?.addEventListener('loadingdone', measureColumns);
    return () => document.fonts?.removeEventListener('loadingdone', measureColumns);
  }, [_choices]);

  // Track which edges have columns scrolled out of view so participants can tell more options exist,
  // and the sticky question column's width so focus scrolling keeps controls out from under it.
  // Only pin the question column when at least one answer column still fits beside it; otherwise it would cover every answer.
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || typeof ResizeObserver === 'undefined') return undefined;
    const updateScrollState = () => {
      setHiddenLeft(scroller.scrollLeft > 1);
      setHiddenRight(scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1);
      const questionWidth = questionColumnRef.current?.getBoundingClientRect().width ?? 0;
      const answerColumnWidth = headerRef.current?.querySelector('[data-matrix-header-cell]')?.getBoundingClientRect().width ?? 0;
      setPinQuestionColumn(scroller.clientWidth - questionWidth >= answerColumnWidth);
      setQuestionColumnWidth(Math.ceil(questionWidth));
    };
    const observer = new ResizeObserver(updateScrollState);
    observer.observe(scroller);
    if (scroller.firstElementChild) observer.observe(scroller.firstElementChild);
    scroller.addEventListener('scroll', updateScrollState, { passive: true });
    updateScrollState();
    return () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', updateScrollState);
    };
  }, []);
  const stickyQuestionColumn: CSSProperties = pinQuestionColumn ? {
    position: 'sticky',
    left: 0,
    zIndex: 2,
    backgroundColor: 'var(--mantine-color-body)',
    boxShadow: hiddenLeft ? '6px 0 6px -4px rgba(0, 0, 0, 0.2)' : undefined,
  } : {};
  return (
    <>
      {prompt.length > 0 && (
        <InputLabel
          prompt={prompt}
          required={required}
          index={index}
          enumerateQuestions={enumerateQuestions}
          infoText={infoText}
          clearSelectionButton={(
            <ClearSelectionButton onClick={clearMatrix} disabled={disabled} visible={Object.values(answerValue).some((v) => typeof v === 'string' && v !== '')} />
          )}
        />
      )}
      <Text c="dimmed" size="sm" mt={0}>{secondaryText}</Text>
      {(hiddenLeft || hiddenRight) && (
        <Group gap={6} mt="xs" wrap="nowrap" data-matrix-scroll-hint>
          <IconArrowsHorizontal size={16} />
          <Text size="sm" fw={500}>{`Scroll sideways to see all ${_n} options`}</Text>
        </Group>
      )}
      {/* Horizontal margin sits outside the scroll region so the sticky question column doesn't shift when scrolling. */}
      <div style={{ position: 'relative', marginInline: 'var(--mantine-spacing-sm)' }}>
        <div ref={scrollRef} data-matrix-scroll-region style={{ overflowX: 'auto', scrollPaddingLeft: pinQuestionColumn ? questionColumnWidth : undefined }}>
          <Box
            className="matrix-grid"
            style={{
              display: 'grid',
              gridTemplateColumns: columns,
              gridTemplateRows: 'auto 1fr',
              minWidth: 'min-content',
            } as CSSProperties}
            mt="xs"
            mb="sm"
          >

            {/* Empty Square */}
            <div
              ref={questionColumnRef}
              style={{
                ...stickyQuestionColumn,
                borderBottom: '1px solid var(--mantine-color-default-border)',
                borderRight: '1px solid var(--mantine-color-default-border)',
                gridColumn: questionColumn,
                gridRow: 1,
              }}
            />
            {/* Column Headers */}
            <div
              ref={headerRef}
              style={{
                height: '100%',
                display: 'grid',
                gridTemplateColumns: `repeat(${_n}, minmax(${columnMinWidth}px, 1fr))`,
                alignItems: 'stretch',
                justifyItems: 'stretch',
                borderBottom: '1px solid var(--mantine-color-default-border)',
                position: 'relative',
                gridColumn: answerColumn,
                gridRow: 1,
              }}
            >
              {separatorAfterIndex >= 0 && (
              <div
                style={{
                  position: 'absolute',
                  left: `${((separatorAfterIndex + 1) / _n) * 100}%`,
                  top: 0,
                  bottom: 0,
                  width: '1px',
                  backgroundColor: 'var(--mantine-color-default-border)',
                  pointerEvents: 'none',
                }}
              />
              )}
              {_choices.map((entry, idx) => (
                <Box
                  key={`choice-${idx}-label`}
                  data-matrix-header-cell
                  style={{
                    width: '100%',
                    minWidth: 0,
                    height: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    textAlign: 'center',
                    fontSize: '0.8em',
                    overflow: 'visible',
                  }}
                  px={2}
                >
                  <OptionLabel
                    wrap
                    label={
                  (isMatrixDontKnowValue(entry.value) || isMatrixDontKnowValue(entry.label))
                    ? "I don't  \nknow"
                    : entry.label
                }
                    infoText={entry.infoText}
                  />
                </Box>
              ))}
            </div>
            {hasRightQuestionLabels && (
            <div
              style={{
                borderBottom: '1px solid var(--mantine-color-default-border)',
                borderLeft: '1px solid var(--mantine-color-default-border)',
                gridColumn: rightLabelColumn,
                gridRow: 1,
              }}
            />
            )}
            {/* Row Headers */}
            <div
              style={{
                ...stickyQuestionColumn,
                height: '100%',
                display: 'grid',
                gridTemplateRows: `repeat(${_m}, 1fr)`,
                gridColumn: questionColumn,
                gridRow: 2,
              }}
            >
              {orderedQuestions.map((questionKey, idx) => (
                <Box
                  key={`question-${idx}-label`}
                  style={{
                    minHeight: '80px',
                    width: '100%',
                    display: 'flex',
                    flexDirection: rowFeedback ? 'column' : 'row',
                    alignItems: rowFeedback ? 'flex-end' : 'safe center',
                    justifyContent: rowFeedback ? 'center' : 'end',
                    borderRight: '1px solid var(--mantine-color-default-border)',
                    backgroundColor: (idx + 1) % 2 === 0 ? 'light-dark(var(--mantine-color-gray-2), var(--mantine-color-dark-6))' : 'var(--mantine-color-body)',
                  }}
                  ta="right"
                  p="xs"
                  miw={120}
                  maw={400}
                >
                  <OptionLabel
                    label={(questionsByValue[questionKey]?.leftLabel || questionsByValue[questionKey]?.label || questionKey)}
                    infoText={questionsByValue[questionKey]?.infoText}
                  />
                  {rowFeedback && (
                  <Text
                    role="status"
                    size="xs"
                    c={rowFeedback[questionKey] === 'correct' ? 'green' : rowFeedback[questionKey] === 'partially correct' ? 'orange' : 'red'}
                    style={{ whiteSpace: 'nowrap' }}
                    mt={4}
                    data-testid={`matrix-row-feedback-${questionKey}`}
                  >
                    {rowFeedback[questionKey]}
                  </Text>
                  )}
                </Box>
              ))}
            </div>
            {/* Rest */}
            <div
              style={{
                height: '100%',
                display: 'grid',
                gridTemplateRows: `repeat(${_m},1fr)`,
                position: 'relative',
                gridColumn: answerColumn,
                gridRow: 2,
              }}
            >
              {separatorAfterIndex >= 0 && (
              <div
                style={{
                  position: 'absolute',
                  left: `${((separatorAfterIndex + 1) / _n) * 100}%`,
                  top: 0,
                  bottom: 0,
                  width: '1px',
                  backgroundColor: 'var(--mantine-color-default-border)',
                  pointerEvents: 'none',
                  zIndex: 1,
                }}
              />
              )}
              {orderedQuestions.map((questionKey, idx) => (
                <div
                  key={`question-${idx}`}
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    backgroundColor: (idx + 1) % 2 === 0 ? 'light-dark(var(--mantine-color-gray-2), var(--mantine-color-dark-6))' : 'var(--mantine-color-body)',
                  }}
                >
                  {response.type === 'matrix-radio'
                    ? (
                      <RadioGroupComponent
                        disabled={disabled}
                        idx={idx}
                        question={questionKey}
                        answer={normalizedAnswer}
                        _choices={_choices}
                        _n={_n}
                        onChange={onChangeRadio}
                        response={response}
                      />
                    )
                    : (
                      <CheckboxComponent
                        disabled={disabled}
                        idx={idx}
                        question={questionKey}
                        answer={normalizedAnswer}
                        _choices={_choices}
                        _n={_n}
                        onChange={onChangeCheckbox}
                      />
                    )}
                </div>
              ))}
            </div>
            {hasRightQuestionLabels && (
            <div
              style={{
                height: '100%',
                display: 'grid',
                gridTemplateRows: `repeat(${_m}, 1fr)`,
                gridColumn: rightLabelColumn,
                gridRow: 2,
              }}
            >
              {orderedQuestions.map((questionKey, idx) => (
                <Box
                  key={`question-${idx}-right-label`}
                  style={{
                    minHeight: '80px',
                    width: '100%',
                    display: 'flex',
                    alignItems: 'safe center',
                    justifyContent: 'start',
                    borderLeft: '1px solid var(--mantine-color-default-border)',
                    backgroundColor: (idx + 1) % 2 === 0 ? 'light-dark(var(--mantine-color-gray-2), var(--mantine-color-dark-6))' : 'var(--mantine-color-body)',
                  }}
                  ta="left"
                  p="xs"
                  miw={120}
                  maw={400}
                >
                  {questionsByValue[questionKey]?.rightLabel && (
                  <OptionLabel
                    label={questionsByValue[questionKey].rightLabel}
                    infoText={questionsByValue[questionKey]?.infoText}
                  />
                  )}
                </Box>
              ))}
            </div>
            )}
          </Box>
        </div>
        {hiddenRight && (
          <div
            aria-hidden
            style={{
              position: 'absolute',
              top: 0,
              right: 0,
              bottom: 0,
              width: 32,
              pointerEvents: 'none',
              background: 'linear-gradient(to left, rgba(0, 0, 0, 0.18), transparent)',
            }}
          />
        )}
      </div>
      {error && (
        <Text c={required ? 'red' : 'orange'} size="sm" mt="xs">
          {error}
        </Text>
      )}
    </>
  );
}
