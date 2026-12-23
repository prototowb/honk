import { validate, checkPolicy } from './validate.js';
import * as brand from './brand.js';
import { extractMediaUrls, findAll } from './assets.js';
import type { ValidationResult, PolicyConfig } from './types.js';

export type WithNotes = ValidationResult & { notes?: string[] };

// Instagram's documented feed limits.
const IG_MIN_RATIO = 4 / 5, IG_MAX_RATIO = 1.91;

function mediaIssues(platform: string, content: Record<string, unknown>): { errors: string[]; notes: string[] } {
  const errors: string[] = [], notes: string[] = [];
  if (platform !== 'instagram') return { errors, notes };
  for (const a of findAll(extractMediaUrls(content))) {
    if (a.width && a.height) {
      const ratio = a.width / a.height;
      if (ratio < IG_MIN_RATIO - 0.005 || ratio > IG_MAX_RATIO + 0.005)
        errors.push(`Image ${a.width}×${a.height} doesn't fit an Instagram feed post (allowed: 4:5 to 1.91:1). Use a 1080×1350 or 1080×1080 template.`);
    }
    if (a.format && !['jpg', 'jpeg'].includes(a.format.toLowerCase()))
      notes.push(`Image ${a.id} is ${a.format.toUpperCase()}; Instagram documents JPEG only. Re-render it to avoid rejected uploads.`);
  }
  return { errors, notes: [...new Set(notes)] };
}

// "Is this content publishable for THIS account?": platform rules, registered
// media facts and the brand kit's policy. Runs at draft time and again inside
// publishAudited, so queued and scheduled posts are re-checked when they are sent.
//
// `account` is already resolved (lib/resolve-account.ts): '' means the default
// account and nothing else. It used to fall back to the active brand here, so a
// queued post was checked against whichever brand was active at send time (INIT-021).
export function validateWithPolicy(
  platform: string,
  content: Record<string, unknown>,
  account: string,
  { sponsored = false }: { sponsored?: boolean } = {},
): WithNotes {
  const v = validate(platform, content);
  const kit = brand.get(account);
  const policy = kit?.policy || {} as Partial<PolicyConfig>;
  const pol = checkPolicy(platform, content, policy, { sponsored });
  const media = mediaIssues(platform, content);
  const warnings = [...v.warnings, ...pol.warnings];
  if (account && !kit)
    warnings.push(`Account "${account}" has no brand profile, so no disclosure or content policy was checked.`);
  const errors = [...v.errors, ...media.errors, ...pol.errors];
  return { ...v, errors, warnings, notes: [...(pol.notes || []), ...media.notes], ok: errors.length === 0 };
}
