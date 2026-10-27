// Shared cryptographic utilities for VidNest upstream API.
// VidNest requires an ephemeral stream nonce (_n) and encodes responses
// using v2 AES-256-GCM cipher with a rotating secret.

// VidNest rotates this client-visible secret in its player bundle. Keep the
// current value first and retain the immediately previous value so a staggered
// provider rollout or an already-cached response does not cause a false outage.
const VIDNEST_V2_SECRETS = [
  'K3p8vQ2mX9rL5wZ0fN7bG1sH4tJ6dC9_y8S3wM1nQ5pL2',
  'F9k2mR8vL4qP7wY1zN0fG3bS6tH5jC8d_x4R7vN2mP9qL1',
] as const;
const VIDNEST_V1_ALPHABET = 'RB0fpH8ZEyVLkv7c2i6MAJ5u3IKFDxlS1NTsnGaqmXYdUrtzjwObCgQP94hoeW+/=';

export function generateStreamNonce(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function withStreamNonce(url: string | URL): string {
  const urlStr = typeof url === 'string' ? url : url.toString();
  const sep = urlStr.includes('?') ? '&' : '?';
  return `${urlStr}${sep}_n=${encodeURIComponent(generateStreamNonce())}`;
}

function decodeVidNestV1Envelope(data: string): string {
  const indexes = new Map<string, number>();
  [...VIDNEST_V1_ALPHABET].forEach((character, index) => indexes.set(character, index));

  const bytes: number[] = [];
  for (let offset = 0; offset < data.length; offset += 4) {
    const chunk = data.slice(offset, offset + 4).padEnd(4, '=');
    const values = [...chunk].map(character => indexes.get(character) ?? 64);

    bytes.push((values[0] << 2) | (values[1] >> 4));
    if (values[2] !== 64) {
      bytes.push(((values[1] & 15) << 4) | (values[2] >> 2));
    }
    if (values[3] !== 64) {
      bytes.push(((values[2] & 3) << 6) | values[3]);
    }
  }

  return new TextDecoder().decode(new Uint8Array(bytes));
}

async function decryptV2(ciphertextB64: string, nonce: string): Promise<any> {
  const b64 = ciphertextB64.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64.padEnd(b64.length + (4 - (b64.length % 4)) % 4, '=');
  const binStr = atob(padded);
  const raw = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) raw[i] = binStr.charCodeAt(i);

  const iv = raw.slice(0, 12);
  const data = raw.slice(12);
  let lastError: unknown = null;
  for (const secret of VIDNEST_V2_SECRETS) {
    try {
      const keyBytes = new TextEncoder().encode(`${nonce}|${secret}`);
      const hash = await crypto.subtle.digest('SHA-256', keyBytes);
      const key = await crypto.subtle.importKey('raw', hash, 'AES-GCM', false, ['decrypt']);
      const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
      const text = new TextDecoder().decode(decrypted);
      try {
        return JSON.parse(text);
      } catch {
        return text;
      }
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('VidNest response could not be decrypted.');
}

export async function decryptVidNestPayload(payload: unknown): Promise<any> {
  if (!payload || typeof payload !== 'object') return null;
  const envelope = payload as { v?: number; d?: string; n?: string; encrypted?: boolean; data?: string };

  // v2 AES-GCM
  if (envelope.v === 2 && typeof envelope.d === 'string' && typeof envelope.n === 'string') {
    return decryptV2(envelope.d, envelope.n);
  }

  // v1 base64 envelope
  if (envelope.encrypted && typeof envelope.data === 'string') {
    const decoded = decodeVidNestV1Envelope(envelope.data);
    try {
      return JSON.parse(decoded);
    } catch {
      throw new Error('Provider response could not be decoded.');
    }
  }

  return payload;
}
