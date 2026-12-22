// Start the scheduler at sign-in (INIT-022). Windows only: a small file in the
// user's own Startup folder. No admin rights, no service, and deleting that file
// undoes it.
//
//   node scheduler/autostart.js install | remove | status | run
import { spawn } from 'child_process';
import { existsSync, mkdirSync, openSync, rmSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { schedulerStatus } from '../lib/heartbeat.js';
const here = dirname(fileURLToPath(import.meta.url));
const self = fileURLToPath(import.meta.url);
const log = join(homedir(), '.claude', 'honk-scheduler.log');
const entry = join(process.env.APPDATA ?? '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'honk-scheduler.cmd');
// Start in the background, without a window, unless one is already running.
function launch() {
    if (schedulerStatus().running)
        return 'The scheduler is already running.';
    mkdirSync(dirname(log), { recursive: true });
    const fd = openSync(log, 'a');
    const child = spawn(process.execPath, ['--no-warnings', join(here, 'index.js')], { detached: true, windowsHide: true, stdio: ['ignore', fd, fd] });
    child.unref();
    return `Scheduler started (pid ${child.pid}). Log: ${log}`;
}
const command = process.argv[2] ?? 'status';
const windows = process.platform === 'win32' && !!process.env.APPDATA;
if (command === 'run') {
    console.log(launch());
}
else if (!windows) {
    console.log(`Autostart is only built in for Windows. Elsewhere, have your system run this at login:\n  ${process.execPath} ${join(here, 'index.js')}`);
}
else if (command === 'install') {
    writeFileSync(entry, `@echo off\r\nrem Starts the Honk scheduler at sign-in. Delete this file to stop that.\r\nstart "" /min "${process.execPath}" --no-warnings "${self}" run\r\n`);
    console.log(`Autostart installed: ${entry}\n${launch()}`);
}
else if (command === 'remove') {
    rmSync(entry, { force: true });
    console.log('Autostart removed. A scheduler that is already running keeps running until you sign out.');
}
else {
    const s = schedulerStatus();
    console.log(`Autostart: ${existsSync(entry) ? `installed (${entry})` : 'not installed'}\nScheduler: ${s.running ? 'running' : 'not running'} (last seen: ${s.last ?? 'never'})`);
}
