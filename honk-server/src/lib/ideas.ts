// Ideas worth posting about, saved when they happen (INIT-026). Posts that only
// repeat the news have nothing of the author in them; this is where the author's
// own experience, results and opinions wait until a plan needs them.

import { randomUUID } from 'crypto';
import { all, one, run } from './db.js';

export type IdeaStatus = 'open' | 'used' | 'dropped';
export const IDEA_STATUSES: IdeaStatus[] = ['open', 'used', 'dropped'];
export interface Idea { id: string; account: string; text: string; source: string | null; status: IdeaStatus; campaign: string | null; created_at: string }

export function add(text: string, { account = '', source = null }: { account?: string; source?: string | null } = {}): Idea {
  if (!text.trim()) throw new Error('An idea needs text: what happened, or what you think, in a sentence or two.');
  const id = `i_${randomUUID().slice(0, 8)}`;
  run('INSERT INTO ideas(id, account, text, source, created_at) VALUES(?, ?, ?, ?, ?)', id, account, text.trim(), source || null, new Date().toISOString());
  return get(id);
}

export function get(id: string): Idea {
  const i = one<Idea>('SELECT * FROM ideas WHERE id = ?', id);
  if (!i) throw new Error(`Idea not found: ${id}`);
  return i;
}

export function list({ account, status }: { account?: string; status?: string } = {}): Idea[] {
  return all<Idea>('SELECT * FROM ideas WHERE account IS ifnull(?, account) AND status IS ifnull(?, status) ORDER BY created_at, id', account ?? null, status ?? null);
}

export function update(id: string, c: { text?: string; source?: string; status?: IdeaStatus; campaign?: string }): Idea {
  const i = get(id);
  if (c.status && !IDEA_STATUSES.includes(c.status)) throw new Error(`Unknown idea status "${c.status}". One of: ${IDEA_STATUSES.join(', ')}.`);
  if (c.text !== undefined && !c.text.trim()) throw new Error('An idea needs text. To get rid of it, set status "dropped".');
  run('UPDATE ideas SET text = ?, source = ?, status = ?, campaign = ? WHERE id = ?',
    c.text?.trim() ?? i.text, c.source ?? i.source, c.status ?? i.status, c.campaign ?? i.campaign, id);
  return get(id);
}

export const formatIdea = (i: Idea): string =>
  `[${i.id}] ${i.status}${i.campaign ? ` in "${i.campaign}"` : ''} | ${i.created_at.slice(0, 10)} | ${i.text}${i.source ? `\n    source: ${i.source}` : ''}`;
