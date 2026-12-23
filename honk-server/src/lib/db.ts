// Local SQLite store (INIT-021). Replaces the per-store JSON files.
//
// Why: the MCP server and the scheduler are separate processes that both did
// load → modify → save on whole JSON files, with no lock. A stress test lost 145
// of 347 acknowledged queue writes, and nothing stopped two processes from
// publishing the same item. SQLite gives real transactions, so a queue item can
// be CLAIMED atomically before it is sent.
//
// Uses Node's built-in node:sqlite: no new dependency, but Node >= 22.13.
// brand.json stays a plain file on purpose (INDIV-006: flat, portable, user-owned).

import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'fs';
import { basename, dirname, join } from 'path';
import { dataFile } from './paths.js';

const SCHEMA_VERSION = 1;

const SCHEMA = `
CREATE TABLE queue (
  id TEXT PRIMARY KEY, platform TEXT NOT NULL, account TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL, sponsored INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL,
  scheduled_at TEXT, created_at TEXT NOT NULL, dispatched_at TEXT, published_at TEXT,
  post_id TEXT, result TEXT, error TEXT, progress TEXT
) STRICT;
CREATE INDEX queue_status ON queue(status, scheduled_at);

CREATE TABLE posts (
  platform TEXT NOT NULL, post_id TEXT NOT NULL, account TEXT NOT NULL DEFAULT '',
  format TEXT, content TEXT, content_hash TEXT, permalink TEXT, source TEXT NOT NULL,
  published_at TEXT NOT NULL, own_comments INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (platform, post_id)
) STRICT;

CREATE TABLE snapshots (
  id INTEGER PRIMARY KEY, ts TEXT NOT NULL, platform TEXT NOT NULL, account TEXT,
  post_id TEXT NOT NULL, metrics TEXT NOT NULL
) STRICT;
CREATE INDEX snapshots_post ON snapshots(platform, post_id, ts);

CREATE TABLE account_snapshots (
  id INTEGER PRIMARY KEY, ts TEXT NOT NULL, platform TEXT NOT NULL,
  account TEXT NOT NULL DEFAULT '', followers INTEGER, metrics TEXT NOT NULL
) STRICT;
CREATE INDEX account_snapshots_key ON account_snapshots(platform, account, ts);

CREATE TABLE followups (
  id TEXT PRIMARY KEY, platform TEXT NOT NULL, post_id TEXT NOT NULL, account TEXT,
  created_at TEXT NOT NULL, due_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  stage INTEGER NOT NULL DEFAULT 0, last_error TEXT
) STRICT;

CREATE TABLE docs (name TEXT PRIMARY KEY, json TEXT NOT NULL) STRICT;
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
`;

const open = new Map<string, DatabaseSync>();
const depth = new WeakMap<DatabaseSync, number>();

// Resolved per call so tests can point HONK_DATA_DIR at a temp dir.
export function db(): DatabaseSync {
  const path = dataFile('honk.db');
  const cached = open.get(path);
  if (cached) return cached;

  const handle = new DatabaseSync(path);
  try {
    // busy_timeout first: switching to WAL itself needs a lock when two
    // processes open a new store at the same moment.
    handle.exec('PRAGMA busy_timeout = 10000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    migrate(handle, dirname(path));
    extend(handle);
  } catch (e) {
    handle.close();
    throw e;
  }
  open.set(path, handle);
  return handle;
}

// Windows can't delete a directory holding an open database; tests call this.
export function closeDb(): void {
  for (const h of open.values()) h.close();
  open.clear();
}

function runTx<T>(d: DatabaseSync, fn: () => T): T {
  if (depth.get(d)) return fn();     // already inside a transaction: join it
  d.exec('BEGIN IMMEDIATE');         // take the write lock BEFORE reading
  depth.set(d, 1);
  try {
    const out = fn();
    d.exec('COMMIT');
    return out;
  } catch (e) {
    try { d.exec('ROLLBACK'); } catch { /* already rolled back */ }
    throw e;
  } finally {
    depth.set(d, 0);
  }
}

// Read-modify-write as one unit across processes. fn must be synchronous.
export function tx<T>(fn: () => T): T { return runTx(db(), fn); }

// Optional filters are written "col IS ifnull(?, col)". Numbered parameters (?1)
// can't be bound by position on the oldest supported Node (22.13).
export function all<T>(sql: string, ...params: SQLInputValue[]): T[] {
  return db().prepare(sql).all(...params) as T[];
}
export function one<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
  return db().prepare(sql).get(...params) as T | undefined;
}
// Returns the number of rows changed.
export function run(sql: string, ...params: SQLInputValue[]): number {
  return Number(db().prepare(sql).run(...params).changes);
}

// Small whole-document stores (assets, accounts, rate limits, tokens). Mutate
// them inside tx() so the read and the write can't interleave with another process.
export function readDoc<T>(name: string, fallback: T): T {
  const row = one<{ json: string }>('SELECT json FROM docs WHERE name = ?', name);
  return row ? JSON.parse(row.json) as T : fallback;
}
export function writeDoc(name: string, value: unknown): void {
  run('INSERT INTO docs(name, json) VALUES(?, ?) ON CONFLICT(name) DO UPDATE SET json = excluded.json', name, JSON.stringify(value));
}

