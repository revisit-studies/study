import {
  Box, Radio, Text, Checkbox,
} from '@mantine/core';
import {
  ChangeEvent, CSSProperties, useMemo,
} from 'react';
import ClearSelectionButton from './ClearSelectionButton';
import { MatrixResponse, ParsedMatrixQuestionOption, ParsedStringOption } from '../../parser/types';
import { useStoreDispatch, useStoreActions } from '../../store/store';
import checkboxClasses from './css/Checkbox.module.css';
import radioClasses from './css/Radio.module.css';
import { useStoredAnswer } from '../../store/hooks/useStoredAnswer';
import { InputLabel } from './InputLabel';
import { OptionLabel, useOptionTextTemplate } from './OptionLabel';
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
  optionName,
}: {
  _choices: ParsedStringOption[],
  _n: number,
  idx: number,
  question: string,
  answer: { value?: Record<string, string> },
  onChange: (event: ChangeEvent<HTMLInputElement>, questionKey: string, option: ParsedStringOption) => void
  disabled: boolean
  optionName: (option: ParsedStringOption) => string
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
          aria-label={optionName(checkbox)}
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
  optionName,
}: {
  _choices: ParsedStringOption[],
  _n: number,
  idx: number,
  question: string,
  response: MatrixResponse,
  answer: { value?: Record<string, string> },
  onChange: (val: string, questionKey: string) => void,
  disabled: boolean,
  optionName: (option: ParsedStringOption) => string,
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
            aria-label={optionName(radio)}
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

  // Each cell is named by its row and column, e.g. "Cat: Likely"
  const template = useOptionTextTemplate();
  const optionName = (questionKey: string) => (option: ParsedStringOption) => {
    const question = questionsByValue[questionKey];
    const row = template(question?.leftLabel || question?.label || questionKey, true);
    const rowName = question?.rightLabel ? `${row} to ${template(question.rightLabel, true)}` : row;
    return `${rowName}: ${template(option.label, true)}`;
  };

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
  const minWidth = 140 + (_n * 80) + (hasRightQuestionLabels ? 140 : 0);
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
      <Box
        className="matrix-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: columns,
          gridTemplateRows: 'auto 1fr',
          '--matrix-min-width': `${minWidth}px`,
        } as CSSProperties}
        m="md"
        mt="xs"
      >

        {/* Empty Square */}
        <div
          style={{
            borderBottom: '1px solid var(--mantine-color-default-border)',
            borderRight: '1px solid var(--mantine-color-default-border)',
            gridColumn: questionColumn,
            gridRow: 1,
          }}
        />
        {/* Column Headers */}
        <div
          style={{
            height: '100%',
            display: 'grid',
            gridTemplateColumns: `repeat(${_n}, 1fr)`,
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
              style={{
                width: '100%',
                minWidth: 0,
                height: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                fontSize: '0.8em',
                overflow: 'hidden',
                overflowWrap: 'anywhere',
              }}
              px={4}
            >
              <OptionLabel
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
              p="sm"
              miw={140}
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
                    optionName={optionName(questionKey)}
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
                    optionName={optionName(questionKey)}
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
                p="sm"
                miw={140}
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
      {error && (
        <Text c={required ? 'red' : 'orange'} size="sm" mt="xs">
          {error}
        </Text>
      )}
    </>
  );
}
