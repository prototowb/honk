// Output performance rollup (INIT-016) — joins analytics.ts snapshots to
// assets.ts template usage via the shared platform+post_id key. Pure read
// join; no new store, so fixtures go through the real analytics/assets APIs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let dir;
before(() => { dir = mkdtempSync(join(tmpdir(), 'honk-performance-')); process.env.HONK_DATA_DIR = dir; });
after(() => { try { rmSync(dir, { recursive: true, force: true }); } catch {} });

const analytics = await import('../lib/analytics.js');
const assets    = await import('../lib/assets.js');
const posts     = await import('../lib/posts.js');
const perf      = await import('../lib/performance.js');

test('no snapshots yet: empty rollup, diagnostic message', () => {
  assert.deepEqual(perf.postPerformance(), []);
  assert.deepEqual(perf.templatePerformance(), []);
  assert.match(perf.formatPerformance([], []), /No analytics snapshots yet/);
});

test('snapshots with no linked template: posts rank, template section explains the gap', () => {
  analytics.record('instagram', 'post-untemplated', { reach: 50, likes: 3, comments: 1, saved: 0, shares: 0 });
  const posts = perf.postPerformance();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].template, undefined);
  assert.equal(posts[0].score, 4); // likes+comments+saved+shares, reach excluded

  const templates = perf.templatePerformance();
  assert.deepEqual(templates, []);
  assert.doesNotMatch(perf.formatPerformance(posts, templates), /template:|template comparison|by template/i);
});

test('a post linked to exactly one template: not enough templates to compare', () => {
  assets.register({ url: 'https://cdn.example/a.png', hash: 'h1'.padEnd(16, '0'), source: 'compose', template: 'square-tall' });
  assets.recordUsage(['https://cdn.example/a.png'], { platform: 'facebook', post_id: 'post-a', at: '2026-07-10T00:00:00Z' });
  analytics.record('facebook', 'post-a', { post_clicks: 5, post_reactions_like_total: 10 });

  const posts = perf.postPerformance({ platform: 'facebook' });
  const linked = posts.find(p => p.post_id === 'post-a');
  assert.equal(linked.template, 'square-tall');
  assert.equal(linked.score, 15);

  const templates = perf.templatePerformance({ platform: 'facebook' });
  assert.equal(templates.length, 1); // one template group exists, but nothing to compare it against yet
  assert.equal(templates[0].template, 'square-tall');
  assert.match(perf.formatPerformance(posts, templates), /Template comparison withheld/);
});

test('two templates with results: templatePerformance ranks by avg score, formatter withholds a verdict on so little data', () => {
  assets.register({ url: 'https://cdn.example/b.png', hash: 'h2'.padEnd(16, '0'), source: 'compose', template: 'square-news' });
  assets.recordUsage(['https://cdn.example/b.png'], { platform: 'facebook', post_id: 'post-b', at: '2026-07-11T00:00:00Z' });
  analytics.record('facebook', 'post-b', { post_clicks: 1, post_reactions_like_total: 1 }); // score 2, lower than square-tall's 15

  const templates = perf.templatePerformance({ platform: 'facebook' });
  assert.equal(templates.length, 2);
  assert.equal(templates[0].template, 'square-tall'); // higher avg first
  assert.equal(templates[0].posts, 1);
  assert.equal(templates[1].template, 'square-news');

  const out = perf.formatPerformance(perf.postPerformance({ platform: 'facebook' }), templates);
  assert.match(out, /Template comparison withheld/);
  assert.doesNotMatch(out, /By template/);
  assert.match(out, /square-tall/);
  assert.match(out, /square-news/);
});

test('templates are grouped by platform+template — never averaged across platforms', () => {
  // Same template name used on two different platforms: must NOT collapse into
  // one cross-platform average (IG and FB metric sets are different shapes).
  assets.register({ url: 'https://cdn.example/ig-tall.png', hash: 'h5'.padEnd(16, '0'), source: 'compose', template: 'shared-name' });
  assets.recordUsage(['https://cdn.example/ig-tall.png'], { platform: 'instagram', post_id: 'post-shared-ig', at: '2026-07-13T00:00:00Z' });
  analytics.record('instagram', 'post-shared-ig', { reach: 10, likes: 5 });

  assets.register({ url: 'https://cdn.example/fb-tall.png', hash: 'h6'.padEnd(16, '0'), source: 'compose', template: 'shared-name' });
  assets.recordUsage(['https://cdn.example/fb-tall.png'], { platform: 'facebook', post_id: 'post-shared-fb', at: '2026-07-13T00:00:01Z' });
  analytics.record('facebook', 'post-shared-fb', { post_clicks: 3, post_reactions_like_total: 2 });

  const templates = perf.templatePerformance();
  const shared = templates.filter(t => t.template === 'shared-name');
  assert.equal(shared.length, 2); // one group per platform, not merged into one
  assert.deepEqual(shared.map(t => t.platform).sort(), ['facebook', 'instagram']);
  assert.ok(shared.every(t => t.posts === 1));

  const out = perf.formatPerformance(perf.postPerformance(), templates);
  assert.match(out, /instagram\/shared-name/);
  assert.match(out, /facebook\/shared-name/);
});

