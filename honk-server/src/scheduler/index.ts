import { dirname, join }   from 'path';
import { fileURLToPath }   from 'url';
import { loadCredentials } from '../lib/load-env.js';

loadCredentials(join(dirname(fileURLToPath(import.meta.url)), '..'));

// Started by start.js: end with it, also when it is killed and can't clean up.
if (process.connected) process.once('disconnect', () => process.exit(0));

const { start } = await import('./scheduler.js');
start();
