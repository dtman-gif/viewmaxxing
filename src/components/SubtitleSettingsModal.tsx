import React from 'react';
import {
  SubtitlePreferences,
  DEFAULT_SUBTITLE_PREFERENCES,
  getSubtitleCssValues,
} from '../services/playbackPreferences';

interface SubtitleSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  preferences: SubtitlePreferences;
  onChange: (preferences: SubtitlePreferences) => void;
}

const PRESETS: Array<{
  name: string;
  desc: string;
  prefs: Omit<SubtitlePreferences, 'enabled'>;
}> = [
  {
    name: 'Anime Yellow',
    desc: 'Classic Japanese anime subtitle look',
    prefs: {
      fontSize: 'medium',
      textColor: 'yellow',
      backgroundColor: 'translucent',
      textShadow: 'outline',
    },
  },
  {
    name: 'Clean White',
    desc: 'Crisp white with shadow outline',
    prefs: {
      fontSize: 'medium',
      textColor: 'white',
      backgroundColor: 'none',
      textShadow: 'outline',
    },
  },
  {
    name: 'Cyberpunk Cyan',
    desc: 'Futuristic cyan glow on dark box',
    prefs: {
      fontSize: 'medium',
      textColor: 'cyan',
      backgroundColor: 'box',
      textShadow: 'glow',
    },
  },
  {
    name: 'High Contrast',
    desc: 'Maximum legibility on bright backgrounds',
    prefs: {
      fontSize: 'large',
      textColor: 'white',
      backgroundColor: 'solid',
      textShadow: 'outline',
    },
  },
];

