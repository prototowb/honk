// Publishing safety (INIT-021): a post goes out at most once, an unclear result
// is never retried by itself, and a backlog never floods the feed.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.HONK_DATA_DIR = mkdtempSync(join(tmpdir(), 'honk-queue-'));
process.env.HONK_RETRY_DELAY_MS = '0';
Object.assign(process.env, {
  BLUESKY_IDENTIFIER: 'me.test', BLUESKY_APP_PASSWORD: 'app-password-1',
  FACEBOOK_PAGE_ID: '1', FACEBOOK_ACCESS_TOKEN: 'fb-token-12345678',
  X_API_KEY: 'k'.repeat(10), X_API_SECRET: 's'.repeat(10), X_ACCESS_TOKEN: 't'.repeat(10), X_ACCESS_TOKEN_SECRET: 'u'.repeat(10),
});
for (const k of Object.keys(process.env)) if (/^(INSTAGRAM|THREADS)_/.test(k)) delete process.env[k];

const queue = await import('../queue/store.js');
const { run } = await import('../lib/db.js');
const { sendClaimed } = await import('../lib/dispatch.js');
const { dispatchDue } = await import('../scheduler/scheduler.js');
const { read: auditRead } = await import('../lib/audit.js');
const posts = await import('../lib/posts.js');

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const realFetch = globalThis.fetch;
let calls;
const stub = (handler) => { calls = []; globalThis.fetch = async (url, init) => { calls.push(String(url)); return handler(String(url), init); }; };
const bluesky = (onPost) => (url) => url.includes('createSession') ? json({ did: 'd', accessJwt: 'j' }) : onPost();
const sent = () => calls.filter(u => u.includes('createRecord')).length;
const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();

beforeEach(() => { run('DELETE FROM queue'); });
afterEach(() => { globalThis.fetch = realFetch; });

test('of many processes claiming the same item, exactly one wins', async () => {
  const ids = Array.from({ length: 20 }, (_, i) => queue.add('bluesky', { text: `t${i}` }).id);
  const script = `const q = await import(${JSON.stringify(new URL('../queue/store.js', import.meta.url).href)});
    let n = 0; for (const id of ${JSON.stringify(ids)}) if (q.claim(id, ['pending'])) n++; console.log(n);`;
  const wins = await Promise.all(Array.from({ length: 5 }, () => new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ['--no-warnings', '--input-type=module', '-e', script], { env: process.env });
    let out = '', err = ''; p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
    p.on('close', c => c ? reject(new Error(err)) : resolve(Number(out)));
  })));
  assert.equal(wins.reduce((a, b) => a + b, 0), 20);
});

test('overlapping scheduler rounds send a due post once', async () => {
  queue.add('bluesky', { text: 'once' }, ago(1));
  stub(bluesky(async () => { await new Promise(r => setTimeout(r, 30)); return json({ uri: 'at://a/b/c', cid: 'c' }); }));
  await Promise.all([dispatchDue(), dispatchDue(), dispatchDue()]);
  assert.equal(sent(), 1);
  const item = queue.list()[0];
  assert.equal(item.status, 'published');
  assert.equal(item.post_id, 'at://a/b/c');
  assert.equal(posts.get('bluesky', 'at://a/b/c').content.text, 'once', 'the copy is kept');
});

test('a post whose time passed long ago is held, not sent', async () => {
  queue.add('bluesky', { text: 'old' }, ago(60 * 24));
  stub(bluesky(() => json({ uri: 'at://x', cid: 'c' })));
  await dispatchDue();
  assert.equal(calls.length, 0);
  assert.equal(queue.list()[0].status, 'missed');
  assert.match(queue.list()[0].error, /Not published/);
});

test('an unscheduled pending item and a draft are never sent by the scheduler', async () => {
  queue.add('bluesky', { text: 'a' });
  queue.add('bluesky', { text: 'b' }, ago(1), '', 'draft');
  stub(bluesky(() => json({ uri: 'at://x', cid: 'c' })));
  await dispatchDue();
  assert.equal(calls.length, 0);
});

test('a timeout while publishing is "unknown", audited, and never retried by itself', async () => {
  queue.add('bluesky', { text: 'maybe' }, ago(1));
  stub(bluesky(() => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); }));
  await dispatchDue(); await dispatchDue();
  assert.equal(sent(), 1);
  const item = queue.list()[0];
  assert.equal(item.status, 'unknown');
  assert.match(item.error, /may be live/);
  assert.equal(auditRead({ status: 'unknown' }).length, 1);
  assert.equal(queue.claim(item.id, ['draft', 'pending', 'failed', 'missed']), null);
});

