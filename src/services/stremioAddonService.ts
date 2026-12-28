import type { MediaItem } from '../types/media';
import { formatStremioVideoId, resolveImdbId } from './externalIdService';
import { recordExternalPlaybackAttempt } from './directPlaybackService';

export interface AddonManifest { id: string; name: string; version: string; resources: unknown[]; types?: string[]; idPrefixes?: string[] }
export interface AddonEntry { id: string; url: string; name: string; enabled: boolean; order: number; manifest?: AddonManifest; health?: 'unknown' | 'ok' | 'error'; lastError?: string }
export interface AddonStream { addonId: string; addonName: string; url: string; label: string; warning?: string }
const KEY = 'viewmaxxing.stremio-addons.v1';
const LIMIT = 20;

function read(): AddonEntry[] { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.slice(0, LIMIT) : []; } catch { return []; } }
function write(value: AddonEntry[]): void { try { localStorage.setItem(KEY, JSON.stringify(value.slice(0, LIMIT).map((entry, order) => ({ ...entry, order })))); } catch { /* ignore */ } }
export function listAddons(): AddonEntry[] { return read(); }
export function clearAddons(): void { try { localStorage.setItem(KEY, '[]'); } catch { /* ignore */ } }
export function removeAddon(id: string): void { write(read().filter(entry => entry.id !== id)); }
export function setAddonEnabled(id: string, enabled: boolean): void { write(read().map(entry => entry.id === id ? { ...entry, enabled } : entry)); }
export function moveAddon(id: string, direction: -1 | 1): void {
  const entries = read();
  const index = entries.findIndex(entry => entry.id === id);
  const nextIndex = index + direction;
  if (index < 0 || nextIndex < 0 || nextIndex >= entries.length) return;
  [entries[index], entries[nextIndex]] = [entries[nextIndex], entries[index]];
  write(entries);
}
export function exportAddons(): string { return JSON.stringify(read(), null, 2); }
export function importAddons(value: unknown): number {
  if (!Array.isArray(value) || value.length > LIMIT) throw new Error('Addon import must be an array of at most 20 entries.');
  const entries = value.map(candidate => {
    if (!candidate || typeof candidate !== 'object') throw new Error('Addon import contains an invalid entry.');
    const input = candidate as Record<string, unknown>;
    const manifest = validateManifest(input.manifest);
    const url = normalizeAddonUrl(typeof input.url === 'string' ? input.url : '');
    return { id: manifest.id, url, name: manifest.name, enabled: input.enabled !== false, order: 0, manifest, health: 'unknown' as const };
  });
  write(entries);
  return entries.length;
}

