#!/usr/bin/env node
import { dirname }         from 'path';
import { fileURLToPath }   from 'url';
import { loadCredentials } from './lib/load-env.js';

const found = loadCredentials(dirname(fileURLToPath(import.meta.url)));
process.stderr.write(found
  ? `[honk] Loaded ${found.count} credential(s) from: ${found.path}\n`
  : '[honk] No .env file found — relying on inherited environment.\n');

await import('./index.js');
