// Guarded loader for images named by URL (icon, logo, backdrop).
//
// The URL can come from a brand kit or straight from an agent, so it is treated
// as untrusted: http(s) only, one deadline for the whole operation, a byte cap
// enforced while streaming, and no connections to loopback, private or
// link-local addresses. The address check runs inside the socket's own DNS
// lookup, so the address that was checked is the address that gets connected
// to, and it runs again for every redirect.
import http from 'node:http';
import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import sharp from 'sharp';
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 15 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const MAX_PIXELS = 80_000_000;
const blocked = new BlockList();
for (const [net, bits] of [
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
    ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
    ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
])
    blocked.addSubnet(net, bits, 'ipv4');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const blockedV6 = new BlockList();
for (const [net, bits] of [
    ['2001::', 23], // protocol assignments, incl. Teredo (embeds an IPv4 address)
    ['2001:db8::', 32], // documentation
    ['2002::', 16], // 6to4 (embeds an IPv4 address)
])
    blockedV6.addSubnet(net, bits, 'ipv6');
// True when an IP literal is not a public unicast address. IPv6 is an allow
// list (2000::/3 minus the special ranges), which also rejects ::1, fc00::/7,
// fe80::/10, NAT64 and IPv4-mapped addresses.
export function isBlockedAddress(address) {
    const ip = address.replace(/^\[|\]$/g, '').split('%')[0];
    const family = isIP(ip);
    if (family === 4)
        return blocked.check(ip, 'ipv4');
    if (family === 6)
        return !globalV6.check(ip, 'ipv6') || blockedV6.check(ip, 'ipv6');
    return true;
}
function guardedLookup(isBlocked) {
    return (hostname, options, callback) => {
        dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
            if (err)
                return callback(err, '', 0);
            const bad = addresses.find(a => isBlocked(a.address));
            if (bad || !addresses.length)
                return callback(new Error(`${hostname} resolves to a private or reserved address`), '', 0);
            if (options.all)
                return callback(null, addresses);
            callback(null, addresses[0].address, addresses[0].family);
        });
    };
}
function requestOnce(url, signal, maxBytes, isBlocked) {
    return new Promise((resolve, reject) => {
        const req = (url.protocol === 'https:' ? https : http).get(url, {
            signal,
            agent: false,
            lookup: guardedLookup(isBlocked),
            headers: { accept: 'image/*', 'user-agent': 'honk-media' },
        }, res => {
            const status = res.statusCode ?? 0;
            const fail = (message) => { reject(new Error(message)); res.destroy(); };
            if (status >= 300 && status < 400 && res.headers.location) {
                resolve({ redirect: res.headers.location });
                res.destroy();
                return;
            }
            if (status < 200 || status >= 300)
                return fail(`HTTP ${status}`);
            const tooBig = `image is larger than ${Math.round(maxBytes / 1024 / 1024 * 10) / 10} MB`;
            if (Number(res.headers['content-length']) > maxBytes)
                return fail(tooBig);
            const chunks = [];
            let size = 0;
            res.on('data', (chunk) => {
                size += chunk.length;
                if (size > maxBytes)
                    return fail(tooBig);
                chunks.push(chunk);
            });
            res.on('end', () => resolve({ body: Buffer.concat(chunks) }));
            res.on('error', reject);
            res.on('aborted', () => reject(new Error('connection closed early')));
        });
        req.on('error', reject);
    });
}
async function fetchBytes(source, opts) {
    const maxBytes = opts.maxBytes ?? MAX_BYTES;
    const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;
    const isBlocked = opts.isBlocked ?? isBlockedAddress;
    if (/^data:/i.test(source)) {
        const comma = source.indexOf(',');
        if (comma < 0)
            throw new Error('malformed data: URI');
        if (source.length > maxBytes * 1.4)
            throw new Error('data: URI is too large');
        const payload = source.slice(comma + 1);
        return /;base64\s*$/i.test(source.slice(0, comma))
            ? Buffer.from(payload, 'base64')
            : Buffer.from(decodeURIComponent(payload));
    }
    let url;
    try {
        url = new URL(source);
    }
    catch {
        throw new Error('not a valid URL');
    }
    const signal = AbortSignal.timeout(timeoutMs);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        if (url.protocol !== 'http:' && url.protocol !== 'https:')
            throw new Error(`only http(s) URLs are allowed, got ${url.protocol}`);
        // Sockets skip DNS (and so the guarded lookup) for IP literals.
        const host = url.hostname.replace(/^\[|\]$/g, '');
        if (isIP(host) && isBlocked(host))
            throw new Error(`${host} is a private or reserved address`);
        let result;
        try {
            result = await requestOnce(url, signal, maxBytes, isBlocked);
        }
        catch (e) {
            if (signal.aborted)
                throw new Error(`timed out after ${timeoutMs / 1000} s`);
            throw e;
        }
        if ('body' in result)
            return result.body;
        url = new URL(result.redirect, url);
    }
    throw new Error(`more than ${MAX_REDIRECTS} redirects`);
}
// Errors name the host only: URLs can carry tokens.
function describe(source, e) {
    let where = 'data: URI';
    if (!/^data:/i.test(source)) {
        try {
            where = new URL(source).host;
        }
        catch {
            where = 'invalid URL';
        }
    }
    return new Error(`could not load image (${where}): ${e.message}`);
}
// Fetches an image and decodes it (upright, sRGB) through sharp. `resize` keeps
// the decoded result small.
export async function loadImage(source, resize, opts = {}) {
    try {
        const bytes = await fetchBytes(source, opts);
        const { data, info } = await sharp(bytes, { limitInputPixels: MAX_PIXELS })
            .rotate()
            .resize(resize)
            .toColourspace('srgb')
            .png()
            .toBuffer({ resolveWithObject: true });
        return { data, width: info.width, height: info.height };
    }
    catch (e) {
        throw describe(source, e);
    }
}
const MIME = {
    jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', tiff: 'image/tiff',
};
// The original bytes through the same guards. `contentType` is what the bytes
// are, whatever the server claimed; anything that is not an image is refused.
export async function fetchImage(url, opts = {}) {
    try {
        const buffer = await fetchBytes(url, opts);
        const { format, compression } = await sharp(buffer, { limitInputPixels: MAX_PIXELS }).metadata();
        const contentType = format === 'heif' ? (compression === 'av1' ? 'image/avif' : 'image/heic') : MIME[format];
        if (!contentType)
            throw new Error(`unsupported image format ${format}`);
        return { buffer, contentType };
    }
    catch (e) {
        throw describe(url, e);
    }
}
