import { isTauriRuntime } from './desktopBridge';
import { version } from '../../package.json';

export const DESKTOP_RELEASE_VERSION = version;
export const DESKTOP_UPDATE_READY_EVENT = 'viewmaxxing:desktop-update-ready';

export type DesktopUpdateProgress = {
  phase: 'downloading' | 'installing';
  percent?: number;
};

export interface DesktopUpdateNotice {
  version: string;
  notes: string;
  install: (onProgress?: (progress: DesktopUpdateProgress) => void) => Promise<void>;
  dismiss: () => Promise<void>;
}

export type DesktopUpdateCheckResult =
  | { status: 'ready'; update: DesktopUpdateNotice }
  | { status: 'current' | 'unavailable' };

let readyUpdate: DesktopUpdateNotice | null = null;
let pendingCheck: Promise<DesktopUpdateCheckResult> | null = null;

function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Check the signed GitHub Releases manifest only inside the native shell.
 * Browser/Pages builds never contact the updater endpoint and a missing
 * release manifest is intentionally treated as a quiet no-op for the beta.
 */
export function checkForDesktopUpdate(): Promise<DesktopUpdateCheckResult> {
  if (!isTauriRuntime()) return Promise.resolve({ status: 'unavailable' });
  if (readyUpdate) return Promise.resolve({ status: 'ready', update: readyUpdate });
  if (!pendingCheck) {
    pendingCheck = performDesktopUpdateCheck().finally(() => { pendingCheck = null; });
  }
  return pendingCheck;
}

async function performDesktopUpdateCheck(): Promise<DesktopUpdateCheckResult> {
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check({ timeout: 15000 });
    if (!update || !String(update.version || '').trim()) {
      console.debug('[ViewMaxxing][updater] no update available');
      return { status: 'current' };
    }

    let installation: Promise<void> | null = null;
    let installed = false;
    const notice: DesktopUpdateNotice = {
      version: String(update.version).trim(),
      notes: typeof update.body === 'string' ? update.body.trim() : '',
      install: onProgress => {
        if (!installation) {
          installation = (async () => {
            if (!installed) {
              let downloaded = 0;
              let total = 0;
              onProgress?.({ phase: 'downloading' });
              await update.downloadAndInstall(event => {
                if (event.event === 'Started') {
                  total = event.data.contentLength || 0;
                  downloaded = 0;
                } else if (event.event === 'Progress') {
                  downloaded += event.data.chunkLength;
                  onProgress?.({ phase: 'downloading', percent: total > 0 ? Math.min(100, Math.floor(downloaded / total * 100)) : undefined });
                } else if (event.event === 'Finished') {
                  onProgress?.({ phase: 'installing' });
                }
              }, { timeout: 120000 });
              installed = true;
            }
            const { relaunch } = await import('@tauri-apps/plugin-process');
            await relaunch();
          })().finally(() => { installation = null; });
        }
        return installation;
      },
      dismiss: async () => {
        if (installation) return;
        if (readyUpdate === notice) readyUpdate = null;
        await update.close().catch(() => undefined);
      },
    };
    readyUpdate = notice;
    return { status: 'ready', update: notice };
  } catch (error) {
    // A first release has no latest.json yet. Keep that expected state out of
    // the user-facing player while retaining a concise local debug breadcrumb.
    console.debug('[ViewMaxxing][updater] check skipped', { detail: errorDetail(error) });
    return { status: 'unavailable' };
  }
}
