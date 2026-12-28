import type { MediaItem } from '../types/media';
import { getDesktopLocalFileUrl, initializeDesktopPlayback, isTauriRuntime, registerLocalFile } from './desktopBridge';

export interface LocalLibraryEntry { id: string; title: string; path: string; extension: string; createdAt: number }
const KEY = 'viewmaxxing.local-library.v1';
const allowed = new Set(['mp4', 'webm', 'mkv', 'm3u8']);
function read(): LocalLibraryEntry[] { try { const value = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(value) ? value.slice(0, 200) : []; } catch { return []; } }
function write(value: LocalLibraryEntry[]): void { try { localStorage.setItem(KEY, JSON.stringify(value.slice(0, 200))); } catch { /* ignore */ } }
export function listLocalLibrary(): LocalLibraryEntry[] { return isTauriRuntime() ? read() : []; }
export function clearLocalLibrary(): void { try { localStorage.removeItem(KEY); } catch { /* ignore */ } }
export function localEntryToMedia(entry: LocalLibraryEntry): MediaItem { return { id: `local-file:${entry.id}`, localFileId: entry.id, localFileExtension: entry.extension, title: entry.title, kind: 'Movie', poster: '/viewmaxxing-icon.png', backdrop: '/viewmaxxing-icon.png', year: new Date(entry.createdAt).getFullYear(), synopsis: 'A locally registered library file.', genres: ['Local Library'], catalogOrigin: 'curated' }; }
export function getLocalMediaById(id: string): MediaItem | null { const entry = read().find(candidate => `local-file:${candidate.id}` === id); return entry ? localEntryToMedia(entry) : null; }
export async function addLocalLibraryFile(path: string, title = path.split(/[\\/]/).pop() || 'Local video'): Promise<LocalLibraryEntry> {
  if (!isTauriRuntime()) throw new Error('Local Library is available in the desktop app only.');
  const extension = path.split('.').pop()?.toLowerCase() || '';
  if (!allowed.has(extension)) throw new Error('Choose an MP4, WebM, MKV, or M3U8 file.');
  const id = crypto.randomUUID(); await initializeDesktopPlayback(); await registerLocalFile(id, path, title);
  const entry = { id, title, path, extension, createdAt: Date.now() }; const next = read().filter(value => value.id !== id); next.unshift(entry); write(next); return entry;
}
export async function getLocalLibraryPlaybackUrl(id: string): Promise<string> { await initializeDesktopPlayback(); return getDesktopLocalFileUrl(id); }
