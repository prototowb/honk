import { env } from '../lib/env.js';
import { GraphError, flattenInsights, graphGet, graphPost, retry } from '../lib/graph.js';
import type { AccountStats, ProfileResult, RemotePost } from '../lib/graph.js';

interface PostResult { post_id?: string; id?: string }

const creds = (account: string) => ({
  page:  env('FACEBOOK_PAGE_ID', account)!,
  token: env('FACEBOOK_ACCESS_TOKEN', account)!,
});

const photoRetryable = (e: unknown) => e instanceof GraphError && e.transient;

export async function post(message: string, imageUrls: string | string[] | null = null, account = '', opts: { alt_text?: string; alt_texts?: string[]; link_url?: string } = {}): Promise<PostResult> {
  const { page, token } = creds(account);
  const urls = (Array.isArray(imageUrls) ? imageUrls : [imageUrls]).filter((u): u is string => !!u);

  if (urls.length <= 1) {
    return urls.length
      ? graphPost<PostResult>('Facebook photo post', `${page}/photos`, {
          url: urls[0], caption: message, ...(opts.alt_text ? { alt_text_custom: opts.alt_text } : {}),
        }, token, { commit: true })
      : graphPost<PostResult>('Facebook post', `${page}/feed`, { message, ...(opts.link_url ? { link: opts.link_url } : {}) }, token, { commit: true });
  }

  // Several photos: upload each unpublished, then attach them to one feed post.
  const media: string[] = [];
  for (const [i, url] of urls.entries())
    media.push((await retry(() => graphPost<{ id: string }>(`Facebook photo ${i + 1}`, `${page}/photos`, {
      url, published: false, ...(opts.alt_texts?.[i] ? { alt_text_custom: opts.alt_texts[i] } : {}),
    }, token), photoRetryable)).id);
  return graphPost<PostResult>('Facebook multi-photo post', `${page}/feed`,
    { message, attached_media: media.map(id => ({ media_fbid: id })) }, token, { commit: true });
}

export async function comment(postId: string, message: string, account = ''): Promise<unknown> {
  return graphPost('Facebook comment', `${postId}/comments`, { message }, creds(account).token);
}

export async function getProfile(account = ''): Promise<ProfileResult> {
  const { page, token } = creds(account);
  const j = await graphGet<{ id?: string; name?: string; username?: string; followers_count?: number; picture?: { data?: { url?: string } } }>(
    'Facebook profile', page, { fields: 'name,username,followers_count,picture.type(large){url}' }, token);
  return {
    platform: 'facebook', id: j.id ?? page,
    handle: j.username ? `@${j.username}` : null, name: j.name ?? null,
    icon_url: j.picture?.data?.url ?? null, followers: j.followers_count ?? null,
  };
}

export async function getAccountStats(account = ''): Promise<AccountStats> {
  const { page, token } = creds(account);
  const j = await graphGet<{ followers_count?: number }>('Facebook page', page, { fields: 'followers_count' }, token);
  return { followers: j.followers_count ?? null, metrics: {} };
}

interface PostNode {
  id: string; message?: string; created_time?: string; permalink_url?: string;
  attachments?: { data?: Array<{ media_type?: string; subattachments?: { data?: unknown[] } }> };
  comments?: { data?: Array<{ from?: { id?: string } }>; summary?: { total_count?: number } };
  shares?: { count?: number };
}

export async function listRecent(account = '', limit = 50): Promise<RemotePost[]> {
  const { page, token } = creds(account);
  const j = await graphGet<{ data?: PostNode[] }>('Facebook post list', `${page}/posts`,
    { fields: 'id,message,created_time,permalink_url,attachments{media_type,subattachments},comments.limit(25){from}', limit: String(limit) }, token);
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

export async function getMetrics(postId: string, account = ''): Promise<Record<string, unknown>> {
  const { page, token } = creds(account);
  // post_impressions* are retired; post_media_view is their replacement.
  const metric = 'post_media_view,post_total_media_view_unique,post_clicks,post_reactions_by_type_total';
  const j = await graphGet<{ data?: [] }>('Facebook insights', `${postId}/insights`, { metric }, token);
  const raw = flattenInsights(j.data);
  const node = await graphGet<PostNode>('Facebook post', postId, { fields: 'shares,comments.limit(25).summary(true){from}' }, token);
  const reactions = Object.values((raw.post_reactions_by_type_total ?? {}) as Record<string, number>).reduce((a, b) => a + b, 0);
  return {
    views: raw.post_media_view ?? null, reach: raw.post_total_media_view_unique ?? null,
    likes: reactions, clicks: raw.post_clicks ?? 0,
    comments: node.comments?.summary?.total_count ?? 0, shares: node.shares?.count ?? 0,
    own_comments: (node.comments?.data ?? []).filter(c => c.from?.id === page).length,
  };
}
