import {
  Button, Center, Code, Image, Paper, Stack, Text, Title, useComputedColorScheme,
} from '@mantine/core';
import { useEffect, useRef } from 'react';
import { getRevisitWordmarkUrl } from '../utils/studyLogo';

export function getStartupErrorDetails(error: unknown) {
  if (error instanceof Error) {
    return error.stack || error.message;
  }

  return String(error);
}

export function StartupErrorScreen({
  error,
  showDetails = import.meta.env.DEV,
  onReload = () => window.location.reload(),
  actionLabel = 'Reload',
}: {
  error: unknown;
  showDetails?: boolean;
  onReload?: () => void;
  actionLabel?: string;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const colorMode = useComputedColorScheme('light');

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <Center mih="100vh" p="md">
      <Paper
        role="alert"
        aria-labelledby="startup-error-heading"
        withBorder
        shadow="md"
        p="xl"
        maw={520}
        w="100%"
      >
        <Stack align="center" gap="md">
          <Image
            src={getRevisitWordmarkUrl(colorMode)}
            alt=""
            aria-hidden="true"
            w={64}
          />
          <Title
            id="startup-error-heading"
            order={1}
            ref={headingRef}
            tabIndex={-1}
            ta="center"
          >
            ReVISit could not load
          </Title>
          <Text ta="center">
            Something went wrong while loading this page. Please reload and try again.
          </Text>
          <Button size="md" onClick={onReload}>
            {actionLabel}
          </Button>
          {showDetails && (
            <Code block w="100%" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
              {getStartupErrorDetails(error)}
            </Code>
          )}
        </Stack>
      </Paper>
    </Center>
  );
}
