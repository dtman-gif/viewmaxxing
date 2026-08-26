import { WatchProgress } from '../types/media';

export interface AccountUser {
  id: string;
  handle: string;
  createdAt: number;
}

export interface AccountState {
  history: WatchProgress[];
  watchedKeys: string[];
  hiddenMediaIds: string[];
  updatedAt: number;
}

export class AccountServiceError extends Error {
  status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = 'AccountServiceError';
    this.status = status;
  }
}

const ACCOUNT_API = '/api/account';

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${ACCOUNT_API}/${path}`, {
      ...init,
      credentials: 'same-origin',
      headers: {
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...(init.headers || {}),
      },
    });
  } catch {
    throw new AccountServiceError('The account service could not be reached. Your local guest data is still safe.');
  }

  let payload: { error?: string } & T;
  try {
    payload = await response.json() as { error?: string } & T;
  } catch {
    throw new AccountServiceError('The account service returned an invalid response.', response.status);
  }
  if (!response.ok) throw new AccountServiceError(payload.error || 'The account action failed.', response.status);
  return payload;
}

export async function getCurrentAccount(): Promise<AccountUser | null> {
  const result = await request<{ user: AccountUser | null }>('me');
  return result.user;
}

export async function signUp(handle: string, password: string): Promise<{ user: AccountUser; recoveryCode: string }> {
  return request<{ user: AccountUser; recoveryCode: string }>('signup', {
    method: 'POST',
    body: JSON.stringify({ handle, password }),
  });
}

export async function signIn(handle: string, password: string): Promise<{ user: AccountUser }> {
  return request<{ user: AccountUser }>('login', {
    method: 'POST',
    body: JSON.stringify({ handle, password }),
  });
}

export async function resetPassword(handle: string, recoveryCode: string, newPassword: string): Promise<{ user: AccountUser }> {
  return request<{ user: AccountUser }>('reset', {
    method: 'POST',
    body: JSON.stringify({ handle, recoveryCode, newPassword }),
  });
}

export async function signOut(): Promise<void> {
  await request<{ ok: true }>('logout', { method: 'POST' });
}

export async function loadAccountState(): Promise<AccountState> {
  const result = await request<{ state: AccountState }>('sync');
  return result.state;
}

export async function saveAccountState(state: AccountState): Promise<AccountState> {
  const result = await request<{ state: AccountState }>('sync', {
    method: 'PUT',
    body: JSON.stringify(state),
  });
  return result.state;
}

export async function deleteAccount(password: string): Promise<void> {
  await request<{ ok: true }>('account', {
    method: 'DELETE',
    body: JSON.stringify({ password }),
  });
}

export function emptyAccountState(): AccountState {
  return { history: [], watchedKeys: [], hiddenMediaIds: [], updatedAt: Date.now() };
}

export function mergeAccountState(local: AccountState, remote: AccountState): AccountState {
  const historyByMedia = new Map<string, WatchProgress>();
  [...remote.history, ...local.history].forEach(entry => {
    const previous = historyByMedia.get(entry.mediaId);
    if (!previous || entry.timestamp >= previous.timestamp) historyByMedia.set(entry.mediaId, entry);
  });

  return {
    history: [...historyByMedia.values()].sort((a, b) => b.timestamp - a.timestamp).slice(0, 500),
    watchedKeys: [...new Set([...remote.watchedKeys, ...local.watchedKeys])].slice(0, 5_000),
    hiddenMediaIds: [...new Set([...remote.hiddenMediaIds, ...local.hiddenMediaIds])].slice(0, 1_000),
    updatedAt: Math.max(local.updatedAt || 0, remote.updatedAt || 0, Date.now()),
  };
}

export function stateFromValues(history: WatchProgress[], watchedKeys: string[], hiddenMediaIds: string[]): AccountState {
  return { history, watchedKeys, hiddenMediaIds, updatedAt: Date.now() };
}
