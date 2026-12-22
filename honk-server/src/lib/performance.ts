// Performance rollup (INIT-016, reworked in INIT-021). Joins metric snapshots to
// the post history and to the template each image came from.
//
// The rework exists because the old report ranked noise: it summed every numeric
// metric it didn't recognise as exposure, which counted Honk's own first comment
// as engagement, and it crowned a "best template" from posts nobody had seen.
// Now interactions are an explicit list, our own comments are subtracted, and
// comparisons are withheld until there is enough data to support one.

import { allSnapshots, followerHistory, ownCommentsFor, SUPPORTED_PLATFORMS } from './analytics.js';
import { list as listAssets } from './assets.js';
import * as posts from './posts.js';
import { canonicalAccount } from './sync.js';
import type { AnalyticsSnapshot } from './types.js';

// What counts as a person responding. Anything not listed is never scored.
const INTERACTIONS = [
  'likes', 'comments', 'saved', 'shares', 'follows',                    // Instagram, Facebook
  'replies', 'reposts', 'quotes',                                       // Threads
  'clicks', 'post_clicks', 'post_reactions_like_total',                 // Facebook (incl. older snapshots)
];

// Below these, a difference between two groups is almost certainly chance.
export const MIN_POSTS_PER_GROUP = 4;
export const MIN_MEDIAN_REACH    = 100;

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function engagementScore(s: AnalyticsSnapshot): number {
  const total = INTERACTIONS.reduce((sum, k) => sum + num(s.metrics[k]), 0);
  const own = typeof s.metrics.own_comments === 'number' ? s.metrics.own_comments : ownCommentsFor(s.platform, s.post_id);
  return total - Math.min(own, num(s.metrics.comments));
}

// People reached where the platform reports it, else views. null = not reported.
function exposure(m: Record<string, unknown>): number | null {
  for (const k of ['reach', 'views']) if (typeof m[k] === 'number') return m[k] as number;
  return null;
}

const median = (xs: number[]): number | null => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : null;
};
const knownReach = (ps: Array<{ reach: number | null }>): number[] => ps.map(p => p.reach).filter((x): x is number => x !== null);

function key(platform: string, postId: string): string {
  return `${platform}:${postId}`;
}

// The latest snapshot per post (a post may have been fetched more than once).
function latestPerPost(snapshots: AnalyticsSnapshot[]): AnalyticsSnapshot[] {
  const latest = new Map<string, AnalyticsSnapshot>();
  for (const s of snapshots) {
    const k = key(s.platform, s.post_id);
    const prev = latest.get(k);
    if (!prev || s.ts >= prev.ts) latest.set(k, s);
  }
  return [...latest.values()];
}

// post -> template(s) recorded against it in the asset registry. A carousel
// (several images, one post) can legitimately carry more than one asset
// (recordUsage writes one usage entry per matching asset); when they don't
// all agree on the same template, the post is flagged ambiguous rather than
// silently picking one.
function templatesByPost(): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const asset of listAssets()) {
    if (!asset.template) continue;
    for (const u of asset.usage) {
      if (!u.post_id) continue;
      const k = key(u.platform, u.post_id);
      const list = map.get(k) ?? [];
      if (!list.includes(asset.template)) list.push(asset.template);
      map.set(k, list);
    }
  }
  return map;
}

export interface PostPerformance {
  post_id: string;
  platform: string;
  account: string | null;
  ts: string;
  template?: string;               // set only when exactly one template is linked
  ambiguousTemplates?: string[];   // set when a post links more than one (mixed-template carousel)
  metrics: Record<string, unknown>;
  score: number;
  reach: number | null;
  format: string | null;
  published_at: string | null;
  excerpt: string;
}

export interface PerformanceFilter {
  platform?: string;
  account?: string;                // omit for all; '' is the default account
}

const inAccount = (platform: string, account: string | null | undefined, filter: PerformanceFilter): boolean =>
  filter.account === undefined || canonicalAccount(platform, account ?? '') === canonicalAccount(platform, filter.account);

