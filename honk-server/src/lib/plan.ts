// What an agent needs to know before it drafts anything (INIT-026): what is
// already coming up, which times are free, which ideas are waiting, what was
// said recently, and what could be told again. Read-only.

import * as ideas from './ideas.js';
import * as posts from './posts.js';
import * as queue from '../queue/store.js';
import { bestTimes } from './besttime.js';
import { hasAll } from './env.js';
import { schedulerWarning } from './heartbeat.js';
import { PLATFORMS, PLATFORM_SPECS } from './specs.js';
import { canonicalAccount } from './sync.js';
import type { PostRecord } from './posts.js';
import type { QueueItem } from './types.js';

const HOUR = 3_600_000, DAY = 24 * HOUR;
export const CLASH_MS = 4 * HOUR;
export const DEFAULT_PER_WEEK = 3;
const REUSE_AFTER_DAYS = 60;

// ── Local time. Plans are made in wall-clock terms: "Tuesday 10:00" stays 10:00
// when the clocks change, so day arithmetic uses calendar dates, never +24h. ──

const pad = (n: number) => String(n).padStart(2, '0');
export const localDay = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function localIso(d: Date): string {
  const off = -d.getTimezoneOffset(), a = Math.abs(off);
  return `${localDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:00${off < 0 ? '-' : '+'}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}
export const addDays = (d: Date, n: number): Date => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const weekday = (d: Date) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
export const when = (iso: string | Date): string => { const d = new Date(iso); return `${weekday(d)} ${localDay(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

// ── Text ──

export function textOf(c: Record<string, unknown> | null | undefined): string {
  return String(c?.caption ?? c?.message ?? c?.text ?? (Array.isArray(c?.tweets) ? c.tweets.join('\n') : '') ?? '');
}
export function excerpt(text: string, max = 90): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

const words = (s: string) => new Set(s.toLowerCase().replace(/https?:\/\/\S+|#\S+/g, ' ').match(/[\p{L}\p{N}]{4,}/gu) ?? []);
// Share of distinct words two texts have in common, 0..1. Catches a reworded
// repeat that a content hash can't see.
export function similarity(a: string, b: string): number {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
}
export const SIMILAR = 0.6;

// ── Accounts ──

export const sameAccount = (platform: string, a: string, b: string): boolean => canonicalAccount(platform, a) === canonicalAccount(platform, b);
export const connected = (platform: string, account: string): boolean => hasAll(PLATFORM_SPECS[platform].credentials, account);

export const itemsOf = (account: string): QueueItem[] => queue.list().filter(i => sameAccount(i.platform, i.account, account));
export const postsOf = (account: string): PostRecord[] => posts.list({ limit: -1 }).filter(p => sameAccount(p.platform, p.account, account));

// ── Free slots ──

export interface Slot { platform: string; at: Date; note: string }

// Good times on days when the platform has nothing yet, at most `perWeek` per
// week including what is already there. Chronological.
export function freeSlots(platform: string, account: string, { from = new Date(), days = 14, perWeek = DEFAULT_PER_WEEK, taken = [] as Date[] } = {}): Slot[] {
  const busy = [
    ...taken,
    ...itemsOf(account).filter(i => i.platform === platform && i.scheduled_at && ['draft', 'pending', 'dispatched'].includes(i.status)).map(i => new Date(i.scheduled_at!)),
    ...postsOf(account).filter(p => p.platform === platform).map(p => new Date(p.published_at)),
  ];
  const windows = bestTimes({ platform, count: 100 }).windows;
  const busyDays = new Set(busy.map(localDay));
  const out: Slot[] = [];
  for (let start = 0; start < days; start += 7) {
    const week = Array.from({ length: Math.min(7, days - start) }, (_, i) => addDays(from, start + i));
    const used = week.filter(d => busyDays.has(localDay(d))).length;
    const options = week.filter(d => !busyDays.has(localDay(d))).flatMap(d => {
      const w = windows.find(x => x.day === weekday(d));    // best first
      if (!w) return [];
      const at = new Date(d); at.setHours(Number(w.time.slice(0, 2)), 0, 0, 0);
      return at.getTime() > from.getTime() + HOUR ? [{ platform, at, note: w.note, score: w.score }] : [];
    });
    out.push(...options.sort((a, b) => b.score - a.score).slice(0, Math.max(0, perWeek - used))
      .sort((a, b) => a.at.getTime() - b.at.getTime()).map(({ score: _score, ...s }) => s));
  }
  return out;
}

// ── Stories: one text sent to several platforms is one thing said ──

export interface Story { posts: PostRecord[]; text: string; first: string }
export function stories(list: PostRecord[]): Story[] {
  const out: Story[] = [];
  for (const p of [...list].sort((a, b) => a.published_at.localeCompare(b.published_at))) {
    const text = textOf(p.content);
    if (!text.trim()) continue;
    // Versions for two platforms go out together but are worded differently. In the
    // real history those pairs score 0.20 and up, unrelated posts 0.08 at most.
    const s = out.find(o => {
      const gap = new Date(p.published_at).getTime() - new Date(o.first).getTime();
      const pair = gap < 2 * HOUR && !o.posts.some(q => q.platform === p.platform);
      return gap < 3 * DAY && similarity(o.text, text) >= (pair ? 0.15 : 0.35);
    });
    if (s) s.posts.push(p); else out.push({ posts: [p], text, first: p.published_at });
  }
  return out;
}

// Old enough to tell again, and not told again since. Sorted by age, not by
// results: at a reach of one or two, results say nothing about the post.
export function reusable(account: string, now = new Date()): Story[] {
  const all = stories(postsOf(account));
  const reused = new Set(queue.list().map(i => i.recycled_from).filter(Boolean));
  return all.filter((s, i) => now.getTime() - new Date(s.first).getTime() >= REUSE_AFTER_DAYS * DAY
    && !s.posts.some(p => reused.has(p.post_id))
    && !all.slice(i + 1).some(o => similarity(o.text, s.text) >= SIMILAR));
}

// ── The overview ──

export function overview(account: string, { days = 14, perWeek = DEFAULT_PER_WEEK, now = new Date() } = {}): string {
  if (!Number.isInteger(days) || days < 1 || days > 60) throw new Error('days must be a whole number from 1 to 60.');
  if (!Number.isInteger(perWeek) || perWeek < 1 || perWeek > 7) throw new Error('per_week must be a whole number from 1 to 7.');
  const items = itemsOf(account), history = postsOf(account);
  const on = PLATFORMS.filter(p => connected(p, account));
  const end = addDays(now, days);
  const line = (i: QueueItem) => `${i.platform} | ${i.status} | [${i.id}] "${excerpt(textOf(i.content), 70)}"${i.campaign ? ` (campaign ${i.campaign})` : ''}`;
  const out = [`Plan for ${account || 'default'}, ${localDay(now)} to ${localDay(end)}. Times are this computer's local time (now ${localIso(now)}).`,
    `Connected: ${on.join(', ') || 'none'}.`];
  const last = history[0];
  out.push(last ? `Last post: ${localDay(new Date(last.published_at))}, ${Math.floor((now.getTime() - new Date(last.published_at).getTime()) / DAY)} day(s) ago.` : 'No post on record yet.');
  if (schedulerWarning()) out.push(schedulerWarning());

  const stuck = items.filter(i => ['missed', 'unknown', 'failed'].includes(i.status) || (['draft', 'pending'].includes(i.status) && i.scheduled_at && new Date(i.scheduled_at) < now));
  if (stuck.length) out.push('', 'Needs a decision first:', ...stuck.map(i => `  ${line(i)}${i.scheduled_at ? `, was due ${when(i.scheduled_at)}` : ''}`));

  const coming = items.filter(i => ['draft', 'pending'].includes(i.status) && i.scheduled_at && new Date(i.scheduled_at) >= now && new Date(i.scheduled_at) <= end)
    .sort((a, b) => a.scheduled_at!.localeCompare(b.scheduled_at!));
  out.push('', 'Coming up (pending = approved, draft = will not be sent):', ...(coming.length ? coming.map(i => `  ${when(i.scheduled_at!)} | ${line(i)}`) : ['  nothing']));
  const undated = items.filter(i => i.status === 'draft' && !i.scheduled_at);
  if (undated.length) out.push('', 'Drafts without a time:', ...undated.map(i => `  ${line(i)}`));

  out.push('', `Free slots (general industry times, up to ${perWeek} posts a week per platform):`);
  const slots = on.flatMap(p => freeSlots(p, account, { from: now, days, perWeek })).sort((a, b) => a.at.getTime() - b.at.getTime());
  out.push(...(slots.length ? slots.map(s => `  ${when(s.at)} | ${s.platform} | ${localIso(s.at)}`) : ['  none']));

  const open = ideas.list({ account, status: 'open' });
  out.push('', 'Open ideas:', ...(open.length ? open.map(i => `  ${ideas.formatIdea(i)}`)
    : ['  none. Before drafting, ask the user what they built, broke, learned or disagree with lately, and save it with idea(action:"add").']));

  const told = stories(history).reverse();
  if (told.length) out.push('', 'Said recently (do not repeat):', ...told.slice(0, 8).map(s => `  ${s.first.slice(0, 10)} | "${excerpt(s.text)}"`));

  const again = reusable(account, now);
  if (again.length) out.push('', `Could be told again (older than ${REUSE_AFTER_DAYS} days, oldest first; ${again.length} in total). Check that it is still true, then rewrite it. `
      + 'Full text: analytics_report(post_id). Synced posts have no reusable image.',
    ...again.slice(0, 6).map(s => `  ${s.first.slice(0, 10)} | ${s.posts.map(p => `${p.platform} ${p.post_id}`).join(', ')} | "${excerpt(s.text)}"`));
  return out.join('\n');
}
