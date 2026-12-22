// Shared Meta Graph API client for Instagram and Facebook (INIT-021).

import { fetchWithTimeout, commitFetch } from './http.js';

// v19.0 expired in May 2026. Meta answered our v19.0 calls as v25.0 (seen in the
// facebook-api-version header, 2026-12-22), so this pins what production was
// already getting instead of leaving it to change without notice.
export const GRAPH_VERSION = process.env.HONK_GRAPH_VERSION || 'v25.0';
export const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

export class GraphError extends Error {
  readonly status: number;
  readonly code?: number;
  readonly subcode?: number;
  readonly transient: boolean;
  constructor(label: string, status: number, body: string) {
    let e: { message?: string; code?: number; error_subcode?: number; is_transient?: boolean; error_user_msg?: string } = {};
    try { e = JSON.parse(body).error ?? {}; } catch { /* not JSON */ }
    const detail = e.message ? `${e.message}${e.error_user_msg ? ` (${e.error_user_msg})` : ''} [code ${e.code}${e.error_subcode ? `/${e.error_subcode}` : ''}]` : body.slice(0, 500);
    super(`${label} ${status}: ${detail}`);
    this.name = 'GraphError';
    this.status = status;
    this.code = e.code;
    this.subcode = e.error_subcode;
    this.transient = !!e.is_transient || status >= 500 || e.code === 1 || e.code === 2;
  }
}

async function parse<T>(label: string, res: Response): Promise<T> {
  const body = await res.text();
  if (!res.ok) throw new GraphError(label, res.status, body);
  return JSON.parse(body) as T;
}

export async function graphGet<T>(label: string, path: string, params: Record<string, string>, token: string): Promise<T> {
  const q = new URLSearchParams({ ...params, access_token: token });
  return parse<T>(label, await fetchWithTimeout(`${GRAPH_BASE}/${path}?${q}`));
}

// `commit: true` marks the call that makes a post public (see commitFetch).
export async function graphPost<T>(label: string, path: string, body: Record<string, unknown>, token: string, { commit = false } = {}): Promise<T> {
  const send = commit ? (u: string, i: RequestInit) => commitFetch(label, u, i) : fetchWithTimeout;
  return parse<T>(label, await send(`${GRAPH_BASE}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, access_token: token }),
  }));
}

// Backoff between attempts. Tests set HONK_RETRY_DELAY_MS=0.
export function sleep(ms: number): Promise<void> {
  const o = process.env.HONK_RETRY_DELAY_MS;
  return new Promise(r => setTimeout(r, o != null && o !== '' ? Number(o) : ms));
}

export async function retry<T>(fn: () => Promise<T>, shouldRetry: (e: unknown) => boolean, delays = [3_000, 8_000, 20_000]): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); }
    catch (e) {
      if (i >= delays.length || !shouldRetry(e)) throw e;
      await sleep(delays[i]);
    }
  }
}

type Insight = { name: string; values?: Array<{ value: unknown }>; total_value?: { value: unknown } };
export function flattenInsights(data: Insight[] | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const d of data ?? []) {
    if (d.name in out) continue;    // the lifetime series comes first
    const v = d.values?.[0]?.value ?? d.total_value?.value;
    if (v !== undefined) out[d.name] = v;
  }
  return out;
}

export interface ProfileResult { platform: string; id: string; handle: string | null; name: string | null; icon_url: string | null; followers: number | null }
export interface AccountStats { followers: number | null; metrics: Record<string, unknown> }
export interface RemotePost { post_id: string; text: string; format: string; permalink: string | null; published_at: string; own_comments: number }