export function postPerformance(filter: PerformanceFilter = {}): PostPerformance[] {
  const snaps = latestPerPost(allSnapshots({ platform: filter.platform }));
  const templates = templatesByPost();
  return snaps
    .map(s => {
      const tpls = templates.get(key(s.platform, s.post_id));
      const post = posts.get(s.platform, s.post_id);
      const text = String(post?.content?.caption ?? post?.content?.message ?? post?.content?.text ?? '').split('\n')[0].trim();
      return {
        post_id: s.post_id,
        platform: s.platform,
        // Readings taken with the default credentials carry no account.
        account: canonicalAccount(s.platform, s.account || post?.account || '') || null,
        ts: s.ts,
        ...(tpls && tpls.length === 1 ? { template: tpls[0] } : {}),
        ...(tpls && tpls.length > 1 ? { ambiguousTemplates: tpls } : {}),
        metrics: s.metrics,
        score: engagementScore(s),
        reach: exposure(s.metrics),
        format: post?.format ?? null,
        published_at: post?.published_at ?? null,
        excerpt: text.length > 60 ? text.slice(0, 57) + '…' : text,
      };
    })
    .filter(p => inAccount(p.platform, p.account, filter))
    .sort((a, b) => b.score - a.score || (b.reach ?? 0) - (a.reach ?? 0));
}

// Posts we know exist but have no reading for.
function unmeasured(filter: PerformanceFilter): number {
  const measured = new Set(allSnapshots({ platform: filter.platform }).map(s => key(s.platform, s.post_id)));
  return posts.list({ platform: filter.platform, limit: -1 })
    .filter(p => SUPPORTED_PLATFORMS.includes(p.platform) && inAccount(p.platform, p.account, filter) && !measured.has(key(p.platform, p.post_id))).length;
}

export interface TemplateStat {
  platform: string;
  template: string;
  posts: number;
  avg_score: number;
  reach_known: number;             // posts whose reach the platform reported
  median_reach: number | null;     // null = not reported for any of them
  best_post_id: string;
}

// Grouped by platform+template, NOT template alone: each platform's metric
// set is different shape (IG: likes/comments/saved/shares; FB: engagements/
// clicks/reactions; ...), so an average across platforms would silently mix
// incomparable units. Within one platform the ranking is meaningful; across
// platforms it isn't, so it's never collapsed into one number.
export function templatePerformance(filter: PerformanceFilter = {}): TemplateStat[] {
  const withTemplate = postPerformance(filter).filter(
    (p): p is PostPerformance & { template: string } => !!p.template,
  );
  const groups = new Map<string, (PostPerformance & { template: string })[]>();
  for (const p of withTemplate) {
    const k = key(p.platform, p.template);
    const arr = groups.get(k) ?? [];
    arr.push(p);
    groups.set(k, arr);
  }
  const stats: TemplateStat[] = [];
  for (const group of groups.values()) {
    const { platform, template } = group[0];
    const avg = group.reduce((sum, p) => sum + p.score, 0) / group.length;
    const best = group.reduce((a, b) => (b.score > a.score ? b : a));
    stats.push({
      platform, template, posts: group.length, avg_score: Math.round(avg * 100) / 100,
      reach_known: knownReach(group).length, median_reach: median(knownReach(group)), best_post_id: best.post_id,
    });
  }
  return stats.sort((a, b) => b.avg_score - a.avg_score);
}

// ── Formatting (tool surface) ────────────────────────────────────────────────

function followerLines(filter: PerformanceFilter): string[] {
  const out: string[] = [];
  for (const platform of filter.platform ? [filter.platform] : SUPPORTED_PLATFORMS) {
    const h = followerHistory(platform).filter(x => x.followers !== null && inAccount(platform, x.account, filter))
      .map(x => ({ ...x, account: canonicalAccount(platform, x.account) }));
    for (const account of [...new Set(h.map(x => x.account))]) {
      const own = h.filter(x => x.account === account);
      const [first, last] = [own[0], own.at(-1)!];
      out.push(`  ${platform}/${account || 'default'}: ${last.followers} followers`
        + (own.length > 1 ? ` (${first.followers} on ${first.ts.slice(0, 10)})` : ''));
    }
  }
  return out;
}

