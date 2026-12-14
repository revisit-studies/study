import {
  Flex, Box, Tooltip, VisuallyHidden,
} from '@mantine/core';
import { IconInfoCircle } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { ReactMarkdownWrapper } from '../ReactMarkdownWrapper';
import classes from './css/InputLabel.module.css';

// The info icon is only shown on hover, so its text is added to the description for screen readers
export function withInfoText(description?: ReactNode, infoText?: string) {
  if (!infoText) {
    return description;
  }
  return (
    <>
      {description}
      <VisuallyHidden>{description ? ` ${infoText}` : infoText}</VisuallyHidden>
    </>
  );
}

// Mantine moves the input down when there is a description, even if it only holds the hidden info text
export function infoTextStyles(description?: ReactNode, infoText?: string) {
  return infoText && !description ? { wrapper: { marginTop: 0 } } : undefined;
}

export function InputLabel({
  prompt,
  required,
  index,
  enumerateQuestions,
  infoText,
  clearSelectionButton,
  requiredInLabel = true,
}: {
  prompt: string;
  required?: boolean;
  index?: number;
  enumerateQuestions: boolean;
  infoText?: string;
  clearSelectionButton?: ReactNode;
  // Fields that set aria-required are already read as required
  requiredInLabel?: boolean;
}) {
  return (
    <Flex
      direction="row"
      wrap="nowrap"
      gap={4}
      align="flex-start"
      style={{
        display: 'inline-flex',
        maxWidth: '100%',
      }}
    >
      {required && (
        <Box component="span" className="required-asterisk" ml={0} style={{ flexShrink: 0 }} aria-hidden>
          *
        </Box>
      )}
      {enumerateQuestions && (
        <Box style={{ flexShrink: 0, fontSize: 16, fontWeight: 500 }}>{`${index}. `}</Box>
      )}
      <Box
        style={{ minWidth: 0, overflowWrap: 'anywhere' }}
        className={`no-last-child-bottom-padding${infoText ? ` ${classes.withInfo}` : ''}`}
      >
        <ReactMarkdownWrapper text={prompt} />
        {infoText && (
          <Tooltip label={infoText} multiline maw={400} position="bottom">
            <IconInfoCircle className={classes.infoIcon} size={16} opacity={0.5} aria-hidden />
          </Tooltip>
        )}
      </Box>
      {required && requiredInLabel && <VisuallyHidden>required</VisuallyHidden>}
      {clearSelectionButton && (
        <Flex
          align="center"
          gap={4}
          wrap="nowrap"
          style={{ flexShrink: 0, minHeight: '1lh' }}
        >
          {clearSelectionButton}
        </Flex>
      )}
    </Flex>
  );
}
