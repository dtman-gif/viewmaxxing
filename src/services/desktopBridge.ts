type DesktopInvoke = (
  command: string,
  args?: Record<string, unknown>,
) => Promise<unknown>;

let relayBaseUrl: string | null = null;
let resolverBaseUrl: string | null = null;
let providerHealthUrl: string | null = null;
let initialization: Promise<void> | null = null;

function getWindow(): Record<string, unknown> | null {
  return typeof window === 'undefined' ? null : window as unknown as Record<string, unknown>;
}

export function isTauriRuntime(): boolean {
  const runtimeWindow = getWindow();
  if (!runtimeWindow) return false;

  if (runtimeWindow.__TAURI_INTERNALS__) return true;

  try {
    return window.location.protocol === 'tauri:'
      || window.location.hostname === 'tauri.localhost';
  } catch {
    return false;
  }
}

/**
 * Resolve the native relay once per desktop process. The dynamic import keeps
 * the web bundle's normal same-origin relay path unchanged and avoids loading
 * the Tauri bridge in Cloudflare Pages/browser builds.
 */
export async function initializeDesktopPlayback(): Promise<void> {
  if (!isTauriRuntime()) return;
  if (!initialization) {
    initialization = (async () => {
      const module = await import('@tauri-apps/api/core') as { invoke: DesktopInvoke };
      const [relay, resolver] = await Promise.all([
        module.invoke('get_local_relay_base_url'),
        module.invoke('get_local_resolver_base_url'),
      ]);
      if (typeof relay !== 'string' || !/^http:\/\/127\.0\.0\.1:\d+\/api\/vidnest\/stream$/.test(relay)) {
        throw new Error('The local desktop media relay did not return a valid loopback URL.');
      }
      if (typeof resolver !== 'string' || !/^http:\/\/127\.0\.0\.1:\d+\/api\/vidnest$/.test(resolver)) {
        throw new Error('The local desktop resolver did not return a valid loopback URL.');
      }
      const health = resolver.replace(/\/api\/vidnest$/, '/api/provider-health');
      if (!/^http:\/\/127\.0\.0\.1:\d+\/api\/provider-health$/.test(health)) {
        throw new Error('The local desktop provider-health endpoint did not return a valid loopback URL.');
      }
      relayBaseUrl = relay;
      resolverBaseUrl = resolver;
      providerHealthUrl = health;
    })().catch(error => {
      initialization = null;
      throw error;
    });
  }
  await initialization;
}

/**
 * Keep the native Windows window in step with the player's fullscreen state.
 * Browser builds do not have a native window to control, so this is a no-op
 * outside the Tauri runtime.
 */
export async function setDesktopWindowFullscreen(fullscreen: boolean): Promise<void> {
  if (!isTauriRuntime()) return;

  const module = await import('@tauri-apps/api/core') as { invoke: DesktopInvoke };
  await module.invoke('set_native_fullscreen', { fullscreen });
}

export function getDesktopRelayBaseUrl(): string | null {
  return relayBaseUrl;
}

export function getDesktopResolverBaseUrl(): string | null {
  return resolverBaseUrl;
}

export function getDesktopProviderHealthUrl(): string | null {
  return providerHealthUrl;
}

export async function registerLocalFile(id: string, path: string, title: string): Promise<void> {
  if (!isTauriRuntime()) throw new Error('Local files require the desktop app.');
  const module = await import('@tauri-apps/api/core') as { invoke: DesktopInvoke };
  await module.invoke('register_local_file', { id, path, title });
}

export function getDesktopLocalFileUrl(id: string): string {
  if (!relayBaseUrl || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error('The local file is not registered in this desktop session.');
  return relayBaseUrl.replace(/\/api\/vidnest\/stream$/, `/local/${encodeURIComponent(id)}`);
}
