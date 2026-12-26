import { useEffect, useMemo, useState } from 'react';
import {
  getLastPlaybackDiagnostics,
  PLAYBACK_DIAGNOSTICS_EVENT,
  PlaybackDiagnostics,
  PlaybackFailureCategory,
} from '../services/directPlaybackService';

const FAILURE_CATEGORIES: PlaybackFailureCategory[] = [
  'timeout',
  'relay_allowlist_blocked',
  'episode_not_found',
  'upstream_http_error',
  'hls_manifest_error',
];

type SafeAttempt = {
  provider: string;
  elapsedMs: number;
  outcome: 'success' | 'failed';
  failureCategory: PlaybackFailureCategory | null;
};

type SafeDiagnostics = {
  attempts: SafeAttempt[];
};

function providerLabel(provider: string): string {
  const labels: Record<string, string> = {
    flixhq: 'FlixHQ',
    catflix: 'Catflix',
    bluevod: 'Blue VOD',
    vidnest: 'VidNest',
    gogoanime: 'Gogoanime',
    aniwave: 'Aniwave',
    megaflix: 'MegaFlix',
  };
  return labels[provider.toLowerCase()] || provider.replace(/[-_]+/g, ' ');
}

function safeCategory(value: unknown): PlaybackFailureCategory | null {
  return typeof value === 'string' && FAILURE_CATEGORIES.includes(value as PlaybackFailureCategory)
    ? value as PlaybackFailureCategory
    : null;
}

function sanitizeDiagnostics(value: PlaybackDiagnostics | null | undefined): SafeDiagnostics | null {
  if (!value || !Array.isArray(value.attempts)) return null;
  return {
    attempts: value.attempts.map(attempt => ({
      provider: providerLabel(String(attempt.provider || 'unknown')),
      elapsedMs: Number.isFinite(attempt.elapsedMs) ? Math.max(0, Math.round(attempt.elapsedMs)) : 0,
      outcome: attempt.outcome === 'success' ? 'success' : 'failed',
      failureCategory: safeCategory(attempt.failureCategory),
    })),
  };
}

async function copyText(value: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fall through to the older local textarea path.
    }
  }

  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

export function PlaybackDiagnosticsPanel() {
  const [diagnostics, setDiagnostics] = useState<SafeDiagnostics | null>(() =>
    sanitizeDiagnostics(getLastPlaybackDiagnostics()),
  );
  const [expanded, setExpanded] = useState(false);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    const handleDiagnostics = (event: Event) => {
      const detail = event instanceof CustomEvent
        ? event.detail as PlaybackDiagnostics | undefined
        : undefined;
      setDiagnostics(sanitizeDiagnostics(detail || getLastPlaybackDiagnostics()));
    };
    window.addEventListener(PLAYBACK_DIAGNOSTICS_EVENT, handleDiagnostics);
    return () => window.removeEventListener(PLAYBACK_DIAGNOSTICS_EVENT, handleDiagnostics);
  }, []);

  const debugInfo = useMemo(
    () => JSON.stringify({ attempts: diagnostics?.attempts || [] }, null, 2),
    [diagnostics],
  );

  if (!diagnostics || diagnostics.attempts.length === 0) return null;

  const handleCopy = async () => {
    const didCopy = await copyText(debugInfo);
    setCopyStatus(didCopy ? 'copied' : 'failed');
    if (!didCopy) setExpanded(true);
    window.setTimeout(() => setCopyStatus('idle'), 3000);
  };

  return (
    <div className="mt-4 rounded-xl border border-white/10 bg-black/30 text-left">
      <div className="flex items-center justify-between gap-3 px-3 py-2">
        <button
          type="button"
          onClick={() => setExpanded(value => !value)}
          aria-expanded={expanded}
          aria-controls="viewmaxxing-playback-diagnostics"
          className="flex min-w-0 items-center gap-2 text-xs font-bold text-gray-200 transition hover:text-white focus:outline-none focus:ring-2 focus:ring-magenta/60"
        >
          <span aria-hidden="true" className="text-magenta">{expanded ? '−' : '+'}</span>
          <span>Diagnostics</span>
          <span className="font-mono text-[10px] font-normal text-gray-500">
            {diagnostics.attempts.length} route attempt{diagnostics.attempts.length === 1 ? '' : 's'}
          </span>
        </button>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="shrink-0 rounded-lg border border-white/10 px-2.5 py-1.5 text-[10px] font-bold text-gray-300 transition hover:border-magenta/50 hover:text-white focus:outline-none focus:ring-2 focus:ring-magenta/60"
        >
          {copyStatus === 'copied' ? 'Copied' : copyStatus === 'failed' ? 'Copy failed · Retry' : 'Copy debug info'}
        </button>
      </div>

      {expanded && (
        <div
          id="viewmaxxing-playback-diagnostics"
          role="region"
          aria-label="Playback diagnostics"
          data-playback-diagnostics="expanded"
          className="border-t border-white/10 px-3 py-2.5"
        >
          <p className="sr-only">Exact local playback failure categories are listed below.</p>
          <div className="space-y-1.5 font-mono text-[10px] leading-relaxed text-gray-300">
            {diagnostics.attempts.map((attempt, index) => (
              <div
                key={`${attempt.provider}-${index}`}
                data-failure-category={attempt.failureCategory || undefined}
                className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-0.5"
              >
                <span className="truncate text-gray-100">{attempt.provider}</span>
                <span className="text-gray-400">{attempt.elapsedMs} ms</span>
                <span className={attempt.outcome === 'success' ? 'text-emerald-300' : 'text-yellow-300'}>
                  {attempt.outcome}
                </span>
                <span className="col-span-3 text-gray-500">
                  Category: <strong className="font-bold text-yellow-200">{attempt.failureCategory || 'not classified'}</strong>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
