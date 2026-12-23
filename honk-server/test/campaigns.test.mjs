// Planning: ideas, free slots, campaigns and their approval (INIT-026).
process.env.TZ = 'Europe/Berlin';
import test, { beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

for (const k of Object.keys(process.env)) if (/(INSTAGRAM|FACEBOOK|THREADS|LINKEDIN|BLUESKY|TIKTOK)_|(^|_)X_/.test(k)) delete process.env[k];
Object.assign(process.env, {
  INSTAGRAM_USER_ID: '10', INSTAGRAM_ACCESS_TOKEN: 'ig-token-123456', FACEBOOK_PAGE_ID: '20', FACEBOOK_ACCESS_TOKEN: 'fb-token-123456',
  ACME__FACEBOOK_PAGE_ID: '20', ACME__FACEBOOK_ACCESS_TOKEN: 'fb-token-123456',      // same page as the default account
});
const { closeDb, run } = await import('../lib/db.js');
const queue = await import('../queue/store.js');
const posts = await import('../lib/posts.js');
const ideas = await import('../lib/ideas.js');
const plan = await import('../lib/plan.js');
const c = await import('../lib/campaigns.js');
const { dispatchDue } = await import('../scheduler/scheduler.js');

beforeEach(() => { closeDb(); process.env.HONK_DATA_DIR = mkdtempSync(join(tmpdir(), 'honk-camp-')); });
after(closeDb);

const now = new Date('2027-03-22T08:00:00+01:00');            // a Monday; clocks change on Sunday 28 March
const opt = { now };
const fb = (message, scheduled_at, extra = {}) => ({ platform: 'facebook', content: { message }, ...(scheduled_at ? { scheduled_at } : {}), ...extra });
const code = (name, o = opt) => /review:"(\w+)"/.exec(c.show(name, o))?.[1];
const two = () => c.create('Week 1', '', [fb('Our cache made everything slower', '2027-03-24T10:00:00+01:00'), fb('Three things nobody says about queues', '2027-03-26T10:00:00+01:00')], opt);

test('create is all or nothing and names every problem', () => {
  assert.throws(() => c.create('w', '', [fb('fine', '2027-03-24T10:00:00+01:00'), fb('late', '2020-01-01T10:00:00Z'), { platform: 'myspace', content: {} }, fb('x', undefined, { idea_id: 'i_nope' })], opt),
    e => /post 2:.*past/.test(e.message) && /post 3:.*myspace/.test(e.message) && /post 4:.*i_nope/.test(e.message));
  assert.equal(queue.list().length, 0);
});

test('nothing is sent until approved, and then only what was shown', async () => {
  two();
  const realFetch = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response(JSON.stringify({ id: '20_1' })); };
  try {
    const due = () => new Date('2027-03-24T10:01:00+01:00');
    await dispatchDue(due);
    assert.equal(calls, 0, 'drafts stay put');
    c.approve('week-1', code('week-1'), opt);
    await dispatchDue(due);
    assert.deepEqual(queue.list().map(i => i.status).sort(), ['pending', 'published']);
  } finally { globalThis.fetch = realFetch; }
});

test('any change after the review voids it', () => {
  const [a] = two().items;
  const seen = code('week-1');
  queue.edit(a.id, { content: { message: 'Something else' } });
  assert.throws(() => c.approve('week-1', seen, opt), /does not match/);
  assert.ok(queue.list().every(i => i.status === 'draft'));

  c.approve('week-1', code('week-1'), opt);
  assert.equal(queue.edit(a.id, { content: { message: 'Changed again' } }).status, 'draft', 'editing an approved post reopens it');
  assert.throws(() => queue.edit(a.id, { status: 'pending' }), /belongs to campaign/);
});

