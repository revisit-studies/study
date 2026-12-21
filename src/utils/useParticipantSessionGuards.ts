import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { useStorageEngine } from '../storage/storageEngineHooks';
import { useStartupInteractionBlocked } from '../components/StartupContext';
import { useStudyId } from '../routes/utils';
import { useDisableBrowserBack } from './useDisableBrowserBack';

/**
 * Keeps a participant's session rules active: the browser back button stays disabled,
 * and a participant rejected by an administrator is sent to the timed-out page.
 */
export function useParticipantSessionGuards() {
  const navigate = useNavigate();
  const studyId = useStudyId();
  const { storageEngine } = useStorageEngine();
  const startupInteractionBlocked = useStartupInteractionBlocked();

  useDisableBrowserBack();

  useEffect(() => {
    if (startupInteractionBlocked || !storageEngine) {
      return undefined;
    }

    return storageEngine.subscribeToCurrentParticipantRejection(() => {
      navigate(`/${studyId}/__timedOut${window.location.search}`);
    });
  }, [navigate, startupInteractionBlocked, storageEngine, studyId]);
}
