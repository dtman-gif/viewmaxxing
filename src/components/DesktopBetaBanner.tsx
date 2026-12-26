import { useState } from 'react';
import { isTauriRuntime } from '../services/desktopBridge';

const DISMISS_KEY = 'viewmaxxing:desktop-beta-banner:v0.1.1:dismissed';

export function DesktopBetaBanner() {
  const [dismissed, setDismissed] = useState(() => {
    if (typeof window === 'undefined' || isTauriRuntime()) return true;
    try {
      return window.localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });

  if (dismissed || isTauriRuntime()) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // The banner is still dismissed for this session when storage is unavailable.
    }
  };

  return (
    <aside
      data-viewmaxxing-desktop-beta-banner
      className="border-b border-magenta/20 bg-gradient-to-r from-[#171022] via-[#120d1e] to-[#0d1720] px-4 py-2.5 text-gray-200"
      aria-label="Viewmaxxing Windows desktop beta"
    >
      <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="h-2 w-2 shrink-0 rounded-full bg-magenta shadow-[0_0_12px_rgba(226,91,255,0.85)]" aria-hidden="true" />
          <p className="min-w-0 text-xs leading-relaxed text-gray-300">
            <span className="font-bold text-white">Viewmaxxing for Windows</span>
            <span className="mx-1.5 text-gray-600">·</span>
            A faster native player with local relay playback and signed update checks.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <a
            href="https://maxxtopia.com/viewmaxxing/"
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg bg-magenta px-3 py-1.5 text-[11px] font-extrabold text-white shadow-lg shadow-magenta/20 transition hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-magenta/70"
          >
            Get the Windows beta
          </a>
          <a
            href="https://github.com/dtman-gif/viewmaxxing/releases/latest"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden rounded-lg border border-white/10 px-3 py-1.5 text-[11px] font-bold text-gray-300 transition hover:border-magenta/40 hover:text-white focus:outline-none focus:ring-2 focus:ring-magenta/70 sm:inline-flex"
          >
            Latest release
          </a>
          <button
            type="button"
            onClick={dismiss}
            className="rounded-md p-1 text-gray-500 transition hover:bg-white/10 hover:text-white focus:outline-none focus:ring-2 focus:ring-magenta/70"
            aria-label="Dismiss Windows beta banner"
            title="Dismiss"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