test('a carousel post with mixed templates is flagged ambiguous, excluded from template comparison', () => {
  assets.register({ url: 'https://cdn.example/c1.png', hash: 'h3'.padEnd(16, '0'), source: 'compose', template: 'square-tall' });
  assets.register({ url: 'https://cdn.example/c2.png', hash: 'h4'.padEnd(16, '0'), source: 'compose', template: 'square-news' });
  assets.recordUsage(['https://cdn.example/c1.png'], { platform: 'instagram', post_id: 'post-carousel', at: '2026-07-12T00:00:00Z' });
  assets.recordUsage(['https://cdn.example/c2.png'], { platform: 'instagram', post_id: 'post-carousel', at: '2026-07-12T00:00:01Z' });
  analytics.record('instagram', 'post-carousel', { reach: 100, likes: 20 });

  const posts = perf.postPerformance({ platform: 'instagram' });
  const carousel = posts.find(p => p.post_id === 'post-carousel');
  assert.equal(carousel.template, undefined);
  assert.deepEqual(carousel.ambiguousTemplates.sort(), ['square-news', 'square-tall']);

  const templates = perf.templatePerformance({ platform: 'instagram' });
  assert.ok(!templates.some(t => t.posts && carousel.ambiguousTemplates.includes(t.template) && t.best_post_id === 'post-carousel'));
  const line = perf.formatPerformance(posts, templates);
  assert.match(line, /carousel — not compared/);
});

test('only the latest snapshot per post counts toward the score', () => {
  analytics.record('threads', 'post-repeat', { views: 900, likes: 1 });
  analytics.record('threads', 'post-repeat', { views: 900, likes: 9 }); // later fetch, higher engagement
  const posts = perf.postPerformance({ platform: 'threads' });
  const p = posts.find(x => x.post_id === 'post-repeat');
  assert.equal(p.score, 9);
});

test('account filter narrows the rollup', () => {
  analytics.record('bluesky', 'post-acct', { likes: 3 }, 'brandco');
  assert.equal(perf.postPerformance({ platform: 'bluesky', account: 'brandco' }).length, 1);
  assert.equal(perf.postPerformance({ platform: 'bluesky', account: 'someone-else' }).length, 0);
});

// ── INIT-021 ────────────────────────────────────────────────────────────────

test('our own first comment is not engagement', () => {
  analytics.record('instagram', 'own-comment', { reach: 1, comments: 1, own_comments: 1 });
  posts.upsert({ platform: 'instagram', post_id: 'own-comment-old', source: 'sync', own_comments: 1 });
  analytics.record('instagram', 'own-comment-old', { reach: 0, comments: 1 });   // snapshot from before own_comments existed
  const ranked = perf.postPerformance({ platform: 'instagram' });
  assert.equal(ranked.find(p => p.post_id === 'own-comment').score, 0);
  assert.equal(ranked.find(p => p.post_id === 'own-comment-old').score, 0);
});

test('a metric nobody listed as an interaction is not scored', () => {
  analytics.record('threads', 'odd', { views: 5, likes: 1, profile_visits: 40, avg_watch_time: 900 });
  assert.equal(perf.postPerformance({ platform: 'threads' }).find(p => p.post_id === 'odd').score, 1);
});

test('templates are compared once there is enough data, and low reach is called out before that', () => {
  analytics.record('threads', 'unseen', { views: 2, likes: 0 });
  assert.match(perf.formatPerformance(perf.postPerformance({ platform: 'threads' }), []), /distribution problem/);
  for (const [t, likes] of [['good', 30], ['weak', 2]]) for (let i = 0; i < perf.MIN_POSTS_PER_GROUP; i++) {
    const url = `https://cdn.example/${t}${i}.jpg`;
    assets.register({ url, hash: `${t}${i}`.padEnd(16, '0'), source: 'compose', template: t });
    assets.recordUsage([url], { platform: 'instagram', account: 'big', post_id: `${t}${i}`, at: '2026-07-10T00:00:00Z' });
    analytics.record('instagram', `${t}${i}`, { reach: 500, likes }, 'big');
  }
  const f = { platform: 'instagram', account: 'big' };
  const out = perf.formatPerformance(perf.postPerformance(f), perf.templatePerformance(f), { filter: f });
  assert.match(out, /By template/);
  assert.doesNotMatch(out, /distribution problem/);
});

