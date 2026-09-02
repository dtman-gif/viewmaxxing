import { useEffect, useMemo, useState } from 'react';
import { MediaItem } from '../types/media';
import { ProviderHealthSnapshot } from '../services/providerHealthService';
import {
  getTitlePlaybackStatus,
  PlaybackStatus,
  TitlePlaybackStatus,
} from '../services/mediaStatusService';

interface PlaybackStatusPanelProps {
  items: MediaItem[];
  providerHealth: ProviderHealthSnapshot | null;
  revision: number;
  onClose: () => void;
}

const STATUS_ORDER: Record<PlaybackStatus, number> = {
  unavailable: 0,
  degraded: 1,
  'not-checked': 2,
  verified: 3,
};

const STATUS_STYLES: Record<PlaybackStatus, string> = {
  verified: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-200',
  degraded: 'border-amber-400/25 bg-amber-400/10 text-amber-200',
  unavailable: 'border-rose-400/25 bg-rose-400/10 text-rose-200',
  'not-checked': 'border-slate-400/20 bg-slate-400/10 text-slate-300',
};

function formatCheckedAt(value: string | undefined): string {
  if (!value) return 'not available';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'not available';
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function StatusChip({ status, label }: { status: PlaybackStatus; label: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-bold uppercase tracking-wider ${STATUS_STYLES[status]}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {label}
    </span>
  );
}

function TitleRow({ title, expanded, onToggle }: { title: TitlePlaybackStatus; expanded: boolean; onToggle: () => void }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-black/20">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="flex w-full items-start gap-3 p-3 text-left transition hover:bg-white/[0.04] focus:outline-none focus:ring-2 focus:ring-magenta/60"
      >
        <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-sm" aria-hidden="true">
          {title.item.kind === 'Movie' ? '🎬' : title.item.kind === 'Anime' ? '⚔️' : '📺'}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-bold text-white">{title.item.title}</span>
            <span className="text-[10px] font-mono uppercase tracking-wider text-gray-500">{title.item.kind}</span>
          </span>
          <span className="mt-1 block text-[11px] leading-relaxed text-gray-400">{title.message}</span>
          {title.totalEpisodes > 0 && (
            <span className="mt-1 block text-[10px] font-mono text-gray-500">
              {title.checkedEpisodes}/{title.totalEpisodes} checked · {title.verifiedEpisodes} verified · {title.unavailableEpisodes} unavailable
            </span>
          )}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-2">
          <StatusChip status={title.status} label={title.label} />
          <span className="text-xs text-gray-500" aria-hidden="true">{expanded ? '−' : '+'}</span>
        </span>
      </button>

      {expanded && title.episodes.length > 0 && (
        <div className="border-t border-white/[0.08] bg-black/15 px-3 py-2">
          {title.episodes.map(episode => (
            <div key={`${episode.seasonNumber}:${episode.episodeNumber}`} className="flex items-start gap-3 border-b border-white/[0.06] py-2 last:border-b-0">
              <span className="w-16 shrink-0 pt-0.5 text-[10px] font-mono text-gray-500">
                S{episode.seasonNumber} · E{episode.episodeNumber}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold text-gray-200">{episode.episode.title}</span>
                <span className="mt-0.5 block text-[10px] leading-relaxed text-gray-500">{episode.message}</span>
                {episode.evidence?.provider && (
                  <span className="mt-0.5 block text-[10px] font-mono text-gray-600">
                    {episode.evidence.provider}
                    {episode.evidence.durationSeconds ? ` · ${Math.round(episode.evidence.durationSeconds)}s` : ''}
                    {` · checked ${formatCheckedAt(episode.evidence.checkedAt)}`}
                  </span>
                )}
              </span>
              <StatusChip status={episode.status} label={episode.label} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function PlaybackStatusPanel({ items, providerHealth, revision, onClose }: PlaybackStatusPanelProps) {
  const [query, setQuery] = useState('');
  const [expandedTitleId, setExpandedTitleId] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const titles = useMemo(() => items
    .map(getTitlePlaybackStatus)
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.item.title.localeCompare(b.item.title)), [items, refreshToken, revision]);
  const filteredTitles = titles.filter(title => title.item.title.toLowerCase().includes(query.trim().toLowerCase()));
  const counts = titles.reduce<Record<PlaybackStatus, number>>((total, title) => {
    total[title.status] += 1;
    return total;
  }, { verified: 0, degraded: 0, unavailable: 0, 'not-checked': 0 });

  return (
    <div className="fixed inset-0 z-[60] flex items-stretch justify-end bg-black/65 p-0 backdrop-blur-sm sm:p-4" role="dialog" aria-modal="true" aria-labelledby="playback-status-title">
      <section className="flex h-full w-full max-w-2xl flex-col overflow-hidden border-l border-magenta/25 bg-[#0b0b16] shadow-2xl shadow-black/60 sm:rounded-3xl sm:border">
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-white/[0.08] bg-gradient-to-r from-magenta/[0.12] via-transparent to-cyan/[0.08] px-4 py-4 sm:px-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-magenta/25 bg-magenta/10 text-magenta" aria-hidden="true">◉</span>
              <h2 id="playback-status-title" className="font-display text-lg font-extrabold text-white">Playback status</h2>
            </div>
            <p className="mt-2 max-w-xl text-xs leading-relaxed text-gray-400">
              A title becomes Verified only after this browser confirms identity, duration, a rendered frame, and forward progress. Unplayed episodes stay Not checked instead of being guessed.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setRefreshToken(value => value + 1)}
              className="rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-[11px] font-bold text-gray-300 transition hover:border-cyan/40 hover:text-white focus:outline-none focus:ring-2 focus:ring-cyan/50"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close playback status"
              className="rounded-xl border border-white/[0.1] p-2 text-gray-400 transition hover:bg-white/[0.06] hover:text-white focus:outline-none focus:ring-2 focus:ring-magenta/50"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </header>

        <div className="shrink-0 space-y-3 border-b border-white/[0.08] px-4 py-3 sm:px-6">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.06] p-2.5">
              <p className="text-lg font-extrabold text-emerald-200">{counts.verified}</p>
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-200/70">Verified</p>
            </div>
            <div className="rounded-xl border border-amber-400/20 bg-amber-400/[0.06] p-2.5">
              <p className="text-lg font-extrabold text-amber-200">{counts.degraded}</p>
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-200/70">Review</p>
            </div>
            <div className="rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-2.5">
              <p className="text-lg font-extrabold text-rose-200">{counts.unavailable}</p>
              <p className="text-[10px] font-bold uppercase tracking-wider text-rose-200/70">Unavailable</p>
            </div>
            <div className="rounded-xl border border-slate-400/15 bg-slate-400/[0.05] p-2.5">
              <p className="text-lg font-extrabold text-slate-200">{counts['not-checked']}</p>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-300/70">Not checked</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-black/20 px-3 py-2 text-[10px] text-gray-500">
            <span>
              Provider pulse: <strong className={providerHealth?.status === 'healthy' ? 'text-emerald-300' : 'text-amber-300'}>{providerHealth ? (providerHealth.status === 'healthy' ? 'Healthy' : 'Review') : 'No recent result'}</strong>
            </span>
            <span>{providerHealth ? `checked ${formatCheckedAt(providerHealth.checkedAt)}` : 'Episode checks run when you play them'}</span>
          </div>

          <label className="relative block">
            <span className="sr-only">Search playback statuses</span>
            <input
              type="search"
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Search titles..."
              className="w-full rounded-xl border border-white/[0.1] bg-black/30 px-3 py-2.5 text-xs text-white placeholder-gray-600 outline-none transition focus:border-magenta/60 focus:ring-2 focus:ring-magenta/20"
            />
          </label>
        </div>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-4 sm:px-6">
          {filteredTitles.length === 0 ? (
            <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-6 text-center text-xs text-gray-500">
              No titles match that search.
            </div>
          ) : filteredTitles.map(title => (
            <TitleRow
              key={title.item.id}
              title={title}
              expanded={expandedTitleId === title.item.id}
              onToggle={() => setExpandedTitleId(previous => previous === title.item.id ? null : title.item.id)}
            />
          ))}
        </div>

        <footer className="shrink-0 border-t border-white/[0.08] px-4 py-3 text-[10px] leading-relaxed text-gray-500 sm:px-6">
          Status is maintained locally in this browser. The provider pulse refreshes periodically; the app does not crawl every episode in the background or create a new server bill. Failed playback is retried through the approved resolver paths before it is recorded here.
        </footer>
      </section>
    </div>
  );
}
