// Text measurement and fitting for the card composer.
//
// Widths come from Pango (sharp's `text` input), the engine librsvg uses to
// draw the final SVG, so what is measured is what gets rendered on whatever
// fonts the machine has. Text that does not fit at the smallest allowed size
// raises a TextFitError; nothing here shortens the copy.

import sharp from 'sharp';

export interface Face { family: string; weight: number; /** letter spacing in em */ tracking?: number }

export interface FitSpec {
  /** Variable name used in error messages. */
  field: string;
  face: Face;
  maxWidth: number;
  /** Space from the first line's cap top to the last line's baseline. */
  maxHeight: number;
  max: number;
  min: number;
  /** Baseline distance in em. */
  leading: number;
  maxLines?: number;
}

export interface FittedText {
  field: string;
  face: Face;
  size: number;
  /** `baseline` counts from the first line's cap top; `bearing` is the blank
   *  space the first glyph brings along, removed to align large type optically. */
  lines: Array<{ text: string; width: number; baseline: number; bearing: number }>;
  width: number;
  /** Cap top of the first line to baseline of the last. */
  height: number;
  /** How far glyphs may reach above the cap top (Ä) and below the baseline (g). */
  overshoot: number;
  descent: number;
}

export class TextFitError extends Error {
  constructor(readonly field: string, message: string) { super(message); this.name = 'TextFitError'; }
}

// Drops what XML 1.0 cannot carry (control characters, lone surrogates,
// noncharacters) and normalises line endings.
export function cleanText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFC')
    .replace(/\r\n?|\u2028|\u2029/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFE\uFFFF]|\p{Surrogate}/gu, '');
}

