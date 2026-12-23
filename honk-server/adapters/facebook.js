import { env } from '../lib/env.js';
import { GraphError, flattenInsights, graphGet, graphPost, retry } from '../lib/graph.js';
const creds = (account) => ({
    page: env('FACEBOOK_PAGE_ID', account),
    token: env('FACEBOOK_ACCESS_TOKEN', account),
});
const photoRetryable = (e) => e instanceof GraphError && e.transient;
export async function post(message, imageUrls = null, account = '', opts = {}) {
    const { page, token } = creds(account);
    const urls = (Array.isArray(imageUrls) ? imageUrls : [imageUrls]).filter((u) => !!u);
    if (urls.length <= 1) {
        return urls.length
            ? graphPost('Facebook photo post', `${page}/photos`, {
                url: urls[0], caption: message, ...(opts.alt_text ? { alt_text_custom: opts.alt_text } : {}),
            }, token, { commit: true })
            : graphPost('Facebook post', `${page}/feed`, { message, ...(opts.link_url ? { link: opts.link_url } : {}) }, token, { commit: true });
    }
    // Several photos: upload each unpublished, then attach them to one feed post.
    const media = [];
    for (const [i, url] of urls.entries())
        media.push((await retry(() => graphPost(`Facebook photo ${i + 1}`, `${page}/photos`, {
            url, published: false, ...(opts.alt_texts?.[i] ? { alt_text_custom: opts.alt_texts[i] } : {}),
        }, token), photoRetryable)).id);
    return graphPost('Facebook multi-photo post', `${page}/feed`, { message, attached_media: media.map(id => ({ media_fbid: id })) }, token, { commit: true });
}
export async function comment(postId, message, account = '') {
    return graphPost('Facebook comment', `${postId}/comments`, { message }, creds(account).token);
}
export async function getProfile(account = '') {
    const { page, token } = creds(account);
    const j = await graphGet('Facebook profile', page, { fields: 'name,username,followers_count,picture.type(large){url}' }, token);
    return {
        platform: 'facebook', id: j.id ?? page,
        handle: j.username ? `@${j.username}` : null, name: j.name ?? null,
        icon_url: j.picture?.data?.url ?? null, followers: j.followers_count ?? null,
    };
}
export async function getAccountStats(account = '') {
    const { page, token } = creds(account);
    const j = await graphGet('Facebook page', page, { fields: 'followers_count' }, token);
    return { followers: j.followers_count ?? null, metrics: {} };
}
export async function listRecent(account = '', limit = 50) {
    const { page, token } = creds(account);
    const j = await graphGet('Facebook post list', `${page}/posts`, { fields: 'id,message,created_time,permalink_url,attachments{media_type,subattachments},comments.limit(25){from}', limit: String(limit) }, token);
    return (j.data ?? []).map(p => {
        const a = p.attachments?.data?.[0];
        return {
            post_id: p.id, text: p.message ?? '', permalink: p.permalink_url ?? null,
            format: (a?.subattachments?.data?.length ?? 0) > 1 ? 'carousel' : a?.media_type === 'photo' ? 'image' : a?.media_type === 'video' ? 'video' : 'text',
            published_at: new Date(p.created_time ?? Date.now()).toISOString(),
            own_comments: (p.comments?.data ?? []).filter(c => c.from?.id === page).length,
        };
    });
}
export async function getMetrics(postId, account = '') {
    const { page, token } = creds(account);
    // post_impressions* are retired; post_media_view is their replacement.
    const metric = 'post_media_view,post_total_media_view_unique,post_clicks,post_reactions_by_type_total';
    const j = await graphGet('Facebook insights', `${postId}/insights`, { metric }, token);
    const raw = flattenInsights(j.data);
    const node = await graphGet('Facebook post', postId, { fields: 'shares,comments.limit(25).summary(true){from}' }, token);
    const reactions = Object.values((raw.post_reactions_by_type_total ?? {})).reduce((a, b) => a + b, 0);
    return {
        views: raw.post_media_view ?? null, reach: raw.post_total_media_view_unique ?? null,
        likes: reactions, clicks: raw.post_clicks ?? 0,
        comments: node.comments?.summary?.total_count ?? 0, shares: node.shares?.count ?? 0,
        own_comments: (node.comments?.data ?? []).filter(c => c.from?.id === page).length,
    };
}
