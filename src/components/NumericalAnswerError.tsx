import {
  Anchor, Button, Code, Container, CopyButton, Stack, Text, Title,
} from '@mantine/core';

import type { StudyConfig } from '../parser/types';
import type { unresolvedNumericalAnswers } from '../parser/factorCorrectAnswers';

export function NumericalAnswerError({
  config, componentName, blockId, issues, parameterNames,
}: {
  config: StudyConfig;
  componentName: string;
  blockId?: string;
  issues: ReturnType<typeof unresolvedNumericalAnswers>;
  parameterNames: string[];
}) {
  // Generated IDs include condition values. Show the authored base only when it is unambiguous.
  const bases = blockId && componentName.startsWith(`${encodeURIComponent(blockId)}__`)
    ? Object.keys(config.baseComponents ?? {}).filter((base) => componentName.endsWith(`__${encodeURIComponent(base)}`))
    : [];
  const base = bases.length === 1 ? bases[0] : undefined;
  const path = base ? `/baseComponents/${base.replace(/~/g, '~0').replace(/\//g, '~1')}` : '';
  const details = [
    `Study: ${config.studyMetadata.title}`,
    ...(blockId ? [`Block: ${blockId}`] : []),
    ...issues.flatMap(({ index, token }) => {
      const authoredId = base && config.baseComponents?.[base]?.correctAnswer?.[index]?.id;
      return [
        ...(authoredId ? [`Response: ${authoredId}`] : []),
        `Config field: ${path}/correctAnswer/${index}/answer`,
        `Unresolved parameter: ${token}`,
      ];
    }),
    `Available parameter names: ${[...parameterNames].sort().join(', ') || '(none)'}`,
  ].join('\n');
  const email = config.uiConfig.contactEmail;
  return (
    <Container size="sm" py="xl">
      <Stack role="alert" align="flex-start">
        <Title order={1}>This study can’t continue</Title>
        <Text>
          The study couldn’t load the grading instructions for this trial.
          You didn’t do anything wrong, and this trial hasn’t been scored.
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
