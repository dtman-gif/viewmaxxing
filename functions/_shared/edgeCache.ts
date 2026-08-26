type EdgeCache = {
  match: (request: Request) => Promise<Response | undefined>;
  put: (request: Request, response: Response) => Promise<void>;
  delete?: (request: Request) => Promise<boolean>;
};

type StoredValue<T> = {
  expiresAt: number;
  value: T;
};

function getEdgeCache(): EdgeCache | null {
  const runtime = globalThis as typeof globalThis & {
    caches?: { default?: EdgeCache };
  };
  return runtime.caches?.default || null;
}

function makeCacheRequest(namespace: string, key: string): Request {
  return new Request(`https://view.maxxtopia.com/__viewmaxxing_cache/${namespace}/${encodeURIComponent(key)}`);
}

/**
 * Small best-effort shared state channel for Pages Functions.
 *
 * The cache is deliberately fail-open: if the runtime does not expose a
 * shared cache, callers continue with their normal provider logic rather than
 * turning the safeguard into a new outage.
 */
export async function readEdgeJson<T>(namespace: string, key: string): Promise<T | null> {
  const cache = getEdgeCache();
  if (!cache) return null;

  const request = makeCacheRequest(namespace, key);
  try {
    const response = await cache.match(request);
    if (!response) return null;
    const stored = await response.json() as Partial<StoredValue<T>>;
    if (typeof stored.expiresAt !== 'number' || stored.expiresAt <= Date.now()) {
      await cache.delete?.(request);
      return null;
    }
    return stored.value === undefined ? null : stored.value;
  } catch {
    return null;
  }
}

export async function writeEdgeJson<T>(namespace: string, key: string, value: T, ttlMs: number): Promise<void> {
  const cache = getEdgeCache();
  if (!cache) return;

  const request = makeCacheRequest(namespace, key);
  const expiresAt = Date.now() + Math.max(1, ttlMs);
  const response = new Response(JSON.stringify({ expiresAt, value } satisfies StoredValue<T>), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': `public, max-age=${Math.max(1, Math.ceil(ttlMs / 1000))}`,
    },
  });

  try {
    await cache.put(request, response);
  } catch {
    // Cache availability is an optimization. The caller remains fail-open.
  }
}
