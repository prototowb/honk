// End-to-end smoke test: spawns the real MCP server (index.js) over stdio,
// lists tools, and calls the deterministic (credential-free) tools. Exercises
// the actual server dispatch path, not the modules in isolation.
//
// Run: node test/smoke.mjs

import { Client }              from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { mkdtempSync }   from 'fs';
import { tmpdir }        from 'os';

const __dir      = dirname(fileURLToPath(import.meta.url));
const serverPath = join(__dir, '..', 'index.js');

let failures = 0;
const check = (label, cond) => {
  console.log(`${cond ? '✓' : '✗'} ${label}`);
  if (!cond) failures++;
};

const transport = new StdioClientTransport({
  command: process.execPath,
  args:    [serverPath],
  // Isolate audit/state writes to a throwaway dir.
  env:     { ...process.env, HONK_DATA_DIR: mkdtempSync(join(tmpdir(), 'spmc-smoke-')) },
});

const client = new Client({ name: 'smoke', version: '0' }, { capabilities: {} });
await client.connect(transport);

const { tools } = await client.listTools();
const names = tools.map(t => t.name);
console.log(`\nServer exposes ${tools.length} tools:\n  ${names.join('\n  ')}\n`);

const text = (r) => r.content.map(c => c.text).join('\n');

// content_validate — pure, no credentials.
{
  const r = await client.callTool({ name: 'content_validate', arguments: { platform: 'x', content: { text: 'hello world' } } });
  check('content_validate accepts a short tweet', !r.isError && /valid|ok|pass/i.test(text(r)));

  const long = 'x'.repeat(400);
  const r2 = await client.callTool({ name: 'content_validate', arguments: { platform: 'x', content: { text: long } } });
  check('content_validate flags an over-limit tweet', /280|exceed|too long|invalid/i.test(text(r2)));
}

// media_compose — renders locally; preview uploads nothing.
{
  const slides = [{ headline: 'One' }, { template: 'square-news', headline: 'Two' }];
  const r = await client.callTool({ name: 'media_compose', arguments: { preview: true, template: 'square-dark', slides } });
  check('media_compose applies a shared template to slides', !r.isError && /1080×1080/.test(text(r)));
  check('media_compose returns the picture', r.content.some(c => c.type === 'image'));
}

// content_adapt — pure.
{
  const r = await client.callTool({ name: 'content_adapt', arguments: { text: 'Launch day is here. '.repeat(40), platforms: ['x', 'bluesky'] } });
  check('content_adapt returns variants', !r.isError && /x|bluesky/i.test(text(r)));
}

// config_doctor — reads env presence only.
{
  const r = await client.callTool({ name: 'config_doctor', arguments: {} });
  check('config_doctor reports configuration', !r.isError && /platform|configured|missing/i.test(text(r)));
}

// dry_run publish — validates + routes without hitting an API.
{
  const r = await client.callTool({ name: 'bluesky_post', arguments: { text: 'dry run test', dry_run: true } });
  check('bluesky_post dry_run previews without publishing', !r.isError && /dry run/i.test(text(r)));
}

// alt_text + first_comment surface in the dry-run preview (no network).
{
  const r = await client.callTool({ name: 'instagram_post', arguments: {
    caption: 'hi', image_url: 'https://example.com/p.jpg',
    alt_text: 'a labrador on a beach', first_comment: '#dogs #beach', dry_run: true,
  } });
  check('instagram_post dry_run shows alt_text + first_comment',
    !r.isError && /alt text/i.test(text(r)) && /first comment/i.test(text(r)));
}

// first_comment is rejected on a platform with no comments edge (via content_validate,
// which takes an arbitrary content object — the direct tools don't expose the field).
{
  const r = await client.callTool({ name: 'content_validate', arguments: { platform: 'bluesky', content: { text: 'hi', first_comment: 'x' } } });
  check('content_validate rejects first_comment on bluesky', !r.isError && /does not support a first comment/i.test(text(r)));
}

