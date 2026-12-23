// Card layouts. Each layout turns template metadata + variables into one SVG
// string plus the list of boxes it used, so tests can check the geometry that
// is actually drawn. Vertical positions are cap tops and baselines, never line
// boxes: that is what makes the spacing look even.

import { contrast, ensureContrast, inkFor, mix, toHex, worstContrast } from './color.js';
import { cleanText, escapeXml, fitText, advance, TextFitError, type Face, type FittedText } from './text.js';

export interface TemplateMeta {
  id: string;
  name?: string;
  description?: string;
  kind: string;
  dimensions: { width: number; height: number };
  platforms?: string[];
  /** Outer margin in px. */
  margin: number;
  /** Extra room kept free of content at the top/bottom (story UI). */
  safe?: { top: number; bottom: number };
  /** Largest and smallest type size in px per role. */
  layout: Record<string, { max: number; min: number }>;
  variables: Array<{ id: string; label?: string; type?: string; required?: boolean; default?: string }>;
}

export interface LoadedImage { data: Buffer; width: number; height: number }
export interface CardImages { icon?: LoadedImage | null; logo?: LoadedImage | null; backdrop?: boolean }

export interface Box { role: string; x: number; y: number; width: number; height: number }
export interface TextBlock extends Box {
  lines: string[];
  size: number;
  color: string;
  /** Possible colours directly behind the text (several over a photo). */
  grounds: string[];
  /** This block's own SVG markup, already positioned on the card. */
  svg: string;
}
export interface CardLayout {
  width: number;
  height: number;
  background: string;
  svg: string;
  texts: TextBlock[];
  images: Box[];
  warnings: string[];
}

// Every stack ends in fonts that exist on plain Windows, macOS and Linux
// installs; the bare generic is not enough, fontconfig may map it to anything.
const FALLBACK = 'Helvetica Neue,Arial,Liberation Sans,DejaVu Sans,sans-serif';
const DISPLAY:  Face = { family: `Bahnschrift,DIN Alternate,${FALLBACK}`, weight: 700, tracking: -0.02 };
const TEXT:     Face = { family: `Segoe UI,${FALLBACK}`, weight: 400 };
const STRONG:   Face = { family: `Segoe UI,${FALLBACK}`, weight: 600 };
const MONO:     Face = { family: 'Cascadia Mono,Consolas,Menlo,DejaVu Sans Mono,Liberation Mono,monospace', weight: 400 };

const SCRIM = 0.72;      // backdrop photo: how much of it the background colour covers
const EDGE  = 14;        // accent/progress strip along the bottom edge

interface Ground { fill: string; worst: string[]; accent?: boolean }
interface Tone { heading: string; body: string; muted: string; accent: string }
interface Palette { bg: string; surface: string; accent: string; heading: string; body: string }

const r = (n: number): number => Math.round(n * 100) / 100;

class Card {
  readonly W: number;
  readonly H: number;
  readonly M: number;
  readonly texts: TextBlock[] = [];
  readonly images: Box[] = [];
  readonly warnings: string[] = [];
  private readonly parts: string[] = [];
  readonly bg: Ground;
  readonly surface: Ground;
  readonly accent: Ground;
  /** Colour of the decorative rings: always close to the background. */
  readonly ring: Ground;

  constructor(readonly meta: TemplateMeta, readonly vars: Record<string, unknown>, readonly pictures: CardImages,
              readonly palette: Palette, private readonly explicit: { heading: boolean; body: boolean }) {
    this.W = meta.dimensions.width;
    this.H = meta.dimensions.height;
    this.M = meta.margin;
    const over = (fill: string, cover: number) =>
      pictures.backdrop ? [mix(fill, '#ffffff', 1 - cover), mix(fill, '#000000', 1 - cover)] : [fill];
    this.bg      = { fill: palette.bg, worst: over(palette.bg, SCRIM) };
    this.surface = { fill: palette.surface, worst: [palette.surface] };
    this.accent  = { fill: palette.accent, worst: [palette.accent], accent: true };
    this.ring    = pictures.backdrop ? this.bg : ringOn(palette.bg, contrast(palette.bg, palette.surface) < 1.6 ? palette.surface : undefined);
  }

  get top(): number    { return this.meta.safe?.top ?? this.M; }
  get bottom(): number { return this.H - (this.meta.safe?.bottom ?? this.M); }
  get inner(): number  { return this.W - 2 * this.M; }

  // Text of a variable, '' when it has nothing visible in it.
  text(id: string): string {
    const text = cleanText(this.vars[id]).trim();
    return /[^\s\u00AD\u200B-\u200F\u2060\uFE0F]/.test(text) ? text : '';
  }

  // First non-empty variable of several accepted names.
  pick(...ids: string[]): { field: string; text: string } {
    for (const id of ids) { const text = this.text(id); if (text) return { field: id, text }; }
    return { field: ids[0], text: '' };
  }

  need(...ids: string[]): { field: string; text: string } {
    const found = this.pick(...ids);
    if (!found.text) throw new Error(`${ids[0]} is required for the ${this.meta.id} template.`);
    return found;
  }

  range(role: string): { max: number; min: number } {
    const range = this.meta.layout[role];
    if (!range) throw new Error(`Template ${this.meta.id} defines no layout.${role}.`);
    return range;
  }

