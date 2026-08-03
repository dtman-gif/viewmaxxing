import { MediaItem, StreamServer, Season, Episode } from '../types/media';

export const STREAM_SERVERS: StreamServer[] = [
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

// Helper to generate realistic episode data for multi-season TV shows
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
  // --- ANIME CATALOG ---
  {
    id: 'attack-on-titan',
    imdbId: 'tt2560140',
    tmdbId: '1429',
    title: 'Attack on Titan',
    kind: 'Anime',
    year: 2013,
    rating: 9.0,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video211/v4/ff/9d/7a/ff9d7a99-f47c-eb12-2351-a2fa85df4571/Attack_on_Titan_Final_Chapters_S4P3_-_Episode_1_EST_Uncut_Template2x3_2000x3000.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hTfvpybJvX5vC9D1w2o4jN1.jpg',
    synopsis: 'After his hometown is destroyed and his mother is killed, young Eren Jaeger vows to cleanse the earth of the giant humanoid Titans that have brought humanity to the brink of extinction.',
    genres: ['Animation', 'Action', 'Adventure'],
    featured: true,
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
    id: 'demon-slayer',
    imdbId: 'tt9335498',
    tmdbId: '85937',
    title: 'Demon Slayer: Kimetsu no Yaiba',
    kind: 'Anime',
    year: 2019,
    rating: 8.6,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video211/v4/d3/bf/a1/d3bfa1d0-1eef-109b-7ab6-fffe7e26deb8/CEG10033552_3000x3000.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/demonSlayerBackdrop.jpg',
    synopsis: 'A family is attacked by demons and only two members survive - Tanjiro and his sister Nezuko, who is turning into a demon herself. Tanjiro sets out to become a demon slayer to avenge his family.',
    genres: ['Animation', 'Action', 'Fantasy'],
    seasonsCount: 4,
    episodesCount: 55,
    seasons: generateSeasons('Demon Slayer', [
      { season: 1, epCount: 26 },
      { season: 2, epCount: 18 },
      { season: 3, epCount: 11 },
      { season: 4, epCount: 8 },
    ]),
  },
  {
    id: 'jujutsu-kaisen',
    imdbId: 'tt12343534',
    tmdbId: '95479',
    title: 'Jujutsu Kaisen',
    kind: 'Anime',
    year: 2020,
    rating: 8.6,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video112/v4/0f/77/92/0f779248-9d0e-df7f-5ac1-2ce9d6370540/pr_source.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/jjkBackdrop.jpg',
    synopsis: 'A boy swallows a cursed talisman - the finger of a demon - and becomes cursed himself. He enters a shaman\'s school to be able to locate the demon\'s other body parts and thus exorcise himself.',
    genres: ['Animation', 'Action', 'Fantasy'],
    seasonsCount: 2,
    episodesCount: 47,
    seasons: generateSeasons('Jujutsu Kaisen', [
      { season: 1, epCount: 24 },
      { season: 2, epCount: 23 },
    ]),
  },
  {
    id: 'solo-leveling',
    imdbId: 'tt21209876',
    tmdbId: '205834',
    title: 'Solo Leveling',
    kind: 'Anime',
    year: 2024,
    rating: 8.4,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video122/v4/c3/50/d2/c350d213-098c-5577-434f-9e634d0c2731/c5ad2e40-fc01-4add-a7be-9d5c44f5bc08_Solo-Leveling-Pt.-1_EST_1x1.jpeg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/soloLevelingBackdrop.jpg',
    synopsis: 'In a world where hunters, humans who possess magical powers, must battle deadly monsters to protect mankind from annihilation, a notoriously weak hunter named Sung Jinwoo finds himself in a seamless struggle for survival.',
    genres: ['Animation', 'Action', 'Fantasy'],
    seasonsCount: 1,
    episodesCount: 12,
    seasons: generateSeasons('Solo Leveling', [
      { season: 1, epCount: 12 },
    ]),
  },
  {
    id: 'naruto-shippuden',
    imdbId: 'tt0988824',
    tmdbId: '31910',
    title: 'Naruto: Shippuden',
    kind: 'Anime',
    year: 2007,
    rating: 8.7,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/85/d3/31/85d3317d-6acf-6d1d-5536-0d7b8f287509/9780593949764.d.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/84040.jpg',
    synopsis: 'Naruto Uzumaki returns to the Hidden Leaf Village after two and a half years of training with Jiraiya, ready to face the Akatsuki organization and bring Sasuke back.',
    genres: ['Animation', 'Action', 'Adventure'],
    seasonsCount: 21,
    episodesCount: 500,
    seasons: generateSeasons('Naruto: Shippuden', [
      { season: 1, epCount: 32 },
      { season: 2, epCount: 21 },
      { season: 3, epCount: 18 },
      { season: 4, epCount: 17 },
      { season: 5, epCount: 24 },
      { season: 6, epCount: 31 },
      { season: 7, epCount: 8 },
      { season: 8, epCount: 24 },
      { season: 9, epCount: 21 },
      { season: 10, epCount: 25 },
      { season: 11, epCount: 21 },
      { season: 12, epCount: 25 },
      { season: 13, epCount: 26 },
      { season: 14, epCount: 25 },
      { season: 15, epCount: 28 },
      { season: 16, epCount: 13 },
      { season: 17, epCount: 11 },
      { season: 18, epCount: 21 },
      { season: 19, epCount: 20 },
      { season: 20, epCount: 66 },
      { season: 21, epCount: 24 },
    ]),
  },
  {
    id: 'naruto-original',
    imdbId: 'tt0409591',
    tmdbId: '46260',
    title: 'Naruto (Original)',
    kind: 'Anime',
    year: 2002,
    rating: 8.4,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/85/d3/31/85d3317d-6acf-6d1d-5536-0d7b8f287509/9780593949764.d.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/narutoBackdrop.jpg',
    synopsis: 'Naruto Uzumaki, a hyperactive young ninja, searches for recognition and dreams of becoming the Hokage, the leader of his village.',
    genres: ['Animation', 'Action', 'Adventure'],
    seasonsCount: 5,
    episodesCount: 220,
    seasons: generateSeasons('Naruto', [
      { season: 1, epCount: 57 },
      { season: 2, epCount: 43 },
      { season: 3, epCount: 41 },
      { season: 4, epCount: 42 },
      { season: 5, epCount: 37 },
    ]),
  },
  {
    id: 'one-piece',
    imdbId: 'tt0388629',
    tmdbId: '37854',
    title: 'One Piece',
    kind: 'Anime',
    year: 1999,
    rating: 8.9,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video116/v4/d7/2a/da/d72adae1-4af1-cebc-48f8-7f20a23a9f0b/TOEI_OP_FILM_RED_JP.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/onePieceBackdrop.jpg',
    synopsis: 'Monkey D. Luffy sets off with his pirate crew in order to find the greatest treasure ever left by Gold Roger and become the Pirate King.',
    genres: ['Animation', 'Action', 'Adventure'],
    seasonsCount: 21,
    episodesCount: 1080,
    seasons: generateSeasons('One Piece', [
      { season: 1, epCount: 61 },
      { season: 2, epCount: 16 },
      { season: 3, epCount: 15 },
      { season: 4, epCount: 38 },
      { season: 5, epCount: 13 },
      { season: 6, epCount: 52 },
      { season: 7, epCount: 33 },
      { season: 8, epCount: 13 },
      { season: 9, epCount: 73 },
      { season: 10, epCount: 45 },
      { season: 11, epCount: 26 },
      { season: 12, epCount: 14 },
      { season: 13, epCount: 101 },
      { season: 14, epCount: 58 },
      { season: 15, epCount: 62 },
      { season: 16, epCount: 50 },
      { season: 17, epCount: 118 },
      { season: 18, epCount: 36 },
      { season: 19, epCount: 143 },
      { season: 20, epCount: 196 },
      { season: 21, epCount: 50 },
    ]),
  },
  {
    id: 'dragon-ball-z',
    imdbId: 'tt0214341',
    tmdbId: '12971',
    title: 'Dragon Ball Z',
    kind: 'Anime',
    year: 1989,
    rating: 8.8,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video221/v4/09/9c/0b/099c0bed-4959-32c1-4123-20dd85596dde/DBZK-Pt7-iTunes.png/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/dbzBackdrop.jpg',
    synopsis: 'With the help of the Dragon Balls, Goku and his friends defend the Earth against an assortment of villains ranging from intergalactic space fighters to indestructible androids.',
    genres: ['Animation', 'Action', 'Sci-Fi'],
    seasonsCount: 9,
    episodesCount: 291,
    seasons: generateSeasons('Dragon Ball Z', [
      { season: 1, epCount: 39 },
      { season: 2, epCount: 35 },
      { season: 3, epCount: 33 },
      { season: 4, epCount: 32 },
      { season: 5, epCount: 26 },
      { season: 6, epCount: 29 },
      { season: 7, epCount: 25 },
      { season: 8, epCount: 34 },
      { season: 9, epCount: 38 },
    ]),
  },
  {
    id: 'chainsaw-man',
    imdbId: 'tt13616990',
    tmdbId: '114410',
    title: 'Chainsaw Man',
    kind: 'Anime',
    year: 2022,
    rating: 8.5,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video112/v4/59/35/5b/59355b5c-d7ed-322b-c0cd-1653fc90eba1/pr_source.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/chainsawManBackdrop.jpg',
    synopsis: 'Following a betrayal, a young man left for dead is reborn as a powerful devil-human hybrid after merging with his pet devil, Pochita.',
    genres: ['Animation', 'Action', 'Horror'],
    seasonsCount: 1,
    episodesCount: 12,
    seasons: generateSeasons('Chainsaw Man', [{ season: 1, epCount: 12 }]),
  },
  {
    id: 'my-hero-academia',
    imdbId: 'tt5626028',
    tmdbId: '65930',
    title: 'My Hero Academia',
    kind: 'Anime',
    year: 2016,
    rating: 8.3,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video112/v4/39/e9/c0/39e9c097-222f-d681-4c88-60a57fe7b8e3/pr_source.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/mhaBackdrop.jpg',
    synopsis: 'A superhero-loving boy without powers is determined to enroll in a prestigious hero academy and learn what it really means to be a hero.',
    genres: ['Animation', 'Action', 'Adventure'],
    seasonsCount: 7,
    episodesCount: 138,
    seasons: generateSeasons('My Hero Academia', [
      { season: 1, epCount: 13 },
      { season: 2, epCount: 25 },
      { season: 3, epCount: 25 },
      { season: 4, epCount: 25 },
      { season: 5, epCount: 25 },
      { season: 6, epCount: 25 },
    ]),
  },
  {
    id: 'death-note',
    imdbId: 'tt0877057',
    tmdbId: '13916',
    title: 'Death Note',
    kind: 'Anime',
    year: 2006,
    rating: 8.9,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music123/v4/da/1c/95/da1c9507-3924-19d7-3df0-4aaac2b99b62/9783838788968_3000.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/deathNoteBackdrop.jpg',
    synopsis: 'An intelligent high school student goes on a secret crusade to eliminate criminals from the world after discovering a notebook capable of killing anyone whose name is written into it.',
    genres: ['Animation', 'Crime', 'Drama'],
    seasonsCount: 1,
    episodesCount: 37,
    seasons: generateSeasons('Death Note', [{ season: 1, epCount: 37 }]),
  },
  {
    id: 'hunter-x-hunter',
    imdbId: 'tt2098220',
    tmdbId: '46298',
    title: 'Hunter x Hunter',
    kind: 'Anime',
    year: 2011,
    rating: 9.0,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/ec/97/55/ec9755a6-a72e-f884-e5e4-a53ba775811b/9781797113005.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/hxhBackdrop.jpg',
    synopsis: 'Gon Freecss aspires to become a Hunter, an exceptional being capable of greatness. With his friends and his potential, he seeks out his father who left him when he was younger.',
    genres: ['Animation', 'Action', 'Adventure'],
    seasonsCount: 6,
    episodesCount: 148,
    seasons: generateSeasons('Hunter x Hunter', [
      { season: 1, epCount: 26 },
      { season: 2, epCount: 12 },
      { season: 3, epCount: 20 },
      { season: 4, epCount: 17 },
      { season: 5, epCount: 61 },
      { season: 6, epCount: 12 },
    ]),
  },
  {
    id: 'bleach',
    imdbId: 'tt0434665',
    tmdbId: '30984',
    title: 'Bleach',
    kind: 'Anime',
    year: 2004,
    rating: 8.2,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video/ef/47/2b/mzi.dlhocums.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/bleachBackdrop.jpg',
    synopsis: 'High school student Ichigo Kurosaki, who has the ability to see ghosts, obtains the powers of a Soul Reaper to protect his family and town from evil spirits.',
    genres: ['Animation', 'Action', 'Fantasy'],
    seasonsCount: 16,
    episodesCount: 366,
    seasons: generateSeasons('Bleach', [
      { season: 1, epCount: 20 },
      { season: 2, epCount: 21 },
      { season: 3, epCount: 22 },
      { season: 4, epCount: 28 },
    ]),
  },
  {
    id: 'vinland-saga',
    imdbId: 'tt10233448',
    tmdbId: '83095',
    title: 'Vinland Saga',
    kind: 'Anime',
    year: 2019,
    rating: 8.8,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video126/v4/79/b4/d0/79b4d019-c7f3-948e-b01b-563e9ad10515/pr_source.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/vinlandBackdrop.jpg',
    synopsis: 'Thorfinn pursues a journey with his father\'s killer in order to take revenge and end his life in a duel as an honorable warrior.',
    genres: ['Animation', 'Action', 'Adventure'],
    seasonsCount: 2,
    episodesCount: 48,
    seasons: generateSeasons('Vinland Saga', [
      { season: 1, epCount: 24 },
      { season: 2, epCount: 24 },
    ]),
  },
  {
    id: 'sword-art-online',
    imdbId: 'tt2250192',
    tmdbId: '45782',
    title: 'Sword Art Online',
    kind: 'Anime',
    year: 2012,
    rating: 7.5,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video4/v4/fb/1e/2b/fb1e2b80-f1f4-7b47-0561-d2a3bf019f95/mzl.iunfbzyz.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/saoBackdrop.jpg',
    synopsis: 'Players of a virtual reality MMORPG discover they cannot log out, and dying in the game means dying in real life.',
    genres: ['Animation', 'Action', 'Sci-Fi'],
    seasonsCount: 4,
    episodesCount: 96,
    seasons: generateSeasons('Sword Art Online', [
      { season: 1, epCount: 25 },
      { season: 2, epCount: 24 },
    ]),
  },

  // --- TV SHOWS ---
  {
    id: 'rick-and-morty',
    imdbId: 'tt2861424',
    tmdbId: '60625',
    title: 'Rick and Morty',
    kind: 'Series',
    year: 2013,
    rating: 9.1,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music122/v4/6e/20/19/6e20197d-f742-49f7-394b-4c6ecdf63886/9781541433489.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/uAa1yYAMOfA9x55vf9erPzMyiiW.jpg',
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
    id: 'breaking-bad',
    imdbId: 'tt0903747',
    tmdbId: '1396',
    title: 'Breaking Bad',
    kind: 'Series',
    year: 2008,
    rating: 9.5,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/c2/a8/c3/c2a8c3d6-56cf-6817-c4e6-731b672b6a76/rm_image.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg',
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
    id: 'better-call-saul',
    imdbId: 'tt3032476',
    tmdbId: '60059',
    title: 'Better Call Saul',
    kind: 'Series',
    year: 2015,
    rating: 9.0,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/22/10/ed/2210ed0d-4159-ec5e-0223-f27e97a9c515/9798855568349.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/bcsBackdrop.jpg',
    synopsis: 'The trials and tribulations of criminal lawyer Jimmy McGill in the time before he established his strip-mall law office in Albuquerque, New Mexico.',
    genres: ['Crime', 'Drama'],
    seasonsCount: 6,
    episodesCount: 63,
    seasons: generateSeasons('Better Call Saul', [
      { season: 1, epCount: 10 },
      { season: 2, epCount: 10 },
      { season: 3, epCount: 10 },
      { season: 4, epCount: 10 },
      { season: 5, epCount: 10 },
      { season: 6, epCount: 13 },
    ]),
  },
  {
    id: 'game-of-thrones',
    imdbId: 'tt0944947',
    tmdbId: '1399',
    title: 'Game of Thrones',
    kind: 'Series',
    year: 2011,
    rating: 9.2,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music123/v4/ee/6a/18/ee6a1866-5e88-8640-19ae-f71797c3dfba/9781415900642.d.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/2OMG0YKMfwZ637v81wFiMEE2LE.jpg',
    synopsis: 'Seven noble families fight for control of the mythical land of Westeros, while an ancient enemy returns after being dormant for millennia.',
    genres: ['Drama', 'Action', 'Fantasy'],
    seasonsCount: 8,
    episodesCount: 73,
    seasons: generateSeasons('Game of Thrones', [
      { season: 1, epCount: 10 },
      { season: 2, epCount: 10 },
      { season: 3, epCount: 10 },
      { season: 4, epCount: 10 },
      { season: 5, epCount: 10 },
      { season: 6, epCount: 10 },
      { season: 7, epCount: 7 },
      { season: 8, epCount: 6 },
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
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/95/94/f6/9594f6f3-af8b-afcd-81d1-402ba2d26777/9798217078455.d.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/56v2KjBlU4XaOv9rVYEQypROD7P.jpg',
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
    id: 'the-boys',
    imdbId: 'tt1190634',
    tmdbId: '76479',
    title: 'The Boys',
    kind: 'Series',
    year: 2019,
    rating: 8.7,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video116/v4/1d/1c/51/1d1c5133-fa4d-6c8a-f652-79e035fb52b4/53109d20-5f76-4344-a001-c30015f2692a_2000x3000_BoysInTheBoat_CoverArt_LSR-srgb.lsr/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/m11LriplRiK2hKGxSubY816nGUt.jpg',
    synopsis: 'A fun and irreverent take on what happens when superheroes - who are as popular as celebrities - abuse their superpowers rather than use them for good.',
    genres: ['Action', 'Comedy', 'Sci-Fi'],
    seasonsCount: 4,
    episodesCount: 32,
    seasons: generateSeasons('The Boys', [
      { season: 1, epCount: 8 },
      { season: 2, epCount: 8 },
      { season: 3, epCount: 8 },
      { season: 4, epCount: 8 },
    ]),
  },
  {
    id: 'house-of-the-dragon',
    imdbId: 'tt11198330',
    tmdbId: '94997',
    title: 'House of the Dragon',
    kind: 'Series',
    year: 2022,
    rating: 8.4,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video221/v4/3b/7d/50/3b7d50bf-0701-4a61-8228-ab5afe927122/mzl.pdmhyqzl.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/etj8E2o0Visual.jpg',
    synopsis: 'The Targaryen dynasty is at the absolute height of its power, with more than 15 dragons under their control. But civil war brews.',
    genres: ['Action', 'Adventure', 'Drama'],
    seasonsCount: 2,
    episodesCount: 18,
    seasons: generateSeasons('House of the Dragon', [
      { season: 1, epCount: 10 },
      { season: 2, epCount: 8 },
    ]),
  },
  {
    id: 'from',
    imdbId: 'tt9813792',
    tmdbId: '124364',
    title: 'FROM',
    kind: 'Series',
    year: 2022,
    rating: 8.2,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/05/e9/5c/05e95c75-55e1-65cd-b416-c84188222452/9798890552778.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/fromBackdrop.jpg',
    synopsis: 'Unravel the mystery of a nightmarish town in middle America that traps all those who enter. As the unwilling residents fight to keep a sense of normalcy, threats loom.',
    genres: ['Drama', 'Horror', 'Mystery'],
    seasonsCount: 3,
    episodesCount: 30,
    seasons: generateSeasons('FROM', [
      { season: 1, epCount: 10 },
      { season: 2, epCount: 10 },
      { season: 3, epCount: 10 },
    ]),
  },
  {
    id: 'snowfall',
    imdbId: 'tt6439752',
    tmdbId: '71884',
    title: 'Snowfall',
    kind: 'Series',
    year: 2017,
    rating: 8.4,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/20/23/08/2023089c-23a0-47cb-dcff-1a0d47b8921d/9780062350947.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/snowfallBackdrop.jpg',
    synopsis: 'Set in Los Angeles 1983, a crack epidemic is about to hit the culture hard. The story follows several characters on a violent collision course.',
    genres: ['Crime', 'Drama'],
    seasonsCount: 6,
    episodesCount: 60,
    seasons: generateSeasons('Snowfall', [
      { season: 1, epCount: 10 },
      { season: 2, epCount: 10 },
      { season: 3, epCount: 10 },
      { season: 4, epCount: 10 },
      { season: 5, epCount: 10 },
      { season: 6, epCount: 10 },
    ]),
  },

  // --- MOVIES ---
  {
    id: 'dune-part-two',
    imdbId: 'tt15239678',
    tmdbId: '693134',
    title: 'Dune: Part Two',
    kind: 'Movie',
    year: 2024,
    rating: 8.5,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video221/v4/71/a8/31/71a8312e-a20a-29b2-af70-5cab08908657/aca7621e-74e7-419a-96cd-5aaff99fb0cc_DUNE_PART2_V_DD_KA_TT_2000x3000_300dpi_EN-srgb.lsr/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/xOMo8ScSu2236evRzudxN3m1d63.jpg',
    synopsis: 'Paul Atreides unites with Chani and the Fremen while seeking revenge against the conspirators who destroyed his family.',
    genres: ['Action', 'Adventure', 'Sci-Fi'],
    featured: true,
  },
  {
    id: 'oppenheimer',
    imdbId: 'tt15398776',
    tmdbId: '872585',
    title: 'Oppenheimer',
    kind: 'Movie',
    year: 2023,
    rating: 8.9,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/c5/12/b8/c512b816-6759-d93b-8176-8e57d4a8bad8/4205-square.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/fm6K8Oi23Nm9vpyTusvu3HxeuZg.jpg',
    synopsis: 'The story of American scientist J. Robert Oppenheimer and his role in the development of the atomic bomb.',
    genres: ['Biography', 'Drama', 'History'],
  },
  {
    id: 'deadpool-and-wolverine',
    imdbId: 'tt6263850',
    tmdbId: '533535',
    title: 'Deadpool & Wolverine',
    kind: 'Movie',
    year: 2024,
    rating: 7.8,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video221/v4/39/10/77/39107775-68ff-fb57-1906-aa1ee348c66e/DP3_KA_2000x3000_EN-srgb.lsr/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/yDHYTfA3R0jFYba16jBB1280.jpg',
    synopsis: 'Deadpool is offered a place in the Marvel Cinematic Universe by the Time Variance Authority, but instead recruits a variant of Wolverine to save his universe.',
    genres: ['Action', 'Comedy', 'Sci-Fi'],
    featured: true,
  },
  {
    id: 'spider-man-across-spider-verse',
    imdbId: 'tt9362722',
    tmdbId: '569094',
    title: 'Spider-Man: Across the Spider-Verse',
    kind: 'Movie',
    year: 2023,
    rating: 8.7,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video221/v4/5e/88/10/5e8810c1-9025-b950-8dae-cfdcb7dbd75f/DP_10232262_SPIDER-MANACROSSTHESPIDER-VERSE_2000x3000_PURPLEHUEKeyArt.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/4HjG6512Y3D7399v58uG8.jpg',
    synopsis: 'Miles Morales catapults across the Multiverse, where he encounters a team of Spider-People charged with protecting its very existence.',
    genres: ['Animation', 'Action', 'Adventure'],
  },
];

export function getFeaturedItems(): MediaItem[] {
  return CATALOG.filter(item => item.featured);
}

// Search catalog with substring matching & clean dynamic fallback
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

  // If query is present and no pre-loaded catalog match found, create dynamic entry without bad poster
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
      poster: '', // Empty poster string triggers sleek neon fallback card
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
