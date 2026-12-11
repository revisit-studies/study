import {
  ReactNode, useCallback, useEffect, useState,
} from 'react';
import {
  BrowserRouter, Route, Routes, useLocation,
} from 'react-router';
import { ModalsProvider } from '@mantine/modals';
import { AppShell, LoadingOverlay } from '@mantine/core';
import { ConfigSwitcher } from './components/ConfigSwitcher';
import { Shell } from './components/Shell';
import { parseGlobalConfig, warmStudyConfigValidator } from './parser/parser';
import {
  GlobalConfig, Nullable, ParsedConfig, StudyConfig,
} from './parser/types';
import { PREFIX } from './utils/Prefix';
import { ProtectedRoute } from './ProtectedRoute';
import { Login } from './Login';
import { AuthProvider } from './store/hooks/useAuth';
import { GlobalSettings } from './components/settings/GlobalSettings';
import { NavigateWithParams } from './utils/NavigateWithParams';
import { AppHeader } from './analysis/interface/AppHeader';
import { fetchStudyConfigs, getStudyConfig, resolveConfigKey } from './utils/fetchConfig';
import { initializeStorageEngine, selectStudyStorageEngine } from './storage/initialize';
import { useStorageEngine } from './storage/storageEngineHooks';
import { PageTitle } from './utils/PageTitle';
import { shouldProtectAnalysisRoute } from './utils/analysisRouteAccess';
import { StudyStorageReadyProvider } from './components/StartupContext';
import { StartupErrorScreen } from './components/StartupErrorScreen';
import { DeferredBoundary } from './components/DeferredBoundary';
import { LazyStudyAnalysisTabs } from './components/deferredComponents';

async function fetchGlobalConfigArray() {
  const request = fetch(`${PREFIX}global.json`);
  // Compile the study config validator while global.json is in flight; the
  // study config is requested right after it arrives.
  warmStudyConfigValidator();
  const globalFile = await request;
  const configs = await globalFile.text();
  return parseGlobalConfig(configs);
}

