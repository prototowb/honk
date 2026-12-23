// Background worker: sends due queue items, samples metrics, syncs once a day.
// Safe to run more than once: every item is claimed atomically before sending.

import { sendClaimed }   from '../lib/dispatch.js';
import { setMeta }       from '../lib/db.js';
import * as followups    from '../lib/followups.js';
import { redactSecrets } from '../lib/http.js';
import { MAX_LATENESS_MS, beat } from '../lib/heartbeat.js';
import { syncIfDue }     from '../lib/sync.js';
import * as queue        from '../queue/store.js';

const POLL_INTERVAL_MS = 60_000;

function log(msg: string): void {
  process.stdout.write(`[honk-scheduler ${new Date().toISOString()}] ${msg}\n`);
}

export async function dispatchDue(now = () => new Date()): Promise<void> {
  const recovered = queue.recoverStale();
  if (recovered) log(`${recovered} interrupted item(s) marked unknown; check the platform before retrying`);

  for (const { id, scheduled_at } of queue.due(now())) {
    // A post planned for last Tuesday shouldn't surprise anyone today. This also
    // stops a backlog from going out all at once after the machine was off.
    const late = now().getTime() - new Date(scheduled_at!).getTime();
    if (late > MAX_LATENESS_MS()) {
      if (queue.markMissed(id, `Missed its time by ${Math.round(late / 60_000)} min because no scheduler was running. Not published. Reschedule it, or send it with queue_dispatch.`))
        log(`missed ${id} (due ${scheduled_at}); held for review`);
      continue;
    }
    // Re-check at the last moment: it may have been sent, edited or withdrawn
    // since the list was read.
    const item = queue.claim(id, ['pending'], now());
    if (!item) continue;
    if (!item.scheduled_at || new Date(item.scheduled_at) > now()) { queue.release(id); continue; }
    const r = await sendClaimed(item, 'scheduler');
    log(`${r.status} ${id} → ${item.platform}${r.status === 'published' ? '' : `: ${r.message}`}`);
  }
}

let running = false;
export async function tick(): Promise<void> {
  // The heartbeat beats even while a slow publish holds up the next round.
  beat();
  if (running) return;
  running = true;
  try {
    for (const [name, step] of [['queue', () => dispatchDue()], ['metrics', sampleMetrics], ['sync', sync]] as const) {
      try { await step(); } catch (e) { log(`${name} error: ${redactSecrets((e as Error).message)}`); }
    }
  } finally {
    running = false;
  }
}

async function sampleMetrics(): Promise<void> {
  const r = await followups.runDue();
  if (r.processed) log(`metrics: ${r.succeeded} fetched, ${r.failed} failed (${r.dropped} given up) of ${r.processed} due`);
  for (const e of r.errors) log(`  ${e}`);
}

async function sync(): Promise<void> {
  for (const r of await syncIfDue()) {
    log(`sync ${r.platform}/${r.account || 'default'}: ${r.followers ?? '?'} followers, ${r.posts} posts, ${r.measured} measured`);
    for (const e of r.errors) log(`  ${e}`);
  }
}

export function start(): void {
  log(`Started (pid ${process.pid}). Polling every ${POLL_INTERVAL_MS / 1000}s.`);
  const safeTick = () => { tick().catch(e => log(`tick error: ${redactSecrets((e as Error).message)}`)); };
  safeTick();
  setInterval(safeTick, POLL_INTERVAL_MS);
}
