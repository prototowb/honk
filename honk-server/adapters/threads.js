import { commitFetch, fetchWithTimeout } from '../lib/http.js';
import { env } from '../lib/env.js';
import { threadsToken } from '../lib/tokens.js';
import { flattenInsights, sleep } from '../lib/graph.js';
const BASE = 'https://graph.threads.com/v1.0';
const creds = (account) => ({ user: env('THREADS_USER_ID', account), token: threadsToken(account) });
async function read(label, res) {
    if (!res.ok)
        throw new Error(`${label} ${res.status}: ${await res.text()}`);
    return res.json();
}
const get = async (label, path, params, token) => read(label, await fetchWithTimeout(`${BASE}/${path}?${new URLSearchParams({ ...params, access_token: token })}`));
// Parameters go in the POST body, not the URL, so the token stays out of logs.
const form = (params, token) => ({ method: 'POST', body: new URLSearchParams({ ...params, access_token: token }) });
async function waitForContainer(id, token, { tries = 40, delayMs = 3000 } = {}) {
    let last = '';
    for (let i = 0; i < tries; i++) {
        const { status, error_message } = await get('Threads status', id, { fields: 'status,error_message' }, token);
        if (status === 'FINISHED')
            return;
        if (status === 'ERROR' || status === 'EXPIRED')
            throw new Error(`Threads could not process the post: ${error_message ?? status}. Nothing was published.`);
        last = status;
        if (i < tries - 1)
            await sleep(delayMs);
    }
    throw new Error(`Threads was still processing the post after ${tries} checks (${last}). Nothing was published.`);
}
export async function post(text, images = null, account = '', opts = {}) {
    const { user, token } = creds(account);
    const urls = (Array.isArray(images) ? images : [images]).filter((u) => !!u);
    const create = async (label, p) => (await read(label, await fetchWithTimeout(`${BASE}/${user}/threads`, form(p, token)))).id;
    const params = { text };
    if (opts.topic_tag)
        params.topic_tag = opts.topic_tag.replace(/^#/, '');
    if (opts.reply_to_id)
        params.reply_to_id = opts.reply_to_id;
    if (opts.reply_control)
        params.reply_control = opts.reply_control;
    if (urls.length > 1) {
        const children = [];
        for (const [i, image_url] of urls.entries())
            children.push(await create(`Threads slide ${i + 1}`, { media_type: 'IMAGE', is_carousel_item: 'true', image_url, ...(opts.alt_texts?.[i] ? { alt_text: opts.alt_texts[i] } : {}) }));
        for (const id of children)
            await waitForContainer(id, token);
        Object.assign(params, { media_type: 'CAROUSEL', children: children.join(',') });
    }
    else if (urls.length) {
        Object.assign(params, { media_type: 'IMAGE', image_url: urls[0], ...(opts.alt_text ? { alt_text: opts.alt_text } : {}) });
    }
    else {
        Object.assign(params, { media_type: 'TEXT', ...(opts.link_url ? { link_attachment: opts.link_url } : {}) });
    }
    const creation_id = await create('Threads container', params);
    await waitForContainer(creation_id, token);
    return read('Threads publish', await commitFetch('Threads publish', `${BASE}/${user}/threads_publish`, form({ creation_id }, token)));
}
export async function getProfile(account = '') {
    const { user, token } = creds(account);
    const j = await get('Threads profile', user, { fields: 'id,username,name,threads_profile_picture_url' }, token);
    const followers = await getAccountStats(account).then(s => s.followers, () => null);
    return { platform: 'threads', id: j.id ?? user, handle: j.username ? `@${j.username}` : null, name: j.name ?? null, icon_url: j.threads_profile_picture_url ?? null, followers };
}
export async function getAccountStats(account = '') {
    const { user, token } = creds(account);
    const j = await get('Threads account insights', `${user}/threads_insights`, { metric: 'followers_count' }, token);
    const n = flattenInsights(j.data).followers_count;
    return { followers: typeof n === 'number' ? n : null, metrics: {} };
}
export async function listRecent(account = '', limit = 50) {
    const { user, token } = creds(account);
    const j = await get('Threads post list', `${user}/threads`, { fields: 'id,text,media_type,permalink,timestamp', limit: String(limit) }, token);
    return (j.data ?? []).filter(p => p.media_type !== 'REPOST_FACADE').map(p => ({
        post_id: p.id, text: p.text ?? '', permalink: p.permalink ?? null,
        format: { IMAGE: 'image', VIDEO: 'video', CAROUSEL_ALBUM: 'carousel' }[p.media_type ?? ''] ?? 'text',
        published_at: new Date(p.timestamp).toISOString(), own_comments: 0,
    }));
}
export async function getMetrics(mediaId, account = '') {
    const j = await get('Threads insights', `${mediaId}/insights`, { metric: 'views,likes,replies,reposts,quotes,shares' }, creds(account).token);
    return flattenInsights(j.data);
}
