import { isTauriRuntime } from './desktopBridge';

export const DESKTOP_RELEASE_VERSION = '0.1.1';
export const DESKTOP_UPDATE_READY_EVENT = 'viewmaxxing:desktop-update-ready';

export interface DesktopUpdateNotice {
  version: string;
  notes: string;
  install: () => Promise<void>;
}

function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Check the signed GitHub Releases manifest only inside the native shell.
 * Browser/Pages builds never contact the updater endpoint and a missing
 * release manifest is intentionally treated as a quiet no-op for the beta.
 */
export async function checkForDesktopUpdate(): Promise<DesktopUpdateNotice | null> {
  if (!isTauriRuntime()) return null;

  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (!update || !String(update.version || '').trim()) {
      console.debug('[ViewMaxxing][updater] no update available');
      return null;
    }

    return {
      version: String(update.version).trim(),
      notes: typeof update.body === 'string' ? update.body.trim() : '',
      install: async () => {
        await update.downloadAndInstall();
        const { relaunch } = await import('@tauri-apps/plugin-process');
        await relaunch();
      },
    };
  } catch (error) {
    // A first release has no latest.json yet. Keep that expected state out of
    // the user-facing player while retaining a concise local debug breadcrumb.
    console.debug('[ViewMaxxing][updater] check skipped', { detail: errorDetail(error) });
    return null;
  }
}
