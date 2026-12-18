import {
  Button, Card, Text, Container, Flex, Image, LoadingOverlay, useComputedColorScheme,
} from '@mantine/core';
import { useState, useEffect, useMemo } from 'react';
import { IconBrandGoogleFilled, IconBrandSupabase } from '@tabler/icons-react';
import { Navigate } from 'react-router';
import { getRevisitWordmarkUrl } from './utils/studyLogo';
import { useAuth } from './store/hooks/useAuth';
import { useStorageEngine } from './storage/storageEngineHooks';
import { StorageEngine } from './storage/engines/types';
import { showNotification } from './utils/notifications';
import { isCloudStorageEngine } from './storage/engines/utils/storageEngineHelpers';

export async function signIn(storageEngine: StorageEngine | undefined, setLoading: (val: boolean) => void) {
  if (storageEngine && isCloudStorageEngine(storageEngine)) {
    setLoading(true);
    try {
      const user = await storageEngine.login();
      return user;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (error: any) {
      showNotification({ title: 'Error', message: error.message, color: 'red' });
    } finally {
      setLoading(false);
    }
  }

  return null;
}

export function Login() {
  const { user } = useAuth();
  const [loading, setLoading] = useState<boolean>(false);
  const { storageEngine, configuredStorageEngine } = useStorageEngine();
  const loginEngine = configuredStorageEngine ?? storageEngine;
  const colorMode = useComputedColorScheme('light');

  useEffect(() => {
    if (!user.determiningStatus && !user.isAdmin && user.adminVerification) {
      showNotification({ title: 'Unauthorized', message: 'You are not authorized to use this application.', color: 'red' });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.adminVerification]);

  const engine = useMemo(() => loginEngine?.getEngine(), [loginEngine]);

  if (!storageEngine) return <LoadingOverlay visible />;

  if (!user.determiningStatus && user.isAdmin) {
    return <Navigate to="/" />;
  }

  return (
    <Container>
      <Card padding="lg">
        <Flex align="center" direction="column" justify="center">
          <Image maw={200} mt={50} mb={100} src={getRevisitWordmarkUrl(colorMode)} alt="Revisit Logo" />
          <>
            <Text mb={20}>
              To access admin settings, please sign in using
              {' '}
              {engine === 'supabase' ? ' Supabase' : ' Google'}
              .
            </Text>
            <Button onClick={() => signIn(loginEngine, setLoading)} leftSection={engine === 'supabase' ? <IconBrandSupabase /> : <IconBrandGoogleFilled />} variant="filled">
              Sign In With
              {' '}
              {engine === 'supabase' ? 'Supabase' : ' Google '}
            </Button>
          </>
          <LoadingOverlay visible={loading} />
        </Flex>
      </Card>
    </Container>
  );
}
