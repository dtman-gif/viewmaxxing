import { useEffect, useState } from 'react';
import { isTauriRuntime } from '../services/desktopBridge';
import { addLocalLibraryFile, clearLocalLibrary, listLocalLibrary, LocalLibraryEntry } from '../services/localLibraryService';
import { AddonEntry, clearAddons, exportAddons, importAddons, listAddons, moveAddon, normalizeAddonUrl, removeAddon, setAddonEnabled, validateAddon } from '../services/stremioAddonService';

export function SettingsPanel() {
  const desktop = isTauriRuntime();
  const [addons, setAddons] = useState<AddonEntry[]>(() => listAddons());
  const [library, setLibrary] = useState<LocalLibraryEntry[]>(() => listLocalLibrary());
  const [addonUrl, setAddonUrl] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { setLibrary(listLocalLibrary()); }, [desktop]);
  const refreshAddons = () => setAddons(listAddons());

  const addAddon = async () => {
    setBusy(true); setMessage('');
    try { await validateAddon(addonUrl); setAddonUrl(''); refreshAddons(); setMessage('Addon validated and saved locally.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Addon validation failed.'); }
    finally { setBusy(false); }
  };

  const pickLocalFile = async () => {
    if (!desktop) return;
    setBusy(true); setMessage('');
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const picked = await open({ multiple: false, directory: false, filters: [{ name: 'Video files', extensions: ['mp4', 'webm', 'mkv', 'm3u8'] }] });
      if (typeof picked === 'string') { await addLocalLibraryFile(picked); setLibrary(listLocalLibrary()); window.dispatchEvent(new Event('viewmaxxing:local-library-changed')); setMessage('Local file registered.'); }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not add local file.'); }
    finally { setBusy(false); }
  };

  return <section className="mx-auto max-w-4xl space-y-6">
    <div>
      <p className="text-xs font-mono uppercase tracking-[0.2em] text-magenta">Settings</p>
      <h1 className="mt-2 text-3xl font-display font-black text-white">Playback sources</h1>
      <p className="mt-2 text-sm text-gray-400">Viewmaxxing only accepts direct HTTP(S) media. Addons are optional and start empty.</p>
    </div>
    {message && <div role="status" className="rounded-xl border border-cyan-300/20 bg-cyan-300/[0.06] px-4 py-3 text-sm text-cyan-100">{message}</div>}
    <div className="rounded-2xl border border-white/10 bg-black/20 p-5 shadow-xl">
      <div className="flex items-start justify-between gap-4"><div><h2 className="font-bold text-white">Stremio-compatible addons</h2><p className="mt-1 text-xs text-gray-400">Manifest links are validated before saving. Proxy headers, magnets, info hashes, and indirect links are never forwarded.</p></div><span className="rounded-full border border-white/10 px-2 py-1 text-[10px] font-mono text-gray-500">{addons.length}/20</span></div>
      <div className="mt-4 flex gap-2"><input aria-label="Addon manifest URL" value={addonUrl} onChange={event => setAddonUrl(event.target.value)} placeholder="Paste a manifest link" className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-magenta" /><button type="button" disabled={busy || !addonUrl.trim()} onClick={() => void addAddon()} className="rounded-xl bg-magenta px-4 py-2 text-xs font-bold text-white disabled:opacity-50">Validate & add</button></div>
      {addons.length === 0 ? <p className="mt-4 rounded-xl border border-dashed border-white/10 px-4 py-5 text-center text-xs text-gray-500">No addons configured. This is the safe default.</p> : <div className="mt-4 space-y-2">{addons.map((addon, index) => <div key={addon.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 px-3 py-2"><div className="min-w-0"><p className="truncate text-sm font-semibold text-white">{addon.name}</p><p className="truncate text-[10px] font-mono text-gray-500">{normalizeAddonUrl(addon.url)}</p><p className="text-[10px] text-gray-500">{addon.health === 'ok' ? 'Manifest healthy' : 'Not checked'} · {addon.enabled ? 'Enabled' : 'Disabled'}</p></div><div className="flex shrink-0 items-center gap-1"><button type="button" aria-label={`Move ${addon.name} up`} disabled={index === 0} onClick={() => { moveAddon(addon.id, -1); refreshAddons(); }} className="rounded border border-white/10 px-2 py-1 text-xs text-gray-300 disabled:opacity-30">↑</button><button type="button" aria-label={`Move ${addon.name} down`} disabled={index === addons.length - 1} onClick={() => { moveAddon(addon.id, 1); refreshAddons(); }} className="rounded border border-white/10 px-2 py-1 text-xs text-gray-300 disabled:opacity-30">↓</button><button type="button" onClick={() => { setAddonEnabled(addon.id, !addon.enabled); refreshAddons(); }} className="rounded border border-white/10 px-2 py-1 text-xs text-gray-300">{addon.enabled ? 'Disable' : 'Enable'}</button><button type="button" onClick={() => { removeAddon(addon.id); refreshAddons(); }} className="rounded border border-red-300/20 px-2 py-1 text-xs text-red-200">Remove</button></div></div>)}</div>}
      {addons.length > 0 && <div className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={() => { clearAddons(); refreshAddons(); }} className="rounded-lg border border-red-300/20 px-3 py-2 text-xs text-red-200">Clear addon list</button><button type="button" onClick={() => { void navigator.clipboard?.writeText(exportAddons()); setMessage('Addon configuration copied as JSON.'); }} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-gray-300">Export JSON</button><label className="cursor-pointer rounded-lg border border-white/10 px-3 py-2 text-xs text-gray-300">Import JSON<input type="file" accept="application/json,.json" className="hidden" onChange={async event => { const file = event.target.files?.[0]; if (!file) return; try { importAddons(JSON.parse(await file.text())); refreshAddons(); setMessage('Addon configuration imported.'); } catch (error) { setMessage(error instanceof Error ? error.message : 'Addon import failed.'); } event.target.value = ''; }} /></label></div>}
    </div>
    <div className="rounded-2xl border border-white/10 bg-black/20 p-5 shadow-xl">
      <div className="flex items-start justify-between gap-4"><div><h2 className="font-bold text-white">Local Library</h2><p className="mt-1 text-xs text-gray-400">Desktop-only. The native picker registers an opaque ID; the browser cannot type an arbitrary path or open a broad file scope.</p></div><button type="button" disabled={!desktop || busy} onClick={() => void pickLocalFile()} className="rounded-xl bg-cyan-500 px-4 py-2 text-xs font-bold text-black disabled:cursor-not-allowed disabled:opacity-40">Pick video</button></div>
      {!desktop ? <p className="mt-4 text-xs text-gray-500">Install the Windows app to use local files.</p> : library.length === 0 ? <p className="mt-4 rounded-xl border border-dashed border-white/10 px-4 py-5 text-center text-xs text-gray-500">No local files registered.</p> : <div className="mt-4 space-y-2">{library.map(entry => <div key={entry.id} className="rounded-xl border border-white/10 px-3 py-2"><p className="text-sm font-semibold text-white">{entry.title}</p><p className="truncate text-[10px] font-mono text-gray-500">{entry.path}</p></div>)}</div>}
      {desktop && library.length > 0 && <button type="button" onClick={() => { clearLocalLibrary(); setLibrary([]); window.dispatchEvent(new Event('viewmaxxing:local-library-changed')); }} className="mt-4 rounded-lg border border-red-300/20 px-3 py-2 text-xs text-red-200">Clear local library list</button>}
    </div>
  </section>;
}
