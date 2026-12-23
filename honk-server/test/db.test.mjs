// Storage (INIT-021): the one-time JSON import must never lose or hide data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { closeDb, db, tx, run, one } = await import('../lib/db.js');
const queue = await import('../queue/store.js');
const { allSnapshots } = await import('../lib/analytics.js');
const { list: listAssets } = await import('../lib/assets.js');

const fresh = () => { closeDb(); return process.env.HONK_DATA_DIR = mkdtempSync(join(tmpdir(), 'honk-db-')); };

test('imports the old JSON stores, keeps the originals and a backup', () => {
  const dir = fresh();
  const items = [
    { id: 'q1', platform: 'x', content: { text: 'a' }, status: 'pending', scheduled_at: '2026-01-01T02:00:00+02:00', created_at: '2025-12-01T00:00:00.000Z', account: 'brand' },
    { id: 'q2', platform: 'x', content: { text: 'b' }, status: 'dispatched', created_at: '2025-12-02T00:00:00.000Z' },
    { id: 'q3', platform: 'x', content: { text: 'c' }, status: 'published', error: 'stale', created_at: '2025-12-03T00:00:00.000Z' },
  ];
  const raw = JSON.stringify({ schema_version: 1, items });
  writeFileSync(join(dir, 'queue.json'), raw);
  writeFileSync(join(dir, 'analytics.json'), JSON.stringify([{ ts: '2026-01-01T00:00:00Z', platform: 'instagram', account: null, post_id: 'p', metrics: { likes: 2 } }]));
  writeFileSync(join(dir, 'assets.json'), JSON.stringify({ schema_version: 1, items: [{ id: 'ast_1', urls: ['https://x/1'], usage: [], tags: [] }] }));

  assert.deepEqual(queue.list().map(i => [i.id, i.status]), [['q1', 'pending'], ['q2', 'unknown'], ['q3', 'published']]);
  assert.equal(queue.get('q1').account, 'brand');
  assert.equal(queue.get('q1').scheduled_at, '2026-01-01T00:00:00.000Z');
  assert.equal(queue.get('q3').error, null);
  assert.equal(allSnapshots()[0].metrics.likes, 2);
  assert.equal(listAssets().length, 1);
  assert.equal(readFileSync(join(dir, 'queue.json'), 'utf8'), raw);
  const backup = readdirSync(dir).find(f => f.startsWith('backup-json-'));
  assert.equal(readFileSync(join(dir, backup, 'queue.json'), 'utf8'), raw);

  // Reopening does not import twice.
  queue.remove('q1'); closeDb();
  assert.equal(queue.list().length, 2);
});

test('a corrupt old store stops with an explanation instead of starting empty', () => {
  const dir = fresh();
  writeFileSync(join(dir, 'queue.json'), '{ not json');
  assert.throws(() => queue.list(), /Could not import .*queue\.json.*Nothing was changed/s);
  assert.throws(() => queue.list(), /Could not import/, 'and keeps saying so until it is fixed');
  writeFileSync(join(dir, 'queue.json'), '[]');
  assert.deepEqual(queue.list(), []);
});

test('a database from a newer Honk is left alone', () => {
  fresh();
  db().exec('PRAGMA user_version = 99'); closeDb();
  assert.throws(() => queue.list(), /newer Honk/);
});

test('tx rolls back as a whole, and nests', () => {
  fresh();
  assert.throws(() => tx(() => { run("INSERT INTO meta VALUES('a','1')"); tx(() => run("INSERT INTO meta VALUES('b','1')")); throw new Error('boom'); }), /boom/);
  assert.equal(one('SELECT COUNT(*) AS n FROM meta').n, 0);
  assert.ok(existsSync(process.env.HONK_DATA_DIR));
});
