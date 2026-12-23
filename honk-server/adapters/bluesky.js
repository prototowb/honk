import { commitFetch, fetchWithTimeout as fetch } from '../lib/http.js';
import { env } from '../lib/env.js';
const BASE = 'https://bsky.social/xrpc';
// Bluesky shows URLs and hashtags as dead text unless the client marks them up
// with facets, addressed by UTF-8 byte offsets.
export function facets(text) {
    const bytes = (s) => Buffer.byteLength(s, 'utf8');
    const out = [];
    const mark = (start, value, feature) => out.push({
        index: { byteStart: bytes(text.slice(0, start)), byteEnd: bytes(text.slice(0, start)) + bytes(value) }, features: [feature],
    });
    for (const m of text.matchAll(/https?:\/\/[^\s<>"]+/g)) {
        // Sentence punctuation after a URL isn't part of it; a balanced ")" is.
        let url = m[0].replace(/[.,;:!?'"]+$/, '');
        if (url.endsWith(')') && !url.includes('('))
            url = url.slice(0, -1);
        mark(m.index, url, { $type: 'app.bsky.richtext.facet#link', uri: url });
    }
    for (const m of text.matchAll(/(?<=^|\s)#([\p{L}\p{N}_]*[\p{L}_][\p{L}\p{N}_]*)/gu))
        mark(m.index, m[0], { $type: 'app.bsky.richtext.facet#tag', tag: m[1] });
    return out;
}
export async function post(text, account = '') {
    const identifier = env('BLUESKY_IDENTIFIER', account);
    const password = env('BLUESKY_APP_PASSWORD', account);
    const sessionRes = await fetch(`${BASE}/com.atproto.server.createSession`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
    });
    if (!sessionRes.ok)
        throw new Error(`Bluesky auth ${sessionRes.status}: ${await sessionRes.text()}`);
    const { accessJwt, did } = await sessionRes.json();
    const marks = facets(text);
    const recordRes = await commitFetch('Bluesky post', `${BASE}/com.atproto.repo.createRecord`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${accessJwt}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            repo: did,
            collection: 'app.bsky.feed.post',
            record: {
                $type: 'app.bsky.feed.post',
                text,
                ...(marks.length ? { facets: marks } : {}),
                createdAt: new Date().toISOString(),
            },
        }),
    });
    if (!recordRes.ok)
        throw new Error(`Bluesky post ${recordRes.status}: ${await recordRes.text()}`);
    return { ...await recordRes.json(), identifier };
}
