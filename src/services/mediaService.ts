import { MediaItem, StreamServer, Season, Episode } from '../types/media';

export const STREAM_SERVERS: StreamServer[] = [
  {
    id: 'vidlink',
    name: 'VidLink Pro (Fast HD)',
    getEmbedUrl: (item, season = 1, episode = 1) => {
      const tmdb = item.tmdbId || '37854'; // Fallback TMDB id
      if (item.kind === 'Movie') {
        return `https://vidlink.pro/movie/${tmdb}`;
      }
      return `https://vidlink.pro/tv/${tmdb}/${season}/${episode}`;
    },
  },
  {
    id: 'vidfast',
    name: 'VidFast (No Ads)',
    getEmbedUrl: (item, season = 1, episode = 1) => {
      const tmdb = item.tmdbId || '37854';
      if (item.kind === 'Movie') {
        return `https://vidfast.pro/movie/${tmdb}`;
      }
      return `https://vidfast.pro/tv/${tmdb}/${season}/${episode}`;
    },
  },
  {
    id: 'vidsrc',
    name: 'VidSrc Direct',
    getEmbedUrl: (item, season = 1, episode = 1) => {
      const imdb = item.imdbId || 'tt0944947';
      if (item.kind === 'Movie') {
        return `https://vidsrc.mov/embed/movie/${imdb}`;
      }
      return `https://vidsrc.mov/embed/tv/${imdb}/${season}/${episode}`;
    },
  },
  {
    id: 'multiembed',
    name: 'MultiEmbed Mirror',
    getEmbedUrl: (item, season = 1, episode = 1) => {
      const imdb = item.imdbId || 'tt0944947';
      if (item.kind === 'Movie') {
        return `https://multiembed.mov/?video_id=${imdb}&tmdb=0`;
      }
      return `https://multiembed.mov/?video_id=${imdb}&tmdb=0&s=${season}&e=${episode}`;
    },
  },
];

// Helper to generate realistic episode data for multi-season TV shows
function generateSeasons(showTitle: string, seasonConfigs: { season: number; epCount: number }[]): Season[] {
  return seasonConfigs.map(({ season, epCount }) => {
    const episodes: Episode[] = Array.from({ length: epCount }, (_, i) => {
      const epNum = i + 1;
      return {
        id: `s${season}e${epNum}`,
        seasonNumber: season,
        episodeNumber: epNum,
        title: `Episode ${epNum}`,
        synopsis: `Season ${season}, Episode ${epNum} of ${showTitle}.`,
        runtimeSeconds: 1440 + (epNum * 37) % 600, // ~24-34 mins
      };
    });

    return {
      seasonNumber: season,
      title: `Season ${season}`,
      episodeCount: epCount,
      episodes,
    };
  });
}

