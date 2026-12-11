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

type StartupPreviewState = {
  /** The preview's first step is known to apply to this participant, so it may be shown. */
  allowed: boolean;
  /** When the preview appeared, so that step's timing starts then. */
  shownAt?: number;
};

const StartupPreviewContext = createContext<StartupPreviewState>({ allowed: false });

export const StartupPreviewProvider = StartupPreviewContext.Provider;

export function useStartupPreview() {
  return useContext(StartupPreviewContext);
}

const StudyStorageReadyContext = createContext(true);

export const StudyStorageReadyProvider = StudyStorageReadyContext.Provider;

export function useStudyStorageReady() {
  return useContext(StudyStorageReadyContext);
}
