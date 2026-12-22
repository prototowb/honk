import { commitFetch, fetchWithTimeout } from '../lib/http.js';
import { env } from '../lib/env.js';
import { threadsToken } from '../lib/tokens.js';
import { flattenInsights, sleep } from '../lib/graph.js';
import type { AccountStats, ProfileResult, RemotePost } from '../lib/graph.js';

const BASE = 'https://graph.threads.com/v1.0';

const creds = (account: string) => ({ user: env('THREADS_USER_ID', account)!, token: threadsToken(account) });

async function read<T>(label: string, res: Response): Promise<T> {
  if (!res.ok) throw new Error(`${label} ${res.status}: ${await res.text()}`);
  return res.json() as Promise<T>;
}
const get = async <T>(label: string, path: string, params: Record<string, string>, token: string) =>
  read<T>(label, await fetchWithTimeout(`${BASE}/${path}?${new URLSearchParams({ ...params, access_token: token })}`));

// Parameters go in the POST body, not the URL, so the token stays out of logs.
const form = (params: Record<string, string>, token: string): RequestInit =>
  ({ method: 'POST', body: new URLSearchParams({ ...params, access_token: token }) });

async function waitForContainer(id: string, token: string, { tries = 40, delayMs = 3000 } = {}): Promise<void> {
  let last = '';
  for (let i = 0; i < tries; i++) {
    const { status, error_message } = await get<{ status: string; error_message?: string }>('Threads status', id, { fields: 'status,error_message' }, token);
    if (status === 'FINISHED') return;
    if (status === 'ERROR' || status === 'EXPIRED') throw new Error(`Threads could not process the post: ${error_message ?? status}. Nothing was published.`);
    last = status;
    if (i < tries - 1) await sleep(delayMs);
  }
  throw new Error(`Threads was still processing the post after ${tries} checks (${last}). Nothing was published.`);
}

export interface ThreadsOptions { alt_text?: string; alt_texts?: string[]; topic_tag?: string; link_url?: string; reply_to_id?: string; reply_control?: string }

export async function post(text: string, images: string | string[] | null = null, account = '', opts: ThreadsOptions = {}): Promise<{ id: string }> {
  const { user, token } = creds(account);
  const urls = (Array.isArray(images) ? images : [images]).filter((u): u is string => !!u);
  const create = async (label: string, p: Record<string, string>) =>
    (await read<{ id: string }>(label, await fetchWithTimeout(`${BASE}/${user}/threads`, form(p, token)))).id;

  const params: Record<string, string> = { text };
  if (opts.topic_tag)     params.topic_tag     = opts.topic_tag.replace(/^#/, '');
  if (opts.reply_to_id)   params.reply_to_id   = opts.reply_to_id;
  if (opts.reply_control) params.reply_control = opts.reply_control;

  if (urls.length > 1) {
    const children: string[] = [];
    for (const [i, image_url] of urls.entries())
      children.push(await create(`Threads slide ${i + 1}`, { media_type: 'IMAGE', is_carousel_item: 'true', image_url, ...(opts.alt_texts?.[i] ? { alt_text: opts.alt_texts[i] } : {}) }));
    for (const id of children) await waitForContainer(id, token);
    Object.assign(params, { media_type: 'CAROUSEL', children: children.join(',') });
  } else if (urls.length) {
    Object.assign(params, { media_type: 'IMAGE', image_url: urls[0], ...(opts.alt_text ? { alt_text: opts.alt_text } : {}) });
  } else {
    Object.assign(params, { media_type: 'TEXT', ...(opts.link_url ? { link_attachment: opts.link_url } : {}) });
  }

  const creation_id = await create('Threads container', params);
  await waitForContainer(creation_id, token);
  return read<{ id: string }>('Threads publish',
    await commitFetch('Threads publish', `${BASE}/${user}/threads_publish`, form({ creation_id }, token)));
}

export async function getProfile(account = ''): Promise<ProfileResult> {
  const { user, token } = creds(account);
  const j = await get<{ id?: string; username?: string; name?: string; threads_profile_picture_url?: string }>(
    'Threads profile', user, { fields: 'id,username,name,threads_profile_picture_url' }, token);
  const followers = await getAccountStats(account).then(s => s.followers, () => null);
  return { platform: 'threads', id: j.id ?? user, handle: j.username ? `@${j.username}` : null, name: j.name ?? null, icon_url: j.threads_profile_picture_url ?? null, followers };
}

export async function getAccountStats(account = ''): Promise<AccountStats> {
  const { user, token } = creds(account);
  const j = await get<{ data?: [] }>('Threads account insights', `${user}/threads_insights`, { metric: 'followers_count' }, token);
  const n = flattenInsights(j.data).followers_count;
  return { followers: typeof n === 'number' ? n : null, metrics: {} };
}

export async function listRecent(account = '', limit = 50): Promise<RemotePost[]> {
  const { user, token } = creds(account);
  const j = await get<{ data?: Array<{ id: string; text?: string; media_type?: string; permalink?: string; timestamp: string }> }>(
    'Threads post list', `${user}/threads`, { fields: 'id,text,media_type,permalink,timestamp', limit: String(limit) }, token);
  return (j.data ?? []).filter(p => p.media_type !== 'REPOST_FACADE').map(p => ({
    post_id: p.id, text: p.text ?? '', permalink: p.permalink ?? null,
    format: ({ IMAGE: 'image', VIDEO: 'video', CAROUSEL_ALBUM: 'carousel' } as Record<string, string>)[p.media_type ?? ''] ?? 'text',
    published_at: new Date(p.timestamp).toISOString(), own_comments: 0,
  }));
}

export async function getMetrics(mediaId: string, account = ''): Promise<Record<string, unknown>> {
  const j = await get<{ data?: [] }>('Threads insights', `${mediaId}/insights`, { metric: 'views,likes,replies,reposts,quotes,shares' }, creds(account).token);
  return flattenInsights(j.data);
}
