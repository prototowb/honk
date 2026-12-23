import test   from 'node:test';
import assert from 'node:assert/strict';
import { hashContent } from '../lib/hash.js';

test('hash is stable, 16 chars, and content-sensitive', () => {
  const a = hashContent({ text: 'hi' });
  assert.equal(a, hashContent({ text: 'hi' }));
  assert.equal(a.length, 16);
  assert.notEqual(a, hashContent({ text: 'bye' }));
});

test('field order and empty fields do not change the fingerprint (INIT-021)', async () => {
  const { hashContent } = await import('../lib/hash.js');
  assert.equal(hashContent({ caption: 'a', image_url: 'u' }), hashContent({ image_url: 'u', caption: 'a', alt_text: undefined }));
  assert.notEqual(hashContent({ image_urls: ['1', '2'] }), hashContent({ image_urls: ['2', '1'] }));
});
