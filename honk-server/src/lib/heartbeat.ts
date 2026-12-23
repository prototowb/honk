// Is anything going to send scheduled posts? (INIT-021) Without a running
// scheduler, queue_add used to answer "Scheduled!" for posts nobody would send.

import { getMeta, setMeta } from './db.js';

const HEARTBEAT_KEY = 'scheduler_heartbeat';
const PID_KEY       = 'scheduler_pid';

export function beat(): void {
  setMeta(HEARTBEAT_KEY, new Date().toISOString());
  setMeta(PID_KEY, String(process.pid));
}

function alive(pid: number): boolean {
  if (!(pid > 0)) return false;
  try { process.kill(pid, 0); return true; }
  catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}

// How late a scheduled post may still go out automatically.
export const MAX_LATENESS_MS = (): number => {
  const v = Number(process.env.HONK_MAX_LATENESS_MIN);
  return (Number.isFinite(v) && v > 0 ? v : 120) * 60_000;
};

export function schedulerStatus(now = Date.now()): { running: boolean; last: string | null } {
  const last = getMeta(HEARTBEAT_KEY);
  // Both are needed: after a quick restart the last beat is still fresh, but
  // the process that wrote it is gone.
  const fresh = !!last && now - new Date(last).getTime() < 3 * 60_000;
  return { running: fresh && alive(Number(getMeta(PID_KEY))), last };
}

export function schedulerWarning(): string {
  const s = schedulerStatus();
  return s.running ? '' : `⚠ The scheduler is not running (last seen: ${s.last ?? 'never'}), so scheduled posts will not go out and metrics are not collected. Start it with "npm run scheduler" in honk-server, or install autostart with "npm run autostart".`;
}