export function getMeta(key: string): string | null {
  return one<{ value: string }>('SELECT value FROM meta WHERE key = ?', key)?.value ?? null;
}
export function setMeta(key: string, value: string): void {
  run('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
}

// Additions that older code can ignore: nullable columns and new tables. They do
// not raise SCHEMA_VERSION, because a scheduler still running the previous code,
// or a rollback to it, must keep working on the same file (INIT-026).
const NEW_COLUMNS = ['campaign', 'recycled_from', 'idea_id'];
function extend(d: DatabaseSync): void {
  const missing = () => {
    const have = (d.prepare('PRAGMA table_info(queue)').all() as Array<{ name: string }>).map(c => c.name);
    return NEW_COLUMNS.filter(c => !have.includes(c));
  };
  const hasIdeas = () => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ideas'").get();
  if (!missing().length && hasIdeas()) return;
  runTx(d, () => {
    for (const c of missing()) d.exec(`ALTER TABLE queue ADD COLUMN ${c} TEXT`);
    d.exec(`CREATE TABLE IF NOT EXISTS ideas (
      id TEXT PRIMARY KEY, account TEXT NOT NULL DEFAULT '', text TEXT NOT NULL, source TEXT,
      status TEXT NOT NULL DEFAULT 'open', campaign TEXT, created_at TEXT NOT NULL
    ) STRICT`);
  });
}

// ── Schema + one-time import of the pre-SQLite JSON stores ───────────────────

const LEGACY_FILES = ['queue.json', 'analytics.json', 'followups.json', 'assets.json', 'accounts.json', 'brand-active.json', 'ratelimit.json'];

function migrate(d: DatabaseSync, dir: string): void {
  const version = () => Number((d.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
  const v = version();
  if (v === SCHEMA_VERSION) return;
  if (v > SCHEMA_VERSION)
    throw new Error(`${join(dir, 'honk.db')} was written by a newer Honk (schema ${v}, this version knows ${SCHEMA_VERSION}). Update Honk; nothing was changed.`);
  runTx(d, () => {
    if (version() === SCHEMA_VERSION) return;   // another process won the race
    d.exec(SCHEMA);
    importLegacy(d, dir);
    d.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
}

// Originals are copied to a backup folder and never modified. An unreadable or
// corrupt file aborts the whole import (the transaction rolls back): starting
// empty would look like success while hiding the user's queued posts.
function importLegacy(d: DatabaseSync, dir: string): void {
  const present = LEGACY_FILES.filter(f => existsSync(join(dir, f)));
  if (!present.length) return;

  const backup = join(dir, `backup-json-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(backup, { recursive: true });
  for (const f of [...present, 'brand.json', 'audit.log'])
    if (existsSync(join(dir, f))) copyFileSync(join(dir, f), join(backup, f));

  const load = <T>(f: string): T | null => {
    if (!present.includes(f)) return null;
    let raw: unknown;
    try { raw = JSON.parse(readFileSync(join(dir, f), 'utf8')); }
    catch (e) {
      throw new Error(`Could not import ${join(dir, f)} into the new database: ${(e as Error).message}. `
        + `Nothing was changed. Repair the file, or move it out of the folder to continue without it.`);
    }
    const o = raw as { schema_version?: unknown; items?: unknown };
    return (o && typeof o === 'object' && !Array.isArray(o) && typeof o.schema_version === 'number' && 'items' in o ? o.items : raw) as T;
  };
  type Row = Record<string, unknown>;
  const s = (x: unknown): string | null => x == null || x === '' ? null : String(x);
  const now = new Date().toISOString();
  // Due times are compared as text, so they must all be in the same UTC form.
  const utc = (x: unknown): string | null => {
    const d = x ? new Date(String(x)) : null;
    return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
  };

  const q = d.prepare(`INSERT INTO queue(id, platform, account, content, sponsored, status, scheduled_at, created_at, published_at, result, error)
    VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const i of load<Row[]>('queue.json') ?? []) {
    // A legacy 'dispatched' item was interrupted mid-send: its outcome is unknown.
    const status = i.status === 'dispatched' ? 'unknown' : String(i.status);
    q.run(String(i.id), String(i.platform), String(i.account ?? ''), JSON.stringify(i.content ?? {}), i.sponsored ? 1 : 0, status,
      utc(i.scheduled_at), s(i.created_at) ?? now, s(i.published_at), s(i.result), status === 'published' ? null : s(i.error));
  }

  const snap = d.prepare('INSERT INTO snapshots(ts, platform, account, post_id, metrics) VALUES(?, ?, ?, ?, ?)');
  for (const a of load<Row[]>('analytics.json') ?? [])
    snap.run(String(a.ts), String(a.platform), s(a.account), String(a.post_id), JSON.stringify(a.metrics ?? {}));

  const f = d.prepare('INSERT INTO followups(id, platform, post_id, account, created_at, due_at, attempts) VALUES(?, ?, ?, ?, ?, ?, ?)');
  for (const j of load<Row[]>('followups.json') ?? [])
    f.run(String(j.id), String(j.platform), String(j.post_id), s(j.account), s(j.created_at) ?? now, utc(j.due_at) ?? now, Number(j.attempts ?? 0));

  const doc = d.prepare('INSERT INTO docs(name, json) VALUES(?, ?)');
  const assets = load<unknown>('assets.json');
  if (assets) doc.run('assets', JSON.stringify(assets));
  const limits = load<unknown>('ratelimit.json');
  if (limits) doc.run('ratelimit', JSON.stringify(limits));
  const accounts = load<unknown>('accounts.json')
    ?? (present.includes('brand-active.json') ? { active: load<{ active?: string }>('brand-active.json')?.active || '', accounts: {} } : null);
  if (accounts) doc.run('accounts', JSON.stringify(accounts));

  process.stderr.write(`[honk] Imported ${present.length} JSON store(s) into honk.db. Originals left in place, backup in ${basename(backup)}.\n`);
}