export function formatPerformance(
  ranked: PostPerformance[],
  templates: TemplateStat[],
  { limit = 20, filter = {} }: { limit?: number; filter?: PerformanceFilter } = {},
): string {
  const followers = followerLines(filter);
  const audience = followers.length ? ['Audience:', ...followers, ''] : [];
  const missing = unmeasured(filter);
  if (!ranked.length)
    return [...audience, `No analytics snapshots yet, so there is nothing to report. ${missing ? `${missing} known post(s) were never measured. ` : ''}`
      + 'Run analytics_sync to load existing posts and their metrics.'].join('\n');

  const read = ranked.map(p => p.ts.slice(0, 10)).sort();
  const out = [...audience,
    `Coverage: ${ranked.length} of ${ranked.length + missing} known post(s) measured, readings from ${read[0]}${read[0] === read.at(-1) ? '' : ` to ${read.at(-1)}`}.`
      + (missing ? ` ${missing} never measured and missing below. analytics_sync fills this in, except for posts Instagram has no metrics for (made before the account became a business account).` : ''),
    '', 'Reach per platform (latest reading of each post):'];
  const low: string[] = [], unknown: string[] = [];
  for (const platform of [...new Set(ranked.map(p => p.platform))]) {
    const group = ranked.filter(p => p.platform === platform);
    const known = knownReach(group);
    const med = median(known);
    if (med === null) unknown.push(platform); else if (med < MIN_MEDIAN_REACH) low.push(platform);
    out.push(`  ${platform}: ${group.length} post(s), ${known.length
      ? `median reach ${med}, best ${Math.max(...known)}, total ${known.reduce((a, b) => a + b, 0)}${known.length < group.length ? ` (reported for ${known.length})` : ''}`
      : 'reach not reported'}, ${group.reduce((n, p) => n + p.score, 0)} interaction(s)`);
  }
  if (low.length) out.push('',
    `⚠ Almost nobody is seeing the posts on ${low.join(' and ')} (median reach under ${MIN_MEDIAN_REACH}). That is a distribution problem, not a copy or design`,
    '  problem: do not draw conclusions about hooks, templates or times from this. First confirm that posts are visible to the public and',
    '  that the account is eligible for recommendations, then work on getting in front of people.');
  if (unknown.length) out.push('',
    `Reach on ${unknown.join(' and ')} is unknown, so this can't tell whether anybody sees those posts. Run analytics_sync for a current reading.`);

  const shown = ranked.slice(0, limit);
  out.push('', 'Posts (score = likes, comments, saves, shares and similar; our own comments are not counted):',
    ...shown.map(p => `  ${p.post_id} | ${p.platform}${p.account ? `/${p.account}` : ''}`
      + (p.published_at ? ` | ${p.published_at.slice(0, 10)}` : '') + (p.format ? ` | ${p.format}` : '')
      + (p.template ? ` | template:${p.template}` : p.ambiguousTemplates ? ` | templates:${p.ambiguousTemplates.join('+')} (carousel — not compared)` : '')
      + ` | reach ${p.reach ?? '?'} | score ${p.score}` + (p.excerpt ? ` | "${p.excerpt}"` : '')));
  if (ranked.length > shown.length) out.push(`  … ${ranked.length - shown.length} more (raise limit to see them)`);

  if (templates.length) {
    const solid = templates.filter(t => t.reach_known >= MIN_POSTS_PER_GROUP && (t.median_reach ?? 0) >= MIN_MEDIAN_REACH);
    const comparable = [...new Set(solid.map(t => t.platform))].flatMap(p => {
      const g = solid.filter(t => t.platform === p);
      return g.length > 1 ? g : [];
    });
    out.push('', ...(comparable.length
      ? ['By template (average score; compare only within one platform, and treat small gaps as noise):',
         ...comparable.map(t => `  ${t.platform}/${t.template} | ${t.posts} posts | avg ${t.avg_score} | median reach ${t.median_reach}`)]
      : [`Template comparison withheld: it needs at least 2 templates on one platform with ${MIN_POSTS_PER_GROUP}+ posts each and a median reach of ${MIN_MEDIAN_REACH}+. `
         + `Now: ${templates.map(t => `${t.platform}/${t.template} ${t.posts} post(s), reach ${t.median_reach ?? 'not reported'}`).join('; ')}.`]));
  }
  return out.join('\n');
}
