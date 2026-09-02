export const VIDNEST_PROVIDER_ROUTES = {
  lamda: { movie: 'allmovies', tv: 'allmovies' },
  // VidNest moved Prime from the old HollyMovieHD handler to VidRock. Keep
  // this mapping in one place so the relay and health canary cannot drift.
  prime: { movie: 'vidrock', tv: 'vidrock' },
  moviebox: { movie: 'moviebox', tv: 'moviebox' },
  videasy: { movie: 'videasy', tv: 'videasy' },
  zeta: { movie: 'nextgencloudfabric', tv: 'nextgencloudfabric' },
  // Catflix/Buzz exposes the same English-catalog HLS contract as Zeta, but
  // on a separate upstream route. Keep it explicit so the relay, fallback
  // chain, and canary cannot drift apart.
  catflix: { movie: 'buzz', tv: 'buzz' },
} as const;

export type VidNestProviderId = keyof typeof VIDNEST_PROVIDER_ROUTES;
