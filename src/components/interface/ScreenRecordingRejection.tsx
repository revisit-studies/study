import { Text, Title, Stack } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';

export function ScreenRecordingRejection() {
  return (
    <Stack align="center" justify="center" py="xl">
      <IconAlertTriangle size={64} color="var(--mantine-color-red-text)" />
      <Title order={3}> Recording Stopped </Title>
      <Text size="md" ta="center">
        <>
          Thank you for participating in this study. Recording was stopped and you will not be able to continue.
          <br />
          You may now close this page.
        </>
      </Text>
    </Stack>
  );
}
