export interface PlaybackPreferences {
  volume: number;
  muted: boolean;
}

export type PlayerLayout = 'focus' | 'workspace';

export const DEFAULT_PLAYBACK_PREFERENCES: PlaybackPreferences = {
  volume: 0.5,
  muted: false,
};

const STORAGE_KEY = 'vm_playback_preferences_v1';
const CHANGE_EVENT = 'vm-playback-preferences-change';
const PLAYER_LAYOUT_STORAGE_KEY = 'vm_player_layout_v1';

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

export function readPlayerLayout(): PlayerLayout {
  if (typeof localStorage === 'undefined') return 'focus';

  try {
    return localStorage.getItem(PLAYER_LAYOUT_STORAGE_KEY) === 'workspace'
      ? 'workspace'
      : 'focus';
  } catch {
    return 'focus';
  }
}

export function writePlayerLayout(layout: PlayerLayout): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PLAYER_LAYOUT_STORAGE_KEY, layout);
    }
  } catch {
    // Keep the layout toggle usable when storage is disabled or full.
  }
}

export type SubtitleFontSize = 'small' | 'medium' | 'large' | 'xlarge';
export type SubtitleTextColor = 'white' | 'yellow' | 'cyan' | 'green';
export type SubtitleBgColor = 'none' | 'translucent' | 'solid' | 'box';
export type SubtitleTextShadow = 'outline' | 'shadow' | 'glow' | 'none';

export interface SubtitlePreferences {
  enabled: boolean;
  fontSize: SubtitleFontSize;
  textColor: SubtitleTextColor;
  backgroundColor: SubtitleBgColor;
  textShadow: SubtitleTextShadow;
}

export const DEFAULT_SUBTITLE_PREFERENCES: SubtitlePreferences = {
  enabled: true,
  fontSize: 'medium',
  textColor: 'yellow',
  backgroundColor: 'translucent',
  textShadow: 'outline',
};

const SUBTITLE_PREFERENCES_STORAGE_KEY = 'vm_subtitle_preferences_v1';
const SUBTITLE_CHANGE_EVENT = 'vm-subtitle-preferences-change';

export function getSubtitleCssValues(prefs: SubtitlePreferences) {
  const fontSizeMap: Record<SubtitleFontSize, string> = {
    small: '0.95rem',
    medium: '1.2rem',
    large: '1.5rem',
    xlarge: '1.85rem',
  };
  const colorMap: Record<SubtitleTextColor, string> = {
    white: '#FFFFFF',
    yellow: '#FFE600',
    cyan: '#00F0FF',
    green: '#4ADE80',
  };
  const bgMap: Record<SubtitleBgColor, string> = {
    none: 'transparent',
    translucent: 'rgba(0, 0, 0, 0.72)',
    solid: '#000000',
    box: 'rgba(15, 10, 30, 0.88)',
  };
  const shadowMap: Record<SubtitleTextShadow, string> = {
    outline: '-1.5px -1.5px 0 #000, 1.5px -1.5px 0 #000, -1.5px 1.5px 0 #000, 1.5px 1.5px 0 #000, 0 2px 4px rgba(0,0,0,0.9)',
    shadow: '2px 2px 4px #000000, 0 0 6px #000000',
    glow: '0 0 8px rgba(0, 240, 255, 0.7), 0 0 12px rgba(0,0,0,0.9)',
    none: 'none',
  };

  return {
    fontSize: fontSizeMap[prefs.fontSize] || fontSizeMap.medium,
    color: colorMap[prefs.textColor] || colorMap.yellow,
    backgroundColor: bgMap[prefs.backgroundColor] || bgMap.translucent,
    textShadow: shadowMap[prefs.textShadow] || shadowMap.outline,
  };
}

export function readSubtitlePreferences(): SubtitlePreferences {
  if (typeof localStorage === 'undefined') return DEFAULT_SUBTITLE_PREFERENCES;
  try {
    const raw = localStorage.getItem(SUBTITLE_PREFERENCES_STORAGE_KEY);
    if (!raw) return DEFAULT_SUBTITLE_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<SubtitlePreferences>;
    return {
      enabled: parsed.enabled !== false,
      fontSize: parsed.fontSize || DEFAULT_SUBTITLE_PREFERENCES.fontSize,
      textColor: parsed.textColor || DEFAULT_SUBTITLE_PREFERENCES.textColor,
      backgroundColor: parsed.backgroundColor || DEFAULT_SUBTITLE_PREFERENCES.backgroundColor,
      textShadow: parsed.textShadow || DEFAULT_SUBTITLE_PREFERENCES.textShadow,
    };
  } catch {
    return DEFAULT_SUBTITLE_PREFERENCES;
  }
}

export function writeSubtitlePreferences(preferences: SubtitlePreferences): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SUBTITLE_PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
    }
  } catch {}
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<SubtitlePreferences>(SUBTITLE_CHANGE_EVENT, { detail: preferences }));
  }
}

export function subscribeSubtitlePreferences(
  listener: (preferences: SubtitlePreferences) => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handleChange = (event: Event) => {
    const detail = (event as CustomEvent<SubtitlePreferences>).detail;
    listener(detail || readSubtitlePreferences());
  };
  const handleStorage = (event: StorageEvent) => {
    if (event.key === SUBTITLE_PREFERENCES_STORAGE_KEY) listener(readSubtitlePreferences());
  };
  window.addEventListener(SUBTITLE_CHANGE_EVENT, handleChange);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(SUBTITLE_CHANGE_EVENT, handleChange);
    window.removeEventListener('storage', handleStorage);
  };
}