export function normalizeAddonUrl(input: string): string {
  const trimmed = input.trim().replace(/^stremio:\/\//i, 'https://').replace(/\/$/, '');
  const url = new URL(trimmed.endsWith('/manifest.json') ? trimmed : `${trimmed}/manifest.json`);
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw new Error('Addons must use HTTPS. HTTP is allowed only for localhost or 127.0.0.1.');
  return url.toString();
}

function validStringArray(value: unknown): value is string[] { return value === undefined || (Array.isArray(value) && value.length <= 100 && value.every(item => typeof item === 'string' && item.length > 0 && item.length < 120)); }
export function validateManifest(value: unknown): AddonManifest {
  if (!value || typeof value !== 'object') throw new Error('Addon manifest is not an object.');
  const manifest = value as Record<string, unknown>;
  if (typeof manifest.id !== 'string' || !/^[\w.-]+$/.test(manifest.id)) throw new Error('Addon manifest id is invalid.');
  if (typeof manifest.name !== 'string' || manifest.name.length < 1 || manifest.name.length > 120) throw new Error('Addon manifest name is invalid.');
  if (typeof manifest.version !== 'string' || !/^\d+\.\d+\.\d+/.test(manifest.version)) throw new Error('Addon manifest version is invalid.');
  if (!Array.isArray(manifest.resources) || manifest.resources.length > 50) throw new Error('Addon manifest resources are invalid.');
  if (!validStringArray(manifest.types) || !validStringArray(manifest.idPrefixes)) throw new Error('Addon manifest type filters are invalid.');
  return { id: manifest.id, name: manifest.name, version: manifest.version, resources: manifest.resources, ...(manifest.types ? { types: manifest.types } : {}), ...(manifest.idPrefixes ? { idPrefixes: manifest.idPrefixes } : {}) };
}

function resourceMatches(resource: unknown, manifest: AddonManifest, item: MediaItem, id: string): boolean {
  const value: string | Record<string, unknown> | null = typeof resource === 'string' ? resource : resource && typeof resource === 'object' ? resource as Record<string, unknown> : null;
  if (!value || (typeof value !== 'string' && typeof value.name !== 'string')) return false;
  const name = typeof value === 'string' ? value : value.name;
  if (name !== 'stream' && name !== 'streaming') return false;
  const types = typeof value === 'object' && Array.isArray(value.types) ? value.types : manifest.types;
  const prefixes = typeof value === 'object' && Array.isArray(value.idPrefixes) ? value.idPrefixes : manifest.idPrefixes;
  const allowedTypes = types || [];
  const kind = item.kind === 'Movie' ? 'movie' : item.kind === 'Anime' ? 'series' : 'series';
  return (!allowedTypes.length && !prefixes?.length) || (allowedTypes.length > 0 && allowedTypes.includes(kind)) || (prefixes?.length ? prefixes.some(prefix => id.startsWith(String(prefix))) : false);
}

export async function validateAddon(input: string, fetchImpl: typeof fetch = fetch): Promise<AddonEntry> {
  const url = normalizeAddonUrl(input);
  const controller = new AbortController(); const timer = window.setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetchImpl(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Manifest request failed (${response.status}).`);
    const manifest = validateManifest(await response.json());
    const entry: AddonEntry = { id: manifest.id, url, name: manifest.name, enabled: true, order: read().length, manifest, health: 'ok' };
    const next = read().filter(candidate => candidate.id !== entry.id); next.push(entry); write(next); return entry;
  } catch (error) { throw error instanceof Error ? error : new Error('Could not validate addon manifest.'); } finally { window.clearTimeout(timer); }
}

function directUrl(value: unknown): { url: string; warning?: string } | null {
  if (!value || typeof value !== 'object') return null;
  const stream = value as Record<string, unknown>;
  if (typeof stream.url !== 'string') return null;
  if (stream.infoHash || stream.magnet || stream.externalUrl || stream.ytId || stream.tarUrls) return null;
  try {
    const url = new URL(stream.url);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const warnings = [
      stream.notWebReady ? 'notWebReady' : '',
      stream.proxyHeaders ? 'unsafe proxyHeaders ignored' : '',
    ].filter(Boolean);
    return { url: url.toString(), ...(warnings.length ? { warning: warnings.join('; ') } : {}) };
  } catch { return null; }
}

export async function queryAddonStreams(item: MediaItem, season = 1, episode = 1, fetchImpl: typeof fetch = fetch): Promise<AddonStream[]> {
  const imdbId = await resolveImdbId(item);
  if (!imdbId) return [];
  const videoId = formatStremioVideoId(imdbId, item.kind, season, episode);
  const addons = read().filter(entry => entry.enabled && entry.manifest && entry.manifest.resources.some(resource => resourceMatches(resource, entry.manifest as AddonManifest, item, videoId)));
  const responses = await Promise.allSettled(addons.map(async addon => {
    const type = item.kind === 'Movie' ? 'movie' : 'series';
    const endpoint = addon.url.replace(/\/manifest\.json$/, '') + `/stream/${type}/${encodeURIComponent(videoId)}.json`;
    const controller = new AbortController(); const timer = window.setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetchImpl(endpoint, { signal: controller.signal });
      if (!response.ok) throw new Error(`stream request ${response.status}`);
      const payload = await response.json() as { streams?: unknown };
      const streams = Array.isArray(payload.streams) ? payload.streams : [];
      const result = streams.map(value => { const direct = directUrl(value); return direct ? { addonId: addon.id, addonName: addon.name, url: direct.url, label: typeof (value as Record<string, unknown>)?.title === 'string' ? String((value as Record<string, unknown>).title) : addon.name, ...(direct.warning ? { warning: direct.warning } : {}) } : null; }).filter((value): value is AddonStream => Boolean(value));
      recordExternalPlaybackAttempt(`addon:${addon.name}`, endpoint, item.kind === 'Movie' ? 'movie' : item.kind === 'Anime' ? 'anime' : 'tv', result.length ? 'success' : 'failed', result.length ? undefined : 'No admissible direct HTTP(S) stream.');
      return result;
    } catch (error) {
      recordExternalPlaybackAttempt(`addon:${addon.name}`, endpoint, item.kind === 'Movie' ? 'movie' : item.kind === 'Anime' ? 'anime' : 'tv', 'failed', error instanceof Error ? error.message : 'Addon request failed.');
      throw error;
    } finally { window.clearTimeout(timer); }
  }));
  return responses.flatMap(result => result.status === 'fulfilled' ? result.value : []);
}