test('a lost answer is settled by finding the post on the platform', async () => {
  const item = queue.claim(queue.add('facebook', { message: 'hello there' }).id, ['pending']);
  stub((url) => url.includes('/feed') ? json({ error: { message: 'oops' } }, 500)
    : json({ data: [{ id: '1_9', message: 'hello there', created_time: new Date().toISOString() }] }));
  const r = await sendClaimed(item, 'queue');
  assert.equal(r.status, 'published');
  assert.equal(queue.get(item.id).post_id, '1_9');
});

test('a clear refusal is "failed" and can be sent again', async () => {
  const item = queue.claim(queue.add('bluesky', { text: 'no' }).id, ['pending']);
  stub(bluesky(() => json({ error: 'InvalidRequest' }, 400)));
  assert.equal((await sendClaimed(item, 'queue')).status, 'failed');
  assert.ok(queue.claim(item.id, ['failed']));
});

test('an X thread that stopped midway continues instead of starting over', async () => {
  const { id } = queue.add('x', { tweets: ['one', 'two', 'three'] });
  let n = 0;
  stub(() => ++n === 2 ? json({ detail: 'nope' }, 403) : json({ data: { id: `t${n}` } }));
  const first = await sendClaimed(queue.claim(id, ['pending']), 'queue');
  assert.equal(first.status, 'failed');
  assert.match(first.message, /ARE LIVE/);
  assert.deepEqual(queue.get(id).progress.posted_ids, ['t1']);

  const bodies = [];
  globalThis.fetch = async (_u, init) => { const b = JSON.parse(init.body); bodies.push(b); return json({ data: { id: `r${bodies.length}` } }); };
  const second = await sendClaimed(queue.claim(id, ['failed']), 'queue');
  assert.equal(second.status, 'published');
  assert.deepEqual(bodies.map(b => b.text), ['two', 'three']);
  assert.equal(bodies[0].reply.in_reply_to_tweet_id, 't1');
});

test('a thread that timed out midway is "unknown", so the unclear tweet is not sent twice', async () => {
  const { id } = queue.add('x', { tweets: ['one', 'two'] });
  let n = 0;
  stub(() => { if (++n === 2) throw new DOMException('timeout', 'TimeoutError'); return json({ data: { id: 't1' } }); });
  assert.equal((await sendClaimed(queue.claim(id, ['pending']), 'queue')).status, 'unknown');
  assert.deepEqual(queue.get(id).progress.posted_ids, ['t1']);
});

test('an item whose process died becomes "unknown", not pending', () => {
  const { id } = queue.add('bluesky', { text: 'x' });
  queue.claim(id, ['pending'], new Date(Date.now() - 20 * 60_000));
  assert.equal(queue.recoverStale(), 1);
  assert.equal(queue.get(id).status, 'unknown');
});

test('edit merges content and allows only safe status moves', () => {
  const { id } = queue.add('instagram', { caption: 'a', image_url: 'https://x/1.jpg' });
  assert.deepEqual(queue.edit(id, { content: { caption: 'b', image_url: null } }).content, { caption: 'b' });
  assert.throws(() => queue.edit(id, { status: 'published' }), /Can't move/);
  run("UPDATE queue SET status = 'unknown' WHERE id = ?", id);
  assert.throws(() => queue.edit(id, { status: 'pending' }), /Can't move/);
  assert.equal(queue.edit(id, { status: 'published' }).status, 'published');
  assert.throws(() => queue.edit(id, { content: { caption: 'c' } }), /can't be edited/);
});

test('bookkeeping trouble after publishing never reports the post as failed', async () => {
  const item = queue.claim(queue.add('bluesky', { text: 'live' }).id, ['pending']);
  stub(bluesky(() => json({ uri: 'at://live', cid: 'c' })));
  run('DELETE FROM queue');                       // the row vanished meanwhile
  run('ALTER TABLE posts RENAME TO posts_gone');  // and the history can't be written
  try {
    const r = await sendClaimed(item, 'queue');
    assert.equal(r.status, 'published');
    assert.match(r.message, /post is live, but Honk could not save/);
  } finally { run('ALTER TABLE posts_gone RENAME TO posts'); }
});
