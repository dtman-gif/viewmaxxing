import React from 'react';
import { ProviderHealthSnapshot } from '../services/providerHealthService';

interface ProviderStatusBannerProps {
  health: ProviderHealthSnapshot;
}

export const ProviderStatusBanner: React.FC<ProviderStatusBannerProps> = ({ health }) => {
  const isNetworkIncident = health.incident.scope === 'provider-network';
  const hasBackup = Boolean(health.approvedFallback);
  const isDegraded = isNetworkIncident || (health.status === 'healthy' && health.legacyStatus !== 'healthy' && hasBackup);

  if (!isDegraded) return null;

  const isDown = health.status === 'down';
  const title = isDown
    ? 'Playback routes are temporarily rate-limited'
    : 'Backup playback route active';
  const message = isDown
    ? 'The catalog is still available. Approved playback will retry automatically when the provider edge cools down.'
    : 'Some primary routes are recovering. The app is using an approved native fallback where available.';

  return (
    <div
      role={isDown ? 'alert' : 'status'}
      className={`mx-4 mt-3 flex items-center gap-3 rounded-2xl border px-4 py-3 shadow-lg sm:mx-6 lg:mx-8 ${
        isDown
          ? 'border-amber-400/25 bg-amber-950/35 shadow-amber-950/20'
          : 'border-cyan/20 bg-cyan-950/20 shadow-cyan-950/15'
      }`}
    >
      <span className={`relative flex h-2.5 w-2.5 shrink-0 ${isDown ? 'text-amber-300' : 'text-cyan'}`}>
        {isDown && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-50" />}
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-current" />
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-xs font-extrabold tracking-wide ${isDown ? 'text-amber-200' : 'text-cyan'}`}>{title}</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-gray-400">{message}</p>
      </div>
      <span className={`hidden shrink-0 rounded-full border px-2 py-1 text-[9px] font-mono font-bold uppercase tracking-wider sm:inline-flex ${
        isDown
          ? 'border-amber-400/25 bg-amber-400/10 text-amber-200'
          : 'border-cyan/20 bg-cyan/10 text-cyan'
      }`}>
        {hasBackup ? `Native ${health.approvedFallback} ready` : 'Retrying automatically'}
      </span>
    </div>
  );
};
