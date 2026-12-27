import { useEffect, useRef, useState } from 'react';
import {
  checkForDesktopUpdate,
  DESKTOP_UPDATE_READY_EVENT,
  DesktopUpdateNotice,
  DesktopUpdateProgress,
} from '../services/desktopUpdater';

type InstallState = 'ready' | 'installing' | 'failed';

export function DesktopUpdatePrompt() {
  const [update, setUpdate] = useState<DesktopUpdateNotice | null>(null);
  const [installState, setInstallState] = useState<InstallState>('ready');
  const installing = useRef(false);
  const [progress, setProgress] = useState<DesktopUpdateProgress | null>(null);

  useEffect(() => {
    let cancelled = false;
    const handleManualUpdate = (event: Event) => {
      const detail = event instanceof CustomEvent
        ? event.detail as DesktopUpdateNotice | undefined
        : undefined;
      if (detail && !installing.current) {
        setInstallState('ready');
        setUpdate(detail);
      }
    };
    window.addEventListener(DESKTOP_UPDATE_READY_EVENT, handleManualUpdate);
    checkForDesktopUpdate().then(result => {
      if (!cancelled && !installing.current && result.status === 'ready') setUpdate(result.update);
    });
    return () => {
      cancelled = true;
      window.removeEventListener(DESKTOP_UPDATE_READY_EVENT, handleManualUpdate);
    };
  }, []);

  if (!update) return null;

  const installUpdate = async () => {
    if (installing.current) return;
    installing.current = true;
    setInstallState('installing');
    try {
      setProgress(null);
      await update.install(setProgress);
    } catch (error) {
      installing.current = false;
      console.debug('[ViewMaxxing][updater] install failed', {
        detail: error instanceof Error ? error.message : String(error),
      });
      setInstallState('failed');
    }
  };

  return (
    <div className="fixed bottom-4 right-4 z-[70] w-[min(24rem,calc(100vw-2rem))] rounded-2xl border border-magenta/50 bg-panel/95 p-4 shadow-2xl shadow-black/50 backdrop-blur">
      <p className="text-sm font-bold text-white">Viewmaxxing {update.version} is ready</p>
      {update.notes && (
        <p className="mt-1 max-h-20 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-gray-300">
          {update.notes}
        </p>
      )}
      {installState === 'installing' && (
        <div className="mt-3" role="status" aria-live="polite">
          <p className="mb-1 text-xs text-gray-300">
            {progress?.phase === 'installing' ? 'Installing and restarting…' : `Downloading update${progress?.percent === undefined ? '…' : ` · ${progress.percent}%`}`}
          </p>
          <progress className="h-2 w-full accent-magenta" max={100} value={progress?.percent} aria-label="Update download progress" />
        </div>
      )}
      {installState === 'failed' && (
        <p className="mt-2 text-xs text-yellow-300">The update could not be installed. Try again later.</p>
      )}
      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          onClick={() => { void update.dismiss(); setUpdate(null); }}
          disabled={installState === 'installing'}
          className="rounded-xl border border-border px-3 py-2 text-xs font-bold text-gray-300 transition hover:border-magenta/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          Later
        </button>
        <button
          type="button"
          onClick={() => void installUpdate()}
          disabled={installState === 'installing'}
          className="rounded-xl bg-magenta px-3 py-2 text-xs font-bold text-white transition hover:brightness-110 disabled:cursor-wait disabled:opacity-60"
        >
          {installState === 'installing' ? 'Installing…' : installState === 'failed' ? 'Retry update' : 'Install update'}
        </button>
      </div>
    </div>
  );
}
