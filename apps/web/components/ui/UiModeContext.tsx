'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type UiMode = 'simple' | 'pro';

interface UiModeContextValue {
  uiMode: UiMode;
  setUiMode: (mode: UiMode) => void;
  isSimple: boolean;
}

const UiModeContext = createContext<UiModeContextValue>({
  uiMode: 'simple',
  setUiMode: () => {},
  isSimple: true,
});

export function UiModeProvider({ children }: { children: ReactNode }) {
  const [uiMode, setUiModeState] = useState<UiMode>('simple');

  useEffect(() => {
    const saved = window.localStorage.getItem('plexi_ui_mode');
    if (saved === 'simple' || saved === 'pro') {
      setUiModeState(saved);
    }
  }, []);

  function setUiMode(mode: UiMode) {
    setUiModeState(mode);
    window.localStorage.setItem('plexi_ui_mode', mode);
  }

  return (
    <UiModeContext.Provider value={{ uiMode, setUiMode, isSimple: uiMode === 'simple' }}>
      {children}
    </UiModeContext.Provider>
  );
}

export function useUiMode() {
  return useContext(UiModeContext);
}
