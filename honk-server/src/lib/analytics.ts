// Engagement metrics: fetch from the platform, store a timestamped snapshot.
// Platforms without metrics here (X, TikTok, Bluesky, LinkedIn) need a paid or
// approved API tier.

import { all, one, run } from './db.js';
import * as posts from './posts.js';
import type { AccountStats } from './graph.js';
import type { AnalyticsSnapshot } from './types.js';
import * as instagram from '../adapters/instagram.js';
import * as facebook  from '../adapters/facebook.js';
import * as threads   from '../adapters/threads.js';

interface MetricsAdapter {
  getMetrics: (postId: string, account: string) => Promise<Record<string, unknown>>;
  getAccountStats: (account: string) => Promise<AccountStats>;
}
const SUPPORTED: Record<string, MetricsAdapter> = { instagram, facebook, threads };

export const SUPPORTED_PLATFORMS = Object.keys(SUPPORTED);

// Platform post ID from a publish result, for every platform that returns one.
export function extractPostId(platform: string, raw: Record<string, unknown> | null | undefined): string | null {
  if (!raw) return null;
  const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
  switch (platform) {
    case 'facebook': return s(raw.post_id) ?? s(raw.id);
    case 'x':        return s(raw.id) ?? s((raw.tweets as Array<{ id?: string }> | undefined)?.[0]?.id);
    case 'bluesky':  return s(raw.uri);
    case 'tiktok':   return null;    // only a publish_id until processing ends
    default:         return s(raw.id);
  }
}

type Row = Omit<AnalyticsSnapshot, 'metrics'> & { metrics: string };
const toSnap = ({ ts, platform, account, post_id, metrics }: Row): AnalyticsSnapshot => ({ ts, platform, account, post_id, metrics: JSON.parse(metrics) });

export function record(platform: string, postId: string, metrics: Record<string, unknown>, account = ''): AnalyticsSnapshot {
  const snap: AnalyticsSnapshot = { ts: new Date().toISOString(), platform, account: account || null, post_id: postId, metrics };
  run('INSERT INTO snapshots(ts, platform, account, post_id, metrics) VALUES(?, ?, ?, ?, ?)', snap.ts, platform, snap.account, postId, JSON.stringify(metrics));
  return snap;
}

function adapterFor(platform: string): MetricsAdapter {
  const mod = SUPPORTED[platform];
  if (!mod) throw new Error(`Analytics not available for "${platform}" yet. Supported: ${SUPPORTED_PLATFORMS.join(', ')}.`);
  return mod;
}

export async function fetchMetrics(platform: string, postId: string, account = ''): Promise<Record<string, unknown>> {
  const metrics = await adapterFor(platform).getMetrics(postId, account);
  record(platform, postId, metrics, account);
  return metrics;
}

export function allSnapshots({ platform, post_id }: { platform?: string; post_id?: string } = {}): AnalyticsSnapshot[] {
  return all<Row>(`SELECT ts, platform, account, post_id, metrics FROM snapshots
    WHERE platform IS ifnull(?, platform) AND post_id IS ifnull(?, post_id) ORDER BY ts, id`, platform ?? null, post_id ?? null).map(toSnap);
}

export function report({ platform, post_id, limit = 50 }: { platform?: string; post_id?: string; limit?: number } = {}): AnalyticsSnapshot[] {
  return allSnapshots({ platform, post_id }).slice(-limit).reverse();
}

export function lastSnapshotAt(platform: string, postId: string): string | null {
  return one<{ ts: string }>('SELECT ts FROM snapshots WHERE platform = ? AND post_id = ? ORDER BY ts DESC LIMIT 1', platform, postId)?.ts ?? null;
}

// ── Account level: is the audience growing? ──────────────────────────────────

export interface AccountSnapshot { ts: string; platform: string; account: string; followers: number | null; metrics: Record<string, unknown> }

export async function fetchAccountStats(platform: string, account = ''): Promise<AccountSnapshot> {
  const { followers, metrics } = await adapterFor(platform).getAccountStats(account);
  const ts = new Date().toISOString();
  run('INSERT INTO account_snapshots(ts, platform, account, followers, metrics) VALUES(?, ?, ?, ?, ?)', ts, platform, account, followers, JSON.stringify(metrics));
  return { ts, platform, account, followers, metrics };
}

// Omit account for every account on the platform.
export function followerHistory(platform: string, account?: string): AccountSnapshot[] {
  return all<Omit<AccountSnapshot, 'metrics'> & { metrics: string }>(
    'SELECT ts, platform, account, followers, metrics FROM account_snapshots WHERE platform = ? AND account IS ifnull(?, account) ORDER BY ts', platform, account ?? null)
    .map(r => ({ ...r, metrics: JSON.parse(r.metrics) }));
}

export function lastAccountSnapshot(platform: string, account = ''): string | null {
  return one<{ ts: string }>('SELECT ts FROM account_snapshots WHERE platform = ? AND account = ? ORDER BY ts DESC LIMIT 1', platform, account)?.ts ?? null;
}

// Our own comments recorded for a post, for snapshots taken before metrics
// carried own_comments themselves.
export function ownCommentsFor(platform: string, postId: string): number {
  return posts.get(platform, postId)?.own_comments ?? 0;
}