  warn(message: string): void { if (!this.warnings.includes(message)) this.warnings.push(message); }

  // Text colours for a given ground. A colour the caller set explicitly is kept
  // (with a warning below 4.5:1) unless it would be plainly unreadable.
  tone(...grounds: Ground[]): Tone {
    const worst = grounds.flatMap(g => g.worst);
    const base  = grounds[0];
    if (base.accent) {
      const heading = ensureContrast(contrast(this.palette.bg, base.fill) >= contrast(this.palette.heading, base.fill) ? this.palette.bg : this.palette.heading, worst);
      const soft = ensureContrast(mix(heading, base.fill, 0.18), worst);
      return { heading, body: soft, muted: soft, accent: heading };
    }
    const derived = readable(worst);
    const choose = (id: 'heading' | 'body', fallback: string): string => {
      const wanted = this.palette[id];
      const ratio  = worstContrast(wanted, worst);
      if (ratio >= 4.5) return wanted;
      if (!this.explicit[id]) return fallback;
      const says = `${id}_color ${wanted} has only ${ratio.toFixed(1)}:1 contrast on ${base.fill}`;
      if (ratio >= 3) { this.warn(`${says} (4.5:1 recommended).`); return wanted; }
      this.warn(`${says}; used ${fallback} instead.`);
      return fallback;
    };
    return {
      heading: choose('heading', derived.text),
      body:    choose('body', derived.body),
      muted:   derived.muted,
      accent:  ensureContrast(this.palette.accent, worst),
    };
  }

  draw(svg: string): void { this.parts.push(svg); }

  rect(x: number, y: number, width: number, height: number, fill: string, rx = 0, opacity = 1): void {
    this.draw(`<rect x="${r(x)}" y="${r(y)}" width="${r(width)}" height="${r(height)}"${rx ? ` rx="${rx}"` : ''} fill="${fill}"${opacity < 1 ? ` fill-opacity="${opacity}"` : ''}/>`);
  }

  // Full-bleed base in the given ground; lets the backdrop photo shine through.
  base(ground: Ground): void { this.rect(0, 0, this.W, this.H, ground.fill, 0, this.pictures.backdrop ? SCRIM : 1); }

  // Quiet concentric rings, the one decorative element of the system.
  // Left out over a photo, which brings its own texture.
  rings(cx: number, cy: number, radii: number[], color: string, stroke: number): void {
    if (this.pictures.backdrop) return;
    for (const radius of radii)
      this.draw(`<circle cx="${r(cx)}" cy="${r(cy)}" r="${r(radius)}" fill="none" stroke="${color}" stroke-width="${stroke}"/>`);
  }

  arrow(cx: number, cy: number, size: number, color: string, stroke: number): void {
    const h = size / 2;
    this.draw(`<path d="M${r(cx - h)} ${r(cy)}H${r(cx + h)}M${r(cx + h * 0.15)} ${r(cy - h * 0.8)}L${r(cx + h)} ${r(cy)}L${r(cx + h * 0.15)} ${r(cy + h * 0.8)}" `
      + `fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/>`);
  }

  // Places fitted text with its first cap top at `top`; returns the last baseline.
  put(role: string, t: FittedText, x: number, top: number, maxWidth: number, color: string, grounds: Ground[], anchor: 'start' | 'middle' | 'end' = 'start'): number {
    const tx = anchor === 'start' ? x : anchor === 'middle' ? x + maxWidth / 2 : x + maxWidth;
    // librsvg adds the tracking after every glyph; undo the trailing one so
    // centred and right-aligned text sits exactly on its edge.
    const tracking = (t.face.tracking ?? 0) * t.size;
    const dx = anchor === 'start' ? 0 : anchor === 'middle' ? tracking / 2 : tracking;
    const svg = t.lines.map(l =>
      `<text x="${r(tx + dx - (anchor === 'start' ? l.bearing : 0))}" y="${r(top + l.baseline)}" font-family="${escapeXml(t.face.family)}" font-weight="${t.face.weight}" font-size="${t.size}"`
      + `${tracking ? ` letter-spacing="${r(tracking)}"` : ''}${anchor === 'start' ? '' : ` text-anchor="${anchor}"`} fill="${color}" xml:space="preserve">${escapeXml(l.text)}</text>`).join('');
    this.draw(svg);
    this.texts.push({
      role, x, y: top - t.overshoot, width: maxWidth, height: t.height + t.overshoot + t.descent,
      lines: t.lines.map(l => l.text), size: t.size, color, grounds: grounds.flatMap(g => g.worst), svg,
    });
    return top + t.height;
  }

  image(role: string, img: LoadedImage, x: number, y: number, width: number, height: number, round: boolean): void {
    const id = `clip-${role}`;
    const clip = round ? `<clipPath id="${id}"><circle cx="${r(x + width / 2)}" cy="${r(y + height / 2)}" r="${r(width / 2)}"/></clipPath>` : '';
    this.draw(`${clip}<image href="data:image/png;base64,${img.data.toString('base64')}" x="${r(x)}" y="${r(y)}" width="${r(width)}" height="${r(height)}"${round ? ` clip-path="url(#${id})"` : ''}/>`);
    this.images.push({ role, x, y, width, height });
  }

