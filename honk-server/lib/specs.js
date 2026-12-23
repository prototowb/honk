// Single source of truth for per-platform constraints. Consumed by validate,
// adapt, config, and the content_validate / content_adapt tools. Keeping the
// limits here (not scattered through adapters) means one edit when a platform
// changes its rules.
export const PLATFORM_SPECS = {
    x: {
        label: 'X (Twitter)',
        // Text only: the adapter can't upload media yet, and accepting an image_url
        // here used to publish without the image while reporting success (INIT-021).
        text: { field: 'text', max: 280, unit: 'weighted', required: true },
        thread: { field: 'tweets', perItemMax: 280 },
        credentials: ['X_API_KEY', 'X_API_SECRET', 'X_ACCESS_TOKEN', 'X_ACCESS_TOKEN_SECRET'],
    },
    instagram: {
        label: 'Instagram',
        text: { field: 'caption', max: 2200, unit: 'chars', required: true },
        media: { field: 'image_url', kind: 'image', required: true, carousel: { field: 'image_urls', min: 2, max: 20 } },
        // Image alt text (ALPHA-014) via the /media container `alt_text` field; a
        // first comment (ALPHA-015) via the /{media}/comments edge after publish.
        altText: true,
        firstComment: true,
        credentials: ['INSTAGRAM_USER_ID', 'INSTAGRAM_ACCESS_TOKEN'],
    },
    tiktok: {
        label: 'TikTok',
        text: { field: 'caption', max: 2200, unit: 'chars', required: true },
        media: { field: 'video_url', kind: 'video', required: true },
        extraFields: ['privacy_level'],
        credentials: ['TIKTOK_ACCESS_TOKEN'],
    },
    facebook: {
        label: 'Facebook',
        text: { field: 'message', max: 63206, unit: 'chars', required: true },
        media: { field: 'image_url', kind: 'image', required: false, carousel: { field: 'image_urls', min: 2, max: 10 } },
        extraFields: ['link_url'],
        // Photo alt text (ALPHA-014) via the /photos `alt_text_custom` field —
        // UNVERIFIED live (it did not read back off the photo in testing; may need a
        // fuller-scoped token or a two-step set). First comment (ALPHA-015) via the
        // /{post}/comments edge after publish — needs the `pages_manage_engagement`
        // scope (a token without it fails the comment soft; the post stays live).
        altText: true,
        firstComment: true,
        credentials: ['FACEBOOK_PAGE_ID', 'FACEBOOK_ACCESS_TOKEN'],
    },
    threads: {
        label: 'Threads',
        text: { field: 'text', max: 500, unit: 'threads', required: true },
        media: { field: 'image_url', kind: 'image', required: false, carousel: { field: 'image_urls', min: 2, max: 20 } },
        extraFields: ['topic_tag', 'link_url', 'reply_to_id', 'reply_control'],
        altText: true,
        credentials: ['THREADS_USER_ID', 'THREADS_ACCESS_TOKEN'],
    },
    linkedin: {
        label: 'LinkedIn',
        // 3000 is LinkedIn's help-center figure; the API docs state no number.
        text: { field: 'text', max: 3000, unit: 'chars', required: true },
        media: { field: 'image_url', kind: 'image', required: false, carousel: { field: 'image_urls', min: 2, max: 20 } },
        extraFields: ['link_url', 'link_title'],
        altText: true,
        firstComment: true,
        credentials: ['LINKEDIN_ACCESS_TOKEN'],
    },
    bluesky: {
        label: 'Bluesky',
        text: { field: 'text', max: 300, unit: 'graphemes', required: true },
        credentials: ['BLUESKY_IDENTIFIER', 'BLUESKY_APP_PASSWORD'],
    },
};
export const PLATFORMS = Object.keys(PLATFORM_SPECS);
// Length in the unit a platform counts by. Bluesky (AT Protocol) counts
// grapheme clusters, so "👨‍👩‍👧" is one unit, not several code units.
const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;
const URL_RE = /https?:\/\/\S+/g;
// X counts these ranges as 1 and everything else (CJK, etc.) as 2.
const isLight = (cp) => cp <= 4351 || (cp >= 8192 && cp <= 8205) || (cp >= 8208 && cp <= 8223) || (cp >= 8242 && cp <= 8247);
function clusters(s) {
    return segmenter ? [...segmenter.segment(s)].map(x => x.segment) : [...s];
}
function clusterCost(g, unit) {
    switch (unit) {
        case 'graphemes': return 1;
        case 'weighted': return EMOJI.test(g) ? 2 : [...g].reduce((n, ch) => n + (isLight(ch.codePointAt(0)) ? 1 : 2), 0);
        case 'threads': return EMOJI.test(g) ? Buffer.byteLength(g, 'utf8') : [...g].length;
        default: return [...g].length;
    }
}
export function measure(str, unit = 'chars') {
    let s = str ?? '';
    if (unit === 'chars')
        return [...s].length;
    let n = 0;
    // Every link is shortened to 23 characters on X, whatever its length.
    if (unit === 'weighted')
        s = s.replace(URL_RE, () => { n += 23; return ''; });
    for (const g of clusters(s))
        n += clusterCost(g, unit);
    return n;
}
// First `max` units of a string, never splitting a grapheme cluster.
export function sliceUnits(str, max, unit = 'chars') {
    let out = '', n = 0;
    for (const g of clusters(str ?? '')) {
        n += clusterCost(g, unit);
        if (n > max)
            break;
        out += g;
    }
    return out;
}
// Greedily pack words into chunks of at most `max` units, preferring word
// boundaries. A single word longer than `max` is hard-split.
export function splitIntoChunks(text, max, unit = 'chars') {
    const words = String(text ?? '').split(/\s+/).filter(Boolean);
    const chunks = [];
    let current = '';
    const pushCurrent = () => { if (current) {
        chunks.push(current);
        current = '';
    } };
    for (const word of words) {
        const candidate = current ? `${current} ${word}` : word;
        if (measure(candidate, unit) <= max) {
            current = candidate;
            continue;
        }
        pushCurrent();
        if (measure(word, unit) <= max) {
            current = word;
        }
        else {
            let rest = word;
            while (measure(rest, unit) > max) {
                const head = sliceUnits(rest, max, unit) || clusters(rest)[0];
                chunks.push(head);
                rest = rest.slice(head.length);
            }
            current = rest;
        }
    }
    pushCurrent();
    return chunks;
}
