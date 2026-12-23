// Metric sampling after a publish. One reading at ~24h can't show whether a post
// kept travelling, so each post is sampled at 24h, 3d, 7d and 28d (INIT-021).

import { randomUUID } from 'crypto';
import { all, one, run, tx } from './db.js';
import { SUPPORTED_PLATFORMS, extractPostId, fetchMetrics } from './analytics.js';
import { redactSecrets } from './http.js';
import type { FollowupJob } from './types.js';

const HOUR = 60 * 60 * 1000;
export const DEFAULT_DELAY_MS = 24 * HOUR;
export const SAMPLE_AGES_MS = [DEFAULT_DELAY_MS, 72 * HOUR, 7 * 24 * HOUR, 28 * 24 * HOUR];

// On a failed fetch, back the job off by this much, up to MAX_ATTEMPTS times.
export const RETRY_DELAY_MS = HOUR;
export const MAX_ATTEMPTS   = 3;
const LEASE_MS = 10 * 60 * 1000;

function firstDelay(): number {
  const raw = process.env.HONK_ANALYTICS_DELAY_MS ?? process.env.SPMC_ANALYTICS_DELAY_MS;
  return raw && Number.isFinite(Number(raw)) ? Number(raw) : DEFAULT_DELAY_MS;
}

const iso = (ms: number) => new Date(ms).toISOString();

// No-op (null) for platforms without metrics or when no post ID is available.
export function schedule({ platform, raw, account = '', delay }: {
  platform?: string; raw?: Record<string, unknown>; account?: string; delay?: number;
} = {}): FollowupJob | null {
  if (!platform || !SUPPORTED_PLATFORMS.includes(platform)) return null;
  const postId = extractPostId(platform, raw ?? null);
  if (!postId) return null;
  const now = Date.now();
  const id = `f_${randomUUID().slice(0, 13)}`;
  run('INSERT INTO followups(id, platform, post_id, account, created_at, due_at) VALUES(?, ?, ?, ?, ?, ?)',
    id, platform, postId, account || null, iso(now), iso(now + (Number.isFinite(delay) ? delay! : firstDelay())));
  return one<FollowupJob>('SELECT * FROM followups WHERE id = ?', id)!;
}

export function list(): FollowupJob[] { return all<FollowupJob>('SELECT * FROM followups ORDER BY due_at'); }

export function due(now: number | Date = Date.now()): FollowupJob[] {
  return all<FollowupJob>('SELECT * FROM followups WHERE due_at <= ? ORDER BY due_at', iso(Number(now)));
}

export function remove(id: string): void { run('DELETE FROM followups WHERE id = ?', id); }

// Move a sampled job to its next age. If the machine was off for weeks, skip the
// ages that already passed: one reading now covers them.
function advance(job: FollowupJob, now: number): void {
  const born = new Date(job.created_at).getTime();
  const next = SAMPLE_AGES_MS.findIndex((age, i) => i > (job.stage ?? 0) && born + age > now);
  if (next === -1) remove(job.id);
  else run('UPDATE followups SET stage = ?, due_at = ?, attempts = 0, last_error = NULL WHERE id = ?', next, iso(born + SAMPLE_AGES_MS[next]), job.id);
}

export function recordFailure(id: string, error = ''): (FollowupJob & { dropped: boolean }) | null {
  return tx(() => {
    const job = one<FollowupJob>('SELECT * FROM followups WHERE id = ?', id);
    if (!job) return null;
    const attempts = job.attempts + 1;
    if (attempts >= MAX_ATTEMPTS) {
      remove(id);
      return { ...job, attempts, last_error: error, dropped: true };
    }
    const due_at = iso(Date.now() + RETRY_DELAY_MS);
    run('UPDATE followups SET attempts = ?, due_at = ?, last_error = ? WHERE id = ?', attempts, due_at, error, id);
    return { ...job, attempts, due_at, last_error: error, dropped: false };
  });
}

export interface DrainResult { processed: number; succeeded: number; failed: number; dropped: number; errors: string[] }

// Sample every due job. Never throws: one bad job must not stop the others.
export async function runDue({ now = Date.now(), fetch: fetchFn = fetchMetrics }: {
  now?: number | Date; fetch?: typeof fetchMetrics;
} = {}): Promise<DrainResult> {
  const t = Number(now);
  const result: DrainResult = { processed: 0, succeeded: 0, failed: 0, dropped: 0, errors: [] };
  for (const job of due(t)) {
    // Lease the job so a second process doesn't sample it at the same time.
    if (!run('UPDATE followups SET due_at = ? WHERE id = ? AND due_at = ?', iso(Math.max(t, Date.now()) + LEASE_MS), job.id, job.due_at)) continue;
    result.processed++;
    try {
      await fetchFn(job.platform, job.post_id, job.account || '');
      advance(job, t);
      result.succeeded++;
    } catch (e) {
      const message = redactSecrets((e as Error).message ?? String(e));
      const r = recordFailure(job.id, message);
      result.failed++;
      if (r?.dropped) result.dropped++;
      result.errors.push(`${job.platform} ${job.post_id}: ${message}${r?.dropped ? ' (gave up)' : ''}`);
    }
  }
  return result;
}
