// A campaign is a set of queue items planned, reviewed and approved together
// (INIT-026).
//
// Approval is tied to a review code: a fingerprint of the exact text, media,
// account and time of the drafts that were shown. If anything changed since, the
// code no longer matches and nothing is approved. store.edit() completes this:
// editing an approved campaign item turns it back into a draft.

import * as ideas from './ideas.js';
import * as posts from './posts.js';
import * as queue from '../queue/store.js';
import { run, tx } from './db.js';
import { hashContent } from './hash.js';
import { schedulerWarning } from './heartbeat.js';
import { postPerformance } from './performance.js';
import { CLASH_MS, SIMILAR, addDays, connected, freeSlots, itemsOf, postsOf, sameAccount, similarity, textOf, when } from './plan.js';
import { AGENT_GATES, contentCheck } from './report.js';
import { assertFuture, normalizeScheduledAt, timezoneWarning } from './schedule.js';
import { PLATFORMS, PLATFORM_SPECS } from './specs.js';
import type { QueueItem } from './types.js';

const MAX_ITEMS = 50;

export function slug(name: string): string {
  const s = String(name ?? '').trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  if (!s) throw new Error('A campaign needs a name, e.g. "week-1".');
  return s;
}

const byTime = (a: QueueItem, b: QueueItem) => (a.scheduled_at ?? '9').localeCompare(b.scheduled_at ?? '9') || a.id.localeCompare(b.id);
const members = (name: string): QueueItem[] => queue.list().filter(i => i.campaign === name).sort(byTime);

function load(name: string, ids?: string[]): { name: string; items: QueueItem[] } {
  const key = slug(name);
  let items = members(key);
  if (!items.length) throw new Error(`No campaign "${key}". Existing: ${[...new Set(queue.list().map(i => i.campaign).filter(Boolean))].join(', ') || 'none'}.`);
  if (ids?.length) {
    const missing = ids.filter(id => !items.some(i => i.id === id));
    if (missing.length) throw new Error(`Not in campaign "${key}": ${missing.join(', ')}.`);
    items = items.filter(i => ids.includes(i.id));
  }
  return { name: key, items };
}

// ── Create ──

export interface NewItem { platform: string; content: Record<string, unknown>; scheduled_at?: string; sponsored?: boolean; idea_id?: string; recycled_from?: string }

// All or nothing, always as drafts. An item without a time gets the next free slot.
export function create(name: string, account: string, items: NewItem[], { add = false, now = new Date() } = {}): { name: string; items: QueueItem[]; notes: string[] } {
  const key = slug(name);
  if (!Array.isArray(items) || !items.length || items.length > MAX_ITEMS) throw new Error(`items must be a list of 1 to ${MAX_ITEMS} posts.`);
  return tx(() => {
    const existing = members(key);
    if (existing.length && !add) throw new Error(`Campaign "${key}" already exists with ${existing.length} post(s). Use action "add" to extend it, or pick another name.`);
    if (!existing.length && add) throw new Error(`No campaign "${key}" to add to. Use action "create".`);
    const owner = existing.find(i => !sameAccount(i.platform, i.account, account));
    if (owner) throw new Error(`Campaign "${key}" belongs to account "${owner.account || 'default'}".`);

    const problems: string[] = [], notes: string[] = [];
    const times = items.map((it, n) => {
      const bad = (m: string) => { problems.push(`post ${n + 1}: ${m}`); return null; };
      if (!it || !PLATFORMS.includes(it.platform)) return bad(`unknown platform "${it?.platform}". One of: ${PLATFORMS.join(', ')}.`);
      if (!it.content || typeof it.content !== 'object' || Array.isArray(it.content)) return bad('content must be an object with the fields of the posting tool.');
      try {
        if (it.idea_id) ideas.get(it.idea_id);
        if (it.recycled_from && !posts.list({ limit: -1 }).some(p => p.post_id === it.recycled_from)) return bad(`recycled_from "${it.recycled_from}" is not a post on record.`);
        const at = normalizeScheduledAt(it.scheduled_at ?? null);
        assertFuture(at, now);
        if (at && timezoneWarning(it.scheduled_at)) notes.push(`post ${n + 1}: ${timezoneWarning(it.scheduled_at)}`);
        return at;
      } catch (e) { return bad((e as Error).message); }
    });
    if (problems.length) throw new Error(`Nothing was saved. Fix these and send the whole list again:\n${problems.map(p => `  - ${p}`).join('\n')}`);

    // Fixed times first, so a proposed slot never lands on a day the plan already uses.
    const taken = (platform: string) => times.flatMap((t, n) => (t && items[n].platform === platform ? [new Date(t)] : []));
    items.forEach((it, n) => {
      if (times[n]) return;
      const slot = freeSlots(it.platform, account, { from: now, days: 182, taken: taken(it.platform) })[0];
      if (!slot) throw new Error(`Nothing was saved. No free slot for post ${n + 1} in the next six months; give it a time.`);
      times[n] = slot.at.toISOString();
      notes.push(`post ${n + 1}: no time given, proposed ${when(slot.at)}.`);
    });

    const saved = items.map((it, n) => {
      if (it.idea_id) ideas.update(it.idea_id, { status: 'used', campaign: key });
      return queue.add(it.platform, it.content, times[n], account, 'draft', !!it.sponsored, { campaign: key, recycled_from: it.recycled_from ?? null, idea_id: it.idea_id ?? null });
    });
    return { name: key, items: saved.sort(byTime), notes };
  });
}

