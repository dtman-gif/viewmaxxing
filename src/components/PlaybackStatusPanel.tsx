import { useEffect, useMemo, useState } from 'react';
import { MediaItem } from '../types/media';
import {
  getProviderHealthAgeMs,
  isProviderHealthStale,
  ProviderHealthSnapshot,
} from '../services/providerHealthService';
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
  onRefreshProviderHealth: () => void;
  isRefreshingProviderHealth: boolean;
  providerHealthReadFailed: boolean;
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

function formatHealthAge(ageMs: number | null): string {
  if (ageMs === null) return 'age unknown';
  if (ageMs < 60_000) return 'just now';
  const minutes = Math.floor(ageMs / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function titleEpisodeSummary(title: TitlePlaybackStatus): string | null {
  if (title.totalEpisodes === 0) return null;
  const parts = [
    `${title.checkedEpisodes}/${title.totalEpisodes} checked here`,
    `${title.verifiedEpisodes} verified`,
  ];
  if (title.degradedEpisodes > 0) parts.push(`${title.degradedEpisodes} review`);
  if (title.unavailableEpisodes > 0) parts.push(`${title.unavailableEpisodes} unavailable`);
  if (title.catalogUnavailableEpisodes > 0) parts.push(`${title.catalogUnavailableEpisodes} blocked`);
  if (title.notCheckedEpisodes > 0) parts.push(`${title.notCheckedEpisodes} not checked`);
  return parts.join(' · ');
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
  const episodeSummary = titleEpisodeSummary(title);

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
          {episodeSummary && (
            <span className="mt-1 block text-[10px] font-mono text-gray-500">
              {episodeSummary}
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
                <span className="mt-0.5 block text-[10px] font-semibold text-gray-600">
                  {episode.evidence
                    ? episode.status === 'unavailable' ? 'Browser check · current catalog block' : 'Browser check'
                    : episode.status === 'unavailable' ? 'Catalog policy · not played here' : 'No browser check recorded yet'}
                </span>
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

export function PlaybackStatusPanel({
  items,
  providerHealth,
  revision,
  onClose,
  onRefreshProviderHealth,
  isRefreshingProviderHealth,
  providerHealthReadFailed,
}: PlaybackStatusPanelProps) {
  const [query, setQuery] = useState('');
  const [expandedTitleId, setExpandedTitleId] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const titles = useMemo(() => items
    .map(getTitlePlaybackStatus)
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.item.title.localeCompare(b.item.title)), [items, refreshToken, revision]);
  const filteredTitles = titles.filter(title => title.item.title.toLowerCase().includes(query.trim().toLowerCase()));
  const counts = titles.reduce<Record<PlaybackStatus, number>>((total, title) => {
    total[title.status] += 1;
    return total;
  }, { verified: 0, degraded: 0, unavailable: 0, 'not-checked': 0 });
  const providerHealthAgeMs = providerHealth ? getProviderHealthAgeMs(providerHealth, now) : null;
  const providerHealthIsStale = !providerHealth || isProviderHealthStale(providerHealth, now);
  const providerPulseBaseLabel = !providerHealth
    ? 'No recent result'
    : providerHealth.alertLevel === 'page'
      ? 'Down · no approved route'
      : providerHealth.alertLevel === 'observe'
        ? 'Review · canary only'
        : providerHealth.status === 'healthy'
          ? providerHealth.legacyStatus === 'healthy' ? 'Healthy' : 'Healthy · fallback active'
          : 'Review';
  const providerPulseLabel = providerHealth && providerHealthIsStale
    ? `${providerPulseBaseLabel} · last known`
    : providerPulseBaseLabel;
  const providerPulseClass = providerHealthIsStale || providerHealth?.alertLevel === 'page'
    ? 'text-amber-300'
    : providerHealth?.alertLevel === 'observe'
      ? 'text-amber-300'
      : 'text-emerald-300';
  const providerCanaryLabel = providerHealth
    ? `${providerHealth.canary.title} S${providerHealth.canary.season} · E${providerHealth.canary.episode}`
    : 'Episode checks run when you play them';
  const providerRouteLabel = providerHealth?.approvedFallback
    ? `approved ${providerHealth.approvedFallback} fallback`
    : providerHealth ? 'no approved fallback confirmed' : '';
  const providerCoverageLabel = providerHealth
    ? `${providerHealth.routeCoverage.approved}/${providerHealth.routeCoverage.total} routes approved`
    : '';
  const providerCheckedLabel = providerHealth
    ? `${providerRouteLabel} · ${providerCoverageLabel} · checked ${formatHealthAge(providerHealthAgeMs)} (${formatCheckedAt(providerHealth.checkedAt)})`
    : providerCanaryLabel;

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
              Verified is earned, not inferred. This browser must confirm identity, a plausible duration, a rendered frame, and forward progress. Unplayed episodes remain Not checked.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setRefreshToken(value => value + 1);
                onRefreshProviderHealth();
              }}
              disabled={isRefreshingProviderHealth}
              aria-label="Refresh provider health and local playback status"
              className="rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-[11px] font-bold text-gray-300 transition hover:border-cyan/40 hover:text-white focus:outline-none focus:ring-2 focus:ring-cyan/50 disabled:cursor-wait disabled:opacity-60"
            >
              {isRefreshingProviderHealth ? 'Checking provider...' : 'Refresh provider check'}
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
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-gray-500">
            <span>Title-level summary · {titles.length} titles</span>
            <span className="rounded-full border border-cyan/20 bg-cyan/10 px-2 py-1 font-bold text-cyan">This browser only</span>
          </div>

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

          <div role="note" className="rounded-xl border border-cyan/15 bg-cyan/[0.04] px-3 py-2 text-[10px] leading-relaxed text-gray-400">
            <strong className="text-cyan/90">How to read this:</strong> the tiles count titles, not a catalog-wide crawl. Expand a title to see which episodes have browser evidence, which are catalog-blocked, and which have not been played here.
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-black/20 px-3 py-2 text-[10px] text-gray-500">
            <span className="min-w-0">
              Provider pulse: <strong className={providerPulseClass}>{providerPulseLabel}</strong>
              {providerHealth && <span className="ml-2 text-gray-600">{providerCanaryLabel}</span>}
            </span>
            <span className="text-right">{providerCheckedLabel}</span>
          </div>

          {providerHealthReadFailed && (
            <p className="text-[10px] leading-relaxed text-amber-300/80">
              The latest provider refresh was unavailable. Keeping the last known result; playback is still independent.
            </p>
          )}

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
          Scope: this browser only. Status counts describe titles; episode totals distinguish browser checks from catalog-blocked routes and untested episodes. No background crawl or unreviewed fallback runs here. Failed playback is retried through approved resolver paths before it is recorded.
        </footer>
      </section>
    </div>
  );
}