// audit_log — the dry-run above should be recorded.
{
  const r = await client.callTool({ name: 'audit_log', arguments: { status: 'dry_run' } });
  check('audit_log records the dry-run', !r.isError && /dry_run/.test(text(r)));
}

// schedule_check — normalizes a tz-aware timestamp, warns on a naive one.
{
  const good = await client.callTool({ name: 'schedule_check', arguments: { scheduled_at: '2026-06-15T09:00:00-04:00' } });
  check('schedule_check normalizes to UTC', !good.isError && /2026-06-15T13:00:00\.000Z/.test(text(good)));
  const naive = await client.callTool({ name: 'schedule_check', arguments: { scheduled_at: '2026-06-15T09:00:00' } });
  check('schedule_check warns (not errors) on a naive timestamp', !naive.isError && /timezone|local time/i.test(text(naive)));
  const bad = await client.callTool({ name: 'schedule_check', arguments: { scheduled_at: 'not-a-real-date' } });
  check('schedule_check rejects an invalid timestamp', bad.isError && /valid/i.test(text(bad)));
}

// observability tools respond cleanly with no data yet.
{
  const rl = await client.callTool({ name: 'rate_limits', arguments: {} });
  check('rate_limits responds', !rl.isError);
  const ar = await client.callTool({ name: 'analytics_report', arguments: {} });
  check('analytics_report responds', !ar.isError);
  const ap = await client.callTool({ name: 'analytics_performance', arguments: {} });
  check('analytics_performance responds with the no-data message on an empty store', !ap.isError && /no analytics snapshots yet/i.test(text(ap)));
}

// brand_voice get/set round-trip — pure, no credentials.
{
  const empty = await client.callTool({ name: 'brand_voice', arguments: { action: 'get' } });
  check('brand_voice get reports no profile initially', !empty.isError && /no brand profile/i.test(text(empty)));
  const set = await client.callTool({ name: 'brand_voice', arguments: { action: 'set', profile: { voice: { tone: 'concise' } } } });
  check('brand_voice set stores and renders the profile', !set.isError && /voice\.tone:\s*concise/i.test(text(set)));
  const got = await client.callTool({ name: 'brand_voice', arguments: { action: 'get' } });
  check('brand_voice get reads it back', !got.isError && /concise/.test(text(got)));
}

// brand_voice per-platform resolution — base merged with a platform delta, and
// the resolved view is a superset that still carries the global voice fields.
{
  await client.callTool({ name: 'brand_voice', arguments: { action: 'set', profile: { voice: { tone: 'concise', banned_words: ['synergy'] }, hashtags: { sets: { launch: ['#go'] } }, platforms: { x: { tone: 'punchier' } } } } });
  const r = await client.callTool({ name: 'brand_voice', arguments: { action: 'get', platform: 'x' } });
  const t = text(r);
  check('brand_voice get platform:x resolves the per-platform override',
    !r.isError && /Effective voice for x/i.test(t) && /punchier/.test(t) && /platform override/i.test(t));
  check('brand_voice get platform:x still surfaces global banned words + hashtag sets',
    /synergy/.test(t) && /launch/.test(t));
}

// brand_voice audience segments (INDIV-005) — a second tailoring axis, resolved
// with base ▸ audience ▸ platform precedence; an unknown name is flagged.
{
  await client.callTool({ name: 'brand_voice', arguments: { action: 'set', profile: {
    audiences: { enterprise: { tone: 'measured', hashtags: ['#infosec'] } },
  } } });
  const aud = await client.callTool({ name: 'brand_voice', arguments: { action: 'get', audience: 'enterprise' } });
  const at = text(aud);
  check('brand_voice get audience:enterprise applies the segment',
    !aud.isError && /audience "enterprise"/i.test(at) && /measured/.test(at) && /audience override/i.test(at));

  // platform wins over the segment on a shared field (x already overrides tone → punchier earlier).
  const both = await client.callTool({ name: 'brand_voice', arguments: { action: 'get', platform: 'x', audience: 'enterprise' } });
  check('brand_voice get platform+audience resolves both layers',
    !both.isError && /audience "enterprise"/i.test(text(both)) && /platform override/i.test(text(both)));

  const bad = await client.callTool({ name: 'brand_voice', arguments: { action: 'get', audience: 'nope' } });
  check('brand_voice get flags an unknown audience name', !bad.isError && /No audience segment named "nope"/i.test(text(bad)));
}

