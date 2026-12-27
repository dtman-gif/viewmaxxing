type KVNamespaceLike = {
  get: (key: string, type?: 'text' | 'json') => Promise<unknown | null>;
  put: (key: string, value: string, options?: { expirationTtl?: number }) => Promise<void>;
  delete: (key: string) => Promise<void>;
};

type AccountEnv = {
  VIEWMAXXING_ACCOUNTS?: KVNamespaceLike;
};

type AccountContext = {
  request: Request;
  env: AccountEnv;
  params: Record<string, string | string[]>;
};

type AccountRecord = {
  id: string;
  handle: string;
  normalizedHandle: string;
  passwordHash: string;
  passwordSalt: string;
  recoveryHash: string;
  recoverySalt: string;
  version: number;
  createdAt: number;
};

type SessionRecord = {
  userId: string;
  version: number;
  createdAt: number;
};

type SyncState = {
  history: Array<{
    mediaId: string;
    title: string;
    poster: string;
    kind: 'Movie' | 'Series' | 'Anime';
    seasonNumber?: number;
    episodeNumber?: number;
    episodeTitle?: string;
    positionSeconds?: number;
    timestamp: number;
  }>;
  watchedKeys: string[];
  hiddenMediaIds: string[];
  updatedAt: number;
};

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
const RATE_WINDOW_SECONDS = 60 * 10;
const MAX_SYNC_BYTES = 250_000;
const PASSWORD_ITERATIONS = 100_000;

function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    vary: 'Cookie',
    ...extraHeaders,
  });
  return new Response(JSON.stringify(body), { status, headers });
}

