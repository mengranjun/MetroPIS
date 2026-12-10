import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ScreenScope, StudioState } from './model';

type ColorField = 'ledTextColor' | 'arrowColor';
type Draft = { field: ColorField; color: string } | null;
const Preview = createContext<Draft>(null);
const SetPreview = createContext<(draft: Draft) => void>(() => {});

/** Keep picker movement local to the affected canvases, outside project state and autosave. */
export function LedColorPreviewProvider({ children }: { children: ReactNode }) {
  const [draft, setDraft] = useState<Draft>(null);
  return <SetPreview.Provider value={setDraft}><Preview.Provider value={draft}>{children}</Preview.Provider></SetPreview.Provider>;
}

export function useLedPreviewState(state: StudioState, scope: ScreenScope) {
  const draft = useContext(Preview);
  const visible = scope === 'all' || scope === 'gangway' || (scope === 'backToBack' && draft?.field === 'ledTextColor');
  const override = visible ? draft : null;
  return useMemo(() => override ? { ...state, [override.field]: override.color } : state, [state, override]);
}

export function LedColorInput({ label, field, value, onCommit }: {
  label: string; field: ColorField; value: string; onCommit: (color: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const commit = useRef(onCommit);
  const setPreview = useContext(SetPreview);
  useLayoutEffect(() => { commit.current = onCommit; }, [onCommit]);

  useLayoutEffect(() => {
    const picker = input.current!;
    picker.value = value;
    let lastPreview = -Infinity;
    let idle: number | undefined;
    function finish() {
      window.clearTimeout(idle);
      idle = undefined;
      setPreview(null);
      if (picker.value !== value.toLowerCase()) commit.current(picker.value);
    }
    function preview() {
      const now = performance.now();
      // A native picker can send hundreds of input events per second. Sample the
      // live LED matrix at most 12 times/s, leaving the native swatch unrestricted.
      if (now - lastPreview >= 1000 / 12) {
        lastPreview = now;
        setPreview({ field, color: picker.value });
      }
      window.clearTimeout(idle);
      idle = window.setTimeout(finish, 200);
    }
    // React's onChange also fires for intermediate input events. The native
    // change event confirms the selection, even when the dialog retains focus.
    picker.addEventListener('input', preview);
    picker.addEventListener('change', finish);
    picker.addEventListener('blur', finish);
    return () => {
      picker.removeEventListener('input', preview);
      picker.removeEventListener('change', finish);
      picker.removeEventListener('blur', finish);
      window.clearTimeout(idle);
      if (idle !== undefined) setPreview(null);
    };
  }, [field, value, setPreview]);
  return <input ref={input} type="color" aria-label={label} defaultValue={value} />;
}
