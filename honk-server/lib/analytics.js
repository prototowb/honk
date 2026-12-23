// Engagement metrics: fetch from the platform, store a timestamped snapshot.
// Platforms without metrics here (X, TikTok, Bluesky, LinkedIn) need a paid or
// approved API tier.
import { all, one, run } from './db.js';
import * as posts from './posts.js';
import * as instagram from '../adapters/instagram.js';
import * as facebook from '../adapters/facebook.js';
import * as threads from '../adapters/threads.js';
const SUPPORTED = { instagram, facebook, threads };
export const SUPPORTED_PLATFORMS = Object.keys(SUPPORTED);
// Platform post ID from a publish result, for every platform that returns one.
export function extractPostId(platform, raw) {
    if (!raw)
        return null;
    const s = (v) => (typeof v === 'string' && v ? v : null);
    switch (platform) {
        case 'facebook': return s(raw.post_id) ?? s(raw.id);
        case 'x': return s(raw.id) ?? s(raw.tweets?.[0]?.id);
        case 'bluesky': return s(raw.uri);
        case 'tiktok': return null; // only a publish_id until processing ends
        default: return s(raw.id);
    }
}
const toSnap = ({ ts, platform, account, post_id, metrics }) => ({ ts, platform, account, post_id, metrics: JSON.parse(metrics) });
export function record(platform, postId, metrics, account = '') {
    const snap = { ts: new Date().toISOString(), platform, account: account || null, post_id: postId, metrics };
    run('INSERT INTO snapshots(ts, platform, account, post_id, metrics) VALUES(?, ?, ?, ?, ?)', snap.ts, platform, snap.account, postId, JSON.stringify(metrics));
    return snap;
}
function adapterFor(platform) {
    const mod = SUPPORTED[platform];
    if (!mod)
        throw new Error(`Analytics not available for "${platform}" yet. Supported: ${SUPPORTED_PLATFORMS.join(', ')}.`);
    return mod;
}
export async function fetchMetrics(platform, postId, account = '') {
    const metrics = await adapterFor(platform).getMetrics(postId, account);
    record(platform, postId, metrics, account);
    return metrics;
}
export function allSnapshots({ platform, post_id } = {}) {
    return all(`SELECT ts, platform, account, post_id, metrics FROM snapshots
    WHERE platform IS ifnull(?, platform) AND post_id IS ifnull(?, post_id) ORDER BY ts, id`, platform ?? null, post_id ?? null).map(toSnap);
}
export function report({ platform, post_id, limit = 50 } = {}) {
    return allSnapshots({ platform, post_id }).slice(-limit).reverse();
}
export function lastSnapshotAt(platform, postId) {
    return one('SELECT ts FROM snapshots WHERE platform = ? AND post_id = ? ORDER BY ts DESC LIMIT 1', platform, postId)?.ts ?? null;
}
export async function fetchAccountStats(platform, account = '') {
    const { followers, metrics } = await adapterFor(platform).getAccountStats(account);
    const ts = new Date().toISOString();
    run('INSERT INTO account_snapshots(ts, platform, account, followers, metrics) VALUES(?, ?, ?, ?, ?)', ts, platform, account, followers, JSON.stringify(metrics));
    return { ts, platform, account, followers, metrics };
}
// Omit account for every account on the platform.
export function followerHistory(platform, account) {
    return all('SELECT ts, platform, account, followers, metrics FROM account_snapshots WHERE platform = ? AND account IS ifnull(?, account) ORDER BY ts', platform, account ?? null)
        .map(r => ({ ...r, metrics: JSON.parse(r.metrics) }));
}
export function lastAccountSnapshot(platform, account = '') {
    return one('SELECT ts FROM account_snapshots WHERE platform = ? AND account = ? ORDER BY ts DESC LIMIT 1', platform, account)?.ts ?? null;
}
// Our own comments recorded for a post, for snapshots taken before metrics
// carried own_comments themselves.
export function ownCommentsFor(platform, postId) {
    return posts.get(platform, postId)?.own_comments ?? 0;
}
