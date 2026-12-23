// LinkedIn personal profile (INIT-021), self-serve scopes:
//   w_member_social (post) + openid profile (find the member id).
// Post analytics need a scope LinkedIn grants only on approval, so none here.

import { commitFetch, fetchWithTimeout } from '../lib/http.js';
import { env } from '../lib/env.js';
import { fetchImage } from '../lib/remote-image.js';
import type { ProfileResult } from '../lib/graph.js';

const API = 'https://api.linkedin.com';
// Versions are supported for about a year; override when this one is retired.
const VERSION = () => process.env.HONK_LINKEDIN_VERSION || '202611';

const headers = (token: string, extra: Record<string, string> = {}) => ({
  Authorization: `Bearer ${token}`, 'Linkedin-Version': VERSION(), 'X-Restli-Protocol-Version': '2.0.0', ...extra,
});
const token = (account: string) => env('LINKEDIN_ACCESS_TOKEN', account)!;

async function fail(label: string, res: Response): Promise<never> {
  const hint = res.status === 401 ? ' The access token has probably expired (they last 60 days); generate a new one.'
    : res.status === 426 ? ' This API version was retired; set HONK_LINKEDIN_VERSION to a current YYYYMM.' : '';
  throw new Error(`${label} ${res.status}: ${await res.text()}${hint}`);
}

interface UserInfo { sub: string; name?: string; picture?: string }
async function userInfo(account: string): Promise<UserInfo> {
  const res = await fetchWithTimeout(`${API}/v2/userinfo`, { headers: { Authorization: `Bearer ${token(account)}` } });
  if (!res.ok) await fail('LinkedIn profile', res);
  return res.json() as Promise<UserInfo>;
}
const authors = new Map<string, string>();
async function authorUrn(account: string): Promise<string> {
  const t = token(account);
  if (!authors.has(t)) authors.set(t, `urn:li:person:${(await userInfo(account)).sub}`);
  return authors.get(t)!;
}

// LinkedIn's "little text" markup: reserved characters must be backslash-escaped
// or the text is cut off at the first one. Real hashtags stay unescaped.
export function escapeCommentary(text: string): string {
  return text.replace(/#(?=[\p{L}\p{N}])|[\\|{}@[\]()<>#*_~]/gu, (m, offset: number) =>
    m === '#' && /[\p{L}\p{N}]/u.test(text[offset + 1] ?? '') ? '#' : `\\${m}`);
}

async function uploadImage(url: string, owner: string, account: string): Promise<string> {
  const { buffer, contentType } = await fetchImage(url);
  if (!/^image\/(jpeg|png|gif)$/.test(contentType)) throw new Error(`LinkedIn accepts JPEG, PNG and GIF images; ${url} is ${contentType}.`);
  const init = await fetchWithTimeout(`${API}/rest/images?action=initializeUpload`, {
    method: 'POST', headers: headers(token(account), { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ initializeUploadRequest: { owner } }),
  });
  if (!init.ok) await fail('LinkedIn image upload', init);
  const { value } = await init.json() as { value: { uploadUrl: string; image: string } };
  const put = await fetchWithTimeout(value.uploadUrl, {
    method: 'PUT', headers: { Authorization: `Bearer ${token(account)}`, 'Content-Type': contentType }, body: new Uint8Array(buffer),
  });
  if (!put.ok) await fail('LinkedIn image upload', put);
  return value.image;
}

export interface LinkedInOptions { image_urls?: string[]; alt_texts?: string[]; link_url?: string; link_title?: string }

export async function post(text: string, account = '', opts: LinkedInOptions = {}): Promise<{ id: string; url: string }> {
  const author = await authorUrn(account);
  const images: Array<{ id: string; altText?: string }> = [];
  for (const [i, url] of (opts.image_urls ?? []).entries())
    images.push({ id: await uploadImage(url, author, account), ...(opts.alt_texts?.[i] ? { altText: opts.alt_texts[i] } : {}) });

  const content = images.length > 1 ? { multiImage: { images } }
    : images.length ? { media: images[0] }
    : opts.link_url ? { article: { source: opts.link_url, title: opts.link_title || new URL(opts.link_url).hostname } }
    : undefined;

  const res = await commitFetch('LinkedIn post', `${API}/rest/posts`, {
    method: 'POST', headers: headers(token(account), { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      author, commentary: escapeCommentary(text), visibility: 'PUBLIC',
      distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
      ...(content ? { content } : {}),
      lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false,
    }),
  });
  if (!res.ok) await fail('LinkedIn post', res);
  const id = res.headers.get('x-restli-id') ?? '';
  return { id, url: id ? `https://www.linkedin.com/feed/update/${id}/` : '' };
}

export async function comment(postUrn: string, message: string, account = ''): Promise<unknown> {
  const res = await fetchWithTimeout(`${API}/rest/socialActions/${encodeURIComponent(postUrn)}/comments`, {
    method: 'POST', headers: headers(token(account), { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ actor: await authorUrn(account), object: postUrn, message: { text: message } }),
  });
  if (!res.ok) await fail('LinkedIn comment', res);
  return res.json().catch(() => ({}));
}

export async function getProfile(account = ''): Promise<ProfileResult> {
  const u = await userInfo(account);
  return { platform: 'linkedin', id: u.sub, handle: null, name: u.name ?? null, icon_url: u.picture ?? null, followers: null };
}
