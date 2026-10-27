export const VIDNEST_PROVIDER_ROUTES = {
  catflix: { movie: 'yflix', tv: 'yflix' },
  zeta: { movie: 'nextgencloudfabric', tv: 'nextgencloudfabric' },
  lamda: { movie: 'ophim', tv: 'ophim' },
  delta: { movie: 'allmovies', tv: 'allmovies' },
  filxer: { movie: 'rogflix', tv: 'rogflix' },
  prime: { movie: 'rpmvid', tv: 'rpmvid' },
  moviebox: { movie: 'moviebox', tv: 'moviebox' },
  videasy: { movie: 'videasy', tv: 'videasy' },
} as const;

// These routes rotate independently in the catalog, but they currently share
// the same resolver/egress edge. Keep the failure domain explicit so health,
// UI messaging, and future route additions do not mistake six aliases for
// six independent fallbacks.
export const VIDNEST_PROVIDER_FAILURE_DOMAIN = 'vidnest-resolver-egress' as const;

export type VidNestProviderId = keyof typeof VIDNEST_PROVIDER_ROUTES;