function HomeRoute({
  globalConfig,
  onStartupError,
}: {
  globalConfig: GlobalConfig;
  onStartupError: (error: unknown) => void;
}) {
  const [studyConfigs, setStudyConfigs] = useState<Record<string, ParsedConfig<StudyConfig> | null>>({});

  useEffect(() => {
    let cancelled = false;

    async function fetchData(currentGlobalConfig: GlobalConfig) {
      const configs = await fetchStudyConfigs(currentGlobalConfig);
      if (!cancelled) {
        setStudyConfigs(configs);
      }
    }

    fetchData(globalConfig).catch((error) => {
      console.error('Error loading study configs:', error);
      if (!cancelled) {
        onStartupError(error);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [globalConfig, onStartupError]);

  return (
    <>
      {/* Matches the <title> in index.html. */}
      <PageTitle title="Interactive Visualization User Studies | ReVISit" />
      <AppShell
        padding="md"
        header={{ height: 70 }}
      >
        <ConfigSwitcher
          globalConfig={globalConfig}
          studyConfigs={studyConfigs}
        />
      </AppShell>
    </>
  );
}

export function getRequestedParticipantId(search: string, participantIdParam?: string) {
  const searchParams = new URLSearchParams(search);
  return searchParams.get('participantId')
    || (participantIdParam ? searchParams.get(participantIdParam) : null)
    || undefined;
}

function StudyStorageRoute({ globalConfig, children }: { globalConfig: GlobalConfig; children: ReactNode }) {
  const { configuredStorageEngine, setStorageEngine } = useStorageEngine();
  const { pathname, search } = useLocation();
  const routeParts = pathname.split('/').filter(Boolean);
  const participantRoute = routeParts[0] !== 'analysis';
  const routeStudyId = participantRoute ? routeParts[0] : routeParts[1] === 'stats' ? routeParts[2] : undefined;
  const studyId = routeStudyId ? resolveConfigKey(routeStudyId, globalConfig) : null;
  const storageSearch = studyId ? search : '';
  const routeKey = studyId ? `${studyId}:${participantRoute}:${participantRoute ? search : ''}` : 'global';
  const [readyKey, setReadyKey] = useState<string | null>(null);
  const [selectionError, setSelectionError] = useState<unknown>(null);

  useEffect(() => {
    if (!configuredStorageEngine) return undefined;
    let cancelled = false;
    setReadyKey(null);
    setSelectionError(null);
    const selection = async () => {
      if (!studyId) return configuredStorageEngine;
      const config = participantRoute && storageSearch ? await getStudyConfig(studyId, globalConfig) : null;
      const participantIdParam = config?.uiConfig?.urlParticipantIdParam;
      const requestedParticipantId = getRequestedParticipantId(storageSearch, participantIdParam);
      return selectStudyStorageEngine(configuredStorageEngine, studyId, participantRoute, requestedParticipantId);
    };
    selection().then((activeEngine) => {
      if (!cancelled) {
        setStorageEngine(activeEngine, configuredStorageEngine);
        setReadyKey(routeKey);
      }
    }).catch((error) => {
      if (!cancelled) setSelectionError(error);
    });
    return () => { cancelled = true; };
  }, [configuredStorageEngine, globalConfig, participantRoute, routeKey, setStorageEngine, storageSearch, studyId]);

  if (selectionError) return <StartupErrorScreen error={selectionError} />;
  const storageReady = readyKey === routeKey;
  const canPreviewStudy = participantRoute && (studyId !== null || routeStudyId === '__revisit-widget');
  // The landing page shows its own loading skeleton and waits for storage itself, avoiding a full-page overlay swap.
  const isLandingPage = routeParts.length === 0;
  if (!storageReady && !canPreviewStudy && !isLandingPage) return <LoadingOverlay visible />;
  return <StudyStorageReadyProvider value={storageReady}>{children}</StudyStorageReadyProvider>;
}

export function GlobalConfigParser() {
  const [globalConfig, setGlobalConfig] = useState<Nullable<GlobalConfig>>(null);
  const [startupError, setStartupError] = useState<{ error: unknown } | null>(null);
  const handleStartupError = useCallback((error: unknown) => {
    setStartupError({ error });
  }, []);

  useEffect(() => {
    if (globalConfig) {
      return undefined;
    }

    let cancelled = false;

    fetchGlobalConfigArray()
      .then((gc) => {
        if (!cancelled) {
          setGlobalConfig(gc);
        }
      })
      .catch((error) => {
        console.error('Error loading global config:', error);
        if (!cancelled) {
          setStartupError({ error });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [globalConfig]);

  // Initialize storage engine
  const { storageEngine, configuredStorageEngine, setStorageEngine } = useStorageEngine();
  useEffect(() => {
    if (storageEngine !== undefined) {
      return undefined;
    }

    let cancelled = false;

    initializeStorageEngine()
      .then((configuredEngine) => {
        if (!cancelled) {
          setStorageEngine(configuredEngine);
        }
      })
      .catch((error) => {
        console.error('Error initializing storage engine:', error);
        if (!cancelled) {
          setStartupError({ error });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [setStorageEngine, storageEngine]);

  const analysisProtectedCallback = async (studyId: string) => {
    if (!globalConfig) {
      return false;
    }

    return shouldProtectAnalysisRoute(studyId, globalConfig, configuredStorageEngine ?? storageEngine);
  };

  if (startupError) {
    return <StartupErrorScreen error={startupError.error} />;
  }

  return globalConfig ? (
    <BrowserRouter basename={PREFIX}>
      <AuthProvider>
        <ModalsProvider>
          <StudyStorageRoute globalConfig={globalConfig}>
            <Routes>
              <Route
                path="/"
                element={(
                  <HomeRoute
                    globalConfig={globalConfig}
                    onStartupError={handleStartupError}
                  />
              )}
              />
              <Route
                path="/:studyId/*"
                element={(
                  <>
                    <PageTitle title="ReVISit | Study" />
                    <Shell globalConfig={globalConfig} />
                  </>
              )}
              />
              <Route
                path="/analysis"
                element={<NavigateWithParams to="/analysis/stats/" replace />}
              />
              <Route
                path="/analysis/stats"
                element={(
                  <>
                    <PageTitle title="ReVISit | Analysis" />
                    <AppShell
                      padding="md"
                      header={{ height: 70 }}
                    >
                      <DeferredBoundary fallback={<LoadingOverlay visible />}>
                        <LazyStudyAnalysisTabs
                          globalConfig={globalConfig}
                        />
                      </DeferredBoundary>
                    </AppShell>
                  </>
              )}
              />
              <Route
                path="/analysis/stats/:studyId/:analysisTab/:trialId?"
                element={(
                  <>
                    <PageTitle title="ReVISit | Analysis" />
                    <ProtectedRoute paramToCheck="studyId" paramCallback={analysisProtectedCallback}>
                      <AppShell
                        padding="md"
                        header={{ height: 70 }}
                      >
                        <DeferredBoundary fallback={<LoadingOverlay visible />}>
                          <LazyStudyAnalysisTabs
                            globalConfig={globalConfig}
                          />
                        </DeferredBoundary>
                      </AppShell>
                    </ProtectedRoute>
                  </>
              )}
              />
              <Route
                path="/analysis/stats/:studyId"
                element={<NavigateWithParams to="./summary" replace />}
              />
              <Route
                path="/settings"
                element={(
                  <ProtectedRoute allowSupabaseSetup>
                    <PageTitle title="ReVISit | Settings" />
                    <AppShell
                      padding="md"
                      header={{ height: 70 }}
                    >
                      <AppHeader studyIds={globalConfig.configsList} />
                      <AppShell.Main>
                        <GlobalSettings />
                      </AppShell.Main>
                    </AppShell>
                  </ProtectedRoute>
              )}
              />
              <Route
                path="/login"
                element={(
                  <>
                    <PageTitle title="ReVISit | Login" />
                    <AppShell
                      padding="md"
                      header={{ height: 70 }}
                    >
                      <AppHeader studyIds={globalConfig.configsList} />

                      <AppShell.Main>
                        <Login />
                      </AppShell.Main>
                    </AppShell>
                  </>
              )}
              />
            </Routes>
          </StudyStorageRoute>
        </ModalsProvider>
      </AuthProvider>
    </BrowserRouter>
  ) : null;
}
