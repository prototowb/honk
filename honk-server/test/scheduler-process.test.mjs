// The scheduler as a process: is it reported correctly, and does it end when it should?
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const home = mkdtempSync(join(tmpdir(), 'honk-sched-'));
process.env.HONK_DATA_DIR = join(home, 'data');
mkdirSync(join(home, '.claude'));

const { getMeta, setMeta, closeDb } = await import('../lib/db.js');
const { beat, schedulerStatus } = await import('../lib/heartbeat.js');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (cond, ms = 10_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 50))) if (cond()) return true;
  return false;
};

test('a fresh heartbeat only counts while its process is alive', async () => {
  beat();
  assert.equal(schedulerStatus().running, true);
  assert.equal(schedulerStatus(Date.now() + 10 * 60_000).running, false, 'old heartbeat');
  const gone = spawn(process.execPath, ['-e', '']);
  await new Promise(r => gone.on('exit', r));
  setMeta('scheduler_pid', String(gone.pid));
  assert.equal(schedulerStatus().running, false, 'heartbeat from before a restart');
});

for (const [how, stop] of [['the client disconnects', p => p.stdin.end()], ['it is killed', p => p.kill('SIGKILL')]])
  test(`start.js leaves no scheduler behind when ${how}`, async (t) => {
    setMeta('scheduler_pid', '0');
    const env = { ...process.env, HOME: home, USERPROFILE: home };
    const parent = spawn(process.execPath, ['--no-warnings', join(root, 'start.js')], { env, stdio: ['pipe', 'ignore', 'ignore'] });
    t.after(() => parent.kill());
    assert.ok(await until(() => Number(getMeta('scheduler_pid')) > 0), 'the scheduler started');
    const pid = Number(getMeta('scheduler_pid'));
    assert.notEqual(pid, parent.pid);
    stop(parent);
    assert.ok(await until(() => !alive(pid)), 'the scheduler ended too');
  });

test.after(() => closeDb());
