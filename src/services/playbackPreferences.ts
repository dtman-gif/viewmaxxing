export interface PlaybackPreferences {
  volume: number;
  muted: boolean;
}

export const DEFAULT_PLAYBACK_PREFERENCES: PlaybackPreferences = {
  volume: 0.5,
  muted: false,
};

const STORAGE_KEY = 'vm_playback_preferences_v1';
const CHANGE_EVENT = 'vm-playback-preferences-change';

function clampVolume(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_PLAYBACK_PREFERENCES.volume;
  return Math.min(1, Math.max(0, parsed));
}

export function readPlaybackPreferences(): PlaybackPreferences {
  if (typeof localStorage === 'undefined') return DEFAULT_PLAYBACK_PREFERENCES;

  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') as Partial<PlaybackPreferences>;
    return {
      volume: clampVolume(parsed.volume),
      muted: parsed.muted === true,
    };
  } catch {
    return DEFAULT_PLAYBACK_PREFERENCES;
  }
}

export function writePlaybackPreferences(preferences: PlaybackPreferences): void {
  const next = {
    volume: clampVolume(preferences.volume),
    muted: preferences.muted === true,
  };

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Playback must continue when storage is disabled or full.
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<PlaybackPreferences>(CHANGE_EVENT, { detail: next }));
  }
}

export function subscribePlaybackPreferences(
  listener: (preferences: PlaybackPreferences) => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined;

  const handleChange = (event: Event) => {
    const detail = (event as CustomEvent<PlaybackPreferences>).detail;
    listener(detail || readPlaybackPreferences());
  };
  const handleStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) listener(readPlaybackPreferences());
  };

  window.addEventListener(CHANGE_EVENT, handleChange);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, handleChange);
    window.removeEventListener('storage', handleStorage);
  };
}
