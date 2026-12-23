// Content queue (SQLite-backed since INIT-021).
//
// The rule that prevents double posts: nothing is sent unless claim() returned
// the item. claim() is a single conditional UPDATE, so of any number of
// schedulers and tool calls exactly one wins, and it returns the item as it is
// NOW, not as it was when a batch was listed.

import { all, one, run, tx } from '../lib/db.js';
import type { QueueItem, QueueStatus } from '../lib/types.js';

interface Row extends Omit<QueueItem, 'content' | 'sponsored' | 'progress'> {
  content: string; sponsored: number; progress: string | null;
}

function toItem(r: Row): QueueItem {
  return { ...r, content: JSON.parse(r.content), sponsored: !!r.sponsored, progress: r.progress ? JSON.parse(r.progress) : null };
}

function uid(): string {
  return `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function add(platform: string, content: Record<string, unknown>, scheduledAt: string | null = null, account = '', status: QueueStatus = 'pending', sponsored = false,
  { campaign = null, recycled_from = null, idea_id = null }: { campaign?: string | null; recycled_from?: string | null; idea_id?: string | null } = {}): QueueItem {
  const id = uid();
  run('INSERT INTO queue(id, platform, account, content, sponsored, status, scheduled_at, created_at, campaign, recycled_from, idea_id) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, platform, account, JSON.stringify(content), sponsored ? 1 : 0, status, scheduledAt, new Date().toISOString(), campaign, recycled_from, idea_id);
  return get(id);
}

export function list(filters: { status?: string; platform?: string } = {}): QueueItem[] {
  return all<Row>('SELECT * FROM queue WHERE status IS ifnull(?, status) AND platform IS ifnull(?, platform) ORDER BY created_at, id',
    filters.status ?? null, filters.platform ?? null).map(toItem);
}

export function get(id: string): QueueItem {
  const r = one<Row>('SELECT * FROM queue WHERE id = ?', id);
  if (!r) throw new Error(`Queue item not found: ${id}`);
  return toItem(r);
}

export function remove(id: string): QueueItem {
  return tx(() => {
    const item = get(id);
    if (item.status === 'dispatched') throw new Error(`${id} is being published right now and can't be removed.`);
    run('DELETE FROM queue WHERE id = ?', id);
    // The idea was not told after all, so it is available again. An unknown item
    // may be live, so its idea stays used.
    if (item.idea_id && !['published', 'unknown'].includes(item.status))
      run(`UPDATE ideas SET status = 'open', campaign = NULL WHERE id = ? AND status = 'used' AND NOT EXISTS (SELECT 1 FROM queue WHERE idea_id = ideas.id)`, item.idea_id);
    return item;
  });
}

export type QueueEdit = Partial<Pick<QueueItem, 'content' | 'scheduled_at' | 'account' | 'status' | 'sponsored'>>;

// What a user or agent may move an item to. Sending states are set only by
// claim/finish. An unknown item can't simply go back to pending: that is how a
// post gets published twice. Confirm it is live, or turn it into a draft.
const TRANSITIONS: Partial<Record<QueueStatus, QueueStatus[]>> = {
  draft:   ['pending'],
  pending: ['draft'],
  failed:  ['pending', 'draft'],
  missed:  ['pending', 'draft'],
  unknown: ['published', 'draft'],
};

// Content is merged; a null value removes that field.
export function edit(id: string, changes: QueueEdit): QueueItem {
  return tx(() => {
    const item = get(id);
    if (item.status === 'dispatched' || item.status === 'published')
      throw new Error(`${id} is ${item.status} and can't be edited.`);
    if (changes.status && changes.status !== item.status && !(TRANSITIONS[item.status] ?? []).includes(changes.status))
      throw new Error(`Can't move ${id} from "${item.status}" to "${changes.status}". Allowed: ${(TRANSITIONS[item.status] ?? []).join(', ') || 'none'}.`);

    const content = { ...item.content };
    for (const [k, v] of Object.entries(changes.content ?? {})) {
      if (v === null) delete content[k]; else content[k] = v;
    }
    // Campaign items are approved together, as shown (lib/campaigns.ts). A change
    // to an approved one makes it a draft again.
    if (item.campaign && changes.status === 'pending')
      throw new Error(`${id} belongs to campaign "${item.campaign}". Approve it with campaign(action:"approve"), or send just this one with queue_dispatch.`);
    const changed = (['content', 'scheduled_at', 'account', 'sponsored'] as const).some(k => changes[k] !== undefined);
    const status = changes.status ?? (item.campaign && item.status === 'pending' && changed ? 'draft' : item.status);
    run(`UPDATE queue SET content = ?, scheduled_at = ?, account = ?, sponsored = ?, status = ?,
           error = CASE WHEN ? THEN NULL ELSE error END,
           published_at = CASE WHEN ? = 'published' THEN COALESCE(published_at, dispatched_at) ELSE published_at END
         WHERE id = ?`,
      JSON.stringify(content),
      changes.scheduled_at === undefined ? item.scheduled_at : changes.scheduled_at,
      changes.account ?? item.account,
      (changes.sponsored ?? item.sponsored) ? 1 : 0,
      status, status !== item.status ? 1 : 0, status, id);
    return get(id);
  });
}

// Atomically take an item for sending. Returns null if it is not in one of
// `from` any more (already taken, sent, edited back to draft, or removed).
export function claim(id: string, from: QueueStatus[], now = new Date()): QueueItem | null {
  const marks = from.map(() => '?').join(', ');
  const n = run(`UPDATE queue SET status = 'dispatched', dispatched_at = ?, error = NULL WHERE id = ? AND status IN (${marks})`,
    now.toISOString(), id, ...from);
  return n ? get(id) : null;
}

// Pending items whose time has come, oldest first.
export function due(now = new Date()): QueueItem[] {
  return all<Row>(`SELECT * FROM queue WHERE status = 'pending' AND scheduled_at IS NOT NULL AND scheduled_at <= ? ORDER BY scheduled_at`,
    now.toISOString()).map(toItem);
}

export function markMissed(id: string, reason: string): boolean {
  return run(`UPDATE queue SET status = 'missed', error = ? WHERE id = ? AND status = 'pending'`, reason, id) > 0;
}

export function finish(id: string, outcome: {
  status: 'published' | 'failed' | 'unknown'; result?: string; error?: string; post_id?: string | null; posted_ids?: string[];
}): void {
  run(`UPDATE queue SET status = ?, result = ?, error = ?, post_id = COALESCE(?, post_id),
         published_at = CASE WHEN ? = 'published' THEN ? ELSE published_at END, progress = ?
       WHERE id = ?`,
    outcome.status, outcome.result ?? null, outcome.error ?? null, outcome.post_id ?? null,
    outcome.status, new Date().toISOString(),
    outcome.posted_ids?.length ? JSON.stringify({ posted_ids: outcome.posted_ids }) : null, id);
}

// Items claimed long ago whose process died before recording a result.
export function recoverStale(olderThanMs = 15 * 60_000, now = new Date()): number {
  return run(`UPDATE queue SET status = 'unknown',
      error = 'Publishing was interrupted before the result was recorded. Check the platform: the post may be live.'
    WHERE status = 'dispatched' AND dispatched_at < ?`, new Date(now.getTime() - olderThanMs).toISOString());
}

// Undo a claim that turned out not to be due.
export function release(id: string): void {
  run(`UPDATE queue SET status = 'pending', dispatched_at = NULL WHERE id = ? AND status = 'dispatched'`, id);
}
