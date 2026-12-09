export const VIDNEST_PROVIDER_ROUTES = {
  catflix: { movie: 'yflix', tv: 'yflix' },
  zeta: { movie: 'nextgencloudfabric', tv: 'nextgencloudfabric' },
  lamda: { movie: 'ophim', tv: 'ophim' },
  delta: { movie: 'allmovies', tv: 'allmovies' },
  filxer: { movie: 'rogflix', tv: 'rogflix' },
  prime: { movie: 'rpmvid', tv: 'rpmvid' },
  flixhq: { movie: 'flixhq', tv: 'flixhq' },
  moviebox: { movie: 'moviebox', tv: 'moviebox' },
  videasy: { movie: 'videasy', tv: 'videasy' },
} as const;

// These routes rotate independently in the catalog, but they currently share
// the same resolver/egress edge. Keep the failure domain explicit so health,
// UI messaging, and future route additions do not mistake six aliases for
// six independent fallbacks.
export const VIDNEST_PROVIDER_FAILURE_DOMAIN = 'vidnest-resolver-egress' as const;

export type VidNestProviderId = keyof typeof VIDNEST_PROVIDER_ROUTES;

// This is the one place where an approved movie/TV adapter is registered.
// Consumers still apply their own identity, language, duration, media, and
// playhead gates; this list only prevents route support from drifting between
// the Worker and the browser resolver.
export const VIDNEST_MOVIE_TV_PROVIDER_IDS = [
  'catflix',
  'zeta',
  'lamda',
  'delta',
  'filxer',
  'prime',
  'flixhq',
  'moviebox',
  'videasy',
] as const satisfies readonly VidNestProviderId[];

// Health remains deliberately narrower than route support. These adapters
// are the current bounded canary set, not a claim that every route is an
// independent upstream failure domain.
export const VIDNEST_HEALTH_PROVIDER_IDS = [
  'lamda',
  'flixhq',
  'prime',
  'moviebox',
  'videasy',
  'zeta',
  'catflix',
] as const satisfies readonly VidNestProviderId[];
