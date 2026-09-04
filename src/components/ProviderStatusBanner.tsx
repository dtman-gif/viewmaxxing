import React from 'react';
import { isProviderHealthStale, ProviderHealthSnapshot } from '../services/providerHealthService';

interface ProviderStatusBannerProps {
  health: ProviderHealthSnapshot;
  onOpenStatus: () => void;
}

export const ProviderStatusBanner: React.FC<ProviderStatusBannerProps> = ({ health, onOpenStatus }) => {
  const isNetworkIncident = health.incident.scope === 'provider-network';
  const hasBackup = Boolean(health.approvedFallback);
  const isRuntimePolicyIncident = health.incident.reason === 'runtime-policy';
  const isCanaryObservation = health.alertLevel === 'observe';
  const isStale = isProviderHealthStale(health);
  const isDegraded = isCanaryObservation || isNetworkIncident || isRuntimePolicyIncident
    || (health.status === 'healthy' && health.legacyStatus !== 'healthy' && hasBackup);

  if (!isDegraded) return null;

  const isDown = health.alertLevel === 'page' && health.status === 'down';
  const title = isCanaryObservation
    ? 'One canary title needs review'
    : isDown
    ? health.incident.reason === 'runtime-policy'
      ? 'Playback routes are temporarily under review'
      : health.incident.reason === 'user-failures'
        ? 'Playback issues are being investigated'
        : 'Playback routes are temporarily rate-limited'
    : 'Backup playback route active';
  const baseMessage = isCanaryObservation
    ? `No approved route was confirmed for ${health.canary.title} S${health.canary.season} E${health.canary.episode}. This is a canary observation, not proof that the catalog or app is down.`
    : isDown
    ? health.incident.reason === 'runtime-policy'
      ? 'The catalog is still available. This provider route is disabled until it passes the native playback checks again.'
      : health.incident.reason === 'user-failures'
        ? 'The catalog is still available. Recent native playback failures were detected and approved routes are being rechecked.'
        : 'The catalog is still available. Approved playback will retry automatically when the provider edge cools down.'
    : health.incident.reason === 'user-failures'
      ? 'Some viewers are reporting native playback failures. The app is using an approved fallback where available.'
      : 'Some primary routes are recovering. The app is using an approved native fallback where available.';
  const freshnessMessage = isStale ? ' This is the last known provider result; open status to refresh.' : '';
  const retryMessage = health.incident.retryAfterSeconds && health.incident.retryAfterSeconds > 0
    ? ` Next retry in about ${health.incident.retryAfterSeconds}s.`
    : '';
  const message = `${baseMessage}${freshnessMessage}${retryMessage}`;

  return (
    <div
      role={isDown ? 'alert' : 'status'}
      className={`mx-4 mt-3 flex items-center gap-3 rounded-2xl border px-4 py-3 shadow-lg sm:mx-6 lg:mx-8 ${
        isDown
          ? 'border-amber-400/25 bg-amber-950/35 shadow-amber-950/20'
          : 'border-cyan/20 bg-cyan-950/20 shadow-cyan-950/15'
      }`}
    >
      <span className={`relative flex h-2.5 w-2.5 shrink-0 ${isDown ? 'text-amber-300' : isCanaryObservation ? 'text-amber-300' : 'text-cyan'}`}>
        {isDown && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-50" />}
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-current" />
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-xs font-extrabold tracking-wide ${isDown || isCanaryObservation ? 'text-amber-200' : 'text-cyan'}`}>{title}</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-gray-400">{message}</p>
      </div>
      <span className={`hidden shrink-0 rounded-full border px-2 py-1 text-[9px] font-mono font-bold uppercase tracking-wider sm:inline-flex ${
        isDown || isCanaryObservation
          ? 'border-amber-400/25 bg-amber-400/10 text-amber-200'
          : 'border-cyan/20 bg-cyan/10 text-cyan'
      }`}>
        {isCanaryObservation ? 'Canary only' : hasBackup ? `Native ${health.approvedFallback} ready` : 'Retrying automatically'}
      </span>
      <button
        type="button"
        onClick={onOpenStatus}
        className="shrink-0 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-[10px] font-bold text-gray-300 transition hover:border-cyan/40 hover:text-white focus:outline-none focus:ring-2 focus:ring-cyan/50"
      >
        View status
      </button>
    </div>
  );
};
