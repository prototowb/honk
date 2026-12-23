import * as x from '../adapters/x.js';
import * as instagram from '../adapters/instagram.js';
import * as tiktok from '../adapters/tiktok.js';
import * as facebook from '../adapters/facebook.js';
import * as threads from '../adapters/threads.js';
import * as bluesky from '../adapters/bluesky.js';
import * as linkedin from '../adapters/linkedin.js';
import { record as auditRecord } from './audit.js';
import { noteFromError } from './ratelimit.js';
import { hashContent } from './hash.js';
import { schedule as scheduleFollowup } from './followups.js';
import { extractPostId } from './analytics.js';
import { validateWithPolicy } from './policy-gate.js';
import { redactSecrets } from './http.js';
import { requireCredentials } from './env.js';
import { PLATFORM_SPECS } from './specs.js';
import { extractMediaUrls, recordUsage, expiryWarnings } from './assets.js';
import { PartialPublishError, UnknownOutcomeError, outcomeUnclear } from './errors.js';
import * as posts from './posts.js';
import * as queue from '../queue/store.js';
// Routes to the right adapter and returns a structured result:
//   { summary, raw }  — summary is the human-readable line shown to the agent.
export async function publish(platform, content, account = '', resumeIds = []) {
    const images = (Array.isArray(content.image_urls) && content.image_urls.length ? content.image_urls : content.image_url ? [content.image_url] : []);
    switch (platform) {
        case 'x': {
            if (content.tweets) {
                const r = await x.postThread(content.tweets, account, resumeIds);
                return { summary: `Thread posted! ${r.count} tweets.\nFirst: ${r.firstUrl}`, raw: r };
            }
            const r = await x.postSingleTweet(content.text, account);
            return { summary: `Tweet posted!\nID: ${r.id}\nURL: ${r.url}`, raw: r };
        }
        case 'instagram': {
            if (Array.isArray(content.image_urls) && content.image_urls.length) {
                const r = await instagram.postCarousel(content.image_urls, content.caption, account, { alt_texts: content.alt_texts });
                return { summary: `Instagram carousel published! Media ID: ${r.id} (${r.children} slides)`, raw: r };
            }
            const r = await instagram.post(content.image_url, content.caption, account, { alt_text: content.alt_text });
            return { summary: `Instagram post published! Media ID: ${r.id}`, raw: r };
        }
        case 'tiktok': {
            const r = await tiktok.postVideo(content.video_url, content.caption, content.privacy_level, account);
            return {
                summary: `TikTok submitted! Publish ID: ${r.publish_id}\n`
                    + `Use tiktok_check_publish_status to confirm.\n`
                    + `Note: unaudited apps post as private/self-only regardless of privacy_level.`,
                raw: r,
            };
        }
        case 'facebook': {
            const r = await facebook.post(content.message, images, account, { alt_text: content.alt_text, alt_texts: content.alt_texts, link_url: content.link_url });
            return { summary: `Facebook post published! ID: ${r.post_id || r.id}`, raw: r };
        }
        case 'threads': {
            const r = await threads.post(content.text, images, account, {
                alt_text: content.alt_text, alt_texts: content.alt_texts, topic_tag: content.topic_tag,
                link_url: content.link_url, reply_to_id: content.reply_to_id, reply_control: content.reply_control,
            });
            return { summary: `Threads post published! ID: ${r.id}`, raw: r };
        }
        case 'linkedin': {
            const r = await linkedin.post(content.text, account, {
                image_urls: images, alt_texts: (content.alt_texts ?? (content.alt_text ? [content.alt_text] : undefined)),
                link_url: content.link_url, link_title: content.link_title,
            });
            return { summary: `LinkedIn post published! ID: ${r.id || '(LinkedIn returned no id)'}${r.url ? `\nURL: ${r.url}` : ''}`, raw: r };
        }
        case 'bluesky': {
            const r = await bluesky.post(content.text, account);
            const postId = r.uri.split('/').pop();
            return {
                summary: `Bluesky post published!\nURI: ${r.uri}\n`
                    + `View: https://bsky.app/profile/${r.identifier}/post/${postId}`,
                raw: r,
            };
        }
        default:
            throw new Error(`Unknown platform: ${platform}`);
    }
}
async function postFirstComment(platform, postId, message, account = '') {
    if (!postId)
        throw new Error('no post id to comment on');
    if (platform === 'instagram')
        return instagram.comment(postId, message, account);
    if (platform === 'facebook')
        return facebook.comment(postId, message, account);
    if (platform === 'linkedin')
        return linkedin.comment(postId, message, account);
    throw new Error(`first comment is not supported for ${platform}`);
}
// Platforms whose recent posts we can list, to settle an unclear outcome.
const LISTABLE = {
    instagram: instagram.listRecent, facebook: facebook.listRecent, threads: threads.listRecent,
};
// A publish call that timed out may still have gone through. Look for the post
// instead of guessing. Returns null when it isn't there or we can't tell.
async function findLive(platform, content, account, since) {
    const lister = LISTABLE[platform];
    const text = String(content.caption ?? content.message ?? content.text ?? '').trim();
    if (!lister || !text)
        return null;
    try {
        const recent = await lister(account, 10);
        return recent.find(p => p.text.trim() === text && new Date(p.published_at).getTime() >= since - 60_000) ?? null;
    }
    catch {
        return null;
    }
}
// Scrubbed copy of an error, keeping the kinds callers act on. A new object is
// required: a timeout's `message` is read-only, and assigning to it used to
// throw a second error that hid the first and skipped the audit entry.
function scrubbed(e) {
    const message = redactSecrets(e instanceof Error ? e.message : String(e));
    if (e instanceof UnknownOutcomeError)
        return new UnknownOutcomeError(message);
    if (e instanceof PartialPublishError)
        return new PartialPublishError(message, e.postedIds, e.unclear);
    return new Error(message);
}
// The one path every real publish takes (direct tools, queue_dispatch,
// scheduler). Validates against platform rules and brand policy, sends, then
// records. Once the post is live, no bookkeeping problem may turn that into an
// error: a "failed" post that is actually live gets published twice.
export async function publishAudited(platform, content, account = '', meta = {}) {
    const started = Date.now();
    const base = {
        platform,
        account: account || null,
        source: (meta.source || 'direct'),
        content_hash: hashContent(content),
    };
    let result;
    try {
        const gate = validateWithPolicy(platform, content, account, { sponsored: meta.sponsored ?? false });
        if (!gate.ok)
            throw new Error(`Blocked before publish — ${gate.label || platform} failed validation:\n` + gate.errors.map(e => `  - ${e}`).join('\n'));
        requireCredentials(PLATFORM_SPECS[platform].label, PLATFORM_SPECS[platform].credentials, account);
        try {
            result = await publish(platform, content, account, meta.resumeIds);
        }
        catch (e) {
            const live = e instanceof UnknownOutcomeError ? await findLive(platform, content, account, started) : null;
            if (!live)
                throw e;
            result = { summary: `${gate.label} post is live (the platform's answer was lost, but the post was found). ID: ${live.post_id}`, raw: { id: live.post_id, permalink: live.permalink } };
        }
    }
    catch (e) {
        const err = scrubbed(e);
        auditRecord({ ...base, status: outcomeUnclear(err) ? 'unknown' : 'failed', error: err.message });
        try {
            noteFromError(platform, err);
        }
        catch { /* tracking only */ }
        throw err;
    }
    // ── The post is live. Everything below is best-effort. ──
    const raw = result.raw;
    const postId = extractPostId(platform, raw);
    const attempt = (what, fn) => {
        try {
            fn();
        }
        catch (e) {
            result.summary += `\n⚠ The post is live, but Honk could not ${what}: ${redactSecrets(e.message)}`;
        }
    };
    auditRecord({ ...base, status: 'published', result: result.summary, ...(postId ? { post_id: postId } : {}) });
    let ownComments = 0;
    if (content.first_comment) {
        try {
            await postFirstComment(platform, postId, content.first_comment, account);
            ownComments = 1;
            result.summary += `\n✓ First comment posted.`;
        }
        catch (e) {
            result.summary += `\n⚠ First comment failed (the post is live): ${redactSecrets(e.message)}`;
        }
    }
    if (postId) {
        attempt('save it to the post history', () => posts.upsert({
            platform, post_id: postId, account, format: posts.formatOf(content), content, content_hash: base.content_hash,
            permalink: raw.permalink ?? raw.url ?? raw.firstUrl ?? null,
            source: base.source, own_comments: ownComments,
        }));
        attempt('schedule its metrics', () => { scheduleFollowup({ platform, raw, account }); });
    }
    attempt('record which images it used', () => {
        const mediaUrls = extractMediaUrls(content);
        if (!mediaUrls.length)
            return;
        recordUsage(mediaUrls, { platform, ...(postId ? { post_id: postId } : {}), ...(account ? { account } : {}), at: new Date().toISOString() });
        for (const w of expiryWarnings(mediaUrls))
            result.summary += `\n⚠ ${w}`;
    });
    return { ...result, post_id: postId };
}
// Send an item that the caller has already claimed (queue.claim). Never throws.
export async function sendClaimed(item, source) {
    const save = (outcome) => {
        try {
            queue.finish(item.id, outcome);
            return '';
        }
        catch (e) {
            return `\n⚠ Could not save this status to the queue: ${e.message}`;
        }
    };
    try {
        const r = await publishAudited(item.platform, item.content, item.account ?? '', {
            source, sponsored: item.sponsored ?? false, resumeIds: item.progress?.posted_ids,
        });
        return { status: 'published', message: r.summary + save({ status: 'published', result: r.summary, post_id: r.post_id }) };
    }
    catch (e) {
        const err = e;
        const status = outcomeUnclear(err) ? 'unknown' : 'failed';
        const posted_ids = err instanceof PartialPublishError ? err.postedIds : item.progress?.posted_ids;
        return { status, message: err.message + save({ status, error: err.message, posted_ids }) };
    }
}