  finish(): CardLayout {
    return {
      width: this.W, height: this.H, background: this.palette.bg, texts: this.texts, images: this.images, warnings: this.warnings,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${this.W}" height="${this.H}" viewBox="0 0 ${this.W} ${this.H}">${this.parts.join('')}</svg>`,
    };
  }
}

// ── Colours ──────────────────────────────────────────────────────────────────

// Heading, body and muted text that all reach 4.5:1 on every given ground.
export function readable(grounds: string[]): { text: string; body: string; muted: string } {
  const set = inkFor(grounds) === '#ffffff'
    ? { text: '#ffffff', body: '#cdd8ec', muted: '#8b98b4' }
    : { text: '#0b1020', body: '#36425c', muted: '#5d6a86' };
  return {
    text:  ensureContrast(set.text, grounds),
    body:  ensureContrast(set.body, grounds),
    muted: ensureContrast(set.muted, grounds),
  };
}

// Ring colour for a plain background: `wanted` or a slight tint, but never one
// that would push text on it under the contrast floor.
function ringOn(fill: string, wanted?: string): Ground {
  const ink = inkFor([fill]);
  const options = [...(wanted ? [wanted] : []), mix(fill, ink, 0.07), mix(fill, ink === '#ffffff' ? '#000000' : '#ffffff', 0.07)];
  const color = options.find(c => contrast(ink, c) >= 4.6) ?? fill;
  return { fill: color, worst: [color] };
}

// ── Shared pieces ────────────────────────────────────────────────────────────

const ROW = 64; // footer row height

interface FooterOptions { ground: Ground; /** second colour the footer may sit on */ over?: Ground; handle?: boolean; arrow?: boolean; bottom?: number }

// Source line plus a row with icon + handle on the left and page/logo/arrow on
// the right. Missing pieces take no space. Returns the top of what was drawn,
// or null when there was nothing to draw.
async function footer(card: Card, { ground, over = ground, handle: withHandle = true, arrow = false, bottom = card.bottom }: FooterOptions): Promise<number | null> {
  const grounds = [ground, over];
  const tone = card.tone(...grounds);
  const { icon, logo } = card.pictures;
  const handle = withHandle ? card.text('handle') : '';
  const page = card.text('page');
  const source = card.text('source');
  const mid = bottom - ROW / 2;
  const hasRow = Boolean((withHandle && icon) || handle || page || logo || arrow);

  let left = card.M;
  let right = card.W - card.M;
  if (arrow) {
    const radius = ROW / 2 + 12;
    card.draw(`<circle cx="${r(right - radius)}" cy="${r(mid)}" r="${radius}" fill="${card.palette.accent}"/>`);
    card.arrow(right - radius, mid, 40, card.tone(card.accent).heading, 7);
    right -= radius * 2 + 32;
  }
  if (logo) {
    const scale = Math.min(1, (card.W * 0.16) / logo.width, ROW / logo.height);
    const w = logo.width * scale, h = logo.height * scale;
    card.image('logo', logo, right - w, mid - h / 2, w, h, false);
    right -= w + 32;
  }
  if (page) {
    const t = await fitText(page, { field: 'page', face: STRONG, maxWidth: 180, maxHeight: ROW, max: 32, min: 26, leading: 1.2, maxLines: 1 });
    card.put('page', t, right - t.width, mid - t.height / 2, t.width, tone.muted, grounds, 'end');
    right -= t.width + 32;
  }
  if (withHandle && icon) {
    card.image('icon', icon, left, mid - ROW / 2, ROW, ROW, true);
    left += ROW + 20;
  }
  if (handle) {
    const t = await fitText(handle, { field: 'handle', face: STRONG, maxWidth: right - left, maxHeight: ROW, max: 36, min: 26, leading: 1.2, maxLines: 1 });
    card.put('handle', t, left, mid - t.height / 2, right - left, tone.heading, grounds);
  }
  let top = hasRow ? bottom - ROW : bottom;
  if (source && hasRow && left === card.M && !handle) {
    // Nothing on the left of the row: the source line goes there.
    const t = await fitText(source, { field: 'source', face: TEXT, maxWidth: right - left, maxHeight: ROW, max: 28, min: 24, leading: 1.3, maxLines: 2 });
    card.put('source', t, left, mid - t.height / 2, right - left, tone.muted, grounds);
  } else if (source) {
    const t = await fitText(source, { field: 'source', face: TEXT, maxWidth: card.inner, maxHeight: 80, max: 28, min: 24, leading: 1.35, maxLines: 2 });
    top -= t.height + (hasRow ? 36 : 0);
    card.put('source', t, card.M, top, card.inner, tone.muted, grounds);
  }
  return hasRow || source ? top : null;
}

// Accent strip on the bottom edge. With a page like "2/7" it becomes a
// progress bar for the carousel.
function edge(card: Card, ground: Ground): void {
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(card.text('page'));
  const color = ground.accent ? card.tone(ground).heading : card.palette.accent;
  const y = card.H - EDGE;
  if (m && Number(m[2]) > 0) {
    card.rect(0, y, card.W, EDGE, mix(ground.fill, color, 0.2));
    card.rect(0, y, card.W * Math.min(1, Number(m[1]) / Number(m[2])), EDGE, color);
  } else card.rect(0, y, card.W, EDGE, color);
}

