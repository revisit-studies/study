import {
  Group, Input, Radio, rem, Text, VisuallyHidden,
} from '@mantine/core';
import { useId, useState, useMemo } from 'react';
import ClearSelectionButton from './ClearSelectionButton';
import { ParsedStringOption, RadioResponse } from '../../parser/types';
import { HorizontalHandler } from './HorizontalHandler';
import classes from './css/Radio.module.css';
import inputClasses from './css/Input.module.css';
import { useStoredAnswer } from '../../store/hooks/useStoredAnswer';
import { InputLabel, withInfoText } from './InputLabel';
import { OptionLabel, useOptionTextTemplate } from './OptionLabel';
import { parseStringOptions } from '../../utils/stringOptions';

export function RadioInput({
  response,
  disabled,
  answer,
  error,
  index,
  enumerateQuestions,
  stretch,
  otherValue,
}: {
  response: RadioResponse;
  disabled: boolean;
  answer: { value?: string; onChange?: (value: string) => void };
  error?: string | null;
  index: number;
  enumerateQuestions: boolean;
  stretch?: boolean;
  otherValue?: object;
}) {
  const {
    prompt,
    required,
    leftLabel,
    rightLabel,
    secondaryText,
    infoText,
    horizontal,
    withOther,
    options,
    labelLocation,
  } = response;
  const template = useOptionTextTemplate();
  const renderedLeftLabel = leftLabel && template(leftLabel, true);
  const renderedRightLabel = rightLabel && template(rightLabel, true);

  const storedAnswer = useStoredAnswer();
  const optionOrders: Record<string, ParsedStringOption[]> = useMemo(() => storedAnswer?.optionOrders ?? {}, [storedAnswer]);

  const orderedOptions = useMemo(
    () => parseStringOptions(optionOrders[response.id] || options),
    [optionOrders, options, response.id],
  );

  const infoIdPrefix = useId();
  const [otherSelected, setOtherSelected] = useState(false);
  const label = useMemo(() => ((horizontal && labelLocation) ? labelLocation : 'inline'), [labelLocation, horizontal]);

  // Horizontal options are named by the label shown above them, and the first and last also by the end labels
  const endLabel = (i: number) => {
    if (i === 0 && renderedLeftLabel) {
      return renderedLeftLabel;
    }
    if (i === orderedOptions.length - 1 && renderedRightLabel) {
      return renderedRightLabel;
    }
    return undefined;
  };

  return (
    <Radio.Group
      name={`radioInput${response.id}`}
      label={prompt.length > 0 && (
        <InputLabel
          prompt={prompt}
          required={required}
          index={index}
          enumerateQuestions={enumerateQuestions}
          infoText={infoText}
          clearSelectionButton={(
            <ClearSelectionButton onClick={() => answer?.onChange?.('')} disabled={disabled} visible={!!answer?.value} />
          )}
        />
      )}
      description={withInfoText(secondaryText, infoText)}
      key={response.id}
      value={answer?.value}
      onChange={() => { }}
      error={error}
      errorProps={{ c: required ? 'red' : 'orange', fz: 'sm', mt: 'xs' }}
      style={{ '--input-description-size': 'calc(var(--mantine-font-size-md) - calc(0.125rem * var(--mantine-scale)))' }}
    >
      {horizontal && label === 'above' && (renderedLeftLabel || renderedRightLabel) && (
        <Group gap="lg" justify="space-between" mt={0}>
          {renderedLeftLabel && <Text aria-hidden>{renderedLeftLabel}</Text>}
          {renderedRightLabel && <Text aria-hidden>{renderedRightLabel}</Text>}
        </Group>
      )}
      <Group gap="lg" align="flex-end" mt={horizontal ? 0 : 'sm'}>
        {horizontal && label === 'inline' && renderedLeftLabel && <Text aria-hidden>{renderedLeftLabel}</Text>}
        <HorizontalHandler horizontal={!!horizontal} style={{ flexGrow: 1 }}>
          {orderedOptions.map((radio, i) => (
            <div
              key={`${radio.value}-${response.id}`}
              style={{
                display: 'flex',
                flexDirection: horizontal ? 'column' : 'row',
                gap: horizontal ? 'unset' : rem(12),
                flex: stretch ? 1 : 'unset',
                alignItems: 'center',
              }}
            >
              {horizontal && <div id={`${infoIdPrefix}-label-${i}`} aria-hidden><OptionLabel label={radio.label} infoText={radio.infoText} /></div>}
              {horizontal && endLabel(i) && <span id={`${infoIdPrefix}-end-${i}`} hidden>{endLabel(i)}</span>}
              <Radio
                disabled={disabled}
                value={radio.value}
                aria-labelledby={horizontal ? `${infoIdPrefix}-label-${i}${endLabel(i) ? ` ${infoIdPrefix}-end-${i}` : ''}` : undefined}
                aria-describedby={radio.infoText ? `${infoIdPrefix}-${i}` : undefined}
                label={<OptionLabel label={radio.label} infoText={radio.infoText} />}
                styles={{
                  label: { display: !horizontal ? 'initial' : 'none' },
                }}
                onChange={() => { }}
                onClick={() => {
                  const current = answer?.value;
                  const cb = answer?.onChange;
                  if (current === radio.value) {
                    cb?.('');
                  } else {
                    cb?.(radio.value);
                  }
                  setOtherSelected(false);
                }}
                classNames={{ radio: classes.fixDisabled, label: classes.fixDisabledLabel, icon: classes.fixDisabledIcon }}
              />
              {radio.infoText && <VisuallyHidden id={`${infoIdPrefix}-${i}`}>{template(radio.infoText, true)}</VisuallyHidden>}
            </div>
          ))}
          {withOther && (
            <div
              style={{
                display: 'flex',
                flexDirection: horizontal ? 'column' : 'row',
                gap: horizontal ? 'unset' : rem(12),
                flex: stretch ? 1 : 'unset',
                alignItems: 'center',
              }}
            >
              {horizontal && <Text size="sm">Other</Text>}
              <Radio
                disabled={disabled}
                value="other"
                aria-label="Other"
                checked={otherSelected}
                onChange={() => { }}
                onClick={() => {
                  const cb = answer?.onChange;
                  if (answer?.value === 'other') {
                    cb?.('');
                    setOtherSelected(false);
                  } else {
                    cb?.('other');
                    setOtherSelected(true);
                  }
                }}
                label={!horizontal && (
                  <Input
                    mt={-8}
                    placeholder="Other"
                    aria-label="Other"
                    disabled={!otherSelected}
                    {...otherValue}
                    classNames={{ input: inputClasses.fixDisabled }}
                  />
                )}
                mt={0}
                classNames={{ radio: classes.fixDisabled, label: classes.fixDisabledLabel, icon: classes.fixDisabledIcon }}
              />
            </div>
          )}
        </HorizontalHandler>
        {horizontal && label === 'inline' && renderedRightLabel && <Text aria-hidden>{renderedRightLabel}</Text>}
      </Group>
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
      {horizontal && label === 'below' && (renderedLeftLabel || renderedRightLabel) && (
        <Group gap="lg" justify="space-between" mt="sm">
          {renderedLeftLabel && <Text aria-hidden>{renderedLeftLabel}</Text>}
          {renderedRightLabel && <Text aria-hidden>{renderedRightLabel}</Text>}
        </Group>
      )}
    </Radio.Group>
  );
}
