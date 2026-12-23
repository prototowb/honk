// Load credentials from the first env file found. Shared by the server and the
// scheduler, which used to carry two copies of this.
//   1. ~/.claude/honk.env   stable, survives reinstalls
//   2. ~/.claude/spmc.env   legacy name
//   3. .env in the package  local development
import { existsSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
function loadFile(path) {
    if (!existsSync(path))
        return 0;
    let count = 0;
    for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
        const t = line.trim();
        const eq = t.indexOf('=');
        if (!t || t.startsWith('#') || eq === -1)
            continue;
        const value = t.slice(eq + 1).trim();
        const quoted = /^(["'])(.*)\1$/.exec(value);
        process.env[t.slice(0, eq).trim()] = quoted ? quoted[2] : value;
        count++;
    }
    return count;
}
export function loadCredentials(packageDir) {
    for (const path of [join(homedir(), '.claude', 'honk.env'), join(homedir(), '.claude', 'spmc.env'), join(packageDir, '.env')]) {
        const count = loadFile(path);
        if (count)
            return { path, count };
    }
    return null;
}