test('one bad post blocks the whole approval, but a selection can go ahead', () => {
  const [good, bad] = c.create('mix', '', [fb('A fine post about caching', '2027-03-24T10:00:00+01:00'),
    { platform: 'threads', content: { text: 'Not connected here' }, scheduled_at: '2027-03-25T10:00:00+01:00' }], opt).items;
  const all = c.show('mix', opt);
  assert.match(all, /Threads is not connected/);
  assert.doesNotMatch(all, /review:"/, 'no code while something is broken');
  assert.throws(() => c.approve('mix', c.reviewCode([good, bad]), opt), /Nothing was approved[\s\S]*not connected/);
  const ids = [good.id];
  assert.deepEqual(c.approve('mix', code('mix', { ids, now }), { ids, now }).map(i => i.status), ['pending']);
  assert.equal(queue.get(bad.id).status, 'draft');
});

test('hold stops approved posts; shift keeps the time of day across a clock change', () => {
  const [a] = two().items;
  c.approve('week-1', code('week-1'), opt);
  assert.deepEqual(c.hold('week-1'), { held: 2, sending: 0 });
  c.approve('week-1', code('week-1'), opt);
  const moved = c.shift('week-1', 7, opt);
  assert.ok(moved.every(i => i.status === 'draft'));
  assert.equal(queue.get(a.id).scheduled_at, '2027-03-31T08:00:00.000Z', '10:00 in winter time became 10:00 in summer time');
  assert.throws(() => c.shift('week-1', -60, opt), /in the past/);
  assert.equal(queue.get(a.id).scheduled_at, '2027-03-31T08:00:00.000Z', 'a refused move changes nothing');
});

test('missed posts can be moved, and need approval again', () => {
  const [a] = two().items;
  c.approve('week-1', code('week-1'), opt);
  queue.markMissed(a.id, 'PC was off');
  assert.equal(c.shift('week-1', 7, opt).find(i => i.id === a.id).status, 'draft');
});

test('posts without a time get separate free days', () => {
  const made = c.create('auto', '', [fb('one thing here'), fb('another matter'), fb('third subject'), fb('fourth topic'), fb('fixed one', '2027-03-24T15:00:00+01:00')], opt);
  const days = made.items.map(i => plan.localDay(new Date(i.scheduled_at)));
  assert.equal(new Set(days).size, 5);
  assert.ok(made.items.every(i => new Date(i.scheduled_at) > now));
  assert.equal(days.filter(d => d <= '2027-03-28').length, 3, 'three a week, including the fixed one');
});

test('repeats and clashes are flagged, across the default and named account of one page', () => {
  posts.upsert({ platform: 'facebook', post_id: '20_9', account: 'acme', source: 'sync', published_at: '2026-06-01T10:00:00Z', content: { message: 'Most teams never measure their build cache and simply trust it blindly' } });
  c.create('rep', '', [fb('Most teams never measure their build cache and simply trust it', '2027-03-24T10:00:00+01:00'), fb('Totally different subject entirely', '2027-03-24T12:00:00+01:00')], opt);
  const out = c.show('rep', opt);
  assert.match(out, /Nearly the same as the post from 2026-06-01/);
  assert.match(out, /Less than 4 hours from/);
});

test('ideas are used up by a campaign, and overview ties it together', () => {
  const idea = ideas.add('We cut CI from 40 to 6 minutes', { source: 'https://example.com/pr/1' });
  posts.upsert({ platform: 'facebook', post_id: '20_1', source: 'sync', published_at: '2026-09-01T10:00:00Z', content: { message: 'Junior developers are not being replaced, they are being hired later than before' } });
  posts.upsert({ platform: 'instagram', post_id: 'ig1', source: 'sync', published_at: '2026-09-01T10:05:00Z', content: { caption: 'Junior developers are not being replaced, they are being hired later' } });
  let o = plan.overview('', { now, days: 7 });
  assert.match(o, /Connected: instagram, facebook\./);
  assert.match(o, /We cut CI from 40/);
  assert.match(o, /told again[\s\S]*facebook 20_1, instagram ig1/, 'both versions count as one story');
  c.create('w', '', [fb('CI took 40 minutes. Now it takes 6.', undefined, { idea_id: idea.id, recycled_from: '20_1' })], opt);
  assert.deepEqual([ideas.get(idea.id).status, ideas.get(idea.id).campaign], ['used', 'w']);
  o = plan.overview('', { now, days: 7 });
  assert.doesNotMatch(o, /told again/, 'a story already being reworked is not offered twice');
  assert.match(o, /facebook \| draft \|.*campaign w/);
});

test('an idea is free again once no post uses it, unless it was told', () => {
  const idea_id = ideas.add('We cut CI from 40 to 6 minutes').id;
  const [a, b] = c.create('w', '', [fb('CI took 40 minutes once', undefined, { idea_id }), fb('Six minutes, down from forty', undefined, { idea_id })], opt).items;
  queue.remove(a.id);
  assert.equal(ideas.get(idea_id).status, 'used');
  c.discard('w');
  assert.deepEqual([ideas.get(idea_id).status, ideas.get(idea_id).campaign], ['open', null]);

  const [p] = c.create('w', '', [fb('CI took 40 minutes once', undefined, { idea_id })], opt).items;
  queue.claim(p.id, ['draft']); queue.finish(p.id, { status: 'published', post_id: '20_5' });
  queue.remove(p.id);
  assert.equal(ideas.get(idea_id).status, 'used');
});

test('an approved post that is late does not hold up new drafts', () => {
  two();
  c.approve('week-1', code('week-1'), opt);
  c.create('week-1', '', [fb('A later addition to the plan', '2027-03-30T10:00:00+02:00')], { add: true, now });
  assert.ok(code('week-1', { now: new Date('2027-03-25T10:00:00+01:00') }));
});

test('two wordings of one story sent together count once; two stories sent together do not', () => {
  const at = '2026-09-01T10:00:00Z';
  posts.upsert({ platform: 'instagram', post_id: 'a1', source: 'sync', published_at: at, content: { caption: 'Cloudflare draws a line for crawlers: split training bots from search bots before September or get blocked everywhere' } });
  posts.upsert({ platform: 'facebook', post_id: 'a2', source: 'sync', published_at: at, content: { message: 'So Cloudflare told companies to split their crawlers or get blocked. Starting September this affects every publisher' } });
  posts.upsert({ platform: 'facebook', post_id: 'b1', source: 'sync', published_at: at, content: { message: 'Our test suite was green while production was burning, because every single mock agreed with us' } });
  assert.deepEqual(plan.stories(posts.list()).map(s => s.posts.length).sort(), [1, 2]);
});

test('a database from the previous version gains the new fields, and keeps its version', () => {
  const old = queue.add('facebook', { message: 'before' });
  run('ALTER TABLE queue DROP COLUMN campaign'); run('ALTER TABLE queue DROP COLUMN recycled_from'); run('ALTER TABLE queue DROP COLUMN idea_id'); run('DROP TABLE ideas');
  closeDb();
  assert.equal(queue.get(old.id).campaign, null);
  assert.equal(ideas.list().length, 0);
  assert.equal(two().items.length, 2);
});