// ── Review ──

export interface Finding { errors: string[]; warnings: string[] }

// Everything that would stop an unsent item from going out, or that a person
// would want to know before saying yes.
export function inspect(i: QueueItem, now = new Date()): Finding {
  const c = contentCheck(i.platform, i.content, i.account, { sponsored: i.sponsored });
  const errors = [...c.errors], warnings = [...c.warnings];
  if (!connected(i.platform, i.account)) errors.push(`${PLATFORM_SPECS[i.platform].label} is not connected for this account.`);
  if (!i.scheduled_at) errors.push('It has no time.');
  else if (new Date(i.scheduled_at) <= now) errors.push(`Its time (${when(i.scheduled_at)}) has passed.`);

  const text = textOf(i.content);
  for (const o of itemsOf(i.account)) {
    if (o.id === i.id || o.platform !== i.platform || !['draft', 'pending'].includes(o.status)) continue;
    if (i.scheduled_at && o.scheduled_at && Math.abs(new Date(i.scheduled_at).getTime() - new Date(o.scheduled_at).getTime()) < CLASH_MS)
      warnings.push(`Less than ${CLASH_MS / 3_600_000} hours from ${o.id} (${when(o.scheduled_at)}) on the same platform.`);
    if (similarity(text, textOf(o.content)) >= SIMILAR) warnings.push(`Says nearly the same as ${o.id}.`);
  }
  // A deliberate reuse may resemble the original, but not copy it.
  const past = postsOf(i.account).find(p => p.platform === i.platform && similarity(text, textOf(p.content)) >= (p.post_id === i.recycled_from ? 0.85 : SIMILAR));
  if (past && !c.duplicate.hit) warnings.push(`Nearly the same as the post from ${past.published_at.slice(0, 10)} (${past.post_id}). Rewrite it.`);
  return { errors, warnings };
}

export function reviewCode(drafts: QueueItem[]): string {
  return hashContent([...drafts].sort((a, b) => a.id.localeCompare(b.id))
    .map(i => ({ id: i.id, platform: i.platform, account: i.account || 'default', content: i.content, at: i.scheduled_at, sponsored: i.sponsored ? 'yes' : 'no' }))).slice(0, 8);
}

const indent = (s: string) => s.split('\n').map(l => `    ${l}`).join('\n');
function formatContent(c: Record<string, unknown>): string {
  return Object.entries(c).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) =>
    Array.isArray(v) ? `  ${k}:\n${v.map((x, n) => indent(`${n + 1}. ${typeof x === 'string' ? x : JSON.stringify(x)}`)).join('\n')}`
      : typeof v === 'string' && !v.includes('\n') && v.length < 80 ? `  ${k}: ${v}`
        : `  ${k}:\n${indent(typeof v === 'string' ? v : JSON.stringify(v))}`).join('\n');
}

const counts = (items: QueueItem[]) => [...new Set(items.map(i => i.status))].map(s => `${items.filter(i => i.status === s).length} ${s}`).join(', ');