// Small label above a headline. Returns the fitted text, or null without one.
async function kicker(card: Card, maxWidth = card.inner): Promise<FittedText | null> {
  const text = card.text('kicker');
  return text ? fitText(text, { field: 'kicker', face: STRONG, maxWidth, maxHeight: 60, max: 42, min: 28, leading: 1.2, maxLines: 1 }) : null;
}

interface Slot { field: string; text: string; face: Face; max: number; min: number; leading: number; maxWidth: number }

interface Pair { head: FittedText; body: FittedText | null; /** headline baseline to body cap top */ gap: number; height: number }

// Fits a headline and an optional body into one shared height. The body may
// take `share` of it; within that it gives way until the headline has clearly
// larger type. The gap clears the headline's descenders. Without a body,
// `below` is the room under the last baseline; deeper descenders shrink the type.
async function pair(head: Slot, body: Slot | null, height: number, space: number, share: number, below = Infinity): Promise<Pair> {
  const fit = (slot: Slot, maxHeight: number, max = slot.max) => fitText(slot.text, { ...slot, maxHeight, max });
  if (!body) {
    let h = await fit(head, height);
    if (h.descent > below) h = await fit(head, height - (h.descent - below));
    return { head: h, body: null, gap: 0, height: h.height };
  }
  let max = body.max;
  for (;;) {
    const b = await fit(body, (height - space) * share, max);
    try {
      const rest = height - space - b.height;
      let h = await fit(head, rest);
      if (h.height + h.descent > rest) h = await fit(head, rest - h.descent);
      if (h.size >= Math.min(head.max, b.size * 2) || b.size <= body.min) {
        const gap = space + h.descent;
        return { head: h, body: b, gap, height: h.height + gap + b.height };
      }
    } catch (e) {
      if (!(e instanceof TextFitError) || b.size <= body.min) throw e;
    }
    max = Math.max(body.min, b.size - 2);
  }
}

function slot(card: Card, role: string, value: { field: string; text: string }, face: Face, leading: number, maxWidth = card.inner): Slot {
  return { ...value, ...card.range(role), face, leading, maxWidth };
}

// ── Layouts ──────────────────────────────────────────────────────────────────

type Layout = (card: Card) => Promise<void>;

// square-dark, square-tall, story-dark, banner-wide: brand row on top, a
// headline as large as the space allows, body copy on a full-bleed band.
const editorial: Layout = async card => {
  const headline = card.need('headline');
  const subtext  = card.pick('subtext');
  const compact  = card.H < 800;
  const pad      = compact ? 40 : 64;
  const tone     = card.tone(card.bg, card.ring);
  const bandTone = card.tone(card.surface);
  card.base(card.bg);

  // Brand row: icon or accent mark, then the handle.
  let y = card.top;
  const handle = card.text('handle');
  const { icon } = card.pictures;
  if (!compact) {
    const radius = card.W * 0.2;
    card.rings(card.W - card.M * 0.4, card.top * 0.6, [radius, radius * 1.65, radius * 2.3], card.ring.fill, radius * 0.3);
  }
  if (handle || icon) {
    let x = card.M;
    if (icon) { card.image('icon', icon, x, y, ROW, ROW, true); x += ROW + 20; }
    else { card.rect(x, y + (ROW - 28) / 2, 28, 28, card.palette.accent, 6); x += 28 + 18; }
    if (handle) {
      const t = await fitText(handle, { field: 'handle', face: STRONG, maxWidth: card.W - card.M - x, maxHeight: ROW, max: 36, min: 26, leading: 1.2, maxLines: 1 });
      card.put('handle', t, x, y + (ROW - t.height) / 2, card.W - card.M - x, tone.heading, [card.bg, card.ring]);
    }
    y += ROW + (compact ? 44 : 56);
  }

  // The footer pieces decide how low the band reaches, so measure them on a
  // scratch card before drawing anything over the band.
  const scratch = new Card(card.meta, card.vars, card.pictures, card.palette, { heading: false, body: false });
  const floor = card.meta.safe ? card.bottom : card.H - Math.min(card.M, compact ? 48 : 72);
  const footTop = await footer(scratch, { ground: card.surface, handle: false, bottom: floor });

  const eyebrow = await kicker(card);
  const eyebrowHeight = eyebrow ? eyebrow.height + (compact ? 36 : 44) : 0;
  const hasBand = Boolean(subtext.text || footTop !== null);
  const contentBottom = footTop === null ? floor : footTop - (compact ? 28 : 44);
  // Everything between the brand row and the band's lower edge is shared by
  // the headline, the band's padding and the body copy.
  const reserved = eyebrowHeight + (hasBand ? pad : 0);
  // Above the band (or the bottom edge) the headline's descenders need room too.
  const textGap = pad + (compact ? 14 : 24);
  const under = hasBand ? textGap : textGap * 0.85;
  const { head, body } = await pair(
    slot(card, 'headline', headline, DISPLAY, 1.06),
    subtext.text ? slot(card, 'body', subtext, TEXT, 1.4) : null,
    (subtext.text ? contentBottom : (footTop === null ? floor : footTop - pad) - (hasBand ? textGap - pad : under)) - y - reserved, textGap, 0.45, under);

  const bandTop = body ? contentBottom - body.height - pad : footTop !== null ? footTop - pad : card.H;
  if (hasBand) {
    card.rect(0, bandTop, card.W, card.H - bandTop, card.surface.fill);
    if (body) card.put(subtext.field, body, card.M, bandTop + pad, card.inner, bandTone.body, [card.surface]);
    await footer(card, { ground: card.surface, handle: false, bottom: floor });
  }
  // Fonts differ in how deep a g reaches: never past the band or the safe area.
  const headTop = (hasBand ? bandTop : floor) - Math.max(under, head.descent + 2) - head.height;
  card.put(headline.field, head, card.M, headTop, card.inner, tone.heading, [card.bg, card.ring]);
  if (eyebrow) card.put('kicker', eyebrow, card.M, headTop - eyebrowHeight, card.inner, tone.accent, [card.bg, card.ring]);
  edge(card, hasBand ? card.surface : card.bg);
};

