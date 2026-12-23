import { env } from '../lib/env.js';
import { GraphError, flattenInsights, graphGet, graphPost, retry, sleep } from '../lib/graph.js';
const creds = (account) => ({
    user: env('INSTAGRAM_USER_ID', account),
    token: env('INSTAGRAM_ACCESS_TOKEN', account),
});
// Creating a container publishes nothing, so it is safe to repeat. Instagram
// intermittently fails to download a perfectly good image (code 9004): on
// 2026-08-05 the same carousel failed and then succeeded unchanged 54s later.
const containerRetryable = (e) => e instanceof GraphError ? e.transient || e.code === 9004 || e.code === 9007
    : e.name === 'TimeoutError' || e.message === 'fetch failed';
function createContainer(label, user, token, body) {
    return retry(async () => (await graphPost(label, `${user}/media`, body, token)).id, containerRetryable);
}
// Instagram processes media asynchronously; publishing too early fails (9007).
async function waitForContainer(id, token, { tries = 30, delayMs = 3000 } = {}) {
    let last = 'no answer';
    for (let i = 0; i < tries; i++) {
        try {
            const { status_code, status } = await graphGet('IG container status', id, { fields: 'status_code,status' }, token);
            if (status_code === 'FINISHED')
                return;
            if (status_code === 'ERROR' || status_code === 'EXPIRED')
                throw new Error(`IG container ${status_code}: ${status ?? 'no detail given'}`);
            last = status_code;
        }
        catch (e) {
            // An expired token or bad id won't fix itself: report it, don't wait it out.
            if (!containerRetryable(e))
                throw e;
            last = e.message;
        }
        if (i < tries - 1)
            await sleep(delayMs);
    }
    throw new Error(`IG container was not ready after ${tries} checks (last: ${last}). Nothing was published.`);
}
// 9007 means "not ready yet", i.e. definitely not published, so it can be
// repeated. Any unclear outcome surfaces as UnknownOutcomeError instead.
async function publishContainer(user, token, creationId) {
    await waitForContainer(creationId, token);
    return retry(() => graphPost('IG publish', `${user}/media_publish`, { creation_id: creationId }, token, { commit: true }), e => e instanceof GraphError && e.code === 9007);
}
export async function post(imageUrl, caption, account = '', opts = {}) {
    const { user, token } = creds(account);
    const creationId = await createContainer('IG container', user, token, {
        image_url: imageUrl, caption, ...(opts.alt_text ? { alt_text: opts.alt_text } : {}),
    });
    return publishContainer(user, token, creationId);
}
export async function postCarousel(imageUrls, caption, account = '', opts = {}) {
    const { user, token } = creds(account);
    const altTexts = Array.isArray(opts.alt_texts) ? opts.alt_texts : [];
    const children = [];
    for (const [i, image_url] of imageUrls.entries())
        children.push(await createContainer(`IG carousel slide ${i + 1}`, user, token, {
            image_url, is_carousel_item: true, ...(altTexts[i] ? { alt_text: altTexts[i] } : {}),
        }));
    for (const id of children)
        await waitForContainer(id, token);
    const creationId = await createContainer('IG carousel container', user, token, {
        media_type: 'CAROUSEL', children: children.join(','), caption,
    });
    return { ...await publishContainer(user, token, creationId), children: children.length };
}
export async function comment(mediaId, message, account = '') {
    return graphPost('IG comment', `${mediaId}/comments`, { message }, creds(account).token);
}
export async function getProfile(account = '') {
    const { user, token } = creds(account);
    const j = await graphGet('IG profile', user, { fields: 'username,name,profile_picture_url,followers_count' }, token);
    return {
        platform: 'instagram', id: j.id ?? user,
        handle: j.username ? `@${j.username}` : null, name: j.name ?? null,
        icon_url: j.profile_picture_url ?? null, followers: j.followers_count ?? null,
    };
}
export async function getAccountStats(account = '') {
    const { user, token } = creds(account);
    const j = await graphGet('IG account', user, { fields: 'followers_count,follows_count,media_count' }, token);
    return { followers: j.followers_count ?? null, metrics: { follows: j.follows_count, posts: j.media_count } };
}
const ownComments = (m) => (m.comments?.data ?? []).filter(c => c.username && c.username === m.username).length;
export async function listRecent(account = '', limit = 50) {
    const { user, token } = creds(account);
    const j = await graphGet('IG media list', `${user}/media`, { fields: 'id,caption,media_type,media_product_type,permalink,timestamp,username,comments{username}', limit: String(limit) }, token);
    return (j.data ?? []).map(m => ({
        post_id: m.id, text: m.caption ?? '', permalink: m.permalink ?? null,
        format: m.media_type === 'CAROUSEL_ALBUM' ? 'carousel' : m.media_type === 'VIDEO' ? 'video' : 'image',
        published_at: new Date(m.timestamp).toISOString(), own_comments: ownComments(m),
    }));
}
export async function getMetrics(mediaId, account = '') {
    const { token } = creds(account);
    const insights = (metric) => graphGet('IG insights', `${mediaId}/insights`, { metric }, token);
    // follows/profile_visits exist for feed posts but not Reels, and one unsupported
    // name fails the whole call, so fall back to the set every type supports.
    const j = await insights('views,reach,likes,comments,saved,shares,follows,profile_visits')
        .catch(e => { if (e instanceof GraphError && e.code === 100)
        return insights('views,reach,likes,comments,saved,shares'); throw e; });
    const out = flattenInsights(j.data);
    // Our own source comment is not engagement.
    const m = await graphGet('IG media', mediaId, { fields: 'username,comments{username}' }, token);
    out.own_comments = ownComments(m);
    return out;
}
