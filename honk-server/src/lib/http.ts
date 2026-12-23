// Hardened outbound HTTP for every platform/API call (INIT-006, INIT-021).
//
// 1. TIMEOUT — the bare global `fetch` has none, so a hung API call would hang a
//    tool response or a scheduler tick forever. Default 30s; override with
//    HONK_HTTP_TIMEOUT_MS.
// 2. OUTCOME — `commitFetch` is for the one request that makes a post live. If it
//    times out, drops, or returns 5xx, the post MAY be live, so it throws
//    UnknownOutcomeError instead of a plain failure that invites a duplicate.
// 3. REDACTION — error bodies and URLs can echo credentials, and error text is
//    persisted and shown to the agent. `redactSecrets` runs at those boundaries.

import { UnknownOutcomeError } from './errors.js';

export function httpTimeoutMs(): number {
  const v = Number(process.env.HONK_HTTP_TIMEOUT_MS);
  return Number.isFinite(v) && v > 0 ? v : 30_000;
}

export function fetchWithTimeout(url: string | URL, init: RequestInit = {}): Promise<Response> {
  return fetch(url, { signal: AbortSignal.timeout(httpTimeoutMs()), ...init });
}

// Failures that prove the request never reached the server.
const NEVER_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT', 'ENETUNREACH', 'EHOSTUNREACH']);

export async function commitFetch(label: string, url: string | URL, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetchWithTimeout(url, init);
  } catch (e) {
    const err = e as Error & { cause?: { code?: string } };
    if (err.cause?.code && NEVER_SENT.has(err.cause.code))
      throw new Error(`${label}: could not connect (${err.cause.code}). Nothing was published.`);
    throw new UnknownOutcomeError(`${label}: no answer from the platform (${err.name === 'TimeoutError' ? 'timed out' : err.message}). The post may be live.`);
  }
  if (res.status >= 500)
    throw new UnknownOutcomeError(`${label} ${res.status}: ${(await res.text().catch(() => '')).slice(0, 500)} The post may be live.`);
  return res;
}

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  // Query-string credentials: ?access_token=… &api_key=… (Graph, imgbb, …)
  [/([?&](?:access_token|api_key|apikey|key|token|app_secret|client_secret|signature)=)[^&\s"'\\]+/gi, '$1[REDACTED]'],
  [/\b(Bearer\s+)[A-Za-z0-9._~+/-]{8,}=*/g, '$1[REDACTED]'],
  // Only a real OAuth 1.0a header. "Invalid OAuth access token" is prose and is
  // exactly the message a user needs to see.
  [/\bOAuth\s+oauth_[^\r\n"]*(?:"[^"\r\n]*"(?:,\s*oauth_\w+=)?)*/g, 'OAuth [REDACTED]'],
  [/("(?:access_token|api_key|app_secret|client_secret|accessJwt|refreshJwt|password)"\s*:\s*")[^"]+(")/gi, '$1[REDACTED]$2'],
  // Meta (EAA…) and Threads (THAA…) tokens quoted in prose.
  [/\b(?:EAA|THAA)[A-Za-z0-9_-]{16,}/g, '[REDACTED]'],
];

const SECRET_KEY = /(?:TOKEN|SECRET|PASSWORD|API_KEY|CLOUDINARY_URL)$/;

// Scrub credential material from text that will be persisted or surfaced: known
// carriers by shape, plus the literal value of every credential we hold.
export function redactSecrets(text: string): string {
  let out = text;
  for (const [k, v] of Object.entries(process.env))
    if (v && v.length >= 8 && SECRET_KEY.test(k) && out.includes(v)) out = out.split(v).join('[REDACTED]');
  for (const [re, to] of SECRET_PATTERNS) out = out.replace(re, to);
  return out;
}