export function escapeXml(value: unknown): string {
  return cleanText(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// ── Measuring ────────────────────────────────────────────────────────────────

const REF = 200; // px; glyph widths scale linearly, so one reference size is enough
const CHUNK = 60;
const cache = new Map<string, Promise<{ width: number; height: number }>>();

function inkSize(text: string, face: Face): Promise<{ width: number; height: number }> {
  const key = `${face.family}|${face.weight}|${text}`;
  let hit = cache.get(key);
  if (!hit) {
    if (cache.size > 5000) cache.clear();
    const markup = `<span font_family="${escapeXml(face.family)}" weight="${face.weight}" size="${REF * 1024}">${escapeXml(text)}</span>`;
    hit = sharp({ text: { text: markup, rgba: true, dpi: 72 } }).metadata()
      .then(m => ({ width: m.width, height: m.height }));
    hit.catch(() => cache.delete(key));
    cache.set(key, hit);
  }
  return hit;
}

// Advance width in em. Pango reports ink, which ignores side bearings and edge
// spaces, so the text is measured between two H's and the H's subtracted.
export async function advance(text: string, face: Face): Promise<number> {
  if (!text) return 0;
  // Pango refuses surfaces wider than 32767 px, so long strings go in pieces.
  const chars = [...text];
  if (chars.length > CHUNK) {
    const pieces: string[] = [];
    for (let i = 0; i < chars.length; i += CHUNK) pieces.push(chars.slice(i, i + CHUNK).join(''));
    return (await Promise.all(pieces.map(p => advance(p, face)))).reduce((a, b) => a + b, 0);
  }
  const [with_, without] = await Promise.all([inkSize(`H${text}H`, face), inkSize('HH', face)]);
  return (with_.width - without.width) / REF + chars.length * (face.tracking ?? 0);
}

// Left side bearing in em, assuming H itself is symmetric. Negative values
// (the hook of a j) are left alone: the stem should align, not the hook.
async function bearing(text: string, face: Face): Promise<number> {
  const first = [...text][0];
  if (!first) return 0;
  const [pair, one, hh, h] = await Promise.all([inkSize(`H${first}`, face), inkSize(first, face), inkSize('HH', face), inkSize('H', face)]);
  const side = (hh.width - 2 * h.width) / 2;
  return Math.max(0, pair.width - h.width - side - one.width) / REF;
}

async function verticals(text: string, face: Face): Promise<{ cap: number; overshoot: number; descent: number }> {
  // Each distinct character once is enough for the vertical extremes.
  const distinct = [...new Set(text.replace(/\s/g, ''))];
  const pieces: string[] = [];
  for (let i = 0; i < distinct.length; i += CHUNK) pieces.push(distinct.slice(i, i + CHUNK).join(''));
  const [cap, low, ...all] = await Promise.all([inkSize('H', face), inkSize('Hgjp', face), ...pieces.map(p => inkSize(`Hgjp${p}`, face))]);
  const descent = (low.height - cap.height) / REF;
  return { cap: cap.height / REF, descent, overshoot: Math.max(0.03, ...all.map(a => (a.height - low.height) / REF)) };
}

// ── Line breaking ────────────────────────────────────────────────────────────

interface Token { text: string; width: number; space: boolean; /** added when a line ends here */ hyphen: boolean; /** mid-word break after this token */ inner: boolean }
type Paragraph = Token[];

// No-break spaces are deliberately not break opportunities.
const SPACES = /[^\S\u00A0\u202F\n]+/;
const CJK = /[\u3040-\u30FF\u3400-\u9FFF\uF900-\uFAFF]/;

function splitWord(word: string, allowInner: boolean): Array<{ text: string; hyphen: boolean; inner: boolean }> {
  const parts: Array<{ text: string; hyphen: boolean; inner: boolean }> = [];
  const chars = [...word];
  let current = '';
  chars.forEach((c, i) => {
    const last = i === chars.length - 1;
    if (c === '\u200B' || c === '\u00AD') {
      if (current && !last && (allowInner || c === '\u200B')) { parts.push({ text: current, hyphen: c === '\u00AD', inner: true }); current = ''; }
      return;
    }
    current += c;
    if (last) return;
    if (CJK.test(c) && CJK.test(chars[i + 1])) { parts.push({ text: current, hyphen: false, inner: false }); current = ''; }
    else if (allowInner && /[-/–—]/.test(c) && [...current].length > 2 && chars.length - i > 2) { parts.push({ text: current, hyphen: false, inner: true }); current = ''; }
  });
  if (current) parts.push({ text: current, hyphen: false, inner: false });
  return parts;
}

async function tokenize(text: string, face: Face, allowInner: boolean): Promise<Paragraph[]> {
  return Promise.all(text.split('\n').map(async line => {
    const parts = line.split(SPACES).filter(Boolean)
      .flatMap(word => splitWord(word, allowInner).map((p, i) => ({ ...p, space: i === 0 })));
    return Promise.all(parts.map(async p => ({ ...p, width: await advance(p.text, face) })));
  }));
}

const DANGLING = new Set(('a an the of to in on at for and or is are be by as if it we you your our with from but not no so than that '
  + 'der die das den dem ein eine und oder zu im in am an auf von mit für ist sind wie als bei nicht du dein deine es wir').split(' '));

function lineText(p: Paragraph, from: number, to: number): string {
  let out = '';
  for (let i = from; i < to; i++) out += (i > from && p[i].space ? ' ' : '') + p[i].text;
  return out + (p[to - 1].hyphen && to < p.length ? '-' : '');
}

// Breaks one paragraph into the fewest lines that fit `limit` (em), choosing
// the breaks that give even lines, no one-word last line and no dangling "the".
function breakParagraph(p: Paragraph, limit: number, space: number, hyphen: number, maxLines: number): string[] | null {
  const n = p.length;
  if (!n) return [''];
  if (p.some(t => t.width > limit)) return null;

  const width = (i: number, j: number) => {
    let w = p[j - 1].hyphen && j < n ? hyphen : 0;
    for (let k = i; k < j; k++) w += p[k].width + (k > i && p[k].space ? space : 0);
    return w;
  };
  let count = 1;
  for (let start = 0, j = 1; j <= n; j++)
    if (width(start, j) > limit) {
      if (j - 1 === start) return null;
      start = j - 1; j--;
      if (++count > maxLines) return null;
    }

  const penalty = (i: number, j: number, w: number): number => {
    let cost = ((limit - w) / limit) ** 2;
    const words = p.slice(i, j).filter((t, k) => k === 0 || t.space).length;
    if (j === n) return cost * 0.7 + (count > 1 && words === 1 && w < limit * 0.4 ? 0.5 : 0);
    const end = p[j - 1];
    if (end.inner) cost += 0.4;
    if (DANGLING.has(end.text.toLowerCase())) cost += 0.08;
    if (/[.!?:…]["”“']?$/.test(end.text)) cost -= 0.08;
    else if (/[,;]$/.test(end.text)) cost -= 0.03;
    if (words > 1 && j - i > 1 && /[.!?:]$/.test(p[j - 2].text)) cost += 0.12; // new sentence starts at the line's end
    return cost;
  };

  // best[l][j]: cheapest way to set the first j tokens in l lines
  const best = Array.from({ length: count + 1 }, () => new Array<number>(n + 1).fill(Infinity));
  const from = Array.from({ length: count + 1 }, () => new Array<number>(n + 1).fill(0));
  best[0][0] = 0;
  for (let l = 1; l <= count; l++)
    for (let j = l; j <= n; j++)
      for (let i = j - 1; i >= l - 1; i--) {
        const w = width(i, j);
        if (w > limit) break;
        const cost = best[l - 1][i] + penalty(i, j, w);
        if (cost < best[l][j]) { best[l][j] = cost; from[l][j] = i; }
      }
  if (!Number.isFinite(best[count][n])) return null;
  const lines: string[] = [];
  for (let l = count, j = n; l > 0; l--) { const i = from[l][j]; lines.unshift(lineText(p, i, j)); j = i; }
  return lines;
}

// ── Fitting ──────────────────────────────────────────────────────────────────

interface Prepared { paragraphs: Paragraph[]; space: number; hyphen: number; cap: number; overshoot: number; descent: number; leading: number }

async function prepare(text: string, spec: FitSpec, allowInner: boolean): Promise<Prepared> {
  const { face } = spec;
  const [paragraphs, space, hyphen, v] = await Promise.all([
    tokenize(text, face, allowInner), advance(' ', face), advance('-', face), verticals(text, face),
  ]);
  // Umlauts and accents on capitals need air under the line above's descenders.
  const leading = Math.max(spec.leading, v.cap + v.descent + v.overshoot * 0.8);
  return { paragraphs, space, hyphen, ...v, leading };
}

function setLines(p: Prepared, spec: FitSpec, size: number): FittedText | null {
  const limit = (spec.maxWidth * 0.995) / size;
  const lines: FittedText['lines'] = [];
  let y = p.cap * size;
  let first = true;
  let count = 0;
  const room = Math.min(spec.maxLines ?? Infinity, Math.floor((spec.maxHeight / size - p.cap) / p.leading + 1.001));
  for (const paragraph of p.paragraphs) {
    if (!paragraph.length) { y += p.leading * size * 0.5; continue; }
    const broken = breakParagraph(paragraph, limit, p.space, p.hyphen, room);
    if (!broken) return null;
    for (const text of broken) {
      if (!first) y += p.leading * size;
      first = false;
      count++;
      lines.push({ text, width: 0, baseline: y, bearing: 0 });
    }
  }
  if (spec.maxLines && count > spec.maxLines) return null;
  if (y > spec.maxHeight + 0.01) return null;
  return {
    field: spec.field, face: spec.face, size, lines, width: 0, height: y,
    overshoot: p.overshoot * size, descent: p.descent * size,
  };
}

function largest(p: Prepared, spec: FitSpec): FittedText | null {
  let lo = spec.min, hi = Math.max(spec.min, Math.floor(spec.max));
  let best = setLines(p, spec, lo);
  if (!best) return null;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const attempt = setLines(p, spec, mid);
    if (attempt) { best = attempt; lo = mid; } else hi = mid - 1;
  }
  return best;
}

// Blank lines at the edges go; runs of blank lines collapse to one.
function tidy(text: string): string {
  return text.split('\n').map(l => l.trim()).join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
}

export async function fitText(raw: string, spec: FitSpec): Promise<FittedText> {
  const text = tidy(cleanText(raw));
  let prepared = await prepare(text, spec, false);
  let best = largest(prepared, spec);
  // Explicit line breaks are the author's layout: keep exactly those lines
  // unless that would make the type much smaller.
  if (best && text.includes('\n')) {
    const own = { ...spec, maxLines: prepared.paragraphs.filter(p => p.length).length };
    const attempt = largest(prepared, own);
    if (attempt && attempt.size >= best.size * 0.55) { best = attempt; spec = own; }
  }
  // Breaking inside words (after a hyphen or slash, at a soft hyphen) is a last
  // resort: only when it is needed to fit, or buys clearly larger type.
  if (/[-/–—\u00AD]/.test(text) && (!best || best.size < spec.max * 0.6)) {
    const inner = await prepare(text, spec, true);
    const attempt = largest(inner, spec);
    if (attempt && (!best || attempt.size > best.size * 1.3)) { best = attempt; prepared = inner; }
  }
  // Token widths ignore kerning across spaces: measure the chosen lines whole.
  while (best) {
    for (const line of best.lines) {
      line.width   = await advance(line.text, spec.face) * best.size;
      line.bearing = await bearing(line.text, spec.face) * best.size;
    }
    best.width = Math.max(...best.lines.map(l => l.width));
    if (best.width <= spec.maxWidth) return best;
    best = best.size > spec.min ? largest(prepared, { ...spec, max: best.size - 1 }) : null;
  }
  throw await overflowError(text, spec);
}

async function overflowError(text: string, spec: FitSpec): Promise<TextFitError> {
  const length = [...text].length;
  const p = await prepare(text, spec, true);
  const limit = spec.maxWidth * 0.995 / spec.min;
  const wide = p.paragraphs.flat().find(t => t.width > limit);
  if (wide) {
    const chars = [...wide.text].length;
    const room = Math.max(1, Math.floor(chars * limit / wide.width));
    return new TextFitError(spec.field,
      `${spec.field} does not fit: "${wide.text.slice(0, 60)}" is ${chars} characters without a break, ${chars - room} too many for one line. `
      + `Use at most about ${room} characters per word, or add soft hyphens (U+00AD) where it may break.`);
  }
  // Longest run of leading words that still fits is the character budget.
  const words = [...text.matchAll(/\S+/g)].map(m => m.index + m[0].length);
  let lo = 0, hi = words.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const part = await prepare(text.slice(0, words[mid - 1]), spec, true);
    if (setLines(part, spec, spec.min)) lo = mid; else hi = mid - 1;
  }
  const fits = lo ? [...text.slice(0, words[lo - 1])].length : 0;
  const budget = fits > 20 ? Math.floor(fits / 5) * 5 : fits;
  return new TextFitError(spec.field,
    `${spec.field} is too long for this card: ${length} characters, about ${Math.max(1, length - fits)} too many at the smallest legible size. `
    + `Aim for ${budget} characters or fewer.`);
}