// square-news: label tag, headline, longer body, account footer.
const news: Layout = async card => {
  const headline = card.need('headline');
  const subtext  = card.pick('subtext');
  const tone     = card.tone(card.bg);
  card.base(card.bg);

  const floor = card.H - 56;
  const scratch = new Card(card.meta, card.vars, card.pictures, card.palette, { heading: false, body: false });
  const footTop = await footer(scratch, { ground: card.surface, bottom: floor });
  const bandTop = footTop === null ? card.H - card.M : footTop - 40;

  let y = card.top;
  const tag = await kicker(card, card.inner - 48);
  if (tag) {
    const height = tag.height + 40;
    card.rect(card.M, y, tag.width + 48, height, card.palette.accent, 8);
    card.put('kicker', tag, card.M + 24, y + 20, tag.width, card.tone(card.accent).heading, [card.accent]);
    y += height + 56;
  }
  if (!subtext.text) {
    const radius = card.W * 0.2;
    card.rings(card.W - card.M * 0.4, card.top * 0.6, [radius, radius * 1.65, radius * 2.3], card.ring.fill, radius * 0.3);
  }
  const bottom = footTop === null ? bandTop - 24 : bandTop - 72;
  const { head, body, gap: minGap, height } = await pair(
    slot(card, 'headline', headline, DISPLAY, 1.06),
    subtext.text ? slot(card, 'body', subtext, TEXT, 1.4) : null,
    bottom - y, 40, 0.55);
  // Spare height opens the gap between headline and body a little; the rest
  // stays above the headline, as on the other cards.
  const gap = body ? minGap + Math.min(32, (bottom - y - height) / 2) : 0;
  const headTop = bottom - (body ? body.height + gap : 0) - head.height;
  card.put(headline.field, head, card.M, headTop, card.inner, tone.heading, [card.bg]);
  if (body) card.put(subtext.field, body, card.M, headTop + head.height + gap, card.inner, tone.body, [card.bg]);
  if (footTop !== null) {
    card.rect(0, bandTop, card.W, card.H - bandTop, card.surface.fill);
    await footer(card, { ground: card.surface, bottom: floor });
  }
  edge(card, footTop === null ? card.bg : card.surface);
};

// cover: the hook, as large as possible, and an arrow that says "keep going".
const cover: Layout = async card => {
  const headline = card.need('headline');
  const subtext  = card.pick('subtext');
  const tone     = card.tone(card.bg, card.ring);
  card.base(card.bg);
  const radius = card.W * 0.26;
  card.rings(card.W, card.H, [radius, radius * 1.6, radius * 2.2, radius * 2.8], card.ring.fill, radius * 0.28);

  const footTop = (await footer(card, { ground: card.bg, over: card.ring, arrow: true }))!;
  const bottom = footTop - 72;
  const eyebrow = await kicker(card);
  const top = card.top + (eyebrow ? eyebrow.height + 64 : 0);
  if (eyebrow) card.put('kicker', eyebrow, card.M, card.top, card.inner, tone.accent, [card.bg]);

  const { head, body, gap } = await pair(
    slot(card, 'headline', headline, DISPLAY, 1.04),
    subtext.text ? slot(card, 'body', subtext, TEXT, 1.4) : null,
    bottom - top, 44, 0.35);
  card.put(headline.field, head, card.M, top, card.inner, tone.heading, [card.bg, card.ring]);
  if (body) card.put(subtext.field, body, card.M, top + head.height + gap, card.inner, tone.body, [card.bg, card.ring]);
  edge(card, card.bg);
};