function routeParts(value: string | string[] | undefined): string[] {
  return (Array.isArray(value) ? value.join('/') : value || '').split('/').filter(Boolean);
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach(byte => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeBase64(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  const binary = atob(normalized);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function utf8(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function randomHex(bytes = 16): string {
  const output = new Uint8Array(bytes);
  crypto.getRandomValues(output);
  return [...output].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function recoveryCode(): string {
  const raw = randomHex(12).toUpperCase();
  return `VM-${raw.slice(0, 6)}-${raw.slice(6, 12)}-${raw.slice(12, 18)}-${raw.slice(18)}`;
}

async function deriveSecret(secret: string, salt: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', utf8(secret), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PASSWORD_ITERATIONS, hash: 'SHA-256' },
    key,
    256,
  );
  return encodeBase64(new Uint8Array(bits));
}

async function hashSecret(secret: string): Promise<{ hash: string; salt: string }> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  return { hash: await deriveSecret(secret, salt), salt: encodeBase64(salt) };
}

function constantTimeEqual(left: string, right: string): boolean {
  const a = utf8(left);
  const b = utf8(right);
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a[index] ^ b[index];
  return difference === 0;
}

async function verifySecret(secret: string, hash: string, salt: string): Promise<boolean> {
  return constantTimeEqual(await deriveSecret(secret, decodeBase64(salt)), hash);
}

function normalizeHandle(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const handle = value.trim();
  if (!/^[a-zA-Z0-9_]{3,24}$/.test(handle)) return null;
  return handle.toLowerCase();
}

function displayHandle(value: string): string {
  return value.slice(0, 1).toUpperCase() + value.slice(1);
}

function validPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 8 && value.length <= 128;
}

function publicUser(user: AccountRecord): { id: string; handle: string; createdAt: number } {
  return { id: user.id, handle: user.handle, createdAt: user.createdAt };
}

function cookieValue(cookieHeader: string | null, name: string): string | null {
  const match = cookieHeader?.split(';').map(value => value.trim()).find(value => value.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

function sessionCookie(request: Request, token: string, maxAge = SESSION_TTL_SECONDS): string {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `vm_session=${encodeURIComponent(token)}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Lax${secure}`;
}

function storeOrError(env: AccountEnv): KVNamespaceLike | Response {
  return env.VIEWMAXXING_ACCOUNTS || json({ error: 'Account sync is temporarily unavailable.' }, 503);
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const text = await request.text();
  if (text.length > MAX_SYNC_BYTES) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function safeString(value: unknown, maxLength: number): string | undefined {
  return typeof value === 'string' && value.length <= maxLength ? value : undefined;
}

function sanitizeState(input: Record<string, unknown>): SyncState {
  const rawHistory = Array.isArray(input.history) ? input.history : [];
  const history = rawHistory.slice(0, 500).flatMap(value => {
    if (!value || typeof value !== 'object') return [];
    const entry = value as Record<string, unknown>;
    const mediaId = safeString(entry.mediaId, 160);
    const title = safeString(entry.title, 240);
    const poster = safeString(entry.poster, 1_000);
    const kind = entry.kind === 'Movie' || entry.kind === 'Series' || entry.kind === 'Anime' ? entry.kind : null;
    if (!mediaId || !title || !poster || !kind) return [];
    const timestamp = typeof entry.timestamp === 'number' && Number.isFinite(entry.timestamp) ? entry.timestamp : Date.now();
    return [{
      mediaId,
      title,
      poster,
      kind,
      ...(typeof entry.seasonNumber === 'number' && Number.isInteger(entry.seasonNumber) ? { seasonNumber: entry.seasonNumber } : {}),
      ...(typeof entry.episodeNumber === 'number' && Number.isInteger(entry.episodeNumber) ? { episodeNumber: entry.episodeNumber } : {}),
      ...(safeString(entry.episodeTitle, 240) ? { episodeTitle: safeString(entry.episodeTitle, 240) } : {}),
      ...(typeof entry.positionSeconds === 'number' && Number.isFinite(entry.positionSeconds) && entry.positionSeconds >= 0 && entry.positionSeconds <= 86400
        ? { positionSeconds: Math.floor(entry.positionSeconds) } : {}),
      timestamp,
    }];
  });
  const watchedKeys = Array.isArray(input.watchedKeys)
    ? [...new Set(input.watchedKeys.filter(value => typeof value === 'string' && value.length <= 200).slice(0, 5_000))]
    : [];
  const hiddenMediaIds = Array.isArray(input.hiddenMediaIds)
    ? [...new Set(input.hiddenMediaIds.filter(value => typeof value === 'string' && value.length <= 160).slice(0, 1_000))]
    : [];
  return {
    history,
    watchedKeys,
    hiddenMediaIds,
    updatedAt: typeof input.updatedAt === 'number' && Number.isFinite(input.updatedAt) ? input.updatedAt : Date.now(),
  };
}

async function limited(env: AccountEnv, request: Request, bucket: string): Promise<boolean> {
  const store = env.VIEWMAXXING_ACCOUNTS;
  if (!store) return true;
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const ipHash = await crypto.subtle.digest('SHA-256', utf8(ip));
  const key = `rate:${bucket}:${encodeBase64(new Uint8Array(ipHash)).slice(0, 24)}`;
  const current = await store.get(key, 'json') as { count?: number } | null;
  const count = current?.count || 0;
  if (count >= 20) return false;
  await store.put(key, JSON.stringify({ count: count + 1 }), { expirationTtl: RATE_WINDOW_SECONDS });
  return true;
}

async function loadUser(store: KVNamespaceLike, userId: string): Promise<AccountRecord | null> {
  const value = await store.get(`user:${userId}`, 'json');
  return value && typeof value === 'object' ? value as AccountRecord : null;
}

async function authenticated(context: AccountContext, store: KVNamespaceLike): Promise<{ user: AccountRecord; token: string } | null> {
  const token = cookieValue(context.request.headers.get('Cookie'), 'vm_session');
  if (!token) return null;
  const session = await store.get(`session:${token}`, 'json') as SessionRecord | null;
  if (!session) return null;
  const user = await loadUser(store, session.userId);
  if (!user || user.version !== session.version) {
    await store.delete(`session:${token}`);
    return null;
  }
  return { user, token };
}

async function startSession(store: KVNamespaceLike, user: AccountRecord): Promise<string> {
  const token = randomHex(32);
  await store.put(`session:${token}`, JSON.stringify({ userId: user.id, version: user.version, createdAt: Date.now() }), { expirationTtl: SESSION_TTL_SECONDS });
  return token;
}

function emptyState(): SyncState {
  return { history: [], watchedKeys: [], hiddenMediaIds: [], updatedAt: Date.now() };
}

async function handleSignup(context: AccountContext, store: KVNamespaceLike): Promise<Response> {
  if (!(await limited(context.env, context.request, 'signup'))) return json({ error: 'Too many attempts. Please try again later.' }, 429, { 'retry-after': '600' });
  const body = await readJson(context.request);
  const normalizedHandle = normalizeHandle(body?.handle);
  if (!normalizedHandle || !validPassword(body?.password)) return json({ error: 'Use a 3-24 character handle and a password between 8 and 128 characters.' }, 400);
  const existingId = await store.get(`handle:${normalizedHandle}`, 'text') as string | null;
  if (existingId) return json({ error: 'That handle is already taken.' }, 409);

  const password = await hashSecret(body?.password as string);
  const recovery = recoveryCode();
  const recoverySecret = await hashSecret(recovery);
  const user: AccountRecord = {
    id: crypto.randomUUID(),
    handle: displayHandle(body?.handle as string).trim(),
    normalizedHandle,
    passwordHash: password.hash,
    passwordSalt: password.salt,
    recoveryHash: recoverySecret.hash,
    recoverySalt: recoverySecret.salt,
    version: 1,
    createdAt: Date.now(),
  };
  await store.put(`handle:${normalizedHandle}`, user.id);
  await store.put(`user:${user.id}`, JSON.stringify(user));
  await store.put(`state:${user.id}`, JSON.stringify(emptyState()));
  const token = await startSession(store, user);
  return json({ user: publicUser(user), recoveryCode: recovery }, 201, { 'set-cookie': sessionCookie(context.request, token) });
}

async function handleLogin(context: AccountContext, store: KVNamespaceLike): Promise<Response> {
  if (!(await limited(context.env, context.request, 'login'))) return json({ error: 'Too many attempts. Please try again later.' }, 429, { 'retry-after': '600' });
  const body = await readJson(context.request);
  const normalizedHandle = normalizeHandle(body?.handle);
  if (!normalizedHandle || !validPassword(body?.password)) return json({ error: 'Invalid handle or password.' }, 401);
  const userId = await store.get(`handle:${normalizedHandle}`, 'text') as string | null;
  const user = userId ? await loadUser(store, userId) : null;
  if (!user || !(await verifySecret(body?.password as string, user.passwordHash, user.passwordSalt))) return json({ error: 'Invalid handle or password.' }, 401);
  const token = await startSession(store, user);
  return json({ user: publicUser(user) }, 200, { 'set-cookie': sessionCookie(context.request, token) });
}

async function handleReset(context: AccountContext, store: KVNamespaceLike): Promise<Response> {
  if (!(await limited(context.env, context.request, 'reset'))) return json({ error: 'Too many attempts. Please try again later.' }, 429, { 'retry-after': '600' });
  const body = await readJson(context.request);
  const normalizedHandle = normalizeHandle(body?.handle);
  if (!normalizedHandle || typeof body?.recoveryCode !== 'string' || !validPassword(body?.newPassword)) return json({ error: 'Enter a valid handle, recovery code, and new password.' }, 400);
  const userId = await store.get(`handle:${normalizedHandle}`, 'text') as string | null;
  const user = userId ? await loadUser(store, userId) : null;
  if (!user || !(await verifySecret(body.recoveryCode, user.recoveryHash, user.recoverySalt))) return json({ error: 'The handle or recovery code is not valid.' }, 401);
  const password = await hashSecret(body.newPassword);
  const updated = { ...user, passwordHash: password.hash, passwordSalt: password.salt, version: user.version + 1 };
  await store.put(`user:${user.id}`, JSON.stringify(updated));
  const token = await startSession(store, updated);
  return json({ user: publicUser(updated) }, 200, { 'set-cookie': sessionCookie(context.request, token) });
}

export const onRequest = async (context: AccountContext): Promise<Response> => {
  const storeOrResponse = storeOrError(context.env);
  if (storeOrResponse instanceof Response) return storeOrResponse;
  const store = storeOrResponse;
  const parts = routeParts(context.params.path);
  const route = parts[0] || 'me';

  if (context.request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { 'access-control-allow-origin': new URL(context.request.url).origin, 'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS', 'access-control-allow-headers': 'Content-Type' } });
  }

  if (route === 'signup' && context.request.method === 'POST') return handleSignup(context, store);
  if (route === 'login' && context.request.method === 'POST') return handleLogin(context, store);
  if (route === 'reset' && context.request.method === 'POST') return handleReset(context, store);

  const session = await authenticated(context, store);
  if (route === 'me' && context.request.method === 'GET') return json({ user: session ? publicUser(session.user) : null });
  if (route === 'logout' && context.request.method === 'POST') {
    const token = cookieValue(context.request.headers.get('Cookie'), 'vm_session');
    if (token) await store.delete(`session:${token}`);
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie(context.request, '', 0) });
  }
  if (!session) return json({ error: 'Sign in is required for this action.' }, 401);

  if (route === 'sync' && context.request.method === 'GET') {
    const stored = await store.get(`state:${session.user.id}`, 'json') as Record<string, unknown> | null;
    return json({ state: sanitizeState(stored || {}) });
  }
  if (route === 'sync' && context.request.method === 'PUT') {
    const body = await readJson(context.request);
    if (!body) return json({ error: 'The sync payload is invalid or too large.' }, 400);
    const state = sanitizeState(body);
    await store.put(`state:${session.user.id}`, JSON.stringify(state));
    return json({ state });
  }
  if (route === 'account' && context.request.method === 'DELETE') {
    const body = await readJson(context.request);
    if (!validPassword(body?.password) || !(await verifySecret(body.password, session.user.passwordHash, session.user.passwordSalt))) return json({ error: 'Enter your current password to delete the account.' }, 401);
    await store.delete(`handle:${session.user.normalizedHandle}`);
    await store.delete(`user:${session.user.id}`);
    await store.delete(`state:${session.user.id}`);
    await store.delete(`session:${session.token}`);
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie(context.request, '', 0) });
  }

  return json({ error: 'Account route not found.' }, 404);
};
