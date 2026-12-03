import {
  Alert, Box, Button, Group, Kbd,
} from '@mantine/core';
import {
  ReactNode, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import { IconInfoCircle, IconAlertTriangle } from '@tabler/icons-react';
import { useNavigate } from 'react-router';
import { useNextStep } from '../store/hooks/useNextStep';
import { RecordingContext } from '../store/hooks/useRecording';
import { shouldIgnoreEnter } from './keyboardUtils';
import type { IndividualComponent, ResponseBlockLocation } from '../parser/types';
import { useStudyConfig } from '../store/hooks/useStudyConfig';
import { useCurrentIdentifier } from '../routes/utils';
import { PreviousButton } from './PreviousButton';
import { getComponentContainerStyle } from '../utils/componentStyle';
import { useBoundedWidth } from '../utils/useBoundedWidth';
import classes from './response/css/ButtonsInput.module.css';

import {
  DEFAULT_AUTO_ADVANCE_WARNING_MESSAGE,
  DEFAULT_AUTO_ADVANCE_WARNING_TIME,
  getAutoAdvanceWarning,
} from './nextButtonTimeout';
import { useStartupInteractionBlocked } from './StartupContext';
import { getNextButtonAlignment, nextButtonJustify } from './nextButtonLayout';

type Props = {
  label?: string;
  disabled?: boolean;
  config?: IndividualComponent;
  location?: ResponseBlockLocation;
  checkAnswer?: ReactNode;
  onCheckAnswer?: () => void;
  onNext: () => void;
  hideNextButton?: boolean;
};

export function NextButton({
  label = 'Next',
  disabled = false,
  config,
  location,
  checkAnswer,
  onCheckAnswer,
  onNext,
  hideNextButton = false,
}: Props) {
  const { isNextDisabled, goToNextStep, visitStartedAt } = useNextStep(config?.response, config?.correctAnswer);
  const studyConfig = useStudyConfig();
  const navigate = useNavigate();
  const identifier = useCurrentIdentifier();
  const startupInteractionBlocked = useStartupInteractionBlocked();
  const { isWaitingForAudioRecording, getTaskTime = Date.now } = useContext(RecordingContext) ?? {};

  const nextButtonDisableTime = config?.nextButtonDisableTime ?? studyConfig.uiConfig.nextButtonDisableTime;
  const nextButtonEnableTime = config?.nextButtonEnableTime ?? studyConfig.uiConfig.nextButtonEnableTime ?? 0;
  const nextButtonAutoAdvanceTime = config?.nextButtonAutoAdvanceTime;
  const nextButtonAutoAdvanceWarningTime = config?.nextButtonAutoAdvanceWarningTime ?? DEFAULT_AUTO_ADVANCE_WARNING_TIME;
  const nextButtonAutoAdvanceWarningMessage = config?.nextButtonAutoAdvanceWarningMessage ?? DEFAULT_AUTO_ADVANCE_WARNING_MESSAGE;

  const [timer, setTimer] = useState<number | undefined>(undefined);
  const autoAdvanceTriggered = useRef(false);
  // Use the current identifier so nested function-sequence items reset their timer state.
  useEffect(() => {
    if (startupInteractionBlocked) {
      setTimer(undefined);
      return undefined;
    }

    autoAdvanceTriggered.current = false;
    const start = visitStartedAt ?? getTaskTime();
    setTimer(getTaskTime() - start);
    const interval = setInterval(() => {
      setTimer(getTaskTime() - start);
    }, 100);
    return () => {
      clearInterval(interval);
    };
  }, [getTaskTime, identifier, startupInteractionBlocked, visitStartedAt]);

  useEffect(() => {
    if (startupInteractionBlocked || isWaitingForAudioRecording || timer === undefined) {
      return;
    }
    if (nextButtonDisableTime && timer >= nextButtonDisableTime && studyConfig.uiConfig.timeoutReject) {
      navigate(`./../__timedOut${window.location.search}`);
    }
  }, [isWaitingForAudioRecording, nextButtonDisableTime, timer, navigate, startupInteractionBlocked, studyConfig.uiConfig.timeoutReject]);

  useEffect(() => {
    if (startupInteractionBlocked || isNextDisabled || timer === undefined || nextButtonAutoAdvanceTime === undefined || timer < nextButtonAutoAdvanceTime || autoAdvanceTriggered.current) {
      return;
    }

    autoAdvanceTriggered.current = true;
    goToNextStep(false);
  }, [startupInteractionBlocked, goToNextStep, isNextDisabled, nextButtonAutoAdvanceTime, timer]);

  const buttonTimerSatisfied = useMemo(
    () => {
      if (timer === undefined) {
        return true;
      }
      const nextButtonDisableSatisfied = nextButtonDisableTime ? timer <= nextButtonDisableTime : true;
      const nextButtonEnableSatisfied = nextButtonEnableTime ? timer >= nextButtonEnableTime : true;
      return nextButtonDisableSatisfied && nextButtonEnableSatisfied;
    },
    [nextButtonDisableTime, nextButtonEnableTime, timer],
  );

  const autoAdvanceWarning = useMemo(() => getAutoAdvanceWarning({
    timer,
    autoAdvanceTime: nextButtonAutoAdvanceTime,
    warningTime: nextButtonAutoAdvanceWarningTime,
    warningMessage: nextButtonAutoAdvanceWarningMessage,
  }), [nextButtonAutoAdvanceTime, nextButtonAutoAdvanceWarningMessage, nextButtonAutoAdvanceWarningTime, timer]);

  const nextOnEnter = config?.nextOnEnter ?? studyConfig.uiConfig.nextOnEnter;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.defaultPrevented || (event as unknown as { __keyMapperHandled?: boolean }).__keyMapperHandled || shouldIgnoreEnter(event.target)) {
        return;
      }

      if (checkAnswer && onCheckAnswer && !isNextDisabled) {
        onCheckAnswer();
      } else if (!disabled && !isNextDisabled && buttonTimerSatisfied) {
        if (onCheckAnswer) {
          onCheckAnswer();
        } else {
          onNext();
        }
      }
    };

    if (nextOnEnter && !startupInteractionBlocked) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [startupInteractionBlocked, checkAnswer, disabled, isNextDisabled, buttonTimerSatisfied, onCheckAnswer, onNext, nextOnEnter]);

  const nextButtonDisabled = startupInteractionBlocked
    || disabled || isNextDisabled || !buttonTimerSatisfied;
  const previousButtonText = config?.previousButtonText ?? studyConfig.uiConfig.previousButtonText ?? 'Previous';
  const nextButtonAlignment = getNextButtonAlignment(config, studyConfig.uiConfig);
  const componentWidth = config && getComponentContainerStyle(config.type, config.style);
  const actionRef = useBoundedWidth(useMemo(() => ({
    width: config?.style?.width,
    maxWidth: config?.style?.maxWidth,
  }), [config?.style?.width, config?.style?.maxWidth]));
  const actionGroup = (
    <Group
      className={location === 'sidebar' ? undefined : 'responseBlock-actions'}
      ref={location === 'sidebar' ? undefined : actionRef}
      data-alignment={nextButtonAlignment}
      data-has-configured-width={componentWidth?.width === undefined ? undefined : 'true'}
      data-has-configured-max-width={componentWidth?.maxWidth === undefined ? undefined : 'true'}
      justify={nextButtonJustify[nextButtonAlignment]}
      gap="xs"
      mt="sm"
      wrap="wrap"
      style={location === 'sidebar' ? undefined : {
        width: componentWidth?.width,
        maxWidth: componentWidth?.maxWidth,
      }}
    >
      {config?.previousButton && (
        <PreviousButton
          label={previousButtonText}
          px={location === 'sidebar' && checkAnswer ? 8 : undefined}
        />
      )}
      {checkAnswer}
      {!hideNextButton && (
      <Button
        type="submit"
        className={classes.nextButton}
        disabled={nextButtonDisabled}
        onClick={() => (checkAnswer ? onNext : (onCheckAnswer ?? onNext))()}
        fw={700}
        px={location === 'sidebar' && checkAnswer ? 8 : undefined}
        aria-label={label}
        rightSection={nextOnEnter && (!checkAnswer || !onCheckAnswer) ? (
          <Kbd
            size="xs"
            aria-hidden="true"
            style={{
              backgroundColor: 'transparent',
              color: 'inherit',
              boxShadow: 'none',
              border: 'none',
              marginTop: -4,
              fontSize: '16px',
              fontWeight: 600,
            }}
          >
            ↵
          </Kbd>
        ) : undefined}
        styles={{
          inner: { alignItems: 'stretch' },
          section: nextOnEnter && (!checkAnswer || !onCheckAnswer) ? {
            alignItems: 'center',
            justifyContent: 'center',
            padding: '0 8px',
            marginRight: -16,
            marginBlock: -1,
            borderLeft: '1px solid rgba(255, 255, 255, 0.25)',
            backgroundColor: 'rgba(0, 0, 0, 0.08)',
          } : undefined,
        }}
      >
        {label}
      </Button>
      )}
    </Group>
  );

  return (
    <>
      {location === 'sidebar' ? actionGroup : (
        <Box
          className="responseBlock-actions-viewport"
          style={{ maxWidth: config?.style?.maxWidth === undefined ? undefined : '100%' }}
        >
          {actionGroup}
        </Box>
      )}
      {timer !== undefined && (
        <>
          {nextButtonEnableTime > 0 && timer < nextButtonEnableTime && (
            <Alert mt="md" title="Please wait" color="blue" icon={<IconInfoCircle />}>
              The next button will be enabled in
              {' '}
              {Math.ceil((nextButtonEnableTime - timer) / 1000)}
              {' '}
              seconds.
            </Alert>
          )}
          {nextButtonDisableTime && (nextButtonDisableTime - timer) < 10000 && (
            (nextButtonDisableTime - timer) > 0
              ? (
                <Alert mt="md" title="Next button disables soon" color="orange" icon={<IconAlertTriangle />}>
                  The next button disables in
                  {' '}
                  {Math.ceil((nextButtonDisableTime - timer) / 1000)}
                  {' '}
                  seconds.
                </Alert>
              ) : !studyConfig.uiConfig.timeoutReject && (
                <Alert mt="md" title="Next button disabled" color="red" icon={<IconAlertTriangle />}>
                  The next button has timed out and is now disabled.
                  <Group justify="right" mt="sm">
                    <Button disabled={isNextDisabled} onClick={() => goToNextStep(false)} variant="link" color="red">Proceed</Button>
                  </Group>
                </Alert>
              ))}
          {autoAdvanceWarning && (
            <Alert mt="md" title="Automatically advancing soon" color="orange" icon={<IconAlertTriangle />}>
              {autoAdvanceWarning.message}
            </Alert>
          )}
        </>
      )}
    </>
  );
}
