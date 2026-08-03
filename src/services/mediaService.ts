import { MediaItem, StreamServer, Season, Episode } from '../types/media';

export const STREAM_SERVERS: StreamServer[] = [
  {
    id: 'vidsrc-to',
    name: 'VidSrc.to (Anime & HD Streams)',
    getEmbedUrl: (item, season = 1, episode = 1) => {
      const tmdb = item.tmdbId || '205834';
      if (item.kind === 'Movie') {
        return `https://vidsrc.to/embed/movie/${tmdb}`;
      }
      return `https://vidsrc.to/embed/tv/${tmdb}/${season}/${episode}`;
    },
  },
  {
    id: 'vidsrc-me',
    name: 'VidSrc.me (Anime Sub/Dub Mirror)',
    getEmbedUrl: (item, season = 1, episode = 1) => {
      const tmdb = item.tmdbId || '205834';
      if (item.kind === 'Movie') {
        return `https://vidsrcme.ru/embed/movie?tmdb=${tmdb}`;
      }
      return `https://vidsrcme.ru/embed/tv?tmdb=${tmdb}&season=${season}&episode=${episode}`;
    },
  },
  {
    id: 'vidfast',
    name: 'VidFast (No Ads · Fast)',
    getEmbedUrl: (item, season = 1, episode = 1) => {
      const tmdb = item.tmdbId || '37854';
      if (item.kind === 'Movie') {
        return `https://vidfast.pro/movie/${tmdb}`;
      }
      return `https://vidfast.pro/tv/${tmdb}/${season}/${episode}`;
    },
  },
  {
    id: '2embed',
    name: '2Embed (Anime & Global Mirror)',
    getEmbedUrl: (item, season = 1, episode = 1) => {
      const id = item.imdbId || item.tmdbId || 'tt0816692';
      if (item.kind === 'Movie') {
        return `https://www.2embed.cc/embed/${id}`;
      }
      return `https://www.2embed.cc/embedtvfull/${id}&s=${season}&e=${episode}`;
    },
  },
  {
    id: 'multiembed',
    name: 'MultiEmbed Mirror',
    getEmbedUrl: (item, season = 1, episode = 1) => {
      const id = item.imdbId || item.tmdbId || 'tt0816692';
      const isImdb = id.startsWith('tt');
      if (item.kind === 'Movie') {
        return `https://multiembed.mov/?video_id=${id}&tmdb=${isImdb ? 0 : 1}`;
      }
      return `https://multiembed.mov/?video_id=${id}&tmdb=${isImdb ? 0 : 1}&s=${season}&e=${episode}`;
    },
  },
  {
    id: 'vidlink',
    name: 'VidLink Pro',
    getEmbedUrl: (item, season = 1, episode = 1) => {
      const tmdb = item.tmdbId || '37854';
      if (item.kind === 'Movie') {
        return `https://vidlink.pro/movie/${tmdb}`;
      }
      return `https://vidlink.pro/tv/${tmdb}/${season}/${episode}`;
    },
  },
];

export function getServersForItem(item: MediaItem): StreamServer[] {
  if (item.kind === 'Anime') {
    // Anime priority: VidSrc.to (Dedicated Anime/HD) -> VidSrc.me (Sub/Dub) -> 2Embed -> VidFast -> MultiEmbed -> VidLink
    return [
      STREAM_SERVERS[0], // vidsrc-to
      STREAM_SERVERS[1], // vidsrc-me
      STREAM_SERVERS[3], // 2embed
      STREAM_SERVERS[2], // vidfast
      STREAM_SERVERS[4], // multiembed
      STREAM_SERVERS[5], // vidlink
    ];
  } else if (item.kind === 'Movie') {
    // Movie priority: VidFast (HD Movies) -> VidLink -> VidSrc.to -> 2Embed -> VidSrc.me -> MultiEmbed
    return [
      STREAM_SERVERS[2], // vidfast
      STREAM_SERVERS[5], // vidlink
      STREAM_SERVERS[0], // vidsrc-to
      STREAM_SERVERS[3], // 2embed
      STREAM_SERVERS[1], // vidsrc-me
      STREAM_SERVERS[4], // multiembed
    ];
  } else {
    // Series / TV priority: VidFast (HD Series) -> VidLink -> VidSrc.to -> 2Embed -> MultiEmbed -> VidSrc.me
    return [
      STREAM_SERVERS[2], // vidfast
      STREAM_SERVERS[5], // vidlink
      STREAM_SERVERS[0], // vidsrc-to
      STREAM_SERVERS[3], // 2embed
      STREAM_SERVERS[4], // multiembed
      STREAM_SERVERS[1], // vidsrc-me
    ];
  }
}

