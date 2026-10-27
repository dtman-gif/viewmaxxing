import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MediaItem, MediaKind } from '../types/media';
import {
  formatEpisodeLabel,
  formatMediaKind,
  formatPlaybackEvidenceAge,
  formatPlaybackProofState,
  getPlaybackReport,
  PlaybackState,
  PlaybackTitleReport,
} from '../services/playbackStatusService';
import {
  formatProviderHealthAge,
  getProviderCanaryLabel,
  getProviderCanaryScopeLabel,
  getProviderDisplayName,
  getProviderIncidentLabel,
  getProviderHealthReason,
  getProviderHealthState,
  getProviderNativeProofLabel,
  getProviderRouteCoverageLabel,
  getProviderRouteDetail,
  isProviderHealthStale,
  ProviderHealthSnapshot,
} from '../services/providerHealthService';

interface PlaybackStatusPanelProps {
  items: MediaItem[];
  providerHealth: ProviderHealthSnapshot | null;
  providerHealthError: string | null;
  isRefreshingProviderHealth: boolean;
  revision: number;
  onRefreshProviderHealth: () => void;
  onClose: () => void;
}

type KindFilter = 'All' | 'Shows' | 'Movies' | 'Anime';
type ViewMode = 'issues' | 'all';

const stateCopy: Record<PlaybackState, { label: string; description: string; classes: string }> = {
  down: {
    label: 'Down now',
    description: 'Playback is unavailable for the affected title or episode.',
    classes: 'border-rose-300/25 bg-rose-300/[0.08] text-rose-100',
  },
  limited: {
    label: 'Limited',
    description: 'A route is restricted, degraded, or not safe to use yet.',
    classes: 'border-amber-200/25 bg-amber-200/[0.08] text-amber-100',
  },
  clear: {
    label: 'Not recently tested',
    description: 'No catalog block or recent browser failure is recorded; this is not a fresh native playback pass.',
    classes: 'border-cyan/25 bg-cyan/[0.07] text-cyan-100',
  },
};

const kindFilters: { id: KindFilter; label: string }[] = [
  { id: 'All', label: 'Everything' },
  { id: 'Shows', label: 'Shows' },
  { id: 'Movies', label: 'Movies' },
  { id: 'Anime', label: 'Anime' },
];

function matchesKind(kind: MediaKind, filter: KindFilter): boolean {
  if (filter === 'All') return true;
  if (filter === 'Shows') return kind === 'Series';
  if (filter === 'Movies') return kind === 'Movie';
  return kind === 'Anime';
}

function StatusGlyph({ state }: { state: PlaybackState }) {
  if (state === 'down') {
    return <span aria-hidden="true" className="text-base leading-none">×</span>;
  }
  if (state === 'limited') {
    return <span aria-hidden="true" className="text-sm leading-none">!</span>;
  }
  return <span aria-hidden="true" className="text-sm leading-none">✓</span>;
}

function StatePill({ state }: { state: PlaybackState }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold tracking-wide ${stateCopy[state].classes}`}>
      <StatusGlyph state={state} />
      {stateCopy[state].label}
    </span>
  );
}

function ProofPill({ state }: { state: PlaybackTitleReport['proofState'] }) {
  const classes = state === 'verified'
    ? 'border-cyan/25 bg-cyan/[0.07] text-cyan-100'
    : state === 'quarantined'
      ? 'border-rose-300/25 bg-rose-300/[0.08] text-rose-100'
      : 'border-white/[0.12] bg-white/[0.04] text-gray-400';
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-1 text-[9px] font-bold tracking-wide ${classes}`}>
      {formatPlaybackProofState(state)}
    </span>
  );
}

function titleMatchesQuery(title: PlaybackTitleReport, query: string): boolean {
  if (!query.trim()) return true;
  const needle = query.trim().toLowerCase();
  return title.item.title.toLowerCase().includes(needle)
    || title.episodes.some(episode => episode.title.toLowerCase().includes(needle));
}