// content policy / guardrails (INDIV-004) — set a policy, then content_validate
// reflects it: always-disclosure warns, sponsored-disclosure errors, banned topics
// surface as a note. The policy is loaded by the handler (validate stays pure).
{
  await client.callTool({ name: 'brand_voice', arguments: { action: 'set', profile: {
    policy: { disclosures: { always: ['Ad'], sponsored: ['#ad'] }, banned_topics: ['politics'] },
  } } });
  const got = await client.callTool({ name: 'brand_voice', arguments: { action: 'get' } });
  check('brand_voice get renders the policy block', !got.isError && /policy:/i.test(text(got)) && /banned_topics=\[politics\]/.test(text(got)));

  const warn = await client.callTool({ name: 'content_validate', arguments: { platform: 'x', content: { text: 'no disclosure here' } } });
  check('content_validate warns on a missing always-on disclosure', !warn.isError && /Required disclosure "Ad" is missing/i.test(text(warn)));
  check('content_validate surfaces banned topics as a policy note', /do not write about: politics/i.test(text(warn)));

  const sErr = await client.callTool({ name: 'content_validate', arguments: { platform: 'x', content: { text: 'buy now' }, sponsored: true } });
  check('content_validate errors on a sponsored post missing #ad', !sErr.isError && /Invalid/i.test(text(sErr)) && /missing the required disclosure "#ad"/i.test(text(sErr)));

  const sOk = await client.callTool({ name: 'content_validate', arguments: { platform: 'x', content: { text: 'buy now Ad #ad' }, sponsored: true } });
  check('content_validate passes a sponsored post with the disclosure present', !sOk.isError && /Valid/i.test(text(sOk)));

  // Dispatch-time policy gate (INIT-005): a sponsored post queued without its
  // disclosure is blocked when dispatched, not only at the direct tools. The gate
  // fires before any network call, so this is deterministic without credentials.
  const q = await client.callTool({ name: 'queue_add', arguments: { platform: 'bluesky', content: { text: 'buy now' }, sponsored: true, draft: true } });
  const refused = await client.callTool({ name: 'queue_add', arguments: { platform: 'bluesky', content: { text: 'buy now' }, sponsored: true } });
  check('queue_add refuses a post that could not be sent', refused.isError && /Not queued/.test(text(refused)));
  const qid = (text(q).match(/ID:\s*(\S+)/) || [])[1];
  const disp = await client.callTool({ name: 'queue_dispatch', arguments: { id: qid } });
  check('queue_dispatch blocks a sponsored post missing its disclosure',
    disp.isError && /Blocked before publish/i.test(text(disp)) && /disclosure "#ad"/i.test(text(disp)));
  const dispDry = await client.callTool({ name: 'queue_dispatch', arguments: { id: qid, dry_run: true } });
  check('queue_dispatch dry_run reports the sponsored policy error',
    !dispDry.isError && /has errors/i.test(text(dispDry)) && /disclosure "#ad"/i.test(text(dispDry)));

  // Restore a policy-free default profile so later checks (queue, drafts) are unaffected.
  await client.callTool({ name: 'brand_voice', arguments: { action: 'set', profile: { policy: { disclosures: { always: [], sponsored: [] }, banned_topics: [] } } } });
}

