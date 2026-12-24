export type HlsFailureKind = 'forbidden' | 'codec' | 'media' | 'network' | 'other';

export interface HlsFailureClassification {
  kind: HlsFailureKind;
  message: string;
  /** A single HEVC retry is safe only after HLS has already failed. */
  shouldTryHevc: boolean;
  status?: number;
}
type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === 'object' ? value as UnknownRecord : null;
}

function readText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.message;
  return '';
}

function readStatus(response: UnknownRecord | null): number | undefined {
  const raw = response?.status ?? response?.code;
  const status = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(status) && status > 0 ? status : undefined;
}

/**
 * Convert hls.js' intentionally loose error payload into a user-safe reason.
 * The player uses this only for fatal errors, so transient retries stay inside
 * hls.js instead of surfacing noise to the user.
 */
export function classifyHlsFailure(value: unknown): HlsFailureClassification {
  const data = asRecord(value);
  const response = asRecord(data?.response);
  const nestedError = asRecord(data?.error);
  const status = readStatus(response);
  const type = readText(data?.type).toUpperCase();
  const details = readText(data?.details).toUpperCase();
  const diagnosticText = [
    readText(data?.reason),
    readText(data?.message),
    readText(data?.error),
    readText(nestedError?.message),
    readText(nestedError?.details),
    type,
    details,
  ].join(' ');

  if (status === 403 || /\b(?:HTTP\s*)?403\b/.test(diagnosticText)) {
    return {
      kind: 'forbidden',
      status: 403,
      message: 'The provider blocked this stream request (HTTP 403).',
      shouldTryHevc: false,
    };
  }

  // hls.js reports ordinary append/stall failures as fatal `mediaError`
  // events too. They are recoverable pipeline failures, not evidence that the
  // route contains HEVC. Keep the WASM fallback reserved for explicit codec
  // diagnostics so a seek cannot accidentally switch the route into the
  // expensive one-shot decoder path.
  const codecFailure = /(?:\bHEVC\b|\bH\.?\s*265\b|\bHVC1\b|\bHEV1\b|\bAVC1\b|UNSUPPORTED.{0,48}CODEC|INCOMPATIBLE.{0,48}CODEC|BUFFER(?:ADD|APPEND)[A-Z_]*CODEC|CODEC.{0,48}(?:UNSUPPORTED|INCOMPATIBLE|ERROR))/i.test(diagnosticText);
  if (codecFailure) {
    return {
      kind: 'codec',
      ...(status ? { status } : {}),
      message: 'This route returned a video codec the browser could not decode (likely HEVC/H.265).',
      shouldTryHevc: true,
    };
  }

  if (type.includes('MEDIA')) {
    return {
      kind: 'media',
      ...(status ? { status } : {}),
      message: 'The HLS media pipeline could not continue this route.',
      shouldTryHevc: false,
    };
  }

  if (type.includes('NETWORK') || status !== undefined) {
    return {
      kind: 'network',
      ...(status ? { status } : {}),
      message: status
        ? `The provider request failed with HTTP ${status} before playback became ready.`
        : 'The provider/network request failed before playback became ready.',
      shouldTryHevc: false,
    };
  }

  return {
    kind: 'other',
    message: 'The HLS stream failed before the title became ready.',
    shouldTryHevc: false,
  };
}
