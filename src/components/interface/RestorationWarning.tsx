import { Alert } from '@mantine/core';
import { useIsAnalysis } from '../../store/hooks/useIsAnalysis';
import { useStoreSelector } from '../../store/store';

export function RestorationWarning({ component, visible, website = false }: { component: string; visible: boolean; website?: boolean }) {
  const developmentModeEnabled = useStoreSelector((state) => state.modes.developmentModeEnabled);
  const isAnalysis = useIsAnalysis();
  if (!developmentModeEnabled || isAnalysis || !visible) return null;
  return (
    <Alert color="yellow" role="alert" title={`State restoration: ${component}`} mb="sm">
      This component has saved participant data but has not registered state restoration.
      Returning with Previous may reset its interface or overwrite responses.
      {' '}
      {website ? 'Use Revisit.onRestore and Revisit.completeRegistration.' : 'Use useStudyState or useStatelessStudyComponent for a stateless component.'}
    </Alert>
  );
}
