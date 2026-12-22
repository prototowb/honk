// One answer to "which account is this?" (INIT-021).
//
// Before: look and policy came from the ACTIVE brand while credentials came from
// the DEFAULT account whenever `account` was omitted, so one brand's content
// could go out through another brand's page with no warning.
//
// Now: publishing always uses one account for content, policy and credentials.
// If a non-default brand is active, omitting `account` on a publish is refused
// instead of guessed. Pass 'default' to mean the default account explicitly.

import * as brand from './brand.js';
import { PLATFORM_SPECS } from './specs.js';
import { hasAll } from './env.js';

const isOmitted = (a: unknown): boolean => a === undefined || a === null || a === '';

export function normalizeAccount(account: unknown): string {
  const s = String(account ?? '').trim().toLowerCase();
  return s === 'default' ? '' : s;
}

// For drafting, previewing and reading: omitted means the active brand.
export function readAccount(account: unknown): string {
  return isOmitted(account) ? brand.getActive().toLowerCase() : normalizeAccount(account);
}

// For anything that sends or queues a post.
export function publishAccount(platform: string, account: unknown): string {
  if (isOmitted(account)) {
    const active = brand.getActive();
    if (active)
      throw new Error(`Which account? The active brand is "${active}", but no account was given. `
        + `Pass account:"${active}" to publish as that brand, or account:"default" for the default credentials.`);
    return '';
  }
  const name = normalizeAccount(account);
  const spec = PLATFORM_SPECS[platform];
  if (name && spec && !hasAll(spec.credentials, name) && !brand.get(name))
    throw new Error(`Unknown account "${name}": it has no brand profile and no ${spec.label} credentials (${name.toUpperCase()}__${spec.credentials[0]} …). Check the name with brand_voice(action:"list").`);
  return name;
}

export function accountLabel(account: string): string { return account || 'default'; }