// stat: one number on a full accent field, what it means below.
const stat: Layout = async card => {
  const number  = card.need('stat');
  const label   = card.need('label', 'headline');
  const context = card.pick('context', 'subtext');
  const tone    = card.tone(card.bg);
  const onAccent = card.tone(card.accent);
  card.base(card.bg);

  const footTop = await footer(card, { ground: card.bg });
  const bottom  = footTop === null ? card.bottom - 24 : footTop - 64;
  const eyebrow = await kicker(card);
  const pad = 72;
  const big = await fitText(number.text, { ...number, ...card.range('stat'), face: DISPLAY, maxWidth: card.inner, maxHeight: card.H * 0.4, leading: 1, maxLines: 1 });
  const minField = card.top + (eyebrow ? eyebrow.height + pad : 0) + big.height + pad;
  const { head, body, gap, height } = await pair(
    slot(card, 'label', label, DISPLAY, 1.08),
    context.text ? slot(card, 'context', context, TEXT, 1.4) : null,
    bottom - minField - pad, 36, 0.55);
  // The field takes whatever height the copy below leaves over.
  const headTop = bottom - height;
  const field = headTop - pad;
  card.rect(0, 0, card.W, field, card.accent.fill);
  // Rings in the free top right corner, kept clear of the number.
  const above = field - pad - big.height - card.top;
  if (above > 200) {
    const radius = card.W * 0.12;
    card.rings(card.W, 0, [radius, radius * 1.65, radius * 2.3].filter(q => q + radius * 0.15 < above + card.top), ringOn(card.accent.fill).fill, radius * 0.3);
  }
  const lift = Math.max(0, above - (eyebrow ? eyebrow.height + pad : 0)) * 0.3;
  if (eyebrow) card.put('kicker', eyebrow, card.M, card.top, card.inner, onAccent.heading, [card.accent]);
  card.put(number.field, big, card.M, field - pad - lift - big.height, card.inner, onAccent.heading, [card.accent]);
  card.put(label.field, head, card.M, headTop, card.inner, tone.heading, [card.bg]);
  if (body) card.put(context.field, body, card.M, headTop + head.height + gap, card.inner, tone.body, [card.bg]);
  edge(card, card.bg);
};

function itemList(value: unknown): string[] {
  const list = Array.isArray(value) ? value : cleanText(value).split('\n');
  return list.map(v => cleanText(v).replace(/\s+/g, ' ').trim()).filter(Boolean);
}

// list: title and 2–5 numbered rows that share the height evenly.
const list: Layout = async card => {
  const title = card.need('headline', 'title');
  const items = itemList(card.vars.items);
  if (items.length < 2 || items.length > 5) throw new Error(`items needs 2 to 5 entries, got ${items.length}.`);
  const tone = card.tone(card.bg);
  card.base(card.bg);

  const footTop = await footer(card, { ground: card.bg });
  const bottom  = footTop === null ? card.bottom : footTop - 48;
  const eyebrow = await kicker(card);
  let y = card.top;
  if (eyebrow) y = card.put('kicker', eyebrow, card.M, y, card.inner, tone.accent, [card.bg]) + 48;

  const head = await fitText(title.text, { ...title, ...card.range('headline'), face: DISPLAY, maxWidth: card.inner, maxHeight: (bottom - y) * (items.length > 3 ? 0.3 : 0.36), leading: 1.06 });
  card.put(title.field, head, card.M, y, card.inner, tone.heading, [card.bg]);
  y += head.height + 64;

  const range  = card.range('item');
  const indent = 116;
  const width  = card.inner - indent;
  const minPad = 64;
  const room   = bottom - y - minPad * items.length;
  // One size for all rows: the largest at which every item fits.
  const fitAll = (max: number, maxLines?: number) => Promise.all(items.map((text, i) => fitText(text, {
    field: `items[${i + 1}]`, face: STRONG, maxWidth: width, maxHeight: Infinity, max, min: range.min, leading: 1.25, maxLines,
  })));
  const total = (rows: FittedText[]) => rows.reduce((sum, t) => sum + t.height, 0);
  let size = range.max;
  let fitted: FittedText[];
  for (;;) {
    fitted = await fitAll(size);
    const smallest = Math.min(...fitted.map(t => t.size));
    if (smallest === size && total(fitted) <= room) break;
    if (size <= range.min) {
      const chars = items.reduce((sum, t) => sum + [...t].length, 0);
      const budget = Math.max(5, Math.floor(chars * room / total(fitted) / items.length / 5) * 5);
      throw new TextFitError('items', `items are too long for this card: ${chars} characters in ${items.length} items, about ${Math.max(1, chars - budget * items.length)} too many. Aim for ${budget} characters or fewer per item.`);
    }
    size = Math.max(range.min, Math.min(smallest, size - 2));
  }
  // Slightly smaller type is worth it when it puts every item on one line.
  try {
    const single = Math.min(...(await fitAll(size, 1)).map(t => t.size));
    if (single >= size * 0.75) { size = single; fitted = await fitAll(size, 1); }
  } catch (e) {
    if (!(e instanceof TextFitError)) throw e;
  }
  const pad  = (bottom - y - total(fitted)) / items.length;
  const rule = mix(card.bg.fill, tone.heading, 0.18);
  let rowTop = y;
  for (const [i, t] of fitted.entries()) {
    const row = t.height + pad;
    card.rect(card.M, rowTop, card.inner, 3, rule);
    const number = await fitText(String(i + 1), { field: `items[${i + 1}]`, face: DISPLAY, maxWidth: indent - 16, maxHeight: row, max: Math.min(96, size * 1.6), min: 20, leading: 1, maxLines: 1 });
    const middle = rowTop + 3 + (row - 3) / 2;
    card.put('number', number, card.M, middle - number.height / 2, indent - 16, tone.accent, [card.bg]);
    card.put(t.field, t, card.M + indent, middle - t.height / 2, width, tone.heading, [card.bg]);
    rowTop += row;
  }
  edge(card, card.bg);
};

