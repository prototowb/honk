// Adapter request shapes against a stubbed fetch (INIT-021). No network.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.HONK_DATA_DIR = mkdtempSync(join(tmpdir(), 'honk-adapters-'));
process.env.HONK_RETRY_DELAY_MS = '0';
Object.assign(process.env, {
  INSTAGRAM_USER_ID: '10', INSTAGRAM_ACCESS_TOKEN: 'ig-token-123456', FACEBOOK_PAGE_ID: '20', FACEBOOK_ACCESS_TOKEN: 'fb-token-123456',
  THREADS_USER_ID: '30', THREADS_ACCESS_TOKEN: 'th-token-123456', LINKEDIN_ACCESS_TOKEN: 'li-token-123456',
});
const instagram = await import('../adapters/instagram.js');
const facebook  = await import('../adapters/facebook.js');
const threads   = await import('../adapters/threads.js');
const linkedin  = await import('../adapters/linkedin.js');
const { facets } = await import('../adapters/bluesky.js');
const { refreshThreadsToken, threadsToken } = await import('../lib/tokens.js');
const { syncOne, syncIfDue } = await import('../lib/sync.js');
const posts = await import('../lib/posts.js');

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });
function stub(handler) {
  const log = [];
  globalThis.fetch = async (u, init = {}) => {
    const url = new URL(String(u));
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : init.body;
    const req = { method: init.method ?? 'GET', path: url.pathname, query: Object.fromEntries(url.searchParams), body, headers: init.headers ?? {} };
    log.push(req);
    return handler(req, log);
  };
  return log;
}

test('instagram retries the flaky image download, waits for processing, then publishes once', async () => {
  let creates = 0, polls = 0;
  const log = stub(r => {
    if (r.path.endsWith('/media_publish')) return json({ id: 'M' });
    if (r.path.endsWith('/media')) return ++creates === 1 ? json({ error: { message: 'Only photo or video', code: 9004 } }, 400) : json({ id: 'C' });
    return json({ status_code: ++polls < 3 ? 'IN_PROGRESS' : 'FINISHED' });
  });
  assert.equal((await instagram.post('https://x/1.jpg', 'cap')).id, 'M');
  assert.equal(creates, 2);
  assert.equal(log.filter(r => r.path.endsWith('/media_publish')).length, 1);
});

test('instagram reports an expired token straight away instead of polling it away', async () => {
  let polls = 0;
  stub(r => r.path.endsWith('/media') ? json({ id: 'C' }) : (polls++, json({ error: { message: 'Session has expired', code: 190 } }, 400)));
  await assert.rejects(instagram.post('https://x/1.jpg', 'cap'), /Session has expired/);
  assert.equal(polls, 1);
});

test('instagram metrics: Reels fallback, and our own comments are counted apart', async () => {
  stub(r => r.path.endsWith('/insights')
    ? r.query.metric.includes('follows') ? json({ error: { message: 'unsupported', code: 100 } }, 400) : json({ data: [{ name: 'reach', values: [{ value: 7 }] }] })
    : json({ username: 'me', comments: { data: [{ username: 'me' }, { username: 'fan' }] } }));
  assert.deepEqual(await instagram.getMetrics('1'), { reach: 7, own_comments: 1 });
});

test('facebook attaches several photos to one post', async () => {
  let n = 0;
  const log = stub(r => r.path.endsWith('/photos') ? json({ id: `p${++n}` }) : json({ id: '20_1' }));
  await facebook.post('hi', ['https://x/1.jpg', 'https://x/2.jpg']);
  assert.ok(log.slice(0, 2).every(r => r.body.published === false));
  assert.deepEqual(log[2].body.attached_media, [{ media_fbid: 'p1' }, { media_fbid: 'p2' }]);
});

test('threads sends topic and carousel, and keeps the token out of POST URLs', async () => {
  let n = 0;
  const log = stub(r => r.path.endsWith('/threads') ? json({ id: `c${++n}` }) : r.path.endsWith('_publish') ? json({ id: 'T' }) : json({ status: 'FINISHED' }));
  await threads.post('hello', ['https://x/1.jpg', 'https://x/2.jpg'], '', { topic_tag: '#webdev' });
  const parent = log.filter(r => r.path.endsWith('/threads')).at(-1);
  assert.deepEqual([parent.body.media_type, parent.body.children, parent.body.topic_tag], ['CAROUSEL', 'c1,c2', 'webdev']);
  assert.ok(log.filter(r => r.method === 'POST').every(r => !('access_token' in r.query)));
});

test('a refreshed Threads token is used, and a new env token takes over', async () => {
  const day = 86_400_000, t0 = Date.now();
  stub(() => json({ access_token: 'renewed-token', expires_in: 5184000 }));
  assert.equal(await refreshThreadsToken('', t0), 'not-due');
  assert.equal(await refreshThreadsToken('', t0 + 2 * day), 'refreshed');
  assert.equal(threadsToken(), 'renewed-token');
  assert.equal(await refreshThreadsToken('', t0 + 3 * day), 'not-due');
  const old = process.env.THREADS_ACCESS_TOKEN;
  process.env.THREADS_ACCESS_TOKEN = 'pasted-new-token';
  assert.equal(threadsToken(), 'pasted-new-token');
  process.env.THREADS_ACCESS_TOKEN = old;
});

