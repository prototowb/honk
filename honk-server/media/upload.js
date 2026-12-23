import { fetchWithTimeout as fetch } from '../lib/http.js';
import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { basename } from 'path';
import * as assets from '../lib/assets.js';
// Decided by the file's own bytes, never its name. An upload makes a file public
// for good, so anything that isn't plainly an image or video is refused: a wrong
// path must not put a credentials file or a document on a public CDN (INIT-021).
export function mediaType(buf) {
    const ascii = (from, to) => buf.toString('latin1', from, to);
    if (buf.length < 12)
        return null;
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
        return 'image'; // JPEG
    if (ascii(0, 8) === '\x89PNG\r\n\x1a\n' || /^GIF8[79]a$/.test(ascii(0, 6)))
        return 'image';
    if (ascii(0, 4) === 'RIFF')
        return ascii(8, 12) === 'WEBP' ? 'image' : ascii(8, 12) === 'AVI ' ? 'video' : null;
    if (ascii(4, 8) === 'ftyp')
        return /^(avif|avis|heic|heix|mif1)$/.test(ascii(8, 12)) ? 'image' : 'video'; // MP4, MOV
    if (buf.readUInt32BE(0) === 0x1a45dfa3)
        return 'video'; // WebM, MKV
    return null;
}
export function cloudinaryCreds(account = '') {
    return cloudinaryFrom(account ? `${account.toUpperCase()}__` : '') ?? (account ? cloudinaryFrom('') : null);
}
// Hosting is not identity: a brand without its own media keys uses the default
// ones. (Platform credentials never fall back like this.)
function imgbbKey(account = '') {
    return (account && process.env[`${account.toUpperCase()}__IMGBB_API_KEY`]) || process.env.IMGBB_API_KEY;
}
function cloudinaryFrom(pfx) {
    let cloudName = process.env[`${pfx}CLOUDINARY_CLOUD_NAME`];
    let apiKey = process.env[`${pfx}CLOUDINARY_API_KEY`];
    let apiSecret = process.env[`${pfx}CLOUDINARY_API_SECRET`];
    const url = process.env[`${pfx}CLOUDINARY_URL`];
    if (url && (!cloudName || !apiKey || !apiSecret)) {
        const m = url.trim().match(/^cloudinary:\/\/([^:]+):([^@]+)@(.+)$/);
        if (m) {
            apiKey = apiKey || decodeURIComponent(m[1]);
            apiSecret = apiSecret || decodeURIComponent(m[2]);
            cloudName = cloudName || decodeURIComponent(m[3]);
        }
    }
    return (cloudName && apiKey && apiSecret) ? { cloudName, apiKey, apiSecret } : null;
}
async function uploadCloudinary(buf, name, type, account) {
    const { cloudName, apiKey, apiSecret } = cloudinaryCreds(account);
    const timestamp = Math.round(Date.now() / 1000);
    const signature = createHash('sha1')
        .update(`timestamp=${timestamp}${apiSecret}`)
        .digest('hex');
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)]), name);
    form.append('api_key', apiKey);
    form.append('timestamp', String(timestamp));
    form.append('signature', signature);
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/${type}/upload`, { method: 'POST', body: form });
    if (!res.ok)
        throw new Error(`Cloudinary ${res.status}: ${await res.text()}`);
    const data = await res.json();
    return { url: data.secure_url, provider: 'cloudinary', public_id: data.public_id, resource: type, format: data.format, bytes: data.bytes };
}
async function uploadImgbb(buf, account) {
    const apiKey = imgbbKey(account);
    const form = new FormData();
    form.append('key', apiKey);
    form.append('image', buf.toString('base64'));
    const res = await fetch('https://api.imgbb.com/1/upload', { method: 'POST', body: form });
    if (!res.ok)
        throw new Error(`imgbb ${res.status}: ${await res.text()}`);
    const json = await res.json();
    if (!json.success)
        throw new Error(`imgbb error: ${json.error?.message ?? JSON.stringify(json)}`);
    return { url: json.data.url, provider: 'imgbb', resource: 'image' };
}
// upload(path, provider, account) for a file on disk, or
// upload(null, provider, account, buffer, filename) for bytes we made ourselves.
export async function upload(filePath, provider = null, account = '', _buf, _filename = 'upload') {
    const buf = filePath !== null ? readFileSync(filePath) : _buf;
    const name = filePath !== null ? basename(filePath) : _filename;
    const type = mediaType(buf);
    if (!type)
        throw new Error(`"${name}" is not an image or video (checked by its content), so it was not uploaded.`);
    const available = [cloudinaryCreds(account) && 'cloudinary', type === 'image' && imgbbKey(account) && 'imgbb'].filter((p) => !!p);
    if (provider && !['cloudinary', 'imgbb'].includes(provider))
        throw new Error(`Unknown provider: ${provider}. Supported: cloudinary, imgbb`);
    if (provider === 'imgbb' && type === 'video')
        throw new Error('imgbb does not support video. Use Cloudinary for video.');
    if (provider && !available.includes(provider))
        throw new Error(`${provider} is not configured. Add ${provider === 'imgbb' ? 'IMGBB_API_KEY' : 'CLOUDINARY_URL'} to ~/.claude/honk.env and restart Honk.`);
    if (!available.length)
        throw new Error(`No ${type} host is configured. Add ${type === 'image' ? 'IMGBB_API_KEY or ' : ''}CLOUDINARY_URL to ~/.claude/honk.env and restart Honk.`);
    // If one host is down, use the other.
    const errors = [];
    for (const p of provider ? [provider] : available) {
        let result;
        try {
            result = p === 'cloudinary' ? await uploadCloudinary(buf, name, type, account) : await uploadImgbb(buf, account);
        }
        catch (e) {
            errors.push(`${p}: ${e.message}`);
            continue;
        }
        // Asset registry (INIT-013), best-effort. compose() registers its own output
        // with template and size, so only files from disk are recorded here.
        if (filePath !== null) {
            try {
                assets.register({
                    url: result.url, hash: assets.hashBuffer(buf), provider: result.provider, source: 'upload', bytes: buf.length,
                    ...(typeof result.format === 'string' ? { format: result.format } : {}),
                    ...(account ? { account } : {}),
                });
            }
            catch { /* best-effort */ }
        }
        return result;
    }
    throw new Error(`Upload failed. ${errors.join(' | ')}`);
}
