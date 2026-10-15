import { readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

export const PLAYBACK_PROOF_TTL_MS = 24 * 60 * 60 * 1000;
export const VIDNEST_PROVIDERS = new Set([
  'vidnest-standard',
  'vidnest-english',
  'vidnest-bluevod',
  'vidnest-dub',
  'vidnest-sub',
]);
export const VALID_AUDIO = new Set(['dub', 'sub', 'english', 'original']);
export const ANIME_AUDIO_ORDER = ['dub', 'sub'];
export const VALID_KINDS = new Set(['Movie', 'Series', 'Anime']);
export const UNSAFE_TITLE_MARKERS = /\b(?:cam|hdcam|telesync|telecine|screener|workprint|pre[- ]?release)\b/i;

function issue(issues, message) {
  issues.push(message);
}

function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function isFresh(checkedAt, now) {
  const timestamp = Date.parse(checkedAt);
  return Number.isFinite(timestamp) && timestamp <= now && now - timestamp <= PLAYBACK_PROOF_TTL_MS;
}

function collectForbiddenKeys(value, location, issues) {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (/^(?:url|sourceUrl|streamUrl|embedUrl|directUrl|playbackUrl|iframeUrl)$/i.test(key)) {
      issue(issues, `${location}.${key}: direct playback URLs are not accepted; use an approved provider id and native proof`);
    }
    if (child && typeof child === 'object') collectForbiddenKeys(child, `${location}.${key}`, issues);
  }
}

function validateProof(proof, candidate, episode, now, issues) {
  if (!proof || typeof proof !== 'object') {
    issue(issues, 'nativeProof contains a non-object entry');
    return;
  }
  const label = `${candidate.title.id}${episode ? ` S${episode.seasonNumber} E${episode.episodeNumber}` : ''}`;
  if (!VIDNEST_PROVIDERS.has(proof.provider)) issue(issues, `${label}: proof provider is not an approved native provider`);
  if (!VALID_AUDIO.has(proof.audio)) issue(issues, `${label}: proof audio must be one of dub, sub, english, original`);
  if (proof.identityVerified !== true) issue(issues, `${label}: proof must verify title and episode identity`);
  if (proof.nativeMedia !== true) issue(issues, `${label}: proof must use native media`);
  if (!isFresh(proof.checkedAt, now)) issue(issues, `${label}: proof is missing or older than the 24-hour native-proof window`);
  if (!Number.isFinite(Number(proof.durationSeconds)) || Number(proof.durationSeconds) <= 60) {
    issue(issues, `${label}: proof needs a plausible duration over 60 seconds`);
  }
  if (!Number.isFinite(Number(proof.playheadSeconds)) || Number(proof.playheadSeconds) < 5) {
    issue(issues, `${label}: proof needs at least five seconds of advancing playhead`);
  }
  if (Number(proof.playheadSeconds) >= Number(proof.durationSeconds)) {
    issue(issues, `${label}: proof playhead cannot be at or beyond the media duration`);
  }
  if (proof.title !== candidate.title.title) issue(issues, `${label}: proof title does not match the candidate title`);
  if (episode) {
    if (proof.scope !== 'episode') issue(issues, `${label}: episode proof must have scope=episode`);
    if (Number(proof.seasonNumber) !== episode.seasonNumber || Number(proof.episodeNumber) !== episode.episodeNumber) {
      issue(issues, `${label}: proof season/episode does not match the candidate episode`);
    }
    if (proof.episodeTitle !== episode.title) issue(issues, `${label}: proof episode title does not match the candidate episode`);
  } else if (proof.scope !== 'title') {
    issue(issues, `${label}: movie proof must have scope=title`);
  }
}

function proofMatches(proof, candidate, episode) {
  if (!proof || typeof proof !== 'object') return false;
  if (episode) {
    return proof.scope === 'episode'
      && proof.title === candidate.title.title
      && proof.episodeTitle === episode.title
      && Number(proof.seasonNumber) === episode.seasonNumber
      && Number(proof.episodeNumber) === episode.episodeNumber;
  }
  return proof.scope === 'title' && proof.title === candidate.title.title;
}

function requiredAudioForEpisode(candidate, episode) {
  if (candidate.title.kind !== 'Anime') return [['english', 'original']];
  const audio = Array.isArray(episode.verifiedAudio) ? episode.verifiedAudio : ['dub'];
  return audio.map(value => [value]);
}