test('linkedin posts as the member and returns the id from the header', async () => {
  const log = stub(r => r.path === '/v2/userinfo' ? json({ sub: 'abc' }) : json({}, 201, { 'x-restli-id': 'urn:li:share:5' }));
  const r = await linkedin.post('50% off (really) #webdev', '', { link_url: 'https://example.com/a' });
  const { body, headers } = log.at(-1);
  assert.equal(r.id, 'urn:li:share:5');
  assert.equal(body.author, 'urn:li:person:abc');
  assert.equal(body.commentary, '50% off \\(really\\) #webdev');
  assert.deepEqual(body.content.article, { source: 'https://example.com/a', title: 'example.com' });
  assert.match(headers['Linkedin-Version'], /^\d{6}$/);
});

test('linkedin escaping covers every reserved character but leaves hashtags', () => {
  assert.equal(linkedin.escapeCommentary('a_b*c [x] {y} <z> @me ~|\\ C# #tag'), 'a\\_b\\*c \\[x\\] \\{y\\} \\<z\\> \\@me \\~\\|\\\\ C\\# #tag');
});

test('bluesky links and hashtags get byte offsets', () => {
  const [link, tag] = facets('é https://a.b/c. #go');
  assert.deepEqual(link.index, { byteStart: 3, byteEnd: 16 });
  assert.equal(link.features[0].uri, 'https://a.b/c');
  assert.deepEqual(tag.index, { byteStart: 18, byteEnd: 21 });
});

test('sync records followers, existing posts and metrics, and survives one bad post', async () => {
  stub(r => {
    if (r.path.endsWith('/media')) return json({ data: ['1', '2'].map(id => ({ id, caption: `c${id}`, media_type: 'IMAGE', timestamp: '2026-08-01T10:00:00+0000' })) });
    if (r.path.endsWith('/2/insights')) return json({ error: { message: 'gone', code: 10 } }, 400);
    if (r.path.endsWith('/insights')) return json({ data: [{ name: 'reach', values: [{ value: 3 }] }] });
    return json({ followers_count: 5, username: 'me' });
  });
  const r = await syncOne({ platform: 'instagram', account: '' });
  assert.deepEqual([r.followers, r.posts, r.measured, r.errors.length], [5, 2, 1, 1]);
  assert.equal(posts.get('instagram', '1').content.caption, 'c1');
});

test('the daily sync measures posts that need it, not every post every day', async () => {
  const day = 86_400_000, now = Date.now();
  const old = new Date(now - 90 * day).toISOString(), fresh = new Date(now - 2 * day).toISOString();
  let measured = [];
  stub(r => {
    if (r.path.endsWith('/insights')) { measured.push(r.path.split('/').at(-2)); return json({ data: [] }); }   // reach never reported
    if (r.path.endsWith('/20/posts')) return json({ data: [{ id: 'fb-old', message: 'a', created_time: old }, { id: 'fb-new', message: 'b', created_time: fresh }] });
    if (r.path.endsWith('/media') || r.path.endsWith('/threads')) return json({ data: [] });
    return json({ followers_count: 3, access_token: 'renewed-token', expires_in: 1 });
  });
  const run = async at => { measured = []; await syncIfDue(at); return measured.filter(id => id.startsWith('fb-')).sort(); };
  assert.deepEqual(await run(now), ['fb-new', 'fb-old'], 'never measured: both');
  assert.deepEqual(await run(now + day), ['fb-new'], 'an old post is not refetched daily, even without a reach value');
  assert.deepEqual(await run(now + 31 * day), ['fb-new', 'fb-old'], 'old posts get a new reading after a month');
});

test('a post that can never have metrics is left alone for a month; a passing error is retried', async () => {
  const day = 86_400_000, t0 = Date.now() + 400 * day;
  let asked = new Set();
  stub(r => {
    if (r.path.endsWith('/insights')) {
      const id = r.path.split('/').at(-2); asked.add(id);
      return id === 'ig-never' ? json({ error: { message: 'Posted before conversion', code: 100, error_subcode: 2108006 } }, 400)
        : id === 'ig-flaky' ? json({ error: { message: 'Please retry', code: 2 } }, 500) : json({ data: [] });
    }
    if (r.path.endsWith('/10/media')) return json({ data: ['ig-never', 'ig-flaky'].map(id => ({ id, media_type: 'IMAGE', timestamp: '2026-06-01T10:00:00+0000' })) });
    if (r.path.endsWith('/20/posts') || r.path.endsWith('/threads')) return json({ data: [] });
    return json({ followers_count: 3, access_token: 'renewed-token', expires_in: 1 });
  });
  const run = async at => { asked = new Set(); await syncIfDue(at); return [...asked].filter(i => i.startsWith('ig-')).sort(); };
  assert.deepEqual(await run(t0), ['ig-flaky', 'ig-never']);
  assert.deepEqual(await run(t0 + day), ['ig-flaky']);
  assert.deepEqual(await run(t0 + 31 * day), ['ig-flaky', 'ig-never']);
});