export function generateSeasons(showTitle: string, seasonConfigs: { season: number; epCount: number }[]): Season[] {
  return seasonConfigs.map(({ season, epCount }) => {
    const episodes: Episode[] = Array.from({ length: epCount }, (_, i) => {
      const epNum = i + 1;
      return {
        id: `s${season}e${epNum}`,
        seasonNumber: season,
        episodeNumber: epNum,
        title: `Episode ${epNum}`,
        synopsis: `Season ${season}, Episode ${epNum} of ${showTitle}.`,
        runtimeSeconds: 1440 + (epNum * 37) % 600,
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
  // --- 50 MOVIES ---
  {
    id: 'dune-part-two',
    tmdbId: '693134',
    imdbId: 'tt15239678',
    title: 'Dune Part Two',
    kind: 'Movie',
    year: 2024,
    rating: 8.5,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video221/v4/71/a8/31/71a8312e-a20a-29b2-af70-5cab08908657/aca7621e-74e7-419a-96cd-5aaff99fb0cc_DUNE_PART2_V_DD_KA_TT_2000x3000_300dpi_EN-srgb.lsr/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Dune Part Two in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'oppenheimer',
    tmdbId: '872585',
    imdbId: 'tt15398776',
    title: 'Oppenheimer',
    kind: 'Movie',
    year: 2023,
    rating: 8.9,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/280/700901.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Oppenheimer in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'deadpool-and-wolverine',
    tmdbId: '533535',
    imdbId: 'tt6263850',
    title: 'Deadpool and Wolverine',
    kind: 'Movie',
    year: 2024,
    rating: 7.8,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video221/v4/6b/c3/35/6bc33533-9f59-363b-df84-8c858595392d/DIS_DEADPOOL_AND_WOLVERINE_TH_ITUNES_WW_ARTWORK_EN_2000x3000_4HJSXI000008GS.lsr/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Deadpool and Wolverine in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'spider-man-across-the-spider-verse',
    tmdbId: '569094',
    imdbId: 'tt9362722',
    title: 'Spider-Man Across the Spider-Verse',
    kind: 'Movie',
    year: 2023,
    rating: 8.7,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video221/v4/5e/88/10/5e8810c1-9025-b950-8dae-cfdcb7dbd75f/DP_10232262_SPIDER-MANACROSSTHESPIDER-VERSE_2000x3000_PURPLEHUEKeyArt.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Spider-Man Across the Spider-Verse in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'interstellar',
    tmdbId: '157336',
    imdbId: 'tt0816692',
    title: 'Interstellar',
    kind: 'Movie',
    year: 2014,
    rating: 8.7,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video5/v4/94/0b/4e/940b4e58-6628-dfb4-2565-5521c11dcdd4/pr_source.lsr/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Interstellar in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'the-dark-knight',
    tmdbId: '155',
    imdbId: 'tt0468569',
    title: 'The Dark Knight',
    kind: 'Movie',
    year: 2008,
    rating: 9,
    poster: 'https://image.tmdb.org/t/p/w500/qJ2tW6WMUDux911r6m7haRef0WH.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch The Dark Knight in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'avatar-the-way-of-water',
    tmdbId: '76600',
    imdbId: 'tt1630029',
    title: 'Avatar The Way of Water',
    kind: 'Movie',
    year: 2022,
    rating: 7.6,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/cf/a7/55/cfa75548-d804-f970-1fca-5d8e55938f32/9781668660270.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Avatar The Way of Water in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'gladiator-ii',
    tmdbId: '558449',
    imdbId: 'tt9218128',
    title: 'Gladiator II',
    kind: 'Movie',
    year: 2024,
    rating: 7.7,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/257/644852.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Gladiator II in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'inception',
    tmdbId: '27205',
    imdbId: 'tt1375666',
    title: 'Inception',
    kind: 'Movie',
    year: 2010,
    rating: 8.8,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music123/v4/6c/78/54/6c785414-5f84-c2c8-f450-8dc33e421f6c/rm_image.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Inception in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'the-odyssey',
    tmdbId: '11699',
    imdbId: 'tt0118414',
    title: 'The Odyssey',
    kind: 'Movie',
    year: 1997,
    rating: 7.1,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/127/319619.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch The Odyssey in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'the-backrooms',
    tmdbId: '937249',
    imdbId: 'tt26443118',
    title: 'The Backrooms',
    kind: 'Movie',
    year: 2024,
    rating: 7.5,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/606/1517015.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch The Backrooms in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'everything-everywhere-all-at-once',
    tmdbId: '545611',
    imdbId: 'tt6710474',
    title: 'Everything Everywhere All at Once',
    kind: 'Movie',
    year: 2022,
    rating: 7.8,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/2f/6d/c8/2f6dc875-e315-4b61-f1ce-0208982b2bb1/9781509880058.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Everything Everywhere All at Once in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'pulp-fiction',
    tmdbId: '680',
    imdbId: 'tt0110912',
    title: 'Pulp Fiction',
    kind: 'Movie',
    year: 1994,
    rating: 8.9,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video211/v4/ed/76/82/ed7682cb-2cd2-a0f1-84d3-1d5d0bf48cf8/Pawn_Stars_S18_3000x3000.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Pulp Fiction in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'avengers-endgame',
    tmdbId: '299534',
    imdbId: 'tt4154796',
    title: 'Avengers Endgame',
    kind: 'Movie',
    year: 2019,
    rating: 8.4,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/9a/81/04/9a810455-2686-ab99-624f-5f36b0fe9aa6/9798217290949.d.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Avengers Endgame in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'joker',
    tmdbId: '475557',
    imdbId: 'tt7286456',
    title: 'Joker',
    kind: 'Movie',
    year: 2019,
    rating: 8.4,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/53/133648.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Joker in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'the-batman',
    tmdbId: '414906',
    imdbId: 'tt1877830',
    title: 'The Batman',
    kind: 'Movie',
    year: 2022,
    rating: 7.7,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/3/9370.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch The Batman in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'spider-man-no-way-home',
    tmdbId: '634649',
    title: 'Spider-Man No Way Home',
    kind: 'Movie',
    year: 2021,
    rating: 8.2,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video211/v4/ea/00/35/ea00359a-f24d-5e51-7a6a-b3588c328d58/DP_10235078_SPIDER-MANNOWAYHOME_U0028EXTENDEDVERSION_U0029_2000x3000_AMBERHUEKeyArt.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Spider-Man No Way Home in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'guardians-of-the-galaxy-vol-3',
    tmdbId: '447365',
    title: 'Guardians of the Galaxy Vol 3',
    kind: 'Movie',
    year: 2023,
    rating: 8,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/15/c7/53/15c7534c-2d94-960c-cf6a-cdfef64bc576/9798217291526.d.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Guardians of the Galaxy Vol 3 in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'fight-club',
    tmdbId: '550',
    title: 'Fight Club',
    kind: 'Movie',
    year: 1999,
    rating: 8.8,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/293/732841.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Fight Club in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'the-matrix',
    tmdbId: '603',
    title: 'The Matrix',
    kind: 'Movie',
    year: 1999,
    rating: 8.7,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/c2/09/11/c20911f3-515f-e15a-43c8-e71da2c2a555/9781805750994.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch The Matrix in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'alien-romulus',
    tmdbId: '945961',
    title: 'Alien Romulus',
    kind: 'Movie',
    year: 2024,
    rating: 7.3,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/b6/09/5a/b6095a56-3caa-03d0-39e0-cf239f97621f/i49e-square.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Alien Romulus in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'terrifier-3',
    tmdbId: '1034541',
    title: 'Terrifier 3',
    kind: 'Movie',
    year: 2024,
    rating: 6.8,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/538/1346333.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Terrifier 3 in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'longlegs',
    tmdbId: '1079091',
    title: 'Longlegs',
    kind: 'Movie',
    year: 2024,
    rating: 6.7,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/36/90797.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Longlegs in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'twisters',
    tmdbId: '718821',
    title: 'Twisters',
    kind: 'Movie',
    year: 2024,
    rating: 6.7,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/117/294549.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Twisters in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'wicked',
    tmdbId: '402431',
    title: 'Wicked',
    kind: 'Movie',
    year: 2024,
    rating: 7.4,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/515/1288332.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Wicked in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'beetlejuice-beetlejuice',
    tmdbId: '917496',
    title: 'Beetlejuice Beetlejuice',
    kind: 'Movie',
    year: 2024,
    rating: 6.8,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/33/84271.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Beetlejuice Beetlejuice in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'furiosa-a-mad-max-saga',
    tmdbId: '786892',
    title: 'Furiosa A Mad Max Saga',
    kind: 'Movie',
    year: 2024,
    rating: 7.6,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video211/v4/5e/44/ad/5e44ade6-833b-61ac-3872-4a6c2a6d6369/04ff429f-4a78-403c-9e4f-53d2cdda91e5_fid785558_WB_oiid961294_REG_Furiosa_A_Mad_Max_Saga_EN_EN_2000x3000_FSLSRP3.lsr/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Furiosa A Mad Max Saga in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'godzilla-x-kong-the-new-empire',
    tmdbId: '823464',
    title: 'Godzilla x Kong The New Empire',
    kind: 'Movie',
    year: 2024,
    rating: 6.5,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/48/cf/d2/48cfd2a6-b5fb-7289-66c6-ff26f82ecbf3/i668-square.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Godzilla x Kong The New Empire in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'kingdom-of-the-planet-of-the-apes',
    tmdbId: '653346',
    title: 'Kingdom of the Planet of the Apes',
    kind: 'Movie',
    year: 2024,
    rating: 7.1,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/ef/9b/c8/ef9bc896-5310-d161-5deb-268c6f963932/9798765061206.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Kingdom of the Planet of the Apes in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'inside-out-2',
    tmdbId: '1022789',
    title: 'Inside Out 2',
    kind: 'Movie',
    year: 2024,
    rating: 7.6,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/c8/c4/09/c8c40916-20fc-8d46-8e6c-235229f8cf61/rm_image.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Inside Out 2 in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'despicable-me-4',
    tmdbId: '519182',
    title: 'Despicable Me 4',
    kind: 'Movie',
    year: 2024,
    rating: 6.7,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music114/v4/2c/4e/06/2c4e0692-da0c-6dff-6cae-1ac0e2e3d9e3/9780593171400.d.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Despicable Me 4 in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'transformers-one',
    tmdbId: '698687',
    title: 'Transformers One',
    kind: 'Movie',
    year: 2024,
    rating: 7.7,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/3f/39/f2/3f39f283-4d53-c356-04d2-6937550e5557/9781797136134.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Transformers One in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'civil-war',
    tmdbId: '929590',
    title: 'Civil War',
    kind: 'Movie',
    year: 2024,
    rating: 7,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/205/512570.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Civil War in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'the-substance',
    tmdbId: '933260',
    title: 'The Substance',
    kind: 'Movie',
    year: 2024,
    rating: 7.4,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/66/67/85/6667852e-c94c-fada-a590-b12587fe5365/rm_image.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch The Substance in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'the-creator',
    tmdbId: '670292',
    title: 'The Creator',
    kind: 'Movie',
    year: 2023,
    rating: 7.1,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/558/1395260.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch The Creator in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'top-gun-maverick',
    tmdbId: '361743',
    title: 'Top Gun Maverick',
    kind: 'Movie',
    year: 2022,
    rating: 8.2,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video125/v4/0b/02/4e/0b024e52-2d5d-ceed-554c-7f8905a8615c/pr_source.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Top Gun Maverick in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'the-shawshank-redemption',
    tmdbId: '278',
    title: 'The Shawshank Redemption',
    kind: 'Movie',
    year: 1994,
    rating: 9.3,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/62/f5/da/62f5da8e-ab0d-528e-9de0-b8fb4be829d1/9781668126257.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch The Shawshank Redemption in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'the-godfather',
    tmdbId: '238',
    title: 'The Godfather',
    kind: 'Movie',
    year: 1972,
    rating: 9.2,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/275/688576.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch The Godfather in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'forrest-gump',
    tmdbId: '13',
    title: 'Forrest Gump',
    kind: 'Movie',
    year: 1994,
    rating: 8.8,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video62/v4/d4/31/30/d4313095-2c03-6925-d31c-caa8a3d47bec/mzl.eihyzykq.lsr/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Forrest Gump in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'goodfellas',
    tmdbId: '769',
    title: 'Goodfellas',
    kind: 'Movie',
    year: 1990,
    rating: 8.7,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Features2/v4/4d/f9/53/4df9533d-7bf5-0ac3-c942-ee1e165a6013/mza_2022373018693359604.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Goodfellas in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'schindlers-list',
    tmdbId: '424',
    title: 'Schindlers List',
    kind: 'Movie',
    year: 1993,
    rating: 9,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video126/v4/3c/e8/a9/3ce8a91f-e097-1f71-c31f-1a046aa99578/pr_source.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Schindlers List in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'star-wars-episode-v-empire-strikes-back',
    tmdbId: '1891',
    title: 'Star Wars Episode V Empire Strikes Back',
    kind: 'Movie',
    year: 1980,
    rating: 8.7,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/ab/4c/80/ab4c80cd-3f58-49ca-1143-68c7502f40f9/9780804194006.d.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Star Wars Episode V Empire Strikes Back in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'the-lord-of-the-rings-return-of-the-king',
    tmdbId: '122',
    title: 'The Lord of the Rings Return of the King',
    kind: 'Movie',
    year: 2003,
    rating: 9,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/f3/81/49/f38149bd-714e-29f9-5ec2-1df47f74a2cb/9781705047590.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch The Lord of the Rings Return of the King in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'parasite',
    tmdbId: '496243',
    title: 'Parasite',
    kind: 'Movie',
    year: 2019,
    rating: 8.5,
    poster: 'https://image.tmdb.org/t/p/w500/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Parasite in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'whiplash',
    tmdbId: '244786',
    title: 'Whiplash',
    kind: 'Movie',
    year: 2014,
    rating: 8.5,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/53/134369.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Whiplash in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'spirited-away',
    tmdbId: '129',
    title: 'Spirited Away',
    kind: 'Movie',
    year: 2001,
    rating: 8.6,
    poster: 'https://image.tmdb.org/t/p/w500/39wmItIWsg5sZMyRUHLkWBcuVCM.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Spirited Away in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'saving-private-ryan',
    tmdbId: '857',
    title: 'Saving Private Ryan',
    kind: 'Movie',
    year: 1998,
    rating: 8.6,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music123/v4/ee/41/f2/ee41f286-a521-c5a9-4ce3-db87b6e83537/9780553755077.d.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Saving Private Ryan in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'gladiator',
    tmdbId: '98',
    title: 'Gladiator',
    kind: 'Movie',
    year: 2000,
    rating: 8.5,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/466/1167461.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Gladiator in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'spider-man-into-the-spider-verse',
    tmdbId: '324857',
    title: 'Spider-Man Into the Spider-Verse',
    kind: 'Movie',
    year: 2018,
    rating: 8.4,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/87/fb/c3/87fbc328-4a20-a75b-9620-19171a93e2d0/9798217291854.d.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Spider-Man Into the Spider-Verse in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },
  {
    id: 'constantine',
    tmdbId: '561',
    title: 'Constantine',
    kind: 'Movie',
    year: 2005,
    rating: 7,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/0/154.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Watch Constantine in Full HD on viewmaxxing.',
    genres: ['Action', 'Adventure', 'Movie'],
  },

  // --- 50 TV SHOWS ---
  {
    id: 'rick-and-morty',
    tmdbId: '60625',
    imdbId: 'tt2861424',
    title: 'Rick and Morty',
    kind: 'Series',
    year: 2013,
    rating: 9.1,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/626/1566363.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Rick and Morty in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 9,
    episodesCount: 91,
    seasons: generateSeasons('Rick and Morty', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'breaking-bad',
    tmdbId: '1396',
    imdbId: 'tt0903747',
    title: 'Breaking Bad',
    kind: 'Series',
    year: 2008,
    rating: 9.5,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/501/1253519.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Breaking Bad in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 5,
    episodesCount: 62,
    seasons: generateSeasons('Breaking Bad', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'better-call-saul',
    tmdbId: '60059',
    title: 'Better Call Saul',
    kind: 'Series',
    year: 2015,
    rating: 9,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/501/1253515.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Better Call Saul in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 6,
    episodesCount: 63,
    seasons: generateSeasons('Better Call Saul', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'game-of-thrones',
    tmdbId: '1399',
    title: 'Game of Thrones',
    kind: 'Series',
    year: 2011,
    rating: 9.2,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/498/1245274.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Game of Thrones in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 8,
    episodesCount: 73,
    seasons: generateSeasons('Game of Thrones', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'house-of-the-dragon',
    tmdbId: '94997',
    title: 'House of the Dragon',
    kind: 'Series',
    year: 2022,
    rating: 8.4,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/627/1568449.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch House of the Dragon in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 2,
    episodesCount: 18,
    seasons: generateSeasons('House of the Dragon', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'the-boys',
    tmdbId: '76479',
    title: 'The Boys',
    kind: 'Series',
    year: 2019,
    rating: 8.7,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/619/1547768.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch The Boys in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 4,
    episodesCount: 32,
    seasons: generateSeasons('The Boys', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'from',
    tmdbId: '124364',
    imdbId: 'tt9813792',
    title: 'FROM',
    kind: 'Series',
    year: 2022,
    rating: 8.2,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/621/1554646.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch FROM in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 3,
    episodesCount: 30,
    seasons: generateSeasons('FROM', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'snowfall',
    tmdbId: '71884',
    imdbId: 'tt6439752',
    title: 'Snowfall',
    kind: 'Series',
    year: 2017,
    rating: 8.4,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/448/1120693.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Snowfall in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 6,
    episodesCount: 60,
    seasons: generateSeasons('Snowfall', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'stranger-things',
    tmdbId: '66732',
    title: 'Stranger Things',
    kind: 'Series',
    year: 2016,
    rating: 8.7,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/595/1489169.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Stranger Things in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 4,
    episodesCount: 34,
    seasons: generateSeasons('Stranger Things', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'the-last-of-us',
    tmdbId: '100088',
    title: 'The Last of Us',
    kind: 'Series',
    year: 2023,
    rating: 8.8,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/563/1409008.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch The Last of Us in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 1,
    episodesCount: 9,
    seasons: generateSeasons('The Last of Us', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'succession',
    tmdbId: '76331',
    title: 'Succession',
    kind: 'Series',
    year: 2018,
    rating: 8.9,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/453/1134275.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Succession in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 4,
    episodesCount: 39,
    seasons: generateSeasons('Succession', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'severance',
    tmdbId: '95396',
    title: 'Severance',
    kind: 'Series',
    year: 2022,
    rating: 8.7,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/548/1371406.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Severance in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 2,
    episodesCount: 19,
    seasons: generateSeasons('Severance', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'dexter',
    tmdbId: '1405',
    title: 'Dexter',
    kind: 'Series',
    year: 2006,
    rating: 8.6,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/498/1246067.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Dexter in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 8,
    episodesCount: 96,
    seasons: generateSeasons('Dexter', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'the-mandalorian',
    tmdbId: '82856',
    title: 'The Mandalorian',
    kind: 'Series',
    year: 2019,
    rating: 8.6,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/501/1253498.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch The Mandalorian in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 3,
    episodesCount: 24,
    seasons: generateSeasons('The Mandalorian', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'peaky-blinders',
    tmdbId: '60574',
    title: 'Peaky Blinders',
    kind: 'Series',
    year: 2013,
    rating: 8.8,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/48/122213.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Peaky Blinders in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 6,
    episodesCount: 36,
    seasons: generateSeasons('Peaky Blinders', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'the-office',
    tmdbId: '2316',
    title: 'The Office',
    kind: 'Series',
    year: 2005,
    rating: 9,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/481/1204342.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch The Office in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 9,
    episodesCount: 201,
    seasons: generateSeasons('The Office', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'the-sopranos',
    tmdbId: '1398',
    title: 'The Sopranos',
    kind: 'Series',
    year: 1999,
    rating: 9.2,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/4/11341.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch The Sopranos in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 6,
    episodesCount: 86,
    seasons: generateSeasons('The Sopranos', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'the-wire',
    tmdbId: '1438',
    title: 'The Wire',
    kind: 'Series',
    year: 2002,
    rating: 9.3,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/504/1260189.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch The Wire in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 5,
    episodesCount: 60,
    seasons: generateSeasons('The Wire', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'shogun',
    tmdbId: '126308',
    title: 'Shogun',
    kind: 'Series',
    year: 2024,
    rating: 8.7,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/506/1265637.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Shogun in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 1,
    episodesCount: 10,
    seasons: generateSeasons('Shogun', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'reacher',
    tmdbId: '108978',
    title: 'Reacher',
    kind: 'Series',
    year: 2022,
    rating: 8.1,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/635/1587564.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Reacher in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 2,
    episodesCount: 16,
    seasons: generateSeasons('Reacher', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'silo',
    tmdbId: '125988',
    title: 'Silo',
    kind: 'Series',
    year: 2023,
    rating: 8.1,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/631/1577677.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Silo in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 2,
    episodesCount: 20,
    seasons: generateSeasons('Silo', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'fallout',
    tmdbId: '106379',
    title: 'Fallout',
    kind: 'Series',
    year: 2024,
    rating: 8.4,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/599/1499142.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Fallout in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 1,
    episodesCount: 8,
    seasons: generateSeasons('Fallout', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'the-bear',
    tmdbId: '125963',
    title: 'The Bear',
    kind: 'Series',
    year: 2022,
    rating: 8.6,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/629/1574642.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch The Bear in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 3,
    episodesCount: 28,
    seasons: generateSeasons('The Bear', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'beef',
    tmdbId: '154385',
    title: 'Beef',
    kind: 'Series',
    year: 2023,
    rating: 8,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/621/1554643.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Beef in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 1,
    episodesCount: 10,
    seasons: generateSeasons('Beef', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'ted-lasso',
    tmdbId: '97546',
    title: 'Ted Lasso',
    kind: 'Series',
    year: 2020,
    rating: 8.8,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/634/1585930.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Ted Lasso in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 3,
    episodesCount: 34,
    seasons: generateSeasons('Ted Lasso', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'yellowjackets',
    tmdbId: '118357',
    title: 'Yellowjackets',
    kind: 'Series',
    year: 2021,
    rating: 7.8,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/554/1387457.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Yellowjackets in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 2,
    episodesCount: 19,
    seasons: generateSeasons('Yellowjackets', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'mayor-of-kingstown',
    tmdbId: '118357',
    title: 'Mayor of Kingstown',
    kind: 'Series',
    year: 2021,
    rating: 8.2,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/594/1486611.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Mayor of Kingstown in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 3,
    episodesCount: 30,
    seasons: generateSeasons('Mayor of Kingstown', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'tulsa-king',
    tmdbId: '153312',
    title: 'Tulsa King',
    kind: 'Series',
    year: 2022,
    rating: 8,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/588/1471782.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Tulsa King in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 2,
    episodesCount: 19,
    seasons: generateSeasons('Tulsa King', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'yellowstone',
    tmdbId: '73586',
    title: 'Yellowstone',
    kind: 'Series',
    year: 2018,
    rating: 8.7,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/545/1362616.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Yellowstone in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 5,
    episodesCount: 53,
    seasons: generateSeasons('Yellowstone', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: '1923',
    tmdbId: '194766',
    title: '1923',
    kind: 'Series',
    year: 2022,
    rating: 8.3,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/557/1392576.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch 1923 in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 1,
    episodesCount: 8,
    seasons: generateSeasons('1923', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'wednesday',
    tmdbId: '119051',
    title: 'Wednesday',
    kind: 'Series',
    year: 2022,
    rating: 8.1,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/586/1466410.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Wednesday in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 1,
    episodesCount: 8,
    seasons: generateSeasons('Wednesday', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'the-witcher',
    tmdbId: '71912',
    title: 'The Witcher',
    kind: 'Series',
    year: 2019,
    rating: 8,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/594/1486674.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch The Witcher in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 3,
    episodesCount: 24,
    seasons: generateSeasons('The Witcher', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'squid-game',
    tmdbId: '93405',
    title: 'Squid Game',
    kind: 'Series',
    year: 2021,
    rating: 8,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/576/1440521.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Squid Game in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 2,
    episodesCount: 16,
    seasons: generateSeasons('Squid Game', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'black-mirror',
    tmdbId: '42009',
    title: 'Black Mirror',
    kind: 'Series',
    year: 2011,
    rating: 8.7,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/564/1411764.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Black Mirror in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 6,
    episodesCount: 27,
    seasons: generateSeasons('Black Mirror', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'westworld',
    tmdbId: '63247',
    title: 'Westworld',
    kind: 'Series',
    year: 2016,
    rating: 8.5,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/445/1113927.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Westworld in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 4,
    episodesCount: 36,
    seasons: generateSeasons('Westworld', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'chernobyl',
    tmdbId: '87108',
    title: 'Chernobyl',
    kind: 'Series',
    year: 2019,
    rating: 9.4,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/193/482599.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Chernobyl in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 1,
    episodesCount: 5,
    seasons: generateSeasons('Chernobyl', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'true-detective',
    tmdbId: '46648',
    title: 'True Detective',
    kind: 'Series',
    year: 2014,
    rating: 8.9,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/490/1226764.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch True Detective in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 4,
    episodesCount: 30,
    seasons: generateSeasons('True Detective', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'sherlock',
    tmdbId: '19885',
    title: 'Sherlock',
    kind: 'Series',
    year: 2010,
    rating: 9.1,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/171/428042.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Sherlock in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 4,
    episodesCount: 13,
    seasons: generateSeasons('Sherlock', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'fargo',
    tmdbId: '60622',
    title: 'Fargo',
    kind: 'Series',
    year: 2014,
    rating: 8.9,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/487/1219631.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Fargo in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 5,
    episodesCount: 51,
    seasons: generateSeasons('Fargo', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'mindhunter',
    tmdbId: '67419',
    title: 'Mindhunter',
    kind: 'Series',
    year: 2017,
    rating: 8.6,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/501/1253490.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Mindhunter in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 2,
    episodesCount: 19,
    seasons: generateSeasons('Mindhunter', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'the-crown',
    tmdbId: '65494',
    title: 'The Crown',
    kind: 'Series',
    year: 2016,
    rating: 8.6,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/632/1580063.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch The Crown in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 6,
    episodesCount: 60,
    seasons: generateSeasons('The Crown', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'ozark',
    tmdbId: '69740',
    title: 'Ozark',
    kind: 'Series',
    year: 2017,
    rating: 8.5,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/398/996611.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Ozark in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 4,
    episodesCount: 44,
    seasons: generateSeasons('Ozark', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'invincible',
    tmdbId: '95557',
    title: 'Invincible',
    kind: 'Series',
    year: 2021,
    rating: 8.7,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/618/1545777.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Invincible in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 2,
    episodesCount: 16,
    seasons: generateSeasons('Invincible', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'arcane',
    tmdbId: '94605',
    title: 'Arcane',
    kind: 'Series',
    year: 2021,
    rating: 9,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/536/1340287.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Arcane in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 2,
    episodesCount: 18,
    seasons: generateSeasons('Arcane', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'vikings',
    tmdbId: '44217',
    title: 'Vikings',
    kind: 'Series',
    year: 2013,
    rating: 8.5,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/286/715906.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Vikings in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 6,
    episodesCount: 89,
    seasons: generateSeasons('Vikings', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'money-heist',
    tmdbId: '71446',
    title: 'Money Heist',
    kind: 'Series',
    year: 2017,
    rating: 8.2,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/430/1076004.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Money Heist in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 5,
    episodesCount: 41,
    seasons: generateSeasons('Money Heist', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'dark',
    tmdbId: '70523',
    title: 'Dark',
    kind: 'Series',
    year: 2017,
    rating: 8.7,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/504/1262352.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Dark in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 3,
    episodesCount: 26,
    seasons: generateSeasons('Dark', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'cobra-kai',
    tmdbId: '77169',
    title: 'Cobra Kai',
    kind: 'Series',
    year: 2018,
    rating: 8.4,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/536/1340290.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Cobra Kai in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 6,
    episodesCount: 65,
    seasons: generateSeasons('Cobra Kai', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'supernatural',
    tmdbId: '1622',
    title: 'Supernatural',
    kind: 'Series',
    year: 2005,
    rating: 8.4,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/445/1114097.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Supernatural in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 15,
    episodesCount: 327,
    seasons: generateSeasons('Supernatural', [
      { season: 1, epCount: 10 }
    ]),
  },
  {
    id: 'lost',
    tmdbId: '4607',
    title: 'Lost',
    kind: 'Series',
    year: 2004,
    rating: 8.3,
    poster: 'https://static.tvmaze.com/uploads/images/original_untouched/0/1389.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
    synopsis: 'Watch Lost in Full HD on viewmaxxing.',
    genres: ['Drama', 'Series'],
    seasonsCount: 6,
    episodesCount: 121,
    seasons: generateSeasons('Lost', [
      { season: 1, epCount: 10 }
    ]),
  },

  // --- 30 ANIME ---
  {
    id: 'attack-on-titan',
    tmdbId: '1429',
    imdbId: 'tt2560140',
    title: 'Attack on Titan',
    kind: 'Anime',
    year: 2013,
    rating: 9,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx16498-buvcRTBx4NSm.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Attack on Titan in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 4,
    episodesCount: 89,
    seasons: generateSeasons('Attack on Titan', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'demon-slayer',
    tmdbId: '85937',
    title: 'Demon Slayer: Kimetsu no Yaiba',
    kind: 'Anime',
    year: 2019,
    rating: 8.6,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx101922-WBsBl0ClmgYL.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Demon Slayer: Kimetsu no Yaiba in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 4,
    episodesCount: 55,
    seasons: generateSeasons('Demon Slayer: Kimetsu no Yaiba', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'jujutsu-kaisen',
    tmdbId: '95479',
    title: 'Jujutsu Kaisen',
    kind: 'Anime',
    year: 2020,
    rating: 8.6,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx113415-LHBAeoZDIsnF.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Jujutsu Kaisen in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 2,
    episodesCount: 47,
    seasons: generateSeasons('Jujutsu Kaisen', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'solo-leveling',
    tmdbId: '205834',
    imdbId: 'tt21209876',
    title: 'Solo Leveling',
    kind: 'Anime',
    year: 2024,
    rating: 8.4,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx151807-it355ZgzquUd.png',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Solo Leveling in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 1,
    episodesCount: 12,
    seasons: generateSeasons('Solo Leveling', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'naruto-original',
    tmdbId: '46260',
    title: 'Naruto (Original)',
    kind: 'Anime',
    year: 2002,
    rating: 8.4,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx20-dE6UHbFFg1A5.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Naruto (Original) in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 5,
    episodesCount: 220,
    seasons: generateSeasons('Naruto (Original)', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'naruto-shippuden',
    tmdbId: '31910',
    title: 'Naruto: Shippuden',
    kind: 'Anime',
    year: 2007,
    rating: 8.7,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx1735-kGfVm0YqCPcu.png',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Naruto: Shippuden in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 21,
    episodesCount: 500,
    seasons: generateSeasons('Naruto: Shippuden', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'boruto',
    tmdbId: '70881',
    title: 'Boruto: Naruto Next Generations',
    kind: 'Anime',
    year: 2017,
    rating: 7.2,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx97938-BnF6M5yTaNB1.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Boruto: Naruto Next Generations in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 17,
    episodesCount: 293,
    seasons: generateSeasons('Boruto: Naruto Next Generations', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'one-piece',
    tmdbId: '37854',
    title: 'One Piece',
    kind: 'Anime',
    year: 1999,
    rating: 8.9,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx21-ELSYx3yMPcKM.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch One Piece in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 21,
    episodesCount: 1080,
    seasons: generateSeasons('One Piece', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'dragon-ball-z',
    tmdbId: '12971',
    title: 'Dragon Ball Z',
    kind: 'Anime',
    year: 1989,
    rating: 8.8,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx813-ZhnFNOeCU5dQ.png',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Dragon Ball Z in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 9,
    episodesCount: 291,
    seasons: generateSeasons('Dragon Ball Z', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'dragon-ball-super',
    tmdbId: '62715',
    title: 'Dragon Ball Super',
    kind: 'Anime',
    year: 2015,
    rating: 8.3,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx21175-EH06qlfF8TnB.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Dragon Ball Super in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 5,
    episodesCount: 131,
    seasons: generateSeasons('Dragon Ball Super', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'chainsaw-man',
    tmdbId: '114410',
    title: 'Chainsaw Man',
    kind: 'Anime',
    year: 2022,
    rating: 8.5,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx127230-DdP4vAdssLoz.png',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Chainsaw Man in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 1,
    episodesCount: 12,
    seasons: generateSeasons('Chainsaw Man', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'my-hero-academia',
    tmdbId: '65930',
    title: 'My Hero Academia',
    kind: 'Anime',
    year: 2016,
    rating: 8.3,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx21459-nYh85uj2Fuwr.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch My Hero Academia in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 7,
    episodesCount: 138,
    seasons: generateSeasons('My Hero Academia', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'death-note',
    tmdbId: '13916',
    title: 'Death Note',
    kind: 'Anime',
    year: 2006,
    rating: 8.9,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx1535-kUgkcrfOrkUM.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Death Note in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 1,
    episodesCount: 37,
    seasons: generateSeasons('Death Note', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'hunter-x-hunter',
    tmdbId: '46298',
    title: 'Hunter x Hunter',
    kind: 'Anime',
    year: 2011,
    rating: 9,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx136-gj0bbCpDNrKG.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Hunter x Hunter in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 6,
    episodesCount: 148,
    seasons: generateSeasons('Hunter x Hunter', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'bleach',
    tmdbId: '30984',
    title: 'Bleach',
    kind: 'Anime',
    year: 2004,
    rating: 8.2,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx269-d2GmRkJbMopq.png',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Bleach in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 16,
    episodesCount: 366,
    seasons: generateSeasons('Bleach', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'fullmetal-alchemist-brotherhood',
    tmdbId: '31911',
    title: 'Fullmetal Alchemist: Brotherhood',
    kind: 'Anime',
    year: 2009,
    rating: 9.1,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx5114-nSWCgQlmOMtj.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Fullmetal Alchemist: Brotherhood in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 1,
    episodesCount: 64,
    seasons: generateSeasons('Fullmetal Alchemist: Brotherhood', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'tokyo-ghoul',
    tmdbId: '61374',
    title: 'Tokyo Ghoul',
    kind: 'Anime',
    year: 2014,
    rating: 7.8,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/b20605-k665mVkSug8D.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Tokyo Ghoul in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 3,
    episodesCount: 48,
    seasons: generateSeasons('Tokyo Ghoul', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'cyberpunk-edgerunners',
    tmdbId: '105248',
    title: 'Cyberpunk: Edgerunners',
    kind: 'Anime',
    year: 2022,
    rating: 8.3,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx120377-ayZPoxiWt4Li.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Cyberpunk: Edgerunners in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 1,
    episodesCount: 10,
    seasons: generateSeasons('Cyberpunk: Edgerunners', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'cowboy-bebop',
    tmdbId: '12673',
    title: 'Cowboy Bebop',
    kind: 'Anime',
    year: 1998,
    rating: 8.9,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx1-GCsPm7waJ4kS.png',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Cowboy Bebop in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 1,
    episodesCount: 26,
    seasons: generateSeasons('Cowboy Bebop', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'vinland-saga',
    tmdbId: '83095',
    title: 'Vinland Saga',
    kind: 'Anime',
    year: 2019,
    rating: 8.8,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx101348-2fhDFPCuMNiz.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Vinland Saga in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 2,
    episodesCount: 48,
    seasons: generateSeasons('Vinland Saga', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'sword-art-online',
    tmdbId: '45782',
    title: 'Sword Art Online',
    kind: 'Anime',
    year: 2012,
    rating: 7.5,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx11757-SxYDUzdr9rh2.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Sword Art Online in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 4,
    episodesCount: 96,
    seasons: generateSeasons('Sword Art Online', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'code-geass',
    tmdbId: '31575',
    title: 'Code Geass',
    kind: 'Anime',
    year: 2006,
    rating: 8.7,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/b126169-H7bkp7C91o9X.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Code Geass in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 2,
    episodesCount: 50,
    seasons: generateSeasons('Code Geass', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'one-punch-man',
    tmdbId: '63926',
    title: 'One Punch Man',
    kind: 'Anime',
    year: 2015,
    rating: 8.7,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx21087-B5DHjqZ3kW4b.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch One Punch Man in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 2,
    episodesCount: 24,
    seasons: generateSeasons('One Punch Man', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'mob-psycho-100',
    tmdbId: '67075',
    title: 'Mob Psycho 100',
    kind: 'Anime',
    year: 2016,
    rating: 8.6,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx21507-6YUSbh2m0N1p.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Mob Psycho 100 in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 3,
    episodesCount: 37,
    seasons: generateSeasons('Mob Psycho 100', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'spy-x-family',
    tmdbId: '120089',
    title: 'Spy x Family',
    kind: 'Anime',
    year: 2022,
    rating: 8.5,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx140960-Kb6R5nYQfjmP.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Spy x Family in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 2,
    episodesCount: 37,
    seasons: generateSeasons('Spy x Family', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'frieren',
    tmdbId: '209867',
    title: 'Frieren: Beyond Journeys End',
    kind: 'Anime',
    year: 2023,
    rating: 9,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video116/v4/37/2c/8c/372c8c50-20f7-640a-9d9e-1e9a3b5a1f29/pr_source.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Frieren: Beyond Journeys End in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 1,
    episodesCount: 28,
    seasons: generateSeasons('Frieren: Beyond Journeys End', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'blue-lock',
    tmdbId: '132712',
    title: 'Blue Lock',
    kind: 'Anime',
    year: 2022,
    rating: 8.3,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx137822-U8naszP96vzC.png',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Blue Lock in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 2,
    episodesCount: 38,
    seasons: generateSeasons('Blue Lock', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'haikyu',
    tmdbId: '60863',
    title: 'Haikyu!!',
    kind: 'Anime',
    year: 2014,
    rating: 8.7,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx20464-ooZUyBe4ptp9.png',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Haikyu!! in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 4,
    episodesCount: 85,
    seasons: generateSeasons('Haikyu!!', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'steins-gate',
    tmdbId: '42562',
    title: 'Steins;Gate',
    kind: 'Anime',
    year: 2011,
    rating: 9,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx9253-tIUXF2gfU8Sg.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Steins;Gate in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 1,
    episodesCount: 24,
    seasons: generateSeasons('Steins;Gate', [
      { season: 1, epCount: 12 }
    ]),
  },
  {
    id: 'black-clover',
    tmdbId: '73223',
    title: 'Black Clover',
    kind: 'Anime',
    year: 2017,
    rating: 8.3,
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx97940-fyh8o7gNbha0.png',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'Watch Black Clover in Full HD on viewmaxxing.',
    genres: ['Animation', 'Action', 'Anime'],
    seasonsCount: 4,
    episodesCount: 170,
    seasons: generateSeasons('Black Clover', [
      { season: 1, epCount: 12 }
    ]),
  }
];

export function getFeaturedItems(): MediaItem[] {
  return CATALOG.filter(item => item.featured || item.id === 'rick-and-morty' || item.id === 'dune-part-two' || item.id === 'attack-on-titan');
}

export function searchCatalog(query: string, category: string = 'All'): MediaItem[] {
  const q = query.toLowerCase().trim();

  const filtered = CATALOG.filter(item => {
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

  if (q && filtered.length === 0) {
    const isAnime = category === 'Anime' || q.includes('anime') || q.includes('naruto') || q.includes('piece') || q.includes('dragon');
    const isMovie = category === 'Movies' || q.includes('movie');
    const kind = isAnime ? 'Anime' : isMovie ? 'Movie' : 'Series';

    const titleFormatted = query.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    const dynamicItem: MediaItem = {
      id: `dynamic-${q.replace(/[^a-z0-9]/g, '-')}`,
      title: titleFormatted,
      kind: kind,
      year: 2024,
      rating: 8.5,
      poster: '',
      backdrop: 'https://image.tmdb.org/t/p/w1280/56v2KjBlU4XaOv9rVYEQypROD7P.jpg',
      synopsis: `Stream ${titleFormatted} on viewmaxxing. Full HD stream available.`,
      genres: [kind, 'Stream'],
      seasonsCount: kind === 'Movie' ? undefined : 5,
      episodesCount: kind === 'Movie' ? undefined : 50,
      seasons: kind === 'Movie' ? undefined : generateSeasons(titleFormatted, [
        { season: 1, epCount: 10 },
        { season: 2, epCount: 10 },
        { season: 3, epCount: 10 },
        { season: 4, epCount: 10 },
        { season: 5, epCount: 10 },
      ]),
    };
    return [dynamicItem];
  }

  return filtered;
}

export function getMediaById(id: string): MediaItem | undefined {
  return CATALOG.find(item => item.id === id);
}
