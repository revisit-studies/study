import {
  createContext, ReactNode, useContext, useLayoutEffect, useRef,
} from 'react';

const StartupInteractionContext = createContext(false);

const INPUT_EVENTS = [
  'keydown', 'keyup', 'keypress', 'pointerdown', 'pointermove', 'pointerup',
  'mousedown', 'mousemove', 'mouseup', 'click', 'dblclick', 'contextmenu',
  'touchstart', 'touchmove', 'touchend', 'wheel',
] as const;

export function StartupInteractionProvider({
  value, onBlockedInput, children,
}: {
  value: boolean;
  /** Called when a click or key press is blocked, so the loading state can respond to it. */
  onBlockedInput?: () => void;
  children: ReactNode;
}) {
  const blocked = useRef(value);
  const onBlockedInputRef = useRef(onBlockedInput);
  useLayoutEffect(() => {
    blocked.current = value;
    onBlockedInputRef.current = onBlockedInput;
  }, [onBlockedInput, value]);

  useLayoutEffect(() => {
    const blockInput = (event: Event) => {
      if (blocked.current) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.type === 'pointerdown' || event.type === 'keydown') onBlockedInputRef.current?.();
      }
    };
    // Install before provisional stimuli mount, including their window-level shortcuts.
    INPUT_EVENTS.forEach((type) => window.addEventListener(type, blockInput, { capture: true, passive: false }));
    return () => INPUT_EVENTS.forEach((type) => window.removeEventListener(type, blockInput, true));
  }, []);

  return <StartupInteractionContext.Provider value={value}>{children}</StartupInteractionContext.Provider>;
}

export function useStartupInteractionBlocked() {
  return useContext(StartupInteractionContext);
}

// Whether the startup preview may be shown: its first step is known to apply to this participant.
const StartupPreviewAllowedContext = createContext(false);

export const StartupPreviewAllowedProvider = StartupPreviewAllowedContext.Provider;

export function useStartupPreviewAllowed() {
  return useContext(StartupPreviewAllowedContext);
}

// When the startup preview of the first step appeared, so that step's timing starts then.
const StartupPreviewShownAtContext = createContext<number | undefined>(undefined);

export const StartupPreviewShownAtProvider = StartupPreviewShownAtContext.Provider;

export function useStartupPreviewShownAt() {
  return useContext(StartupPreviewShownAtContext);
}

const StudyStorageReadyContext = createContext(true);

export const StudyStorageReadyProvider = StudyStorageReadyContext.Provider;

export function useStudyStorageReady() {
  return useContext(StudyStorageReadyContext);
}
