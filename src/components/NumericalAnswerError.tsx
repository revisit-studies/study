import {
  Anchor, Button, Code, Container, CopyButton, Stack, Text, Title,
} from '@mantine/core';

import type { StudyConfig } from '../parser/types';
import type { unresolvedNumericalAnswers } from '../parser/factorCorrectAnswers';

export function NumericalAnswerError({
  config, blockId, issues,
}: {
  config: StudyConfig;
  blockId?: string;
  issues: ReturnType<typeof unresolvedNumericalAnswers>;
}) {
  // Generated identifiers, token text, and parameter names can contain assignment or answer data.
  const fields = new Set(issues.map(({ index, field }) => `/correctAnswer/${index}/${field}`));
  const details = [
    `Study: ${config.studyMetadata.title}`,
    ...(blockId ? [`Block: ${blockId}`] : []),
    ...Array.from(fields, (path) => `Grading rule field: ${path}`),
  ].join('\n');
  const email = config.uiConfig.contactEmail;
  return (
    <Container size="sm" py="xl">
      <Stack role="alert" align="flex-start">
        <Title order={1}>This study can’t continue</Title>
        <Text>
          The study couldn’t load the grading instructions for this trial.
          You didn’t do anything wrong.
        </Text>
        <Text>
          Please send the details below to the study team
          {email && (
          <>
            {' '}
            at
            <Anchor href={`mailto:${email}`}>{email}</Anchor>
          </>
          )}
          .
        </Text>
        <Code block style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{details}</Code>
        <CopyButton value={details}>
          {({ copied, copy }) => <Button onClick={copy}>{copied ? 'Copied' : 'Copy error details'}</Button>}
        </CopyButton>
      </Stack>
    </Container>
  );
}