// multi-brand management (INDIV-006) — list/use/clone; active drives reads, not posts.
{
  await client.callTool({ name: 'brand_voice', arguments: { action: 'set', account: 'acme', profile: { voice: { tone: 'crisp' } } } });
  const list1 = await client.callTool({ name: 'brand_voice', arguments: { action: 'list' } });
  check('brand_voice list shows accounts with the active marker',
    !list1.isError && /active: default/i.test(text(list1)) && /\bacme\b/.test(text(list1)));

  const use = await client.callTool({ name: 'brand_voice', arguments: { action: 'use', account: 'acme' } });
  check('brand_voice use sets the active account', !use.isError && /Active account set to 'acme'/i.test(text(use)));

  const got = await client.callTool({ name: 'brand_voice', arguments: { action: 'get' } });
  check('brand_voice get with no account resolves the active account',
    !got.isError && /active account 'acme'/i.test(text(got)) && /crisp/.test(text(got)));

  const clone = await client.callTool({ name: 'brand_voice', arguments: { action: 'clone', account: 'acme', to: 'acme2' } });
  check('brand_voice clone copies a profile to a new account', !clone.isError && /Cloned 'acme' → 'acme2'/.test(text(clone)));
  const dup = await client.callTool({ name: 'brand_voice', arguments: { action: 'clone', account: 'acme', to: 'acme2' } });
  check('brand_voice clone refuses to clobber an existing account', dup.isError && /already has a profile/i.test(text(dup)));

  await client.callTool({ name: 'brand_voice', arguments: { action: 'use' } }); // reset active to default for later checks
}

// link_tag — deterministic, no credentials.
{
  const r = await client.callTool({ name: 'link_tag', arguments: { url: 'https://example.com/p?ref=home', params: { utm_campaign: 'launch' }, platform: 'x' } });
  check('link_tag returns a tagged URL preserving existing query', !r.isError && /utm_campaign=launch/.test(text(r)) && /ref=home/.test(text(r)));
}

// best_time — deterministic research baseline, no credentials.
{
  const r = await client.callTool({ name: 'best_time', arguments: { platform: 'instagram', count: 3 } });
  check('best_time returns ranked windows for a platform', !r.isError && /Best times to post on Instagram/i.test(text(r)) && /\[research\]/.test(text(r)));
  const bad = await client.callTool({ name: 'best_time', arguments: { platform: 'nope' } });
  check('best_time rejects an unknown platform', bad.isError && /unknown platform/i.test(text(bad)));
}

// content_check — the aggregated pre-publish report (INIT-009), no credentials.
{
  const r = await client.callTool({ name: 'content_check', arguments: { platform: 'bluesky', content: { text: 'smoke check' } } });
  check('content_check passes clean content with the agent checklist', !r.isError && /PASS/.test(text(r)) && /Agent-judged gates/.test(text(r)));
  check('content_check still PASSes with the CTA note attached, informational only (INIT-016)', /No call-to-action or link detected/.test(text(r)));
}
{
  const r = await client.callTool({ name: 'content_check', arguments: { platform: 'bluesky', content: { text: 'x'.repeat(400) } } });
  check('content_check blocks an over-limit payload', !r.isError && /BLOCK/.test(text(r)));
}

// workflow_list — the workflow library (INIT-008), no credentials.
{
  const r = await client.callTool({ name: 'workflow_list', arguments: {} });
  check('workflow_list lists the seed entries', !r.isError && /weekly-insight/.test(text(r)) && /product-update/.test(text(r)) && /engagement-spark/.test(text(r)));
}
{
  const r = await client.callTool({ name: 'workflow_list', arguments: { name: 'weekly-insight' } });
  check('workflow_list name: shows one entry with required inputs', !r.isError && /required inputs/.test(text(r)) && /`angle`/.test(text(r)));
}

// brief_schema — the guided-mode / web-UI field spec, no credentials.
{
  const r = await client.callTool({ name: 'brief_schema', arguments: {} });
  check('brief_schema returns the per-run brief fields', !r.isError && /`angle`/.test(text(r)) && /`platforms`/.test(text(r)));
}

// brand_schema — the guided brand-setup / settings field spec, no credentials.
{
  const r = await client.callTool({ name: 'brand_schema', arguments: {} });
  check('brand_schema returns the brand-kit fields with paths', !r.isError && /`visual\.accent`/.test(text(r)) && /Visual identity/.test(text(r)));
}

// duplicate_check — reads the audit log; fresh content has no match.
{
  const r = await client.callTool({ name: 'duplicate_check', arguments: { platform: 'x', content: { text: `unique ${Date.now()}` } } });
  check('duplicate_check reports no duplicate for fresh content', !r.isError && /no duplicate/i.test(text(r)));
}

