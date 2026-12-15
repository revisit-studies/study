import {
  Box, Checkbox, Input, VisuallyHidden,
} from '@mantine/core';
import {
  Fragment, useEffect, useId, useMemo, useState,
} from 'react';
import { CheckboxResponse, ParsedStringOption } from '../../parser/types';
import { DONT_KNOW_DEFAULT_VALUE, normalizeCheckboxDontKnowValue, normalizeCheckboxValue } from './utils';
import { HorizontalHandler } from './HorizontalHandler';
import classes from './css/Checkbox.module.css';
import inputClasses from './css/Input.module.css';
import { useStoredAnswer } from '../../store/hooks/useStoredAnswer';
import { InputLabel, withInfoText } from './InputLabel';
import { OptionLabel, useOptionTextTemplate } from './OptionLabel';
import { parseStringOptions } from '../../utils/stringOptions';
import ClearSelectionButton from './ClearSelectionButton';

export function CheckBoxInput({
  response,
  disabled,
  clearDisabled = disabled,
  answer,
  error,
  index,
  enumerateQuestions,
  otherValue,
  dontKnowCheckbox,
}: {
  response: CheckboxResponse;
  disabled: boolean;
  clearDisabled?: boolean;
  answer: { value?: string[]; onChange?: (value: string[]) => void };
  error?: string | null;
  index: number;
  enumerateQuestions: boolean;
  otherValue?: object;
  dontKnowCheckbox?: { checked?: boolean; onChange?: (value: boolean) => void };
}) {
  const {
    prompt,
    required,
    secondaryText,
    horizontal,
    withOther,
    options,
    infoText,
  } = response;

  const storedAnswer = useStoredAnswer();
  const optionOrders: Record<string, ParsedStringOption[]> = useMemo(() => storedAnswer?.optionOrders ?? {}, [storedAnswer]);

  const orderedOptions = useMemo(
    () => parseStringOptions(optionOrders[response.id] || options),
    [optionOrders, options, response.id],
  );

  const infoIdPrefix = useId();
  const template = useOptionTextTemplate();
  const [otherSelected, setOtherSelected] = useState(false);
  const selectedValues = useMemo(() => normalizeCheckboxValue(answer.value), [answer.value]);

  useEffect(() => {
    if (!response.withDontKnow || selectedValues.length === 0) {
      return;
    }

    const containsDontKnowDefault = selectedValues.includes(DONT_KNOW_DEFAULT_VALUE);
    if (!containsDontKnowDefault) {
      return;
    }

    const normalizedValues = normalizeCheckboxDontKnowValue(selectedValues);
    if (normalizedValues !== selectedValues) {
      answer.onChange?.(normalizedValues);
    }

    if (!dontKnowCheckbox?.checked) {
      dontKnowCheckbox?.onChange?.(true);
    }
  }, [response.withDontKnow, selectedValues, answer, dontKnowCheckbox]);

  return (
    <Checkbox.Group
      label={prompt.length > 0 && (
        <InputLabel
          prompt={prompt}
          required={required}
          index={index}
          enumerateQuestions={enumerateQuestions}
          infoText={infoText}
          clearSelectionButton={(
            <ClearSelectionButton
              onClick={() => {
                answer.onChange?.([]);
                dontKnowCheckbox?.onChange?.(false);
                setOtherSelected(false);
              }}
              disabled={clearDisabled}
              visible={selectedValues.length > 0 || !!dontKnowCheckbox?.checked}
            />
          )}
        />
      )}
      description={withInfoText(secondaryText, infoText)}
      {...answer}
      value={selectedValues}
      error={error}
      errorProps={{ c: required ? 'red' : 'orange', fz: 'sm', mt: 'xs' }}
      style={{ '--input-description-size': 'calc(var(--mantine-font-size-md) - calc(0.125rem * var(--mantine-scale)))' }}
    >
      <Box mt="xs">
        <HorizontalHandler horizontal={!!horizontal} style={{ flexGrow: 1 }}>
          {orderedOptions.map((option, i) => (
            <Fragment key={option.value}>
              <Checkbox
                disabled={disabled}
                value={option.value}
                aria-describedby={option.infoText ? `${infoIdPrefix}-${i}` : undefined}
                label={<OptionLabel label={option.label} infoText={option.infoText} />}
                classNames={{ input: classes.fixDisabled, label: classes.fixDisabledLabel, icon: classes.fixDisabledIcon }}
              />
              {option.infoText && <VisuallyHidden id={`${infoIdPrefix}-${i}`}>{template(option.infoText, true)}</VisuallyHidden>}
            </Fragment>
          ))}
          {withOther && (
            <Checkbox
              key="__other"
              disabled={disabled}
              value="__other"
              aria-label="Other"
              checked={otherSelected}
              onClick={(event) => setOtherSelected(event.currentTarget.checked)}
              label={horizontal ? 'Other' : (
                <Input
                  mt={-8}
                  placeholder="Other"
                  aria-label="Other"
                  disabled={!otherSelected}
                  {...otherValue}
                  classNames={{ input: inputClasses.fixDisabled }}
                />
              )}
              classNames={{ input: classes.fixDisabled, label: classes.fixDisabledLabel, icon: classes.fixDisabledIcon }}
            />
          )}
        </HorizontalHandler>
      </Box>
      {horizontal && withOther && (
        <Input
          mt="sm"
          placeholder="Other"
          aria-label="Other"
          disabled={!otherSelected}
          {...otherValue}
          w={216}
          classNames={{ input: inputClasses.fixDisabled }}
        />
      )}
    </Checkbox.Group>
  );
}
