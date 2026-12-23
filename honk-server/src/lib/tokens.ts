// Threads long-lived tokens expire after 60 days but can be refreshed (INIT-021).
//
// honk.env stays the user's file: Honk never rewrites it. A refreshed token is
// kept in honk.db, keyed by a hash of the env token it came from, so pasting a
// new token into honk.env immediately takes over.

import { createHash } from 'crypto';
import { env } from './env.js';
import { readDoc, tx, writeDoc } from './db.js';
import { fetchWithTimeout } from './http.js';

interface TokenRecord { token?: string; first_seen: string; refreshed_at?: string; expires_at?: string }
type Store = Record<string, TokenRecord>;

const DAY = 86_400_000;
const keyOf = (t: string) => createHash('sha256').update(t).digest('hex').slice(0, 16);

export function threadsToken(account = ''): string {
  const base = env('THREADS_ACCESS_TOKEN', account)!;
  return (base && readDoc<Store>('tokens', {})[keyOf(base)]?.token) || base;
}

export function threadsTokenExpiry(account = ''): string | null {
  const base = env('THREADS_ACCESS_TOKEN', account);
  return base ? readDoc<Store>('tokens', {})[keyOf(base)]?.expires_at ?? null : null;
}

// Refresh weekly. Meta requires a token to be at least 24h old.
export async function refreshThreadsToken(account = '', now = Date.now()): Promise<'refreshed' | 'not-due' | 'no-token'> {
  const base = env('THREADS_ACCESS_TOKEN', account);
  if (!base) return 'no-token';
  const k = keyOf(base);
  const rec = tx(() => {
    const s = readDoc<Store>('tokens', {});
    if (!s[k]) { s[k] = { first_seen: new Date(now).toISOString() }; writeDoc('tokens', s); }
    return s[k];
  });
  const age = now - new Date(rec.refreshed_at ?? rec.first_seen).getTime();
  if (age < (rec.refreshed_at ? 7 * DAY : DAY)) return 'not-due';

  const q = new URLSearchParams({ grant_type: 'th_refresh_token', access_token: rec.token ?? base });
  const res = await fetchWithTimeout(`https://graph.threads.com/refresh_access_token?${q}`);
  if (!res.ok) throw new Error(`Threads token refresh ${res.status}: ${await res.text()}`);
  const j = await res.json() as { access_token: string; expires_in: number };
  tx(() => {
    const s = readDoc<Store>('tokens', {});
    s[k] = { ...s[k], token: j.access_token, refreshed_at: new Date(now).toISOString(), expires_at: new Date(now + j.expires_in * 1000).toISOString() };
    writeDoc('tokens', s);
  });
  return 'refreshed';
}