export function validateCatalogCandidate(candidate, { now = Date.now(), promote = false } = {}) {
  const issues = [];
  const title = candidate?.title;
  if (!candidate || typeof candidate !== 'object') return { ok: false, issues: ['candidate must be an object'] };
  if (!title || typeof title !== 'object') return { ok: false, issues: ['candidate.title must be an object'] };
  if (!title.id || typeof title.id !== 'string' || !/^[a-z0-9][a-z0-9-]+$/.test(title.id)) issue(issues, 'title.id must be a stable lowercase slug');
  if (!title.title || typeof title.title !== 'string' || title.title.trim().length < 2) issue(issues, 'title.title must be a non-empty display title');
  if (UNSAFE_TITLE_MARKERS.test(title.title || '')) issue(issues, `${title.title}: unsafe release marker is not admitted`);
  if (!VALID_KINDS.has(title.kind)) issue(issues, 'title.kind must be Movie, TV, or Anime');
  if (!['live', 'pending'].includes(title.catalogOrigin)) issue(issues, 'title.catalogOrigin must be pending for a candidate');
  for (const imageKey of ['poster', 'backdrop']) {
    if (!isHttpUrl(title[imageKey]) || /example\.com|placeholder|lorem/i.test(String(title[imageKey] || ''))) {
      issue(issues, `title.${imageKey} must be a real non-placeholder image URL`);
    }
  }
  if ((title.kind === 'Movie' || title.kind === 'Series') && !title.tmdbId) issue(issues, `${title.kind} candidate needs a TMDB id`);
  if (title.kind === 'Anime' && !title.anilistId && !title.anilistSeasonIds) issue(issues, 'Anime candidate needs an AniList identity');

  const episodes = Array.isArray(candidate.episodes) ? candidate.episodes : [];
  const episodeKeys = new Set();
  for (const episode of episodes) {
    const key = `${title.id}:s${episode?.seasonNumber}:e${episode?.episodeNumber}`;
    if (!Number.isInteger(episode?.seasonNumber) || episode.seasonNumber < 1) issue(issues, `${key}: invalid season number`);
    if (!Number.isInteger(episode?.episodeNumber) || episode.episodeNumber < 1) issue(issues, `${key}: invalid episode number`);
    if (episodeKeys.has(key)) issue(issues, `${key}: duplicate episode`);
    episodeKeys.add(key);
    if (!episode?.title || typeof episode.title !== 'string') issue(issues, `${key}: missing episode title`);
    if (UNSAFE_TITLE_MARKERS.test(episode?.title || '')) issue(issues, `${key}: unsafe release marker is not admitted`);
    if (episode?.playbackAvailable !== false && episode?.playbackAvailable !== true) issue(issues, `${key}: playbackAvailable must be explicit`);
    if (title.kind === 'Anime' && episode.verifiedAudio !== undefined) {
      if (!Array.isArray(episode.verifiedAudio) || episode.verifiedAudio.length === 0 || episode.verifiedAudio.some(audio => !['dub', 'sub'].includes(audio))) {
        issue(issues, `${key}: verifiedAudio must contain only dub/sub`);
      }
      if (Array.isArray(episode.verifiedAudio) && episode.verifiedAudio.includes('dub') && episode.verifiedAudio[0] !== ANIME_AUDIO_ORDER[0]) {
        issue(issues, `${key}: English dub must be first in verifiedAudio`);
      }
    }
  }

  collectForbiddenKeys(candidate, 'candidate', issues);
  const proofs = Array.isArray(candidate.nativeProof) ? candidate.nativeProof : [];
  for (const proof of proofs) {
    if (proof?.scope === 'title') {
      validateProof(proof, candidate, null, now, issues);
    } else if (proof?.scope === 'episode') {
      const episode = episodes.find(candidateEpisode => proofMatches(proof, candidate, candidateEpisode));
      if (!episode) issue(issues, 'nativeProof episode entry does not match an episode in the candidate');
      else validateProof(proof, candidate, episode, now, issues);
    } else {
      issue(issues, 'nativeProof scope must be title or episode');
    }
  }
  const needsStrictProof = promote || candidate.promote === true;
  if (needsStrictProof && title.catalogOrigin !== 'pending') issue(issues, 'promotion checks must start from a pending candidate');

  if (needsStrictProof) {
    const checkProof = (episode) => {
      const matches = proofs.filter(proof => proofMatches(proof, candidate, episode));
      const requiredAudio = episode ? requiredAudioForEpisode(candidate, episode) : [['english', 'original']];
      for (const audioOptions of requiredAudio) {
        if (!matches.some(proof => audioOptions.includes(proof.audio) && proof.identityVerified === true && proof.nativeMedia === true && isFresh(proof.checkedAt, now))) {
          issue(issues, `${title.id}${episode ? ` S${episode.seasonNumber} E${episode.episodeNumber}` : ''}: missing fresh native proof for ${audioOptions.join('/')}`);
        }
      }
      if (episode && episode.playbackAvailable !== true) issue(issues, `${title.id} S${episode.seasonNumber} E${episode.episodeNumber}: promoted episodes must set playbackAvailable=true`);
    };
    if (episodes.length > 0) episodes.forEach(checkProof);
    else checkProof(null);
  } else {
    if (title.catalogOrigin !== 'pending') issue(issues, 'non-promoted candidates must remain catalogOrigin=pending');
    episodes.forEach(episode => {
      if (episode.playbackAvailable !== false) issue(issues, `${title.id} S${episode.seasonNumber} E${episode.episodeNumber}: pending episodes must set playbackAvailable=false`);
    });
  }

  return { ok: issues.length === 0, issues, promotionReady: needsStrictProof && issues.length === 0 };
}

async function main() {
  const candidatePathArg = process.argv.find(argument => argument.startsWith('--candidate='));
  if (!candidatePathArg) {
    console.error('Usage: node scripts/catalog_candidate_validate.mjs --candidate=path.json [--promote]');
    process.exitCode = 2;
    return;
  }
  const candidatePath = path.resolve(candidatePathArg.slice('--candidate='.length));
  const candidate = JSON.parse(await readFile(candidatePath, 'utf8'));
  const result = validateCatalogCandidate(candidate, { promote: process.argv.includes('--promote') });
  console.log(JSON.stringify({ candidate: candidatePath, ...result }, null, 2));
  if (!result.ok) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) await main();
