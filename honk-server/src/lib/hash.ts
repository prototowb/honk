import { createHash } from 'crypto';

// Key order must not matter: { image_url, caption } and { caption, image_url }
// are the same post, and the duplicate guard has to see that.
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object')
    return Object.fromEntries(Object.entries(v as Record<string, unknown>)
      .filter(([, x]) => x !== undefined && x !== null && x !== '')
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, x]) => [k, canonical(x)]));
  return v ?? null;
}

// Short, stable fingerprint of post content for the audit trail. Lets you tell
// whether two records published the same thing without storing the payload.
export function hashContent(content: unknown): string {
  return createHash('sha256').update(JSON.stringify(canonical(content))).digest('hex').slice(0, 16);
}
