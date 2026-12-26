import { isTauriRuntime } from './desktopBridge';
import { version } from '../../package.json';

export const DESKTOP_RELEASE_VERSION = version;
export const DESKTOP_UPDATE_READY_EVENT = 'viewmaxxing:desktop-update-ready';

export interface DesktopUpdateNotice {
  version: string;
  notes: string;
  install: () => Promise<void>;
}

export type DesktopUpdateCheckResult =
  | { status: 'ready'; update: DesktopUpdateNotice }
  | { status: 'current' | 'unavailable' };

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

    return { status: 'ready', update: {
      version: String(update.version).trim(),
      notes: typeof update.body === 'string' ? update.body.trim() : '',
      install: async () => {
        await update.downloadAndInstall();
        const { relaunch } = await import('@tauri-apps/plugin-process');
        await relaunch();
      },
    } };
  } catch (error) {
    // A first release has no latest.json yet. Keep that expected state out of
    // the user-facing player while retaining a concise local debug breadcrumb.
    console.debug('[ViewMaxxing][updater] check skipped', { detail: errorDetail(error) });
    return { status: 'unavailable' };
  }
}