export const CATALOG: MediaItem[] = [
  {
    id: 'rick-and-morty',
    imdbId: 'tt2861424',
    tmdbId: '60625',
    title: 'Rick and Morty',
    kind: 'Series',
    year: 2013,
    rating: 9.1,
    poster: 'https://m.media-amazon.com/images/M/MV5BZjRjOTFkOTktZWUzMi00YzMyLThkMmYtMjEwNmQyNzliYTNmXkEyXkFqcGc@._V1_FMjpg_UX1000_.jpg',
    backdrop: 'https://images.unsplash.com/photo-1534447677768-be436bb09401?q=80&w=1600&auto=format&fit=crop',
    synopsis: 'An animated series that follows the exploits of a super scientist and his not-so-bright grandson on interdimensional adventures across infinite realities.',
    genres: ['Animation', 'Comedy', 'Sci-Fi'],
    featured: true,
    seasonsCount: 9,
    episodesCount: 91,
    seasons: generateSeasons('Rick and Morty', [
      { season: 1, epCount: 11 },
      { season: 2, epCount: 10 },
      { season: 3, epCount: 10 },
      { season: 4, epCount: 10 },
      { season: 5, epCount: 10 },
      { season: 6, epCount: 10 },
      { season: 7, epCount: 10 },
      { season: 8, epCount: 10 },
      { season: 9, epCount: 10 },
    ]),
  },
  {
    id: 'dune-part-two',
    imdbId: 'tt15239678',
    tmdbId: '693134',
    title: 'Dune: Part Two',
    kind: 'Movie',
    year: 2024,
    rating: 8.5,
    poster: 'https://m.media-amazon.com/images/M/MV5BNjkyMjAyY2QtMzY0Ny00ZWUzLWI3YmQtNmIyMmU2OTc3NjYyXkEyXkFqcGc@._V1_.jpg',
    backdrop: 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?q=80&w=1600&auto=format&fit=crop',
    synopsis: 'Paul Atreides unites with Chani and the Fremen while seeking revenge against the conspirators who destroyed his family.',
    genres: ['Action', 'Adventure', 'Sci-Fi'],
    featured: true,
  },
  {
    id: 'breaking-bad',
    imdbId: 'tt0903747',
    tmdbId: '1396',
    title: 'Breaking Bad',
    kind: 'Series',
    year: 2008,
    rating: 9.5,
    poster: 'https://m.media-amazon.com/images/M/MV5BMzU5ZGYzNmQtMTdhYy00OGRiLTg0NmQtYjVjNzliZTg1ZGE4XkEyXkFqcGc@._V1_.jpg',
    backdrop: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?q=80&w=1600&auto=format&fit=crop',
    synopsis: 'A chemistry teacher diagnosed with inoperable lung cancer turns to manufacturing and selling methamphetamine with a former student in order to secure his family\'s future.',
    genres: ['Crime', 'Drama', 'Thriller'],
    seasonsCount: 5,
    episodesCount: 62,
    seasons: generateSeasons('Breaking Bad', [
      { season: 1, epCount: 7 },
      { season: 2, epCount: 13 },
      { season: 3, epCount: 13 },
      { season: 4, epCount: 13 },
      { season: 5, epCount: 16 },
    ]),
  },
  {
    id: 'stranger-things',
    imdbId: 'tt4574334',
    tmdbId: '66732',
    title: 'Stranger Things',
    kind: 'Series',
    year: 2016,
    rating: 8.7,
    poster: 'https://m.media-amazon.com/images/M/MV5BMjg2NmM0MTEtYWY2Yy00NmFlLTllNTMtMjVkZjEwMGVlNzdjXkEyXkFqcGc@._V1_.jpg',
    backdrop: 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?q=80&w=1600&auto=format&fit=crop',
    synopsis: 'When a young boy vanishes, a small town uncovers a mystery involving secret experiments, terrifying supernatural forces and one strange little girl.',
    genres: ['Drama', 'Fantasy', 'Horror'],
    seasonsCount: 4,
    episodesCount: 34,
    seasons: generateSeasons('Stranger Things', [
      { season: 1, epCount: 8 },
      { season: 2, epCount: 9 },
      { season: 3, epCount: 8 },
      { season: 4, epCount: 9 },
    ]),
  },
  {
    id: 'oppenheimer',
    imdbId: 'tt15398776',
    tmdbId: '872585',
    title: 'Oppenheimer',
    kind: 'Movie',
    year: 2023,
    rating: 8.9,
    poster: 'https://m.media-amazon.com/images/M/MV5BMDBmYTZjNjUtN2M1MS00MTQ2LTk2ODgtNzc2M2QyZGE5NTVjXkEyXkFqcGc@._V1_.jpg',
    backdrop: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?q=80&w=1600&auto=format&fit=crop',
    synopsis: 'The story of American scientist J. Robert Oppenheimer and his role in the development of the atomic bomb.',
    genres: ['Biography', 'Drama', 'History'],
  },
  {
    id: 'attack-on-titan',
    imdbId: 'tt2560140',
    tmdbId: '1429',
    title: 'Attack on Titan',
    kind: 'Anime',
    year: 2013,
    rating: 9.0,
    poster: 'https://m.media-amazon.com/images/M/MV5BMTY5ODk1NzUyMl5BMl5BanBnXkFtZTgwMjUyNjE4MDE@._V1_.jpg',
    backdrop: 'https://images.unsplash.com/photo-1578632767115-351597cf2477?q=80&w=1600&auto=format&fit=crop',
    synopsis: 'After his hometown is destroyed and his mother is killed, young Eren Jaeger vows to cleanse the earth of the giant humanoid Titans that have brought humanity to the brink of extinction.',
    genres: ['Animation', 'Action', 'Adventure'],
    seasonsCount: 4,
    episodesCount: 89,
    seasons: generateSeasons('Attack on Titan', [
      { season: 1, epCount: 25 },
      { season: 2, epCount: 12 },
      { season: 3, epCount: 22 },
      { season: 4, epCount: 30 },
    ]),
  },
  {
    id: 'the-last-of-us',
    imdbId: 'tt14452776',
    tmdbId: '100088',
    title: 'The Last of Us',
    kind: 'Series',
    year: 2023,
    rating: 8.8,
    poster: 'https://m.media-amazon.com/images/M/MV5BZGQ2YzY3YzctZWY1Ni00ZTgwLTk3MjMtMWI2MWQyYTM5YmZhXkEyXkFqcGc@._V1_.jpg',
    backdrop: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?q=80&w=1600&auto=format&fit=crop',
    synopsis: 'After a global pandemic destroys civilization, a hardened survivor takes charge of a 14-year-old girl who may be humanity\'s last hope.',
    genres: ['Action', 'Adventure', 'Drama'],
    seasonsCount: 1,
    episodesCount: 9,
    seasons: generateSeasons('The Last of Us', [
      { season: 1, epCount: 9 },
    ]),
  },
  {
    id: 'spider-man-across-spider-verse',
    imdbId: 'tt9362722',
    tmdbId: '569094',
    title: 'Spider-Man: Across the Spider-Verse',
    kind: 'Movie',
    year: 2023,
    rating: 8.7,
    poster: 'https://m.media-amazon.com/images/M/MV5BMzI0NmVkMjEtYmY4MS00ZDMxLTlkZmEtMzU4MDQxYTMzMjU2XkEyXkFqcGc@._V1_.jpg',
    backdrop: 'https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?q=80&w=1600&auto=format&fit=crop',
    synopsis: 'Miles Morales catapults across the Multiverse, where he encounters a team of Spider-People charged with protecting its very existence.',
    genres: ['Animation', 'Action', 'Adventure'],
  },
];

export function getFeaturedItems(): MediaItem[] {
  return CATALOG.filter(item => item.featured);
}

export function searchCatalog(query: string, category: string = 'All'): MediaItem[] {
  const q = query.toLowerCase().trim();
  return CATALOG.filter(item => {
    const matchesCategory =
      category === 'All' ||
      (category === 'Movies' && item.kind === 'Movie') ||
      (category === 'TV Shows' && item.kind === 'Series') ||
      (category === 'Anime' && item.kind === 'Anime');

    if (!matchesCategory) return false;
    if (!q) return true;

    return (
      item.title.toLowerCase().includes(q) ||
      item.genres.some(g => g.toLowerCase().includes(q)) ||
      item.year.toString().includes(q)
    );
  });
}

export function getMediaById(id: string): MediaItem | undefined {
  return CATALOG.find(item => item.id === id);
}
