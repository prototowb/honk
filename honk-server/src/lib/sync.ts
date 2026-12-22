// Pull the truth from the platforms (INIT-021): follower counts, the list of
// posts that really exist, and fresh metrics. Read-only towards the platforms.

import * as instagram from '../adapters/instagram.js';
import * as facebook  from '../adapters/facebook.js';
import * as threads   from '../adapters/threads.js';
import { fetchAccountStats, fetchMetrics, lastAccountSnapshot, lastSnapshotAt, SUPPORTED_PLATFORMS } from './analytics.js';
import { discoverAccounts, env, hasAll } from './env.js';
import { getMeta, setMeta } from './db.js';
import { redactSecrets } from './http.js';
import * as posts from './posts.js';
import { PLATFORM_SPECS } from './specs.js';
import { refreshThreadsToken } from './tokens.js';
import { GraphError } from './graph.js';
import type { RemotePost } from './graph.js';

const LISTERS: Record<string, (account: string, limit: number) => Promise<RemotePost[]>> = {
  instagram: instagram.listRecent, facebook: facebook.listRecent, threads: threads.listRecent,
};
const ID_KEY: Record<string, string> = { instagram: 'INSTAGRAM_USER_ID', facebook: 'FACEBOOK_PAGE_ID', threads: 'THREADS_USER_ID' };

export interface Target { platform: string; account: string }

// Every configured account with metrics support. When the default and a named
// account are the same page, count it once, under the name.
export function targets(platform?: string, account?: string): Target[] {
  const out: Target[] = [];
  for (const p of platform ? [platform] : SUPPORTED_PLATFORMS) {
    if (!LISTERS[p]) throw new Error(`Sync is not available for "${p}". Supported: ${SUPPORTED_PLATFORMS.join(', ')}.`);
    const creds = PLATFORM_SPECS[p].credentials;
    const names = account !== undefined ? [account] : [...new Set(creds.flatMap(k => discoverAccounts(k)))].concat('');
    const seen = new Set<string>();
    for (const a of names) {
      if (!hasAll(creds, a)) continue;
      const id = env(ID_KEY[p], a)!;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ platform: p, account: a });
    }
  }
  return out;
}

// The name an account is known by. The default credentials are often the same
// page as a named account; targets() then syncs it under the name, so reports
// must treat the two as one.
export function canonicalAccount(platform: string, account = ''): string {
  const key = ID_KEY[platform];
  const id = key && env(key, account);
  if (!id) return account;
  return discoverAccounts(key).find(a => env(key, a) === id && hasAll(PLATFORM_SPECS[platform].credentials, a)) ?? account;
}

export interface SyncResult extends Target { followers: number | null; posts: number; measured: number; errors: string[] }

// New posts change daily; old ones barely move. Going by the age of the last
// reading, not by what it contains, keeps a post whose reach is never reported
// from being fetched again every day.
const DAY = 86_400_000;
const noMetricsKey = (platform: string, postId: string) => `no_metrics:${platform}:${postId}`;
// Instagram: posted before the account became a business account. Never has metrics.
const neverHasMetrics = (e: unknown) => e instanceof GraphError && e.code === 100 && e.subcode === 2108006;

// syncIfDue already limits this to once a day; 12h leaves room for its timing.
function needsReading(platform: string, p: RemotePost, now: number): boolean {
  const last = lastSnapshotAt(platform, p.post_id);
  if (!last) return now - Number(getMeta(noMetricsKey(platform, p.post_id)) ?? 0) >= 30 * DAY;
  const isNew = now - new Date(p.published_at).getTime() < 28 * DAY;
  return now - new Date(last).getTime() >= (isNew ? 12 * 3_600_000 : 30 * DAY);
}

// metrics: 'all' reads every listed post, 'due' only those that need it.
export async function syncOne(t: Target, { metrics = 'all', limit = 25, now = Date.now() }: { metrics?: 'all' | 'due'; limit?: number; now?: number } = {}): Promise<SyncResult> {
  const r: SyncResult = { ...t, followers: null, posts: 0, measured: 0, errors: [] };
  const guard = async (what: string, fn: () => Promise<void>) => {
    try { await fn(); } catch (e) { r.errors.push(`${what}: ${redactSecrets((e as Error).message)}`); }
  };
  if (t.platform === 'threads') await guard('token refresh', async () => { await refreshThreadsToken(t.account); });
  await guard('followers', async () => { r.followers = (await fetchAccountStats(t.platform, t.account)).followers; });

  let recent: RemotePost[] = [];
  await guard('post list', async () => {
    recent = await LISTERS[t.platform](t.account, limit);
    const field = PLATFORM_SPECS[t.platform].text.field;
    for (const p of recent)
      posts.upsert({ platform: t.platform, post_id: p.post_id, account: t.account, format: p.format, content: p.text ? { [field]: p.text } : null,
        permalink: p.permalink, source: 'sync', published_at: p.published_at, own_comments: p.own_comments });
    r.posts = recent.length;
  });

  const toMeasure = metrics === 'all' ? recent : recent.filter(p => needsReading(t.platform, p, now));
  let failures = 0;
  for (let i = 0; i < toMeasure.length; i += 5) {
    await Promise.all(toMeasure.slice(i, i + 5).map(async p => {
      try { await fetchMetrics(t.platform, p.post_id, t.account); r.measured++; }
      catch (e) {
        if (neverHasMetrics(e)) setMeta(noMetricsKey(t.platform, p.post_id), String(now));
        if (!failures++) r.errors.push(`metrics for ${p.post_id}: ${redactSecrets((e as Error).message)}`);
      }
    }));
  }
  if (failures > 1) r.errors.push(`…and ${failures - 1} more post(s) without metrics.`);
  return r;
}

// Scheduler hook: once a day per account. Failed attempts wait 3h.
export async function syncIfDue(now = Date.now()): Promise<SyncResult[]> {
  const out: SyncResult[] = [];
  for (const t of targets()) {
    const last = lastAccountSnapshot(t.platform, t.account);
    if (last && now - new Date(last).getTime() < 20 * 3_600_000) continue;
    const key = `sync_attempt:${t.platform}:${t.account}`;
    if (now - Number(getMeta(key) ?? 0) < 3 * 3_600_000) continue;
    setMeta(key, String(now));
    out.push(await syncOne(t, { metrics: 'due', now }));
  }
  return out;
}

export function formatSync(results: SyncResult[]): string {
  if (!results.length) return 'No account with metrics support is configured (instagram, facebook, threads).';
  return results.map(r => [
    `${r.platform}/${r.account || 'default'}: ${r.followers ?? '?'} followers, ${r.posts} recent post(s) on record, metrics refreshed for ${r.measured}.`,
    ...r.errors.map(e => `  ⚠ ${e}`),
  ].join('\n')).join('\n');
}
