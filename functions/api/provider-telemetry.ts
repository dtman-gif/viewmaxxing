import {
  allowTelemetryRequest,
  readProviderTelemetry,
  recordProviderTelemetry,
  TELEMETRY_PROVIDER_IDS,
  type ProviderTelemetryEnv,
  type TelemetryPhase,
  type TelemetryReason,
} from '../_shared/providerTelemetry';

type ProviderTelemetryContext = {
  request: Request;
  env: ProviderTelemetryEnv;
};

const MAX_BODY_BYTES = 1_024;
const PHASES = new Set<TelemetryPhase>(['resolve', 'media', 'playback']);
const OUTCOMES = new Set(['success', 'failure']);
const REASONS = new Set<TelemetryReason>(['rate-limited', 'upstream', 'timeout', 'media', 'runtime-policy', 'unknown']);

function response(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function noContent(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'Content-Type',
    },
  });
}

async function readEvent(request: Request): Promise<{
  provider: typeof TELEMETRY_PROVIDER_IDS[number];
  phase: TelemetryPhase;
  outcome: 'success' | 'failure';
  reason?: TelemetryReason;
} | null> {
  const declaredLength = request.headers.get('content-length');
  if (declaredLength !== null) {
    const length = Number(declaredLength);
    if (!Number.isInteger(length) || length < 0 || length > MAX_BODY_BYTES) return null;
  }

  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let body: any;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  if (!body || typeof body !== 'object') return null;

  const provider = typeof body.provider === 'string' && TELEMETRY_PROVIDER_IDS.includes(body.provider)
    ? body.provider
    : null;
  const phase = typeof body.phase === 'string' && PHASES.has(body.phase) ? body.phase : null;
  const outcome = typeof body.outcome === 'string' && OUTCOMES.has(body.outcome) ? body.outcome : null;
  if (!provider || !phase || !outcome) return null;

  const reason = typeof body.reason === 'string' && REASONS.has(body.reason) ? body.reason : undefined;
  return { provider, phase, outcome, ...(reason ? { reason } : {}) };
}

export const onRequest = async ({ request, env }: ProviderTelemetryContext): Promise<Response> => {
  if (request.method === 'OPTIONS') return noContent();
  if (request.method === 'GET') return response(await readProviderTelemetry(env));
  if (request.method !== 'POST') return response({ error: 'Method not allowed.' }, 405);
  if (!(await allowTelemetryRequest(request))) return noContent();

  const event = await readEvent(request);
  if (!event) return noContent();
  await recordProviderTelemetry(env, event);
  return noContent();
};