export function show(name: string, { ids, now = new Date() }: { ids?: string[]; now?: Date } = {}): string {
  const c = load(name, ids);
  const drafts = c.items.filter(i => i.status === 'draft');
  const measured = c.items.some(i => i.post_id) ? postPerformance() : [];
  let blocked = 0;
  const out = [`Campaign "${c.name}" for ${c.items[0].account || 'default'}: ${counts(c.items)}. Times are local.`];
  c.items.forEach((i, n) => {
    out.push('', `${n + 1}. ${i.scheduled_at ? when(i.scheduled_at) : 'no time'} | ${i.platform} | ${i.status} | ${i.id}${i.sponsored ? ' | sponsored' : ''}${i.recycled_from ? ` | reworked from ${i.recycled_from}` : ''}`, formatContent(i.content));
    if (i.status === 'draft' || i.status === 'pending') {
      const f = inspect(i, now);
      if (f.errors.length && i.status === 'draft') blocked++;
      out.push(...f.errors.map(e => `  ✘ ${e}`), ...f.warnings.map(w => `  ⚠ ${w}`));
    } else if (i.status === 'published') {
      const p = measured.find(x => x.platform === i.platform && x.post_id === i.post_id);
      out.push(p ? `  Result: reach ${p.reach ?? 'not reported'}, ${p.score} interaction(s), read ${p.ts.slice(0, 10)}` : '  Result: not measured yet.');
    } else if (i.error) out.push(`  ✘ ${i.error}`);
  });
  if (drafts.length) out.push('', 'Check yourself before asking for approval:', ...AGENT_GATES.map(g => `  ☐ ${g}`), '',
    blocked ? `${blocked} post(s) can't be sent as they are (✘). Fix them, then run show again.${blocked < drafts.length ? ' To approve only the others, pass their ids to show and approve.' : ''}`
      : `Show the user every post in full. Once they agree: campaign(action:"approve", name:"${c.name}", review:"${reviewCode(drafts)}"${ids?.length ? `, ids:${JSON.stringify(ids)}` : ''}). Any edit changes the code.`);
  if (schedulerWarning()) out.push('', schedulerWarning());
  return out.join('\n');
}

// ── Change state ──

export function approve(name: string, review: string, { ids, now = new Date() }: { ids?: string[]; now?: Date } = {}): QueueItem[] {
  return tx(() => {
    const c = load(name, ids);
    const drafts = c.items.filter(i => i.status === 'draft');
    if (!drafts.length) throw new Error(`Campaign "${c.name}" has no drafts to approve (${counts(c.items)}).`);
    if (String(review ?? '').trim() !== reviewCode(drafts))
      throw new Error('Nothing was approved: the review code does not match these drafts. They changed since they were shown, or were never shown. Run campaign(action:"show") and let the user see them again.');
    const bad = drafts.flatMap(i => inspect(i, now).errors.map(e => `  - ${i.id} (${i.platform}): ${e}`));
    if (bad.length) throw new Error(`Nothing was approved. Fix these first:\n${bad.join('\n')}`);
    for (const i of drafts) run(`UPDATE queue SET status = 'pending', error = NULL WHERE id = ? AND status = 'draft'`, i.id);
    return drafts.map(i => queue.get(i.id));
  });
}

// Stop everything that has not been sent.
export function hold(name: string, { ids }: { ids?: string[] } = {}): { held: number; sending: number } {
  return tx(() => {
    const { items } = load(name, ids);
    const pending = items.filter(i => i.status === 'pending');
    for (const i of pending) queue.edit(i.id, { status: 'draft' });
    return { held: pending.length, sending: items.filter(i => i.status === 'dispatched').length };
  });
}

// Move everything unsent by whole days, keeping the time of day. A new time is a
// change, so moved items need approval again.
export function shift(name: string, days: number, { ids, now = new Date() }: { ids?: string[]; now?: Date } = {}): QueueItem[] {
  if (!Number.isInteger(days) || !days || Math.abs(days) > 365) throw new Error('days must be a whole number, e.g. 7 or -2.');
  return tx(() => {
    const items = load(name, ids).items.filter(i => i.scheduled_at && ['draft', 'pending', 'missed'].includes(i.status));
    if (!items.length) throw new Error('Nothing to move: no unsent post with a time.');
    return items.map(i => {
      const at = addDays(new Date(i.scheduled_at!), days);
      if (at <= now) throw new Error(`Nothing was moved: ${i.id} would land in the past (${when(at)}).`);
      return queue.edit(i.id, { scheduled_at: at.toISOString(), status: 'draft' });
    });
  });
}

export function discard(name: string, { ids }: { ids?: string[] } = {}): number {
  return tx(() => {
    const drafts = load(name, ids).items.filter(i => i.status === 'draft');
    for (const i of drafts) queue.remove(i.id);
    return drafts.length;
  });
}

export function list(account?: string): string {
  const items = queue.list().filter(i => i.campaign && (account === undefined || sameAccount(i.platform, i.account, account)));
  const names = [...new Set(items.map(i => i.campaign!))];
  if (!names.length) return 'No campaigns yet.';
  return names.map(n => {
    const own = items.filter(i => i.campaign === n).sort(byTime), dated = own.filter(i => i.scheduled_at);
    return `${n} | ${own[0].account || 'default'} | ${counts(own)}${dated.length ? ` | ${when(dated[0].scheduled_at!)} to ${when(dated.at(-1)!.scheduled_at!)}` : ''}`;
  }).join('\n');
}
