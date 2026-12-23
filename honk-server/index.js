import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import * as tiktok from './adapters/tiktok.js';
import * as instagram from './adapters/instagram.js';
import * as facebook from './adapters/facebook.js';
import * as threads from './adapters/threads.js';
import * as linkedin from './adapters/linkedin.js';
import * as queue from './queue/store.js';
import * as media from './media/upload.js';
import * as compose from './media/compose.js';
import { previewImage } from './media/preview.js';
import { publishAudited, sendClaimed } from './lib/dispatch.js';
import { publishAccount, readAccount, normalizeAccount, accountLabel } from './lib/resolve-account.js';
import { schedulerWarning } from './lib/heartbeat.js';
import { redactSecrets } from './lib/http.js';
import { requireCredentials } from './lib/env.js';
import { PLATFORM_SPECS } from './lib/specs.js';
import { fetchImage } from './lib/remote-image.js';
import { formatSync, syncOne, targets } from './lib/sync.js';
import { formatValidation } from './lib/validate.js';
import { validateWithPolicy } from './lib/policy-gate.js';
import { adapt, formatAdaptation } from './lib/adapt.js';
import { report as configReport, formatReport, accountsOverview, formatAccounts } from './lib/config.js';
import { assertFuture, normalizeScheduledAt, isPast, timezoneWarning } from './lib/schedule.js';
import { read as auditRead, record as auditRecord, recentDuplicate } from './lib/audit.js';
import { hashContent } from './lib/hash.js';
import { status as rateLimitStatus } from './lib/ratelimit.js';
import { fetchMetrics, report as analyticsReport, SUPPORTED_PLATFORMS } from './lib/analytics.js';
import { postPerformance, templatePerformance, formatPerformance } from './lib/performance.js';
import * as brand from './lib/brand.js';
import * as accounts from './lib/accounts.js';
import { tagUrl } from './lib/links.js';
import { bestTimes, formatBestTimes } from './lib/besttime.js';
import { briefSchema, formatBriefSchema } from './lib/brief.js';
import { listWorkflows, getWorkflow, formatWorkflow, formatWorkflows } from './lib/workflows.js';
import { contentCheck, formatContentCheck } from './lib/report.js';
import { brandSchema, formatBrandSchema } from './lib/brand-schema.js';
import * as assets from './lib/assets.js';
import * as campaigns from './lib/campaigns.js';
import * as ideas from './lib/ideas.js';
import * as posts from './lib/posts.js';
import { overview, textOf } from './lib/plan.js';
import { TOOLS } from './lib/tools.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const pkg = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'package.json'), 'utf8'));
// ─── Helpers ──────────────────────────────────────────────────────────────
function ok(text) {
    return { content: [{ type: 'text', text }] };
}
function err(e) {
    return { content: [{ type: 'text', text: `Error: ${redactSecrets(e.message)}` }], isError: true };
}
function formatBrandProfile(p) {
    const v = (x) => Array.isArray(x) ? (x.length ? x.join(', ') : '—') : (String(x || '') || '—');
    const obj = (o) => { const e = Object.entries(o || {}); return e.length ? e.map(([k, val]) => `${k}=${val}`).join(', ') : '—'; };
    const voice = p.voice || {};
    const sets = Object.entries((p.hashtags || {}).sets || {});
    return [
        `voice.tone:         ${v(voice.tone)}`,
        `voice.audience:     ${v(voice.audience)}`,
        `voice.register:     ${v(voice.register)}`,
        `voice.emoji_policy: ${v(voice.emoji_policy)}`,
        `voice.banned_words: ${v(voice.banned_words)}`,
        `voice.do:           ${v(voice.do)}`,
        `voice.dont:         ${v(voice.dont)}`,
        `hashtags.default:   ${v((p.hashtags || {}).default)}`,
        `hashtags.sets:      ${sets.length ? sets.map(([k, arr]) => `${k}[${(arr || []).join(', ')}]`).join('; ') : '—'}`,
        `cta:                ${v(p.cta)}`,
        `visual:             ${obj(p.visual)}`,
        `links.utm_defaults: ${obj((p.links || {}).utm_defaults)}`,
        `links.shortener:    ${v((p.links || {}).shortener)}`,
        `platforms:          ${platformsLine(p.platforms)}`,
        `audiences:          ${platformsLine(p.audiences)}`,
        `policy:             ${policyLine(p.policy)}`,
        `notes:              ${v(p.notes)}`,
    ].join('\n');
}
function policyLine(policy) {
    const pol = policy || {};
    const disc = pol.disclosures || {};
    const arr = (a) => (Array.isArray(a) && a.length ? a.join(', ') : '—');
    const topics = Array.isArray(pol.banned_topics) ? pol.banned_topics : [];
    const always = Array.isArray(disc.always) ? disc.always : [];
    const sponsored = Array.isArray(disc.sponsored) ? disc.sponsored : [];
    if (!topics.length && !always.length && !sponsored.length && pol.auto_publish !== true)
        return '—';
    return `banned_topics=[${arr(topics)}], disclosures.always=[${arr(always)}], `
        + `disclosures.sponsored=[${arr(sponsored)}], auto_publish=${pol.auto_publish === true}`;
}
function platformsLine(platforms) {
    const entries = Object.entries(platforms || {});
    if (!entries.length)
        return '—';
    return entries.map(([plat, o]) => {
        const fields = Object.entries(o || {})
            .map(([k, val]) => `${k}=${Array.isArray(val) ? val.join(' ') : val}`)
            .join(', ');
        return `${plat}{${fields}}`;
    }).join('; ');
}
function formatResolvedVoice(r, label, profile) {
    const p = profile || {};
    const voice = p.voice || {};
    const v = (x) => Array.isArray(x) ? (x.length ? x.join(', ') : '—') : (String(x || '') || '—');
    const mark = (k) => r.sources?.[k] === 'platform' ? '  (platform override)'
        : r.sources?.[k] === 'audience' ? '  (audience override)'
            : '';
    const scope = [r.platform, r.audience ? `audience "${r.audience}"` : null].filter(Boolean).join(' · ') || 'base';
    const sets = Object.entries((p.hashtags || {}).sets || {});
    const lines = [
        `Effective voice for ${scope} (${label} brand):`,
        '',
        `tone:         ${v(r.effective.tone)}${mark('tone')}`,
        `register:     ${v(r.effective.register)}${mark('register')}`,
        `emoji_policy: ${v(r.effective.emoji_policy)}${mark('emoji_policy')}`,
        `audience:     ${v(r.effective.audience)}${mark('audience')}`,
        `hashtags:     ${v(r.effective.hashtags)}${mark('hashtags')}`,
        `cta:          ${v(r.effective.cta)}${mark('cta')}`,
        '',
        'Global voice (applies everywhere):',
        `banned_words:  ${v(voice.banned_words)}`,
        `hashtags.sets: ${sets.length ? sets.map(([k, arr]) => `${k}[${(arr || []).join(', ')}]`).join('; ') : '—'}`,
        `do:            ${v(voice.do)}`,
        `dont:          ${v(voice.dont)}`,
    ];
    if (r.unknownAudience) {
        const names = Object.keys(p.audiences || {});
        lines.push('', `⚠ No audience segment named "${r.audience}" — fell back to the base voice. `
            + (names.length
                ? `Defined segments: ${names.join(', ')}.`
                : `No segments defined yet — add one with brand_voice(action:"set", profile:{audiences:{"<name>":{…}}}).`));
    }
    else if (!r.overridden.length) {
        lines.push('', `(no ${r.audience ? 'audience/' : ''}platform overrides for ${scope} — the six fields above are the base voice.)`);
    }
    return lines.join('\n');
}
// Copy only the fields the caller actually supplied.
function pick(a, keys) {
    return Object.fromEntries(keys.filter(k => a[k] !== undefined && a[k] !== null && a[k] !== '').map(k => [k, a[k]]));
}
function formatQueueItem(i) {
    return [
        `${i.id}`,
        `platform:  ${i.platform}`,
        `account:   ${accountLabel(i.account ?? '')}`,
        `status:    ${i.status}`,
        `scheduled: ${i.scheduled_at ?? '—'}`,
        `created:   ${i.created_at}`,
        ...(i.published_at ? [`published: ${i.published_at}`] : []),
        ...(i.post_id ? [`post id:   ${i.post_id}`] : []),
        ...(i.sponsored ? ['sponsored: yes'] : []),
        ...(i.campaign ? [`campaign:  ${i.campaign}`] : []),
        ...(i.progress?.posted_ids.length ? [`already live: ${i.progress.posted_ids.join(', ')} (a retry continues after these)`] : []),
        ...(i.error ? [`error:     ${i.error}`] : []),
        ...(i.result ? [`result:    ${i.result}`] : []),
        'content:', JSON.stringify(i.content, null, 2),
    ].join('\n');
}
function queueLine(i) {
    const c = i.content;
    const text = String(c.caption ?? c.message ?? c.text ?? (Array.isArray(c.tweets) ? c.tweets[0] : '') ?? '').replace(/\s+/g, ' ').trim();
    return `[${i.id}] ${i.platform}/${accountLabel(i.account ?? '')} | ${i.status}`
        + (i.scheduled_at ? ` | scheduled: ${i.scheduled_at}` : '')
        + (text ? ` | "${text.length > 80 ? text.slice(0, 77) + '…' : text}"` : '')
        + (i.error ? `\n    ${i.error.split('\n')[0]}` : '');
}
async function doPublish(platform, a, fields) {
    const content = pick(a, fields);
    const account = publishAccount(platform, a.account);
    const dryRun = Boolean(a.dry_run), sponsored = Boolean(a.sponsored);
    const v = validateWithPolicy(platform, content, account, { sponsored });
    if (!v.ok) {
        throw new Error(`Validation failed for ${v.label || platform}:\n` + v.errors.map(e => `  - ${e}`).join('\n'));
    }
    const warn = v.warnings.length ? `\nWarnings:\n` + v.warnings.map(w => `  - ${w}`).join('\n') : '';
    const notes = (v.notes && v.notes.length) ? `\nPolicy:\n` + v.notes.map(n => `  - ${n}`).join('\n') : '';
    if (dryRun) {
        auditRecord({ platform, account: account || null, source: 'direct', status: 'dry_run', content_hash: hashContent(content) });
        const clip = (s) => { const t = String(s); return t.length > 60 ? t.slice(0, 57) + '…' : t; };
        const extras = [];
        if (content.alt_text)
            extras.push(`alt text: "${clip(content.alt_text)}"`);
        if (Array.isArray(content.alt_texts) && content.alt_texts.length)
            extras.push(`${content.alt_texts.length} per-slide alt texts`);
        if (content.first_comment)
            extras.push(`first comment: "${clip(content.first_comment)}"`);
        if (sponsored)
            extras.push('flagged sponsored');
        const extraNote = extras.length ? `\nWould also set — ${extras.join('; ')}.` : '';
        return `DRY RUN — ${v.label} payload is valid for the ${accountLabel(account)} account; nothing was published.${extraNote}${warn}${notes}`;
    }
    const { summary } = await publishAudited(platform, content, account, { source: 'direct', sponsored });
    return summary + warn;
}
// ─── Server ───────────────────────────────────────────────────────────────
const server = new Server({ name: pkg.name, version: pkg.version }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));
server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const a = (args ?? {});
    try {
        switch (name) {
            // ── Direct publishing ───────────────────────────────────────────────
            case 'x_post_tweet':
                return ok(await doPublish('x', a, ['text']));
            case 'x_post_thread':
                return ok(await doPublish('x', a, ['tweets']));
            case 'instagram_post':
                // image_urls wins when both are given.
                return ok(await doPublish('instagram', a, ['caption', ...(Array.isArray(a.image_urls) && a.image_urls.length ? ['image_urls'] : ['image_url']), 'alt_text', 'alt_texts', 'first_comment']));
            case 'facebook_post':
                return ok(await doPublish('facebook', a, ['message', 'image_url', 'image_urls', 'link_url', 'alt_text', 'alt_texts', 'first_comment']));
            case 'threads_post':
                return ok(await doPublish('threads', a, ['text', 'image_url', 'image_urls', 'alt_text', 'alt_texts', 'topic_tag', 'link_url', 'reply_to_id', 'reply_control']));
            case 'linkedin_post':
                return ok(await doPublish('linkedin', a, ['text', 'image_url', 'image_urls', 'alt_text', 'alt_texts', 'link_url', 'link_title', 'first_comment']));
            case 'bluesky_post':
                return ok(await doPublish('bluesky', a, ['text']));
            case 'tiktok_post_video':
                return ok(await doPublish('tiktok', a, ['video_url', 'caption', 'privacy_level']));
            case 'tiktok_check_publish_status': {
                const r = await tiktok.checkStatus(String(a.publish_id), publishAccount('tiktok', a.account));
                return ok(`TikTok publish status: ${r.status}${r.fail_reason ? ` (reason: ${r.fail_reason})` : ''}`);
            }
            // ── Content intelligence ──────────────────────────────────────────────
            case 'content_validate':
                return ok(formatValidation(validateWithPolicy(String(a.platform), a.content, readAccount(a.account), { sponsored: Boolean(a.sponsored) })));
            case 'content_check': {
                const r = contentCheck(String(a.platform), a.content, readAccount(a.account), {
                    sponsored: Boolean(a.sponsored),
                    scheduled_at: a.scheduled_at != null ? String(a.scheduled_at) : null,
                    duplicateWindowHours: a.within_hours ?? 168,
                });
                return ok(formatContentCheck(r));
            }
            case 'content_adapt':
                return ok(formatAdaptation(adapt(String(a.text), a.platforms)));
            case 'config_doctor':
                return ok(formatReport(configReport()));
            case 'account_info': {
                const mod = { instagram, facebook, threads, linkedin }[String(a.platform)];
                if (!mod)
                    throw new Error(`account_info not available for "${a.platform}". Supported: instagram, facebook, threads, linkedin.`);
                // One account for both the credentials and the brand kit it seeds.
                const acct = readAccount(a.account);
                const spec = PLATFORM_SPECS[String(a.platform)];
                requireCredentials(spec.label, spec.credentials, acct);
                const p = await mod.getProfile(acct);
                let seedNote = '';
                let permanentIconUrl = p.icon_url ?? null;
                if (a.seed_brand_kit && (p.handle || p.icon_url)) {
                    const patch = { visual: {} };
                    if (p.handle)
                        patch.visual.handle = p.handle;
                    if (p.icon_url) {
                        try {
                            const { buffer } = await fetchImage(p.icon_url);
                            permanentIconUrl = (await media.upload(null, null, acct, buffer, 'profile-icon.png')).url;
                        }
                        catch { /* keep raw CDN URL as fallback */ }
                        patch.visual.icon_url = permanentIconUrl;
                    }
                    brand.set(patch, acct);
                    const label = accountLabel(acct);
                    const updated = [
                        p.handle && `handle → ${p.handle}`,
                        permanentIconUrl && 'icon_url → set',
                    ].filter(Boolean);
                    seedNote = `\n\nBrand kit updated (account '${label}'): ${updated.join(', ')}.`;
                }
                // Account registry (INIT-014): cache the fetched identity so a UI
                // account switcher / brand_voice list don't need a live API round
                // trip. Best-effort — a registry hiccup must never fail this read.
                try {
                    accounts.recordHandle(acct, p.platform, {
                        id: p.id, handle: p.handle, name: p.name, icon_url: permanentIconUrl,
                    });
                }
                catch { /* cache is best-effort */ }
                return ok(`${p.platform}/${accountLabel(acct)} profile:\n`
                    + `  name:   ${p.name ?? '(none)'}\n`
                    + `  handle: ${p.handle ?? '(none set)'}\n`
                    + `  id:     ${p.id}\n`
                    + (p.followers !== null ? `  followers: ${p.followers}\n` : '')
                    + `  icon:   ${p.icon_url ?? '(none)'}`
                    + seedNote);
            }
            case 'brand_voice': {
                const action = String(a.action ?? 'get');
                if (action === 'list') {
                    return ok(formatAccounts(accountsOverview()));
                }
                if (action === 'use') {
                    const saved = brand.setActive(String(a.account ?? ''));
                    if (!saved)
                        return ok('Active account reset to default.');
                    const known = accountsOverview().rows.some(r => !r.isDefault && r.account.toLowerCase() === saved.toLowerCase());
                    const note = known ? '' : `\n(Note: '${saved}' has no brand profile or credentials yet — set one up with brand_voice(action:"set", account:"${saved}") and the account's __${saved.toUpperCase()} env vars.)`;
                    return ok(`Active account set to '${saved}'. Reads (brand_voice get / brand_schema) now default to it; publishing stays explicit — confirm the brand before any post.${note}`);
                }
                if (action === 'clone') {
                    const from = String(a.account ?? '');
                    const saved = brand.clone(from, String(a.to));
                    return ok(`Cloned ${from ? `'${from}'` : 'default'} → '${a.to}'. Edit it independently with brand_voice(action:"set", account:"${a.to}"). Active account unchanged.\n\n${formatBrandProfile(saved)}`);
                }
                if (action === 'clear') {
                    const acct = String(a.account ?? '');
                    const label = acct ? `'${acct}'` : 'default';
                    const existed = brand.clear(acct);
                    return ok(existed ? `Cleared the ${label} brand profile.` : `No ${label} brand profile to clear.`);
                }
                if (action === 'set') {
                    const acct = String(a.account ?? '');
                    const label = acct ? `'${acct}'` : 'default';
                    if (!a.profile || typeof a.profile !== 'object')
                        throw new Error('brand_voice set requires a `profile` object.');
                    const saved = brand.set(a.profile, acct, { replace: Boolean(a.replace) });
                    return ok(`Saved the ${label} brand profile (${a.replace ? 'replaced' : 'merged'}).\n\n${formatBrandProfile(saved)}`);
                }
                const acct = a.account != null ? String(a.account) : brand.getActive();
                const fromActive = a.account == null && !!brand.getActive();
                const label = acct ? `'${acct}'` : 'default';
                const activeSuffix = fromActive
                    ? `\n\n(resolved from the active account ${label} — pass account: explicitly to override)` : '';
                const current = brand.get(acct);
                if (a.platform || a.audience) {
                    return ok(formatResolvedVoice(brand.resolveVoice(current, { platform: a.platform, audience: a.audience }), label, current) + activeSuffix);
                }
                if (!current)
                    return ok(`No brand profile set for ${label}. Set one with brand_voice(action:"set", profile:{...}). Empty shape:\n\n${formatBrandProfile(brand.emptyProfile())}${activeSuffix}`);
                return ok(`Brand profile (${label}):\n\n${formatBrandProfile(current)}${activeSuffix}`);
            }
            case 'link_tag': {
                const profile = brand.getOrEmpty(readAccount(a.account));
                const defaults = (profile.links && profile.links.utm_defaults) || {};
                const merged = { ...defaults, ...(a.params || {}) };
                if (a.platform) {
                    for (const k of Object.keys(merged)) {
                        if (typeof merged[k] === 'string')
                            merged[k] = merged[k].split('{platform}').join(String(a.platform));
                    }
                }
                const tagged = tagUrl(String(a.url), merged);
                const used = Object.keys(merged).filter(k => merged[k] !== '' && merged[k] != null);
                return ok(`Tagged URL:\n${tagged}${used.length ? `\nParams: ${used.join(', ')}` : '\n(no params applied — set links.utm_defaults in brand_voice or pass params)'}`);
            }
            case 'duplicate_check': {
                const hours = a.within_hours ?? 168;
                const hash = hashContent(a.content);
                const dup = recentDuplicate({ platform: String(a.platform), account: readAccount(a.account), content_hash: hash, withinMs: hours * 3600 * 1000 });
                if (!dup)
                    return ok(`No duplicate — no identical ${a.platform} publish in the last ${hours}h (content hash #${hash}).`);
                return ok(`⚠ Possible duplicate — identical content (hash #${hash}) was published to `
                    + `${dup.platform}${dup.account ? `/${dup.account}` : ''} at ${dup.ts}.`
                    + (dup.result ? `\n  ${dup.result.split('\n')[0]}` : '')
                    + `\nConfirm with the user before reposting.`);
            }
            case 'best_time': {
                const result = bestTimes({ platform: String(a.platform), count: a.count, account: readAccount(a.account) });
                return ok(formatBestTimes(result));
            }
            case 'workflow_list': {
                if (a.name != null) {
                    const w = getWorkflow(String(a.name));
                    if (!w)
                        return ok(`No workflow named '${String(a.name)}'. Available: ${listWorkflows().map(x => x.name).join(', ')}.`);
                    return ok(formatWorkflow(w));
                }
                return ok(formatWorkflows(listWorkflows()));
            }
            case 'brief_schema': {
                const profile = brand.get(readAccount(a.account));
                return ok(formatBriefSchema(briefSchema(profile)));
            }
            case 'brand_schema': {
                const acct = a.account != null ? String(a.account) : brand.getActive();
                const fromActive = a.account == null && !!brand.getActive();
                const profile = brand.get(acct);
                return ok(formatBrandSchema(brandSchema(profile))
                    + (fromActive ? `\n\n(account: ${acct ? `'${acct}'` : 'default'} — active)` : ''));
            }
            case 'audit_log': {
                const entries = auditRead({ platform: a.platform, status: a.status, source: a.source, limit: a.limit });
                if (entries.length === 0)
                    return ok('No audit entries yet.');
                const lines = entries.map(e => `${e.ts} | ${e.status.padEnd(9)} | ${e.platform}${e.account ? `/${e.account}` : ''} | ${e.source} | #${e.content_hash}`
                    + (e.post_id ? ` | post ${e.post_id}` : '')
                    + (e.error ? `\n    error: ${e.error}` : ''));
                return ok(`${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} (most recent first):\n${lines.join('\n')}`);
            }
            case 'schedule_check': {
                const normalized = normalizeScheduledAt(a.scheduled_at);
                const tzWarn = timezoneWarning(a.scheduled_at);
                return ok(`Normalized: ${normalized}\nIn the past: ${isPast(normalized) ? 'yes — queue_add would refuse it' : 'no'}`
                    + (tzWarn ? `\n⚠ ${tzWarn}` : ''));
            }
            // ── Observability ─────────────────────────────────────────────────────
            case 'rate_limits': {
                const s = rateLimitStatus();
                const platforms = Object.keys(s);
                if (platforms.length === 0)
                    return ok('No rate-limit responses observed.');
                const lines = platforms.map(p => `${p}: ${s[p].count} hit(s) | last: ${s[p].last_seen}${s[p].last_message ? `\n    ${s[p].last_message}` : ''}`);
                return ok(`Rate-limit responses seen:\n${lines.join('\n')}`);
            }
            case 'analytics_fetch': {
                const acct = readAccount(a.account);
                const spec = PLATFORM_SPECS[String(a.platform)];
                if (spec)
                    requireCredentials(spec.label, spec.credentials, acct);
                const metrics = await fetchMetrics(String(a.platform), String(a.post_id), acct);
                const lines = Object.entries(metrics).map(([k, v]) => `  ${k}: ${v}`);
                return ok(`Metrics for ${a.platform} post ${a.post_id}:\n${lines.join('\n') || '  (none returned)'}`);
            }
            case 'analytics_sync': {
                const wanted = a.account === undefined ? undefined : normalizeAccount(a.account);
                const results = [];
                for (const t of targets(a.platform, wanted))
                    results.push(await syncOne(t, { limit: Math.min(Number(a.limit) || 25, 50) }));
                return ok(formatSync(results));
            }
            case 'analytics_report': {
                const snaps = analyticsReport({ platform: a.platform, post_id: a.post_id, limit: a.limit });
                const p = a.post_id ? posts.list({ platform: a.platform, limit: -1 }).find(x => x.post_id === a.post_id) : undefined;
                const text = p ? `${p.platform} post, ${p.published_at.slice(0, 10)}${p.permalink ? `, ${p.permalink}` : ''}\n${textOf(p.content) || '(no text on record)'}\n\n` : '';
                if (snaps.length === 0)
                    return ok(`${text}No analytics snapshots yet. Supported platforms: ${SUPPORTED_PLATFORMS.join(', ')}.`);
                const lines = snaps.map(s => `${s.ts} | ${s.platform}${s.account ? `/${s.account}` : ''} | ${s.post_id} | ${JSON.stringify(s.metrics)}`);
                return ok(`${text}${snaps.length} snapshot(s):\n${lines.join('\n')}`);
            }
            case 'analytics_performance': {
                const filter = { platform: a.platform, account: a.account === undefined ? undefined : normalizeAccount(a.account) };
                const posts = postPerformance(filter);
                const templates = templatePerformance(filter);
                return ok(formatPerformance(posts, templates, { limit: a.limit ?? 20, filter }));
            }
            // ── Queue ────────────────────────────────────────────────────────────
            case 'queue_add': {
                const platform = String(a.platform);
                const account = publishAccount(platform, a.account);
                const content = (a.content ?? {});
                const scheduledAt = normalizeScheduledAt(a.scheduled_at ?? null);
                const sponsored = Boolean(a.sponsored), draft = Boolean(a.draft);
                if (!draft)
                    assertFuture(scheduledAt);
                const v = validateWithPolicy(platform, content, account, { sponsored });
                if (!v.ok && !draft)
                    throw new Error(`Not queued: this post would be refused when it is sent.\n${v.errors.map(e => `  - ${e}`).join('\n')}\nFix it, or save it with draft:true.`);
                const item = queue.add(platform, content, scheduledAt, account, draft ? 'draft' : 'pending', sponsored);
                const tzWarn = scheduledAt ? timezoneWarning(a.scheduled_at) : '';
                const lines = [
                    `${draft ? 'Draft saved' : 'Queued'}! ID: ${item.id}`,
                    `Platform: ${platform}`, `Status: ${item.status}`, `Account: ${accountLabel(account)}`,
                    ...(scheduledAt ? [`Scheduled: ${scheduledAt}`] : []),
                    ...(draft ? [`Draft: held for review, never sent automatically. Promote it with queue_update(status:"pending") or send it with queue_dispatch.`] : []),
                    ...(!draft && !scheduledAt ? ['No time set: it waits until you send it with queue_dispatch.'] : []),
                    ...(!v.ok ? ['⚠ Must be fixed before it can be sent:', ...v.errors.map(e => `  - ${e}`)] : []),
                    ...(v.warnings.length ? [`⚠ ${v.warnings.join('; ')}`] : []),
                    ...(tzWarn ? [`⚠ ${tzWarn}`] : []),
                    ...(!draft && scheduledAt && schedulerWarning() ? [schedulerWarning()] : []),
                    ...(v.notes ?? []).map(n => `  - ${n}`),
                ];
                return ok(lines.join('\n'));
            }
            case 'queue_list': {
                if (a.id)
                    return ok(formatQueueItem(queue.get(String(a.id))));
                queue.recoverStale();
                const items = queue.list({ status: a.status, platform: a.platform })
                    .filter(i => a.campaign === undefined || i.campaign === campaigns.slug(String(a.campaign)));
                if (items.length === 0)
                    return ok(a.status || a.platform || a.campaign ? 'No matching queue items.' : 'Queue is empty.');
                const waiting = items.some(i => i.status === 'pending' && i.scheduled_at);
                return ok([`${items.length} item(s):`, ...items.map(queueLine), ...(waiting && schedulerWarning() ? ['', schedulerWarning()] : [])].join('\n'));
            }
            case 'queue_update': {
                const u = (a.updates ?? {});
                const allowed = ['content', 'scheduled_at', 'account', 'status', 'sponsored'];
                const unknown = Object.keys(u).filter(k => !allowed.includes(k));
                if (unknown.length)
                    throw new Error(`Can't update ${unknown.join(', ')}. Editable: ${allowed.join(', ')}.`);
                if (u.content !== undefined && (typeof u.content !== 'object' || u.content === null || Array.isArray(u.content)))
                    throw new Error('content must be an object of fields to change.');
                const current = queue.get(String(a.id));
                const edit = {
                    ...(u.content !== undefined ? { content: u.content } : {}),
                    ...(u.scheduled_at !== undefined ? { scheduled_at: normalizeScheduledAt(u.scheduled_at) } : {}),
                    ...(u.account !== undefined ? { account: publishAccount(current.platform, u.account || 'default') } : {}),
                    ...(u.status !== undefined ? { status: String(u.status) } : {}),
                    ...(u.sponsored !== undefined ? { sponsored: Boolean(u.sponsored) } : {}),
                };
                const status = edit.status ?? current.status;
                if (status === 'pending')
                    assertFuture(edit.scheduled_at === undefined ? current.scheduled_at : edit.scheduled_at);
                const item = queue.edit(String(a.id), edit);
                const v = validateWithPolicy(item.platform, item.content, item.account ?? '', { sponsored: item.sponsored ?? false });
                const reopened = current.status === 'pending' && item.status === 'draft' && !u.status;
                return ok(`Updated.${reopened ? ` This was approved as part of campaign "${item.campaign}". It is a draft again and needs approval.` : ''}\n${formatQueueItem(item)}`
                    + (v.ok || item.status === 'published' ? '' : `\n⚠ Must be fixed before it can be sent:\n${v.errors.map(e => `  - ${e}`).join('\n')}`)
                    + (item.status === 'pending' && item.scheduled_at && schedulerWarning() ? `\n${schedulerWarning()}` : ''));
            }
            case 'queue_remove': {
                const item = queue.remove(String(a.id));
                return ok(`Removed ${item.id} (${item.platform}, was ${item.status}).${item.status === 'published' ? ' The post itself is still live.' : ''}`);
            }
            case 'queue_dispatch': {
                queue.recoverStale();
                const item = queue.get(String(a.id));
                if (a.dry_run) {
                    const v = validateWithPolicy(item.platform, item.content, item.account ?? '', { sponsored: item.sponsored ?? false });
                    auditRecord({ platform: item.platform, account: item.account || null, source: 'queue', status: 'dry_run', content_hash: hashContent(item.content) });
                    const note = v.notes && v.notes.length ? `\nPolicy:\n` + v.notes.map(n => `  - ${n}`).join('\n') : '';
                    return ok(`DRY RUN — ${item.id} (${item.platform}/${accountLabel(item.account ?? '')}) ${v.ok ? 'is valid; not published.' : 'has errors:\n' + v.errors.map(e => `  - ${e}`).join('\n')}${note}`);
                }
                const from = ['draft', 'pending', 'failed', 'missed', ...(a.force ? ['unknown'] : [])];
                const claimed = queue.claim(item.id, from);
                if (!claimed) {
                    const now = queue.get(item.id);
                    throw new Error(now.status === 'unknown'
                        ? `${item.id} may already be live: ${now.error ?? 'its last attempt had no clear result.'}\nCheck ${item.platform} first. If it is live, run queue_update(status:"published"). If it is not, send it again with force:true.`
                        : `${item.id} is ${now.status}, so it was not sent${now.status === 'published' ? ' again. To repost, queue it as a new item' : ''}.`);
                }
                const r = await sendClaimed(claimed, 'queue');
                if (r.status !== 'published')
                    throw new Error(`${r.status === 'unknown' ? 'Outcome unknown' : 'Not published'}: ${r.message}`);
                return ok(`Dispatched!\n${r.message}`);
            }
            // ── Planning (INIT-026) ───────────────────────────────────────────────
            case 'plan_overview':
                queue.recoverStale();
                return ok(overview(readAccount(a.account), {
                    ...(a.days != null ? { days: Number(a.days) } : {}), ...(a.per_week != null ? { perWeek: Number(a.per_week) } : {}),
                }));
            case 'idea': {
                const account = readAccount(a.account);
                const fields = pick(a, ['text', 'source', 'status']);
                switch (a.action ?? 'list') {
                    case 'add': return ok(`Saved.\n${ideas.formatIdea(ideas.add(String(a.text ?? ''), { account, source: fields.source }))}`);
                    case 'update': return ok(`Updated.\n${ideas.formatIdea(ideas.update(String(a.id), fields))}`);
                    case 'list': {
                        const found = ideas.list({ account, status: fields.status ?? 'open' });
                        return ok(found.length ? found.map(ideas.formatIdea).join('\n') : `No ${fields.status ?? 'open'} ideas for ${accountLabel(account)}.`);
                    }
                    default: throw new Error(`Unknown action "${a.action}". One of: add, list, update.`);
                }
            }
            case 'campaign': {
                const name = String(a.name ?? '');
                const ids = Array.isArray(a.ids) && a.ids.length ? a.ids.map(String) : undefined;
                switch (a.action) {
                    case 'create':
                    case 'add': {
                        const items = a.items;
                        const account = publishAccount(String((Array.isArray(items) && items[0]?.platform) || ''), a.account);
                        const c = campaigns.create(name, account, items, { add: a.action === 'add' });
                        return ok([`Saved ${c.items.length} draft(s). Nothing is sent until they are approved.`, ...c.notes.map(n => `  ${n}`), '', campaigns.show(c.name)].join('\n'));
                    }
                    case 'show': return ok(campaigns.show(name, { ids }));
                    case 'approve': {
                        const done = campaigns.approve(name, String(a.review ?? ''), { ids });
                        return ok([`Approved. ${done.length} post(s) will be sent at their times:`, ...done.map(queueLine), ...(schedulerWarning() ? ['', schedulerWarning()] : [])].join('\n'));
                    }
                    case 'hold': {
                        const r = campaigns.hold(name, { ids });
                        return ok(`${r.held} post(s) stopped and turned back into drafts.${r.sending ? ` ${r.sending} is being sent right now and can't be stopped.` : ''}`);
                    }
                    case 'shift': return ok(['Moved. These are drafts now and need approval at their new times:', ...campaigns.shift(name, Number(a.days), { ids }).map(queueLine)].join('\n'));
                    case 'discard': return ok(`Deleted ${campaigns.discard(name, { ids })} draft(s). Approved, sent and missed posts were left alone.`);
                    case 'list': return ok(campaigns.list(a.account === undefined ? undefined : normalizeAccount(a.account)));
                    default: throw new Error(`Unknown action "${a.action}". One of: create, add, show, approve, hold, shift, discard, list.`);
                }
            }
            // ── Asset registry (DAM seed, INIT-013) ───────────────────────────────
            case 'asset_list': {
                if (a.query != null) {
                    const found = assets.find(String(a.query));
                    if (!found)
                        return ok(`No asset matches '${String(a.query)}' (id, hash, or URL).`);
                    return ok(assets.formatAsset(found));
                }
                const filter = {};
                if (a.source != null)
                    filter.source = String(a.source);
                if (a.tag != null)
                    filter.tag = String(a.tag);
                if (a.account != null)
                    filter.account = String(a.account);
                if (a.template != null)
                    filter.template = String(a.template);
                if (typeof a.expired === 'boolean')
                    filter.expired = a.expired;
                if (typeof a.used === 'boolean')
                    filter.used = a.used;
                let items = assets.list(filter);
                if (a.limit != null)
                    items = items.slice(0, Number(a.limit));
                return ok(assets.formatAssets(items));
            }
            case 'asset_update': {
                const updated = assets.update(String(a.id), {
                    ...(a.rights_note != null ? { rights_note: String(a.rights_note) } : {}),
                    ...(a.rights_expires_at != null ? { rights_expires_at: String(a.rights_expires_at) } : {}),
                    ...(Array.isArray(a.add_tags) ? { add_tags: a.add_tags } : {}),
                    ...(Array.isArray(a.remove_tags) ? { remove_tags: a.remove_tags } : {}),
                });
                return ok(`Asset updated.\n${assets.formatAsset(updated)}`);
            }
            // ── Media ──────────────────────────────────────────────────────────────
            case 'media_compose': {
                const account = readAccount(a.account);
                const visual = (brand.get(account)?.visual ?? {});
                const { slides, preview, provider, ...args } = a;
                const { template, variables, appliedFromKit } = compose.resolveVisualVars(args, visual);
                if (!slides && !template)
                    throw new Error('media_compose needs a `template` (or set visual.default_template in the brand kit via brand_voice).');
                // Slides that all name their own template don't use the kit's default.
                const applied = Array.isArray(slides) && slides.every(s => s?.template) ? appliedFromKit.filter(k => k !== 'default_template') : appliedFromKit;
                const rendered = slides
                    ? await compose.renderSet(slides, { ...variables, ...(template ? { template } : {}) })
                    : [await compose.render(template, variables)];
                const warnings = rendered.flatMap((x, i) => x.warnings.map(w => slides ? `slide ${i + 1}: ${w}` : w));
                const image = { type: 'image', data: (await previewImage(rendered)).toString('base64'), mimeType: 'image/jpeg' };
                const lines = [
                    `${preview ? 'Preview of' : 'Composed'} ${slides ? `${rendered.length} slides` : rendered[0].template} (${rendered[0].width}×${rendered[0].height}, ${accountLabel(account)} brand)`,
                    ...(applied.length ? [`Brand kit applied: ${applied.join(', ')}`] : []),
                    ...warnings.map(w => `⚠ ${w}`),
                ];
                if (preview) {
                    lines.push('Nothing was uploaded. Look at the image, show it to the user, then call again without preview to get public URLs.');
                    return { content: [{ type: 'text', text: lines.join('\n') }, image] };
                }
                const uploaded = [];
                for (const x of rendered)
                    uploaded.push(await compose.uploadRendered(x, { provider: provider, account }));
                lines.push(`Uploaded to ${[...new Set(uploaded.map(u => u.provider))].join(' and ')}.`, slides ? `image_urls: ${JSON.stringify(uploaded.map(u => u.url))}` : `Public URL: ${uploaded[0].url}`);
                // Asset registry (INIT-013): the brand kit's identity media are assets too.
                const v = visual;
                for (const [kind, u] of [['logo', v.logo_url], ['icon', v.icon_url]]) {
                    if (!u)
                        continue;
                    try {
                        assets.register({ url: u, source: 'brand-kit', tags: ['brand-kit', kind], ...(account ? { account } : {}) });
                    }
                    catch { /* best-effort */ }
                }
                return { content: [{ type: 'text', text: lines.join('\n') }, image] };
            }
            case 'media_upload': {
                const result = await media.upload(String(a.file_path), a.provider ?? null, readAccount(a.account));
                return ok(`Uploaded to ${result.provider}!\nPublic URL: ${result.url}`
                    + (result.public_id ? `\nPublic ID: ${result.public_id}` : '')
                    + (result.bytes ? `\nSize: ${(result.bytes / 1024).toFixed(1)} KB` : ''));
            }
            default:
                throw new Error(`Unknown tool: ${name}`);
        }
    }
    catch (e) {
        return err(e);
    }
});
const transport = new StdioServerTransport();
await server.connect(transport);
