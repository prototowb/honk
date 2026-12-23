#!/usr/bin/env node
import { spawn }               from 'child_process';
import { openSync }             from 'fs';
import { dirname, join }        from 'path';
import { fileURLToPath }        from 'url';
import { homedir }              from 'os';

const __dir = dirname(fileURLToPath(import.meta.url));

const logPath = join(homedir(), '.claude', 'honk-scheduler.log');
const logFd   = openSync(logPath, 'a');

const scheduler = spawn(process.execPath, [join(__dir, 'scheduler', 'index.js')], {
  detached: false,
  stdio: ['ignore', logFd, logFd, 'ipc'],
});

scheduler.on('error', (err: Error) => {
  process.stderr.write(`[honk] scheduler failed to start: ${err.message}\n`);
});

// Don't let the child keep this process alive after the client disconnects, and
// don't leave it running on its own: such leftovers used to pile up. If this
// process is killed outright, the closed IPC channel tells the child to stop.
scheduler.unref();
scheduler.channel?.unref();
process.on('exit', () => { scheduler.kill(); });

await import('./run.js');