// quote: a take in large type, attribution on the band.
const quote: Layout = async card => {
  const text = card.need('quote', 'headline');
  const who  = card.pick('attribution');
  const tone = card.tone(card.bg);
  const bandTone = card.tone(card.surface);
  card.base(card.bg);

  const floor = card.H - 72;
  const scratch = new Card(card.meta, card.vars, card.pictures, card.palette, { heading: false, body: false });
  const footTop = await footer(scratch, { ground: card.surface, bottom: floor });
  const name = who.text ? await fitText(who.text, { ...who, ...card.range('attribution'), face: STRONG, maxWidth: card.inner - 72, maxHeight: 150, leading: 1.3, maxLines: 2 }) : null;
  let bandTop = card.H - card.M;
  if (name) bandTop = (footTop === null ? floor : footTop - 48) - name.height - 60;
  else if (footTop !== null) bandTop = footTop - 48;
  const hasBand = Boolean(name || footTop !== null);

  // Opening quotation mark, drawn so it looks the same with every font.
  const markHeight = 104;
  const eyebrow = await kicker(card, card.inner - 220);
  for (const x of [card.M, card.M + 80])
    card.draw(`<path transform="translate(${x} ${card.top})" d="M0 104V52C0 20 20 2 58 0V24C40 26 31 36 30 50H58V104Z" fill="${card.palette.accent}"/>`);
  if (eyebrow) card.put('kicker', eyebrow, card.M + 220, card.top + (markHeight - eyebrow.height) / 2, card.inner - 220, tone.accent, [card.bg], 'end');

  const top = card.top + markHeight + 64;
  const bottom = hasBand ? bandTop - 80 : bandTop;
  const body = await fitText(text.text, { ...text, ...card.range('quote'), face: DISPLAY, maxWidth: card.inner, maxHeight: bottom - top, leading: 1.14 });
  card.put(text.field, body, card.M, top + (bottom - top - body.height) / 2, card.inner, tone.heading, [card.bg]);
  if (hasBand) {
    card.rect(0, bandTop, card.W, card.H - bandTop, card.surface.fill);
    if (name) {
      const y = bandTop + 60;
      card.rect(card.M, y, 10, name.height, card.palette.accent);
      card.put('attribution', name, card.M + 40, y, card.inner - 72, bandTone.heading, [card.surface]);
    }
    await footer(card, { ground: card.surface, bottom: floor });
  }
  edge(card, hasBand ? card.surface : card.bg);
};

// code: title on top, a terminal panel below. Lines are never wrapped: a line
// that is too long is an error that says which one.
const code: Layout = async card => {
  const title = card.need('headline', 'title');
  const lines = cleanText(card.vars.code).replace(/\t/g, '  ').split('\n').map(l => l.trimEnd());
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  if (!lines.length) throw new Error(`code is required for the ${card.meta.id} template.`);
  const subtext = card.pick('subtext');
  const tone = card.tone(card.bg);
  const panelTone = card.tone(card.surface);
  card.base(card.bg);

  const footTop = await footer(card, { ground: card.bg });
  const bottom  = footTop === null ? card.bottom : footTop - 56;
  const eyebrow = await kicker(card);
  let y = card.top;
  if (eyebrow) y = card.put('kicker', eyebrow, card.M, y, card.inner, tone.accent, [card.bg]) + 48;

  const range = card.range('code');
  const inset = 48, bar = 76, side = 48;
  const width = card.W - 2 * side - 2 * inset;
  const leading = 1.45;
  const widths = await Promise.all(lines.map(l => advance(l, MONO)));
  const widest = Math.max(...widths);
  if (widest * range.min > width) {
    const n = widths.indexOf(widest);
    const length = [...lines[n]].length;
    const room = Math.floor(length * width / (widest * range.min));
    throw new TextFitError('code', `code line ${n + 1} is too long for this card: ${length} characters, about ${length - room} too many. Keep code lines to ${room} characters or fewer.`);
  }
  const note = subtext.text ? await fitText(subtext.text, { ...subtext, ...card.range('body'), face: TEXT, maxWidth: card.inner, maxHeight: (bottom - y) * 0.25, leading: 1.4 }) : null;
  const noteHeight = note ? note.height + note.descent + 44 : 0;
  const metrics = await fitText('H', { field: 'code', face: MONO, maxWidth: width, maxHeight: 999, max: 100, min: 100, leading });
  const cap = metrics.height / 100, descent = metrics.descent / 100;
  const chrome = bar + inset * 2 - 20;
  const panelRoom = (bottom - y) * 0.74 - noteHeight;
  const size = Math.floor(Math.min(range.max, width / widest, (panelRoom - chrome) / (cap + leading * (lines.length - 1))) * 2) / 2;
  if (size < range.min) {
    const room = Math.floor(((panelRoom - chrome) / range.min - cap) / leading) + 1;
    throw new TextFitError('code', `code is too long for this card: ${lines.length} lines, ${lines.length - room} too many. Keep it to ${room} lines or fewer.`);
  }
  const codeHeight = size * (cap + leading * (lines.length - 1));
  const minPanel = codeHeight + chrome;
  const panelTop = bottom - noteHeight - minPanel;

  const titleSpec = { ...title, ...card.range('headline'), face: DISPLAY, maxWidth: card.inner, leading: 1.06 };
  const space = 52;
  let head = await fitText(title.text, { ...titleSpec, maxHeight: panelTop - space - y });
  if (head.height + head.descent > panelTop - space - y)
    head = await fitText(title.text, { ...titleSpec, maxHeight: panelTop - space - y - head.descent });
  // Short snippets: the panel gets more air, then title and panel are centred
  // together.
  const spare = Math.max(0, panelTop - space - head.descent - y - head.height);
  const air   = Math.min(180, spare * 0.4);
  const shift = (spare - air) / 2;
  card.put(title.field, head, card.M, y + shift, card.inner, tone.heading, [card.bg]);

  const panelHeight = minPanel + air;
  const py = panelTop - air - shift;
  card.rect(side, py, card.W - 2 * side, panelHeight, card.surface.fill, 24);
  card.draw([0, 1, 2].map(i => `<circle cx="${side + inset + 10 + i * 36}" cy="${r(py + bar / 2 + 6)}" r="10" fill="${i ? mix(card.surface.fill, panelTone.heading, 0.25) : card.palette.accent}"/>`).join(''));
  const fitted: FittedText = {
    field: 'code', face: MONO, size, width: widest * size, height: codeHeight, overshoot: size * 0.3, descent: descent * size,
    // No-break spaces keep indentation and alignment whatever the renderer does with runs of blanks.
    lines: lines.map((text, i) => ({ text: text.replace(/ /g, '\u00A0'), width: widths[i] * size, bearing: 0, baseline: size * (cap + leading * i) })),
  };
  card.put('code', fitted, side + inset, py + bar + inset - 20 + air / 2, width, panelTone.heading, [card.surface]);
  if (note) card.put(subtext.field, note, card.M, py + panelHeight + 44, card.inner, tone.body, [card.bg]);
  edge(card, card.bg);
};

