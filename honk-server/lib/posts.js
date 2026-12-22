// What was actually published (INIT-021). The audit log keeps only a content
// hash, so the copy of every directly published post was lost and "what worked?"
// could not be answered. Every publish is now recorded here with its content,
// and sync.ts backfills older posts from the platforms.
import { all, one, run } from './db.js';
const toPost = (r) => ({ ...r, content: r.content ? JSON.parse(r.content) : null });
export function formatOf(content) {
    if (Array.isArray(content.tweets))
        return 'thread';
    if (Array.isArray(content.image_urls) && content.image_urls.length > 1)
        return 'carousel';
    if (content.video_url)
        return 'video';
    if (content.image_url || (Array.isArray(content.image_urls) && content.image_urls.length))
        return 'image';
    if (content.link_url)
        return 'article';
    return 'text';
}
// Insert or fill gaps. Synced data never overwrites content Honk recorded itself.
export function upsert(p) {
    run(`INSERT INTO posts(platform, post_id, account, format, content, content_hash, permalink, source, published_at, own_comments)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(platform, post_id) DO UPDATE SET
         format       = COALESCE(posts.format, excluded.format),
         content      = COALESCE(posts.content, excluded.content),
         content_hash = COALESCE(posts.content_hash, excluded.content_hash),
         permalink    = COALESCE(excluded.permalink, posts.permalink),
         own_comments = MAX(posts.own_comments, excluded.own_comments)`, p.platform, p.post_id, p.account ?? '', p.format ?? null, p.content ? JSON.stringify(p.content) : null, p.content_hash ?? null, p.permalink ?? null, p.source, p.published_at ?? new Date().toISOString(), p.own_comments ?? 0);
}
export function get(platform, postId) {
    const r = one('SELECT * FROM posts WHERE platform = ? AND post_id = ?', platform, postId);
    return r ? toPost(r) : null;
}
export function list({ platform, account, limit = 500 } = {}) {
    return all(`SELECT * FROM posts WHERE platform IS ifnull(?, platform) AND account IS ifnull(?, account)
    ORDER BY published_at DESC LIMIT ?`, platform ?? null, account ?? null, limit).map(toPost);
}