export const SubtitleSettingsModal: React.FC<SubtitleSettingsModalProps> = ({
  isOpen,
  onClose,
  preferences,
  onChange,
}) => {
  if (!isOpen) return null;

  const css = getSubtitleCssValues(preferences);

  const update = (partial: Partial<SubtitlePreferences>) => {
    onChange({ ...preferences, ...partial });
  };

  const handleReset = () => {
    onChange(DEFAULT_SUBTITLE_PREFERENCES);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="subtitle-settings-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg rounded-2xl border border-white/10 bg-[#0d0718] p-5 sm:p-6 shadow-2xl text-gray-200 overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-magenta/20 text-magenta font-bold text-base">
              💬
            </span>
            <div>
              <h2 id="subtitle-settings-title" className="text-base font-bold text-white font-display">
                Subtitle Customizer
              </h2>
              <p className="text-[11px] font-mono text-gray-400">
                Personalize subtitles for Japanese audio & captions
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition"
            title="Close"
          >
            ✕
          </button>
        </div>

        {/* Live Preview Box */}
        <div className="mt-4">
          <div className="text-[10px] font-mono uppercase tracking-wider text-cyan font-bold mb-1.5 flex items-center justify-between">
            <span>Live Preview</span>
            <span className="text-gray-400 normal-case">
              {preferences.enabled ? 'Subtitles Active' : 'Subtitles Off'}
            </span>
          </div>
          <div className="relative h-28 w-full rounded-xl overflow-hidden border border-white/10 bg-gradient-to-br from-indigo-950/80 via-black to-purple-950/80 flex items-end justify-center pb-3 px-4 shadow-inner">
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-purple-900/20 via-transparent to-transparent pointer-events-none" />
            {preferences.enabled ? (
              <span
                style={{
                  fontSize: css.fontSize,
                  color: css.color,
                  backgroundColor: css.backgroundColor,
                  textShadow: css.textShadow,
                  padding: '2px 8px',
                  borderRadius: '4px',
                  lineHeight: '1.3',
                  maxWidth: '90%',
                  textAlign: 'center',
                  fontFamily: 'ui-sans-serif, system-ui, -apple-system, sans-serif',
                }}
              >
                I haven't given up yet! My magic is never giving up!
              </span>
            ) : (
              <span className="text-xs text-gray-500 font-mono italic">
                (Subtitles are currently disabled)
              </span>
            )}
          </div>
        </div>

        {/* Subtitle On/Off Toggle */}
        <div className="mt-4 flex items-center justify-between p-3 rounded-xl border border-white/10 bg-white/[0.03]">
          <div>
            <p className="text-xs font-semibold text-white">Enable Subtitles</p>
            <p className="text-[10px] text-gray-400">Display subtitles during playback</p>
          </div>
          <button
            type="button"
            onClick={() => update({ enabled: !preferences.enabled })}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
              preferences.enabled ? 'bg-magenta' : 'bg-white/20'
            }`}
            role="switch"
            aria-checked={preferences.enabled}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                preferences.enabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="mt-4 space-y-4 max-h-[42vh] overflow-y-auto pr-1">
          {/* Quick Presets */}
          <div>
            <label className="text-[11px] font-mono text-gray-400 uppercase tracking-wider block mb-2">
              Quick Presets
            </label>
            <div className="grid grid-cols-2 gap-2">
              {PRESETS.map(preset => {
                const isActive =
                  preferences.textColor === preset.prefs.textColor &&
                  preferences.backgroundColor === preset.prefs.backgroundColor &&
                  preferences.textShadow === preset.prefs.textShadow;
                return (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => update(preset.prefs)}
                    className={`p-2.5 rounded-xl border text-left transition ${
                      isActive
                        ? 'border-magenta/70 bg-magenta/20 text-white shadow-sm shadow-magenta/20'
                        : 'border-white/10 bg-white/[0.025] text-gray-300 hover:border-magenta/40 hover:bg-white/[0.05]'
                    }`}
                  >
                    <p className="text-xs font-bold">{preset.name}</p>
                    <p className="text-[10px] text-gray-400 truncate mt-0.5">{preset.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Font Size */}
          <div>
            <label className="text-[11px] font-mono text-gray-400 uppercase tracking-wider block mb-2">
              Font Size
            </label>
            <div className="grid grid-cols-4 gap-2">
              {(
                [
                  { id: 'small', label: 'Small', sub: '80%' },
                  { id: 'medium', label: 'Medium', sub: '100%' },
                  { id: 'large', label: 'Large', sub: '125%' },
                  { id: 'xlarge', label: 'Extra', sub: '155%' },
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => update({ fontSize: opt.id })}
                  className={`py-2 px-1 rounded-xl border text-center transition ${
                    preferences.fontSize === opt.id
                      ? 'border-cyan bg-cyan/20 text-cyan-100 font-bold shadow-sm shadow-cyan/20'
                      : 'border-white/10 bg-white/[0.02] text-gray-400 hover:border-white/30 hover:text-white'
                  }`}
                >
                  <span className="block text-xs">{opt.label}</span>
                  <span className="block text-[9px] font-mono opacity-60">{opt.sub}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Text Color */}
          <div>
            <label className="text-[11px] font-mono text-gray-400 uppercase tracking-wider block mb-2">
              Text Color
            </label>
            <div className="grid grid-cols-4 gap-2">
              {(
                [
                  { id: 'yellow', label: 'Yellow', hex: '#FFE600' },
                  { id: 'white', label: 'White', hex: '#FFFFFF' },
                  { id: 'cyan', label: 'Cyan', hex: '#00F0FF' },
                  { id: 'green', label: 'Green', hex: '#4ADE80' },
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => update({ textColor: opt.id })}
                  className={`py-2 px-2 rounded-xl border flex items-center justify-center gap-1.5 transition ${
                    preferences.textColor === opt.id
                      ? 'border-magenta bg-magenta/20 text-white font-bold'
                      : 'border-white/10 bg-white/[0.02] text-gray-400 hover:border-white/30 hover:text-white'
                  }`}
                >
                  <span
                    className="w-3 h-3 rounded-full border border-black/40 shrink-0"
                    style={{ backgroundColor: opt.hex }}
                  />
                  <span className="text-xs">{opt.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Background */}
          <div>
            <label className="text-[11px] font-mono text-gray-400 uppercase tracking-wider block mb-2">
              Background Style
            </label>
            <div className="grid grid-cols-4 gap-2">
              {(
                [
                  { id: 'translucent', label: 'Translucent' },
                  { id: 'none', label: 'None' },
                  { id: 'solid', label: 'Solid Black' },
                  { id: 'box', label: 'Dark Panel' },
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => update({ backgroundColor: opt.id })}
                  className={`py-2 px-1 rounded-xl border text-center transition ${
                    preferences.backgroundColor === opt.id
                      ? 'border-cyan bg-cyan/20 text-cyan-100 font-bold'
                      : 'border-white/10 bg-white/[0.02] text-gray-400 hover:border-white/30 hover:text-white'
                  }`}
                >
                  <span className="text-xs truncate block">{opt.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Text Shadow / Outline */}
          <div>
            <label className="text-[11px] font-mono text-gray-400 uppercase tracking-wider block mb-2">
              Text Shadow & Outline
            </label>
            <div className="grid grid-cols-4 gap-2">
              {(
                [
                  { id: 'outline', label: 'Outline' },
                  { id: 'shadow', label: 'Shadow' },
                  { id: 'glow', label: 'Soft Glow' },
                  { id: 'none', label: 'None' },
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => update({ textShadow: opt.id })}
                  className={`py-2 px-1 rounded-xl border text-center transition ${
                    preferences.textShadow === opt.id
                      ? 'border-magenta bg-magenta/20 text-white font-bold'
                      : 'border-white/10 bg-white/[0.02] text-gray-400 hover:border-white/30 hover:text-white'
                  }`}
                >
                  <span className="text-xs truncate block">{opt.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="mt-5 flex items-center justify-between pt-3 border-t border-white/10">
          <button
            type="button"
            onClick={handleReset}
            className="text-xs text-gray-400 hover:text-white transition font-mono"
          >
            ↺ Reset Defaults
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl text-xs font-bold bg-magenta text-white shadow-lg shadow-magenta/40 hover:brightness-110 transition"
          >
            Apply & Close
          </button>
        </div>
      </div>
    </div>
  );
};