function TitleReportRow({
  report,
  expanded,
  onToggle,
}: {
  report: PlaybackTitleReport;
  expanded: boolean;
  onToggle: () => void;
}) {
  const affectedEpisodes = report.episodes.filter(episode => episode.state !== 'clear');
  const episodeSummary = report.totalEpisodes > 0
    ? affectedEpisodes.length > 0
      ? `${affectedEpisodes.length} of ${report.totalEpisodes} episode${report.totalEpisodes === 1 ? '' : 's'} affected`
      : `${report.totalEpisodes} episode${report.totalEpisodes === 1 ? '' : 's'} tracked`
    : 'Title-level route';

  return (
    <div className="border-b border-white/[0.07] last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="group flex w-full items-start gap-3 px-1 py-4 text-left transition hover:bg-white/[0.035] sm:gap-4"
      >
        <span className={`mt-1 h-10 w-1 shrink-0 rounded-full ${report.state === 'down' ? 'bg-rose-300' : report.state === 'limited' ? 'bg-amber-200' : 'bg-cyan'}`} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-bold text-white group-hover:text-cyan-50">{report.item.title}</span>
            <span className="text-[10px] font-medium text-gray-500">{formatMediaKind(report.item.kind)}</span>
            <ProofPill state={report.proofState} />
          </span>
          <span className="mt-1 block max-w-xl text-xs leading-relaxed text-gray-300">{report.reason}</span>
          <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-gray-500">
            <span>{episodeSummary}</span>
            <span aria-hidden="true" className="text-gray-700">·</span>
            <span>{expanded ? 'Hide details' : 'See details'}</span>
          </span>
        </span>
        <span className="shrink-0 pt-0.5"><StatePill state={report.state} /></span>
      </button>

      {expanded && (
        <div className="mb-3 ml-4 border-l border-white/[0.1] pl-4 sm:ml-5 sm:pl-5">
          {affectedEpisodes.length > 0 ? (
            <div className="space-y-2">
              {affectedEpisodes.map(episode => (
                <div key={`${episode.seasonNumber}:${episode.episodeNumber}`} className="grid gap-1 rounded-xl bg-black/20 px-3 py-2.5 sm:grid-cols-[5.5rem_1fr_auto] sm:items-center sm:gap-3">
                  <span className="text-[11px] font-bold text-gray-200">{formatEpisodeLabel(episode.seasonNumber, episode.episodeNumber)}</span>
                  <span className="min-w-0 text-xs text-gray-400">{episode.title}: {episode.reason}</span>
                  <span className="text-[10px] text-gray-600">
                    <span className="mr-1.5 text-gray-500">{formatPlaybackProofState(episode.proofState)}</span>
                    {episode.source === 'browser'
                      ? `Browser check · ${formatPlaybackEvidenceAge(episode.checkedAt)}`
                      : 'Catalog rule'}
                    {episode.provider ? ` · ${getProviderDisplayName(episode.provider)}` : ''}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-gray-500">No episode-level issue is currently confirmed for this title.</p>
          )}
        </div>
      )}
    </div>
  );
}

export const PlaybackStatusPanel: React.FC<PlaybackStatusPanelProps> = ({
  items,
  providerHealth,
  providerHealthError,
  isRefreshingProviderHealth,
  revision,
  onRefreshProviderHealth,
  onClose,
}) => {
  const [kindFilter, setKindFilter] = useState<KindFilter>('All');
  const [viewMode, setViewMode] = useState<ViewMode>('issues');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const report = useMemo(() => getPlaybackReport(items), [items, revision]);
  const visibleTitles = report.titles.filter(title =>
    matchesKind(title.item.kind, kindFilter)
      && titleMatchesQuery(title, query)
      && (viewMode === 'all' || title.state !== 'clear'),
  );
  const providerState = providerHealth ? getProviderHealthState(providerHealth) : 'limited';

  useEffect(() => {
    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[60] flex justify-end bg-[#05030b]/75 p-0 backdrop-blur-sm sm:p-4"
      role="presentation"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="playback-status-title"
        aria-describedby="playback-status-description"
        className="flex h-full w-full max-w-2xl flex-col overflow-hidden border-l border-magenta/30 bg-[#0b0815] shadow-2xl shadow-black/60 sm:rounded-[26px] sm:border"
      >
        <div className="h-1 shrink-0 bg-gradient-to-r from-magenta via-fuchsia-500 to-cyan" />

        <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] px-5 pb-5 pt-5 sm:px-7 sm:pt-7">
          <div className="min-w-0">
            <p className="text-[10px] font-bold tracking-[0.18em] text-cyan/80">PLAYBACK PULSE</p>
            <h2 id="playback-status-title" className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">The short version</h2>
            <p id="playback-status-description" className="mt-2 max-w-xl text-xs leading-relaxed text-gray-400 sm:text-sm">
              Confirmed issues only: what is down, what is limited, and why. Native playback proof expires after 24 hours, so “Proof needs refresh” is intentionally different from a fresh pass.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            ref={closeButtonRef}
            aria-label="Close playback status"
            className="shrink-0 rounded-xl border border-white/[0.1] p-2 text-gray-400 transition hover:border-cyan/40 hover:text-white"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 pb-7 sm:px-7">
          <div className="grid grid-cols-3 border-b border-white/[0.08] py-5">
            {([
              ['down', report.downCount, 'Down now'],
              ['limited', report.limitedCount, 'Limited'],
              ['clear', report.clearCount, 'Not recently tested'],
            ] as const).map(([state, count, label]) => (
              <div key={state} className={`border-r border-white/[0.08] px-3 first:pl-0 last:border-r-0 sm:px-5 ${state === 'clear' ? 'last:pr-0' : ''}`}>
                <p className={`font-display text-2xl font-bold ${state === 'down' ? 'text-rose-200' : state === 'limited' ? 'text-amber-100' : 'text-cyan-100'}`}>{count}</p>
                <p className="mt-1 text-[10px] font-bold tracking-wide text-gray-500">{label}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-3 border-b border-white/[0.08] py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {kindFilters.map(filter => (
                <button
                  key={filter.id}
                  type="button"
                  onClick={() => setKindFilter(filter.id)}
                  aria-pressed={kindFilter === filter.id}
                  className={`rounded-full border px-3 py-1.5 text-[10px] font-bold transition ${kindFilter === filter.id ? 'border-magenta/50 bg-magenta/15 text-white' : 'border-white/[0.08] text-gray-500 hover:border-white/20 hover:text-gray-200'}`}
                >
                  {filter.label}
                </button>
              ))}
            </div>
            <div className="flex shrink-0 items-center gap-1 rounded-full border border-white/[0.08] bg-black/20 p-1">
              {([
                ['issues', 'Issues only'],
                ['all', 'All titles'],
              ] as const).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setViewMode(mode)}
                  aria-pressed={viewMode === mode}
                  className={`rounded-full px-2.5 py-1 text-[10px] font-bold transition ${viewMode === mode ? 'bg-white/10 text-white' : 'text-gray-500 hover:text-gray-200'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative mt-5">
            <svg className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m21 21-4.35-4.35m1.35-5.15a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z" />
            </svg>
            <input
              type="search"
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Find a show, movie, or episode"
              aria-label="Find a title in playback status"
              className="w-full rounded-xl border border-white/[0.09] bg-black/20 py-2.5 pl-9 pr-3 text-xs text-white outline-none transition placeholder:text-gray-600 focus:border-cyan/40"
            />
          </div>

          <section className="mt-6" aria-labelledby="status-list-title">
            <div className="mb-2 flex items-end justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold tracking-[0.14em] text-gray-500">CATALOG REPORT</p>
                <h3 id="status-list-title" className="mt-1 font-display text-lg font-bold text-white">
                  {viewMode === 'issues' ? 'Needs attention' : 'All titles'}
                </h3>
              </div>
              <span className="text-[10px] text-gray-600">{visibleTitles.length} shown · {report.titleCount} curated titles</span>
            </div>

            {visibleTitles.length === 0 ? (
              <div className="border-y border-cyan/15 py-8 text-center">
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-cyan/30 bg-cyan/[0.08] text-cyan">✓</div>
                <p className="mt-3 text-sm font-bold text-white">
                  {query.trim()
                    ? 'No title matches that search.'
                    : viewMode === 'all' || kindFilter !== 'All'
                      ? 'No titles match this filter.'
                      : 'No confirmed playback issues here.'}
                </p>
                <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-gray-500">
                  {query.trim()
                    ? 'Try a different title or episode.'
                    : viewMode === 'all' || kindFilter !== 'All'
                      ? 'Try Everything or clear your search.'
                      : 'All titles in this view have no catalog block or recent browser failure.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.07] border-y border-white/[0.08]">
                {visibleTitles.map(title => (
                  <TitleReportRow
                    key={title.item.id}
                    report={title}
                    expanded={expandedId === title.item.id}
                    onToggle={() => setExpandedId(current => current === title.item.id ? null : title.item.id)}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="mt-8 border-t border-white/[0.08] pt-6" aria-labelledby="provider-pulse-title">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold tracking-[0.14em] text-gray-500">UPSTREAM SIGNAL</p>
                <h3 id="provider-pulse-title" className="mt-1 font-display text-lg font-bold text-white">Provider pulse</h3>
              <p className="mt-1 max-w-md text-[11px] leading-relaxed text-gray-500">A {getProviderCanaryScopeLabel(providerHealth).toLowerCase()} route-health check, not a title-by-title native playback scan.</p>
              </div>
              <div className="flex items-center gap-2">
                {providerHealth ? <StatePill state={providerState} /> : <span className="rounded-full border border-amber-200/20 bg-amber-200/[0.06] px-2.5 py-1 text-[10px] font-bold text-amber-100">No recent pulse</span>}
                <button
                  type="button"
                  onClick={onRefreshProviderHealth}
                  disabled={isRefreshingProviderHealth}
                  className="rounded-xl border border-white/[0.1] px-2.5 py-1.5 text-[10px] font-bold text-gray-300 transition hover:border-cyan/40 hover:text-white disabled:cursor-wait disabled:opacity-50"
                >
                  {isRefreshingProviderHealth ? 'Checking...' : 'Check again'}
                </button>
              </div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-gray-300">{getProviderHealthReason(providerHealth)}</p>
            {providerHealthError && (
              <p className="mt-2 rounded-xl border border-amber-200/15 bg-amber-200/[0.05] px-3 py-2 text-[11px] leading-relaxed text-amber-100">
                The latest pulse could not be refreshed: {providerHealthError} The title report above is still based on confirmed catalog and browser evidence.
              </p>
            )}

            <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-xl border border-white/[0.07] bg-black/15 px-3 py-2.5">
                <p className="text-[10px] text-gray-600">Last pulse</p>
                <p className="mt-1 text-xs font-bold text-gray-300">{formatProviderHealthAge(providerHealth)}</p>
              </div>
              <div className="rounded-xl border border-white/[0.07] bg-black/15 px-3 py-2.5">
                <p className="text-[10px] text-gray-600">Canary</p>
                <p className="mt-1 truncate text-xs font-bold text-gray-300">{getProviderCanaryLabel(providerHealth)}</p>
              </div>
              <div className="rounded-xl border border-white/[0.07] bg-black/15 px-3 py-2.5">
                <p className="text-[10px] text-gray-600">Route coverage</p>
                <p className="mt-1 text-xs font-bold text-gray-300">{getProviderRouteCoverageLabel(providerHealth)}</p>
              </div>
              <div className="rounded-xl border border-white/[0.07] bg-black/15 px-3 py-2.5">
                <p className="text-[10px] text-gray-600">Native proof</p>
                <p className="mt-1 text-xs font-bold text-gray-300">{getProviderNativeProofLabel(providerHealth)}</p>
              </div>
              <div className="rounded-xl border border-white/[0.07] bg-black/15 px-3 py-2.5 lg:col-span-1">
                <p className="text-[10px] text-gray-600">Incident identity</p>
                <p className="mt-1 truncate text-xs font-bold text-gray-300" title={providerHealth?.incident.fingerprint || undefined}>{getProviderIncidentLabel(providerHealth)}</p>
              </div>
            </div>

            {providerHealth && isProviderHealthStale(providerHealth) && (
              <p className="mt-3 text-[11px] text-amber-100/80">This pulse is stale. Refresh it before treating the upstream signal as current.</p>
            )}

            {providerHealth && providerHealth.providers.length > 0 && (
              <details className="mt-4 rounded-xl border border-white/[0.07] bg-black/15 px-3 py-2.5">
                <summary className="cursor-pointer text-[11px] font-bold text-gray-400 hover:text-white">Show route detail</summary>
                <div className="mt-3 space-y-2 border-t border-white/[0.07] pt-3">
                  {providerHealth.providers.map(provider => (
                    <div key={provider.id} className="flex items-start justify-between gap-3 text-[11px]">
                      <span className="text-gray-400">{getProviderDisplayName(provider.id)}</span>
                      <span className={provider.ok ? 'text-cyan-100' : 'text-rose-100'}>{getProviderRouteDetail(provider)}</span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </section>

          <p className="mt-7 border-t border-white/[0.08] pt-4 text-[11px] leading-relaxed text-gray-600">
            This report covers the curated catalog. Live discovery cards stay outside it until they are part of that catalog. The site records a title as down only when the catalog or a recent browser playback report gives us a concrete reason; it is not a background crawl of every provider route.
          </p>
        </div>
      </aside>
    </div>
  );
};
