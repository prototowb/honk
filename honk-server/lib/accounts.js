// Account registry v1 (INIT-014) — the seed grows up.
//
// `brand-active.json` (INDIV-006) held one thing: which account is active.
// Its own comment called it "the seed of a future account registry." This is
// that registry: still owns the active pointer, and now also caches the
// channel handle (from `account_info`) per account/platform, so a UI account
// switcher (BETA-011) has a real display surface without a live API round
// trip. Scope stays to what's stated in PROJECT_ARCHITECTURE.md — "credential
// identity (env prefix) x brand identity (brand.json key) x channel handles."
// Credential presence and brand-profile existence are NOT duplicated here —
// they're already live-computed from env and brand.json in config.ts's
// accountsOverview(); this store only owns what neither of those own.
//
// Stored as one document in honk.db (INIT-021). The older accounts.json and
// brand-active.json files are imported once, when the database is created.
//
// Registration is implicit and best-effort: only recordHandle() mints a
// registry row (called from the account_info tool). setActive() never
// creates a row — an account you've only ever switched to, never queried,
// has nothing worth caching yet.
import { readDoc, tx, writeDoc } from './db.js';
// Registry keys are lowercase-normalized (matches config.ts's accountsOverview
// join, which already lowercases both credential and brand-profile account
// names). The ACTIVE pointer keeps the user's spelling for display; every lookup
// that uses it is case-insensitive.
function key(account) {
    return (account || '').trim().toLowerCase() || '_default';
}
function load() {
    return readDoc('accounts', { active: '', accounts: {} });
}
function save(data) {
    writeDoc('accounts', data);
}
export function getActive() {
    return load().active || '';
}
export function setActive(account = '') {
    const acct = account.trim().toLowerCase() === 'default' ? '' : account.trim();
    return tx(() => {
        const data = load();
        data.active = acct;
        save(data);
        return acct;
    });
}
// The cached registry row for an account, or null if it has never had a
// handle recorded (case-insensitive lookup — see key()).
export function get(account = '') {
    return load().accounts[key(account)] || null;
}
// Cache a platform's fetched profile (id/handle/name/icon_url) for an
// account, creating the registry row on first use. Called from the
// account_info tool — best-effort at the call site (a registry hiccup must
// never fail the profile read).
export function recordHandle(account, platform, info) {
    return tx(() => {
        const data = load();
        const k = key(account);
        const now = new Date().toISOString();
        const rec = data.accounts[k] || { handles: {}, created_at: now, updated_at: now };
        rec.handles = { ...rec.handles, [platform]: { ...info, fetched_at: now } };
        rec.updated_at = now;
        data.accounts[k] = rec;
        save(data);
        return rec;
    });
}
