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
  // --- NARUTO FRANCHISE ---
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
    featured: true,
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
    id: 'boruto-naruto-next-generations',
    imdbId: 'tt6342474',
    tmdbId: '70881',
    title: 'Boruto: Naruto Next Generations',
    kind: 'Anime',
    year: 2017,
    rating: 7.2,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Podcasts125/v4/58/3e/fe/583efe0f-6308-2ca4-4dea-26714a263ee2/mza_5326151927211389722.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/borutoBackdrop.jpg',
    synopsis: 'Son of Naruto Uzumaki, Boruto follows in his father\'s footsteps along with his friends to become great ninja.',
    genres: ['Animation', 'Action', 'Adventure'],
    seasonsCount: 17,
    episodesCount: 293,
    seasons: generateSeasons('Boruto', [
      { season: 1, epCount: 30 },
      { season: 2, epCount: 25 },
      { season: 3, epCount: 25 },
      { season: 4, epCount: 25 },
    ]),
  },
  {
    id: 'the-last-naruto-the-movie',
    imdbId: 'tt3717532',
    tmdbId: '317442',
    title: 'The Last: Naruto the Movie',
    kind: 'Anime',
    year: 2014,
    rating: 7.8,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/42/57/e0/4257e094-db61-811c-7632-b31e837d3a19/9781094457093.png/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/theLastBackdrop.jpg',
    synopsis: 'Two years after the Fourth Shinobi World War, the moon begins to fall towards Earth. Hanabi Hyuga is kidnapped by Toneri Otsutsuki, and Naruto must lead a mission to save her and the world.',
    genres: ['Animation', 'Action', 'Romance'],
  },
  {
    id: 'road-to-ninja-naruto-the-movie',
    imdbId: 'tt2276067',
    tmdbId: '127532',
    title: 'Road to Ninja: Naruto the Movie',
    kind: 'Anime',
    year: 2012,
    rating: 7.6,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Podcasts211/v4/41/b2/3e/41b23edc-aec7-3706-73f0-67d5c56c8a97/mza_13778221928152738632.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/roadToNinjaBackdrop.jpg',
    synopsis: 'Naruto and Sakura are transported to an alternate reality by Tobi using the Limited Tsukuyomi, where Naruto\'s parents are still alive.',
    genres: ['Animation', 'Action', 'Adventure'],
  },
  {
    id: 'naruto-ninja-clash-in-the-land-of-snow',
    imdbId: 'tt0452654',
    tmdbId: '35056',
    title: 'Naruto Movie: Ninja Clash in the Land of Snow',
    kind: 'Anime',
    year: 2004,
    rating: 7.2,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Podcasts126/v4/f2/5b/f5/f25bf584-a980-5552-7c0c-b88ab637055a/mza_7855660473817863281.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/ninjaClashBackdrop.jpg',
    synopsis: 'Naruto and Team 7 are tasked with protecting a famous actress named Yukie Fujikaze on her journey to the Land of Snow.',
    genres: ['Animation', 'Action', 'Adventure'],
  },

  // --- POPULAR ANIME ---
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
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video112/v4/24/49/a0/2449a039-3870-07bf-c6df-42003c27181c/DemonSlayer_S4_2000x3000.jpg/600x600bb.jpg',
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
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video126/v4/39/38/20/39382046-2486-a058-208b-42003c27181c/JujutsuKaisen_S2_2000x3000.jpg/600x600bb.jpg',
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
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video112/v4/73/42/12/73421290-7815-3850-8438-42003c27181c/SoloLeveling_S1_2000x3000.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/soloLevelingBackdrop.jpg',
    synopsis: 'In a world where hunters, humans who possess magical powers, must battle deadly monsters to protect mankind from annihilation, a notoriously weak hunter named Sung Jinwoo finds himself in a seamless struggle for survival.',
    genres: ['Animation', 'Action', 'Fantasy'],
    seasonsCount: 1,
    episodesCount: 12,
    seasons: generateSeasons('Solo Leveling', [
      { season: 1, epCount: 12 },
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
    id: 'game-of-thrones',
    imdbId: 'tt0944947',
    tmdbId: '1399',
    title: 'Game of Thrones',
    kind: 'Series',
    year: 2011,
    rating: 9.2,
    poster: 'https://image.tmdb.org/t/p/w500/1XS1oqL89opfnbLl8WnZY1y1uFi.jpg',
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
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video112/v4/85/51/9d/85519db8-59df-7f93-018f-22003c27181c/TheBoys_S3_2000x3000.jpg/600x600bb.jpg',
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
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video211/v4/3f/82/35/3f82352a-9e19-0f4a-8742-dfdf649f78fb/HOTDS2_KA_KA_2000x3000_EN-srgb.lsr/600x600bb.jpg',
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
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video211/v4/92/df/84/92df8417-640a-5b12-ca17-5e93bd579ecb/FROM_S3_KEY_ART_2000x3000_EN-srgb.lsr/600x600bb.jpg',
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
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video116/v4/44/22/a9/4422a9eb-9489-0158-b631-f2f2541459a7/Snowfall_S6_2000x3000.jpg/600x600bb.jpg',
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
  {
    id: 'interstellar',
    imdbId: 'tt0816692',
    tmdbId: '157336',
    title: 'Interstellar',
    kind: 'Movie',
    year: 2014,
    rating: 8.7,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video122/v4/a4/43/6e/a4436e29-281b-53c8-2b22-83b33df19293/Interstellar_2000x3000.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/interstellarBackdrop.jpg',
    synopsis: 'When Earth becomes uninhabitable in the future, a farmer and ex-NASA pilot, Joseph Cooper, is tasked to pilot a spacecraft, along with a team of researchers, to find a new planet for humans.',
    genres: ['Adventure', 'Drama', 'Sci-Fi'],
  },
  {
    id: 'the-dark-knight',
    imdbId: 'tt0468569',
    tmdbId: '155',
    title: 'The Dark Knight',
    kind: 'Movie',
    year: 2008,
    rating: 9.0,
    poster: 'https://is1-ssl.mzstatic.com/image/thumb/Video112/v4/58/b0/02/58b00244-245a-c603-c21d-9336bb33967d/TheDarkKnight_2000x3000.jpg/600x600bb.jpg',
    backdrop: 'https://image.tmdb.org/t/p/w1280/darkKnightBackdrop.jpg',
    synopsis: 'When the menace known as the Joker wreaks havoc and chaos on the people of Gotham, Batman must accept one of the greatest psychological and physical tests of his ability to fight injustice.',
    genres: ['Action', 'Crime', 'Drama'],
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
