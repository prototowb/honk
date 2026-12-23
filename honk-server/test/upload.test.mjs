// Media upload (INIT-021): only real media leaves the machine, and one host being
// down doesn't stop a post.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = process.env.HONK_DATA_DIR = mkdtempSync(join(tmpdir(), 'honk-upload-'));
for (const k of Object.keys(process.env)) if (/CLOUDINARY|IMGBB/.test(k)) delete process.env[k];
const { upload } = await import('../media/upload.js');

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)]);
const file = (name, data) => { const p = join(dir, name); writeFileSync(p, data); return p; };
const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });

test('refuses a file that only pretends to be an image', async () => {
  process.env.IMGBB_API_KEY = 'imgbb-key-123';
  globalThis.fetch = async () => { throw new Error('must not be called'); };
  await assert.rejects(upload(file('photo.jpg', 'X_API_KEY=secret and more text')), /not an image or video/);
});

test('falls back to the other host, and a brand without media keys uses the default ones', async () => {
  process.env.IMGBB_API_KEY = 'imgbb-key-123';
  process.env.CLOUDINARY_URL = 'cloudinary://k:s@cloud';
  const hosts = [];
  globalThis.fetch = async (u) => {
    hosts.push(new URL(String(u)).host);
    if (hosts.length === 1) throw new TypeError('fetch failed');
    return new Response(JSON.stringify({ success: true, data: { url: 'https://i.example/x.jpg' } }));
  };
  assert.equal((await upload(file('a.jpg', jpeg), null, 'somebrand')).url, 'https://i.example/x.jpg');
  assert.deepEqual(hosts, ['api.cloudinary.com', 'api.imgbb.com']);
});

test('names the missing key', async () => {
  delete process.env.IMGBB_API_KEY; delete process.env.CLOUDINARY_URL;
  await assert.rejects(upload(file('b.jpg', jpeg)), /No image host is configured.*IMGBB_API_KEY/);
});
