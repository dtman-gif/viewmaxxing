import { useEffect, useRef, useState } from 'react';
import {
  checkForDesktopUpdate,
  DESKTOP_RELEASE_VERSION,
  DESKTOP_UPDATE_READY_EVENT,
  DesktopUpdateNotice,
} from '../services/desktopUpdater';
import { isTauriRuntime } from '../services/desktopBridge';

type CheckState = 'idle' | 'checking' | 'ready' | 'current' | 'unavailable';

const MANUAL_CHECK_CONFIRMATION_MS = 5000;

export function DesktopUpdateControl({ className = '' }: { className?: string }) {
  const [version, setVersion] = useState(DESKTOP_RELEASE_VERSION);
  const [state, setState] = useState<CheckState>('idle');
  const resetTimer = useRef<number | undefined>(undefined);

  const clearResetTimer = () => {
    window.clearTimeout(resetTimer.current);
    resetTimer.current = undefined;
  };

  useEffect(() => () => clearResetTimer(), []);

  useEffect(() => {
    if (!isTauriRuntime()) return undefined;
    let cancelled = false;
    void import('@tauri-apps/api/app')
      .then(module => module.getVersion())
      .then(value => {
        if (!cancelled && value) setVersion(value);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (!isTauriRuntime()) return null;

  const checkUpdates = async () => {
    clearResetTimer();
    setState('checking');
    const result = await checkForDesktopUpdate();
    if (result.status === 'ready') {
      window.dispatchEvent(new CustomEvent<DesktopUpdateNotice>(DESKTOP_UPDATE_READY_EVENT, { detail: result.update }));
      setState('ready');
    } else {
      setState(result.status);
      resetTimer.current = window.setTimeout(() => setState('idle'), MANUAL_CHECK_CONFIRMATION_MS);
    }
  };

  return (
    <div className={`flex w-full shrink-0 items-center gap-1.5 rounded-xl border border-white/[0.1] bg-panel/70 px-1.5 py-1 ${className}`}>
      <span className="hidden font-mono text-[10px] font-bold text-gray-400 sm:inline" aria-label={`Installed version ${version}`}>
        v{version}
      </span>
      <button
        type="button"
        onClick={() => void checkUpdates()}
        disabled={state === 'checking'}
        className="flex-1 rounded-lg px-2 py-1 text-center text-[10px] font-bold text-gray-300 transition hover:bg-white/10 hover:text-white focus:outline-none focus:ring-2 focus:ring-magenta/60 disabled:cursor-wait disabled:opacity-60"
        title="Check for Viewmaxxing updates"
        aria-label="Check for Viewmaxxing updates"
      >
        <span role="status">{state === 'checking' ? 'Checking…' : state === 'ready' ? 'Update ready' : state === 'current' ? `Up to date (v${version})` : state === 'unavailable' ? 'Check failed · Retry' : 'Check for updates'}</span>
      </button>
    </div>
  );
}