// cta: closing slide on the accent colour, with one action in a pill.
const cta: Layout = async card => {
  const headline = card.need('headline');
  const subtext  = card.pick('subtext');
  const action   = card.pick('cta', 'handle');
  const ring     = { ...ringOn(card.accent.fill), accent: true };
  const tone     = card.tone(card.accent, ring);
  card.rect(0, 0, card.W, card.H, card.accent.fill);
  const radius = card.W * 0.26;
  card.rings(card.W, 0, [radius, radius * 1.6, radius * 2.2, radius * 2.8], ring.fill, radius * 0.28);

  const footTop = await footer(card, { ground: card.accent, over: ring, handle: action.field !== 'handle' });
  let bottom = footTop === null ? card.bottom - (action.text ? 0 : 56) : footTop - 72;
  if (action.text) {
    const pad = 52;
    const t = await fitText(action.text, { ...action, ...card.range('cta'), face: STRONG, maxWidth: card.inner - pad * 2, maxHeight: 100, leading: 1.2, maxLines: 1 });
    const height = t.height + 84;
    bottom -= height;
    const pill: Ground = { fill: tone.heading, worst: [tone.heading] };
    card.rect(card.M, bottom, t.width + pad * 2, height, tone.heading, height / 2);
    card.put(action.field, t, card.M + pad, bottom + 42, t.width, ensureContrast(card.accent.fill, pill.worst), [pill]);
    bottom -= 72;
  }
  const eyebrow = await kicker(card);
  const top = card.top + (eyebrow ? eyebrow.height + 64 : 0);
  if (eyebrow) card.put('kicker', eyebrow, card.M, card.top, card.inner, tone.heading, [card.accent, ring]);
  const { head, body, gap, height } = await pair(
    slot(card, 'headline', headline, DISPLAY, 1.05),
    subtext.text ? slot(card, 'body', subtext, TEXT, 1.4) : null,
    bottom - top, 44, 0.45);
  const headTop = bottom - height;
  card.put(headline.field, head, card.M, headTop, card.inner, tone.heading, [card.accent, ring]);
  if (body) card.put(subtext.field, body, card.M, headTop + head.height + gap, card.inner, tone.body, [card.accent, ring]);
  edge(card, card.accent);
};

const LAYOUTS: Record<string, Layout> = { editorial, news, cover, stat, list, quote, code, cta };

export interface LayoutInput {
  meta: TemplateMeta;
  variables: Record<string, unknown>;
  /** Heading/body colours after the kit → template → derived precedence. */
  palette: { heading_color: string; body_color: string };
  images?: CardImages;
}

export async function layoutCard({ meta, variables, palette, images = {} }: LayoutInput): Promise<CardLayout> {
  const layout = LAYOUTS[meta.kind];
  if (!layout) throw new Error(`Template ${meta.id} has unknown kind "${meta.kind}".`);
  const isSet = (id: string) => variables[id] != null && variables[id] !== '';
  const def   = (id: string) => meta.variables.find(v => v.id === id)?.default ?? '';
  const color = (id: string) => toHex(isSet(id) ? variables[id] : def(id), id);

  const bg = color('bg_color');
  // A custom background without its own surface gets a matching one; the
  // template's dark default would put dark text on a dark panel.
  const surface = !isSet('surface') && bg !== toHex(def('bg_color'), 'bg_color')
    ? mix(bg, inkFor([bg]), 0.07)
    : color('surface');
  const card = new Card(meta, variables, images, {
    bg, surface, accent: color('accent'),
    heading: toHex(palette.heading_color, 'heading_color'),
    body:    toHex(palette.body_color, 'body_color'),
  }, { heading: isSet('heading_color'), body: isSet('body_color') });
  await layout(card);
  return card.finish();
}