// queue add/list/remove round-trip.
{
  const add = await client.callTool({ name: 'queue_add', arguments: { platform: 'bluesky', content: { text: 'queued' } } });
  const id  = (text(add).match(/ID:\s*(\S+)/) || [])[1];
  check('queue_add returns an id', !!id);
  const list = await client.callTool({ name: 'queue_list', arguments: {} });
  check('queue_list shows the item', text(list).includes(id));
  const full = await client.callTool({ name: 'queue_list', arguments: { id } });
  check('queue_list id shows the full item', /content:/.test(text(full)) && /queued/.test(text(full)));
  const past = await client.callTool({ name: 'queue_add', arguments: { platform: 'bluesky', content: { text: 'late' }, scheduled_at: '2020-01-01T00:00:00Z' } });
  check('queue_add refuses a past time', past.isError && /in the past/.test(text(past)));
  const sched = await client.callTool({ name: 'queue_add', arguments: { platform: 'bluesky', content: { text: 'later' }, scheduled_at: '2099-01-01T00:00:00Z' } });
  check('queue_add says when no scheduler is running', !sched.isError && /scheduler is not running/i.test(text(sched)));
  const bad = await client.callTool({ name: 'queue_update', arguments: { id, updates: { post_id: 'x' } } });
  check('queue_update refuses fields it does not own', bad.isError && /Can't update post_id/.test(text(bad)));
  if (id) await client.callTool({ name: 'queue_remove', arguments: { id } });
}

// drafts — held with status "draft", not auto-dispatched.
{
  const add = await client.callTool({ name: 'queue_add', arguments: { platform: 'bluesky', content: { text: 'draft post' }, draft: true } });
  const id  = (text(add).match(/ID:\s*(\S+)/) || [])[1];
  check('queue_add draft saves with draft status', !add.isError && /draft/i.test(text(add)) && !!id);
  const list = await client.callTool({ name: 'queue_list', arguments: { status: 'draft' } });
  check('queue_list status:draft shows the draft', !!id && text(list).includes(id));
  if (id) await client.callTool({ name: 'queue_remove', arguments: { id } });
}

// planning: ideas → overview → campaign, through the real server (INIT-026).
{
  const call = async (name, args) => { const r = await client.callTool({ name, arguments: args }); return { err: !!r.isError, t: text(r) }; };
  const idea = await call('idea', { action: 'add', text: 'Our scheduler lost 145 writes' });
  const idea_id = (idea.t.match(/\[(i_\w+)\]/) || [])[1];
  check('idea is saved and appears in plan_overview', !!idea_id && (await call('plan_overview', {})).t.includes(idea_id));
  const made = await call('campaign', { action: 'create', name: 'Smoke Week', account: 'default', items: [{ platform: 'bluesky', content: { text: 'We lost 145 writes. Here is why.' }, idea_id }] });
  check('campaign create saves drafts and shows them in full', !made.err && /Saved 1 draft/.test(made.t) && /Here is why/.test(made.t));
  check('campaign approve refuses a made-up review code', (await call('campaign', { action: 'approve', name: 'smoke-week', review: 'nope' })).err);
  check('queue_list filters by campaign', /bluesky/.test((await call('queue_list', { campaign: 'Smoke Week' })).t));
  check('campaign discard removes the drafts', /Deleted 1/.test((await call('campaign', { action: 'discard', name: 'smoke-week' })).t));
}

// asset registry — credential-free surface (INIT-013).
{
  const r = await client.callTool({ name: 'asset_list', arguments: {} });
  check('asset_list reports an empty registry', !r.isError && /no assets registered/i.test(text(r)));
  const u = await client.callTool({ name: 'asset_update', arguments: { id: 'ast_missing', rights_note: 'x' } });
  check('asset_update errors on an unknown asset', /no asset matches/i.test(text(u)));
}

await client.close();
console.log(`\n${failures === 0 ? 'SMOKE PASS' : `SMOKE FAIL (${failures})`}`);
process.exit(failures === 0 ? 0 : 1);