// ── INIT-025: say what is not known ─────────────────────────────────────────

test('a snapshot without an account belongs to the account that owns the post', () => {
  posts.upsert({ platform: 'instagram', post_id: 'owned', account: 'owner', source: 'sync' });
  analytics.record('instagram', 'owned', { reach: 2 });        // taken with the default credentials
  assert.deepEqual(perf.postPerformance({ account: 'owner' }).map(p => [p.post_id, p.account]), [['owned', 'owner']]);
  assert.ok(!perf.postPerformance({ account: '' }).some(p => p.account), 'default means default, not everyone');
});

test('unknown reach is not zero reach', () => {
  const f = { platform: 'facebook', account: 'silent' };
  assets.register({ url: 'https://cdn.example/s.jpg', hash: 's'.padEnd(16, '0'), source: 'compose', template: 'cover' });
  assets.recordUsage(['https://cdn.example/s.jpg'], { platform: 'facebook', post_id: 's1', at: '2026-07-10T00:00:00Z' });
  analytics.record('facebook', 's1', { post_clicks: 0 }, 'silent');
  const templates = perf.templatePerformance(f);
  assert.equal(templates[0].median_reach, null);
  const out = perf.formatPerformance(perf.postPerformance(f), templates, { filter: f });
  assert.match(out, /reach not reported/);
  assert.doesNotMatch(out, /distribution problem|reach 0|reach null/);
  assert.match(out, /can't tell whether anybody sees/);
});

test('the low-reach warning names the platform it is about', () => {
  analytics.record('instagram', 'n1', { reach: 900 }, 'mixed');
  analytics.record('threads', 'n2', { views: 3 }, 'mixed');
  const f = { account: 'mixed' };
  assert.match(perf.formatPerformance(perf.postPerformance(f), [], { filter: f }), /seeing the posts on threads \(/);
});

test('posts that were never measured are counted, and only where metrics exist', () => {
  const f = { account: 'gaps' };
  for (const id of ['g1', 'g2', 'g3']) posts.upsert({ platform: 'instagram', post_id: id, account: 'gaps', source: 'sync' });
  posts.upsert({ platform: 'linkedin', post_id: 'g4', account: 'gaps', source: 'direct' });
  assert.match(perf.formatPerformance(perf.postPerformance(f), [], { filter: f }), /3 known post\(s\).*never measured/);
  analytics.record('instagram', 'g1', { reach: 1 }, 'gaps');
  assert.match(perf.formatPerformance(perf.postPerformance(f), [], { filter: f }), /1 of 3 known post\(s\) measured/);
  for (const id of ['g2', 'g3']) analytics.record('instagram', id, { reach: 1 }, 'gaps');
  const full = perf.formatPerformance(perf.postPerformance(f), [], { filter: f });
  assert.match(full, /3 of 3 known post\(s\) measured/);
  assert.doesNotMatch(full, /never measured/);
});

test('the default account and a named one are the same when they are the same page, and only then', () => {
  const set = (id, named) => Object.assign(process.env, { FACEBOOK_PAGE_ID: id, FACEBOOK_ACCESS_TOKEN: 'tok-default-1', TWIN__FACEBOOK_PAGE_ID: named, TWIN__FACEBOOK_ACCESS_TOKEN: 'tok-named-12' });
  posts.upsert({ platform: 'facebook', post_id: 'tw-sync', account: 'twin', source: 'sync' });
  posts.upsert({ platform: 'facebook', post_id: 'tw-direct', account: '', source: 'direct' });    // published as "default"
  analytics.record('facebook', 'tw-sync', { reach: 1 }, 'twin');
  analytics.record('facebook', 'tw-direct', { reach: 1 });
  const ids = account => perf.postPerformance({ platform: 'facebook', account }).map(p => p.post_id).filter(i => i.startsWith('tw-')).sort();
  try {
    set('77', '77');
    assert.deepEqual(ids(''), ['tw-direct', 'tw-sync']);
    assert.deepEqual(ids('twin'), ['tw-direct', 'tw-sync']);
    set('77', '88');
    assert.deepEqual(ids(''), ['tw-direct']);
    assert.deepEqual(ids('twin'), ['tw-sync']);
  } finally {
    for (const k of ['FACEBOOK_PAGE_ID', 'FACEBOOK_ACCESS_TOKEN']) { delete process.env[k]; delete process.env[`TWIN__${k}`]; }
  }
});
