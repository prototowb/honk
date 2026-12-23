// Social card composer: template + variables → a finished JPEG, single or as a
// carousel. Layout lives in layout.ts, text fitting in text.ts, image loading
// in remote.ts; this file resolves variables, renders and uploads.

import sharp                        from 'sharp';
import { readFileSync, existsSync, readdirSync } from 'fs';
import { join, dirname }            from 'path';
import { fileURLToPath }            from 'url';
import { upload }                   from './upload.js';
import { parseHex }                 from './color.js';
import { layoutCard, readable, type Box, type CardImages, type CardLayout, type LoadedImage, type TemplateMeta, type TextBlock } from './layout.js';
import { loadImage }                from './remote.js';
import type { ComposeResult }       from '../lib/types.js';
import * as assets                  from '../lib/assets.js';

const TEMPLATES_DIR = join(dirname(fileURLToPath(import.meta.url)), 'templates');

const JPEG_QUALITY = 92;
const DEFAULT_SLIDE_TEMPLATE = 'square-tall';
const MIN_SLIDES = 2;
const MAX_SLIDES = 20;

export function getTemplate(id: string): { meta: TemplateMeta } {
  // Ids are folder names; matching against the listing keeps paths out of it.
  if (!listTemplateIds().includes(id)) throw new Error(`Template not found: "${id}". Available: ${listTemplateIds().join(', ')}`);
  return { meta: JSON.parse(readFileSync(join(TEMPLATES_DIR, id, 'template.json'), 'utf8')) as TemplateMeta };
}

export function listTemplateIds(): string[] {
  return readdirSync(TEMPLATES_DIR, { withFileTypes: true })
    .filter(e => e.isDirectory() && existsSync(join(TEMPLATES_DIR, e.name, 'template.json')))
    .map(e => e.name)
    .sort();
}

// ── Colours and variables ────────────────────────────────────────────────────

// Perceived brightness 0–1 on raw sRGB values. For WCAG contrast use color.ts.
export function luminance(hex: unknown): number {
  const rgb = parseHex(hex);
  return rgb ? (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255 : 0;
}

// Text colours for a background, each with at least 4.5:1 contrast on it.
export function readableColors(bg: unknown): { text: string; body: string; muted: string } {
  const value = String(bg ?? '').trim();
  return readable([parseHex(value) ? value : '#000000']);
}

export function resolvePalette(variables: Record<string, unknown>, meta: Pick<TemplateMeta, 'variables'>): { heading_color: string; body_color: string; muted_color: string } {
  const defOf = (id: string) => (meta.variables.find(v => v.id === id) || {}).default ?? '';
  const has   = (k: string)  => variables[k] != null && variables[k] !== '';
  const bg       = has('bg_color') ? String(variables.bg_color) : defOf('bg_color');
  const bgCustom = has('bg_color') && String(variables.bg_color).toLowerCase() !== defOf('bg_color').toLowerCase();
  const derived  = readableColors(bg);
  const text = (k: string, dk: keyof typeof derived) =>
    has(k) ? String(variables[k]) : (bgCustom ? derived[dk] : (defOf(k) || derived[dk]));
  return {
    heading_color: text('heading_color', 'text'),
    body_color:    text('body_color', 'body'),
    muted_color:   derived.muted,
  };
}

interface VisualArgs { template?: string; headline?: unknown; subtext?: unknown; kicker?: unknown; bg_image_url?: unknown; [key: string]: unknown }
interface VisualKit  { default_template?: string; handle?: string; bg_color?: string; surface?: string; accent?: string; heading_color?: string; body_color?: string; icon_url?: string; logo_url?: string }

// Per-card content that never comes from the brand kit.
const CONTENT = ['title', 'stat', 'label', 'context', 'items', 'quote', 'attribution', 'code', 'cta', 'source', 'page'];

export function resolveVisualVars(args: VisualArgs = {}, visual: VisualKit = {}): { template: string; variables: Record<string, unknown>; appliedFromKit: string[] } {
  const pick = (k: string) => (args[k] != null ? args[k] : ((visual as Record<string, unknown>)[k] || ''));
  const IDENTITY = ['handle', 'bg_color', 'surface', 'accent', 'heading_color', 'body_color', 'icon_url', 'logo_url'];
  const template = (args.template || visual.default_template || '') as string;
  const variables: Record<string, unknown> = {
    headline:     args.headline,
    subtext:      args.subtext ?? '',
    kicker:       args.kicker ?? '',
    bg_image_url: args.bg_image_url ?? '',
  };
  for (const k of CONTENT) if (args[k] != null) variables[k] = args[k];
  for (const k of IDENTITY) variables[k] = pick(k);
  const appliedFromKit = IDENTITY.filter(k => (visual as Record<string, unknown>)[k] && args[k] == null);
  if (!args.template && visual.default_template) appliedFromKit.push('default_template');
  return { template, variables, appliedFromKit };
}

// ── Rendering ────────────────────────────────────────────────────────────────

export interface RenderResult {
  buffer: Buffer;
  /** Gone: output is JPEG in `buffer`. */
  pngBuf?: never;
  width: number;
  height: number;
  template: string;
  format: 'jpeg';
  warnings: string[];
}

type ImageCache = Map<string, Promise<LoadedImage>>;

// Slides of one carousel share icon, logo and usually the backdrop.
function cachedImage(cache: ImageCache, url: string, resize: sharp.ResizeOptions): Promise<LoadedImage> {
  const key = JSON.stringify([url, resize]);
  let hit = cache.get(key);
  if (!hit) cache.set(key, hit = loadImage(url, resize));
  return hit;
}

interface Prepared { layout: CardLayout; backdrop: Buffer | null }

async function prepare(templateId: string, variables: Record<string, unknown>, cache: ImageCache): Promise<Prepared> {
  const { meta } = getTemplate(templateId);
  const { width, height } = meta.dimensions;
  const url = (k: string) => String(variables[k] ?? '').trim();
  const warnings: string[] = [];

  const decorative = async (kind: 'icon' | 'logo', resize: sharp.ResizeOptions): Promise<LoadedImage | null> => {
    if (!url(`${kind}_url`)) return null;
    try { return await cachedImage(cache, url(`${kind}_url`), resize); }
    catch (e) { warnings.push(`${kind}_url skipped: ${(e as Error).message}`); return null; }
  };
  const [icon, logo] = await Promise.all([
    decorative('icon', { width: 128, height: 128, fit: 'cover' }),
    decorative('logo', { width: 512, height: 256, fit: 'inside', withoutEnlargement: true }),
  ]);
  let backdrop: Buffer | null = null;
  if (url('bg_image_url')) {
    try { backdrop = (await cachedImage(cache, url('bg_image_url'), { width, height, fit: 'cover', position: 'centre' })).data; }
    catch (e) { throw new Error(`bg_image_url: ${(e as Error).message}`); }
  }

  const images: CardImages = { icon, logo, backdrop: backdrop !== null };
  const layout = await layoutCard({ meta, variables, palette: resolvePalette(variables, meta), images });
  layout.warnings.unshift(...warnings);
  return { layout, backdrop };
}

// The geometry render() draws: text blocks, image boxes, SVG. For tests and debugging.
export async function inspect(templateId: string, variables: Record<string, unknown> = {}): Promise<CardLayout> {
  return (await prepare(templateId, variables, new Map())).layout;
}

// Where a text block's pixels really land, found by rasterising it on its own.
// Null when it draws nothing.
export async function inkBox(block: TextBlock, width: number, height: number): Promise<Omit<Box, 'role'> | null> {
  // The canvas is larger than the card so that ink beyond an edge still shows.
  const pad = 200;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width + 2 * pad}" height="${height + 2 * pad}" viewBox="${-pad} ${-pad} ${width + 2 * pad} ${height + 2 * pad}">${block.svg}</svg>`;
  const { data, info } = await sharp(Buffer.from(svg)).extractChannel('alpha').raw().toBuffer({ resolveWithObject: true });
  let x0 = Infinity, x1 = -1, y0 = Infinity, y1 = -1;
  for (let y = 0, i = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++, i++)
      if (data[i] > 40) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
  return x1 < 0 ? null : { x: x0 - pad, y: y0 - pad, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

// Last line of defence: fitting is done on measurements, this looks at the
// result. A block whose ink leaves its box by more than rounding is refused.
async function verifyInk(layout: CardLayout): Promise<void> {
  await Promise.all(layout.texts.map(async block => {
    const ink = await inkBox(block, layout.width, layout.height);
    if (!ink) return;
    const slack = 4 + block.size * 0.08;
    if (ink.x < block.x - slack || ink.x + ink.width > block.x + block.width + slack
      || ink.y < block.y - slack || ink.y + ink.height > block.y + block.height + slack)
      throw new Error(`${block.role} would be drawn outside its area (${JSON.stringify(ink)}). This is a layout bug or a font problem; the card was not rendered.`);
  }));
}

async function renderCard(templateId: string, variables: Record<string, unknown>, cache: ImageCache): Promise<RenderResult> {
  const { layout, backdrop } = await prepare(templateId, variables, cache);
  const { width, height, background, svg, warnings } = layout;
  await verifyInk(layout);
  const base = backdrop
    ? sharp(backdrop)
    : sharp({ create: { width, height, channels: 3, background } });
  const buffer = await base
    .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
    .flatten({ background })
    .toColourspace('srgb')
    .jpeg({ quality: JPEG_QUALITY, chromaSubsampling: '4:4:4' })
    .toBuffer();
  return { buffer, width, height, template: templateId, format: 'jpeg', warnings };
}

export async function render(templateId: string, variables: Record<string, unknown> = {}): Promise<RenderResult> {
  return renderCard(templateId, variables, new Map());
}

function defined(vars: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(vars).filter(([, v]) => v !== undefined && v !== null));
}

// Renders a whole carousel. Slide values win over shared ones, `page` is filled
// in as "n/total" (pass page: '' on a slide to leave it out), and problems on
// any slide are reported together.
export async function renderSet(slides: Array<{ template?: string; [k: string]: unknown }>, shared: Record<string, unknown> = {}): Promise<RenderResult[]> {
  if (!Array.isArray(slides) || slides.length < MIN_SLIDES || slides.length > MAX_SLIDES)
    throw new Error(`A carousel needs ${MIN_SLIDES} to ${MAX_SLIDES} slides, got ${Array.isArray(slides) ? slides.length : 0}.`);

  const { page: _page, ...common } = defined(shared);
  const cache: ImageCache = new Map();
  const errors: string[] = [];
  const results: RenderResult[] = [];
  let size: { width: number; height: number; slide: number } | null = null;

  for (const [i, slide] of slides.entries()) {
    const vars: Record<string, unknown> = { page: `${i + 1}/${slides.length}`, ...common, ...defined(slide) };
    const template = String(vars.template || DEFAULT_SLIDE_TEMPLATE);
    delete vars.template;
    const fail = (message: string) => errors.push(`Slide ${i + 1} (${template}): ${message}`);
    try {
      const { width, height } = getTemplate(template).meta.dimensions;
      size ??= { width, height, slide: i + 1 };
      if (width !== size.width || height !== size.height)
        fail(`is ${width}×${height}, but slide ${size.slide} is ${size.width}×${size.height}. All slides of a carousel need the same size.`);
      results.push(await renderCard(template, vars, cache));
    } catch (e) {
      fail((e as Error).message);
    }
  }
  if (errors.length)
    throw new Error(`Carousel not rendered, ${errors.length} problem${errors.length > 1 ? 's' : ''}:\n${errors.join('\n')}`);
  return results;
}

// One small JPEG showing every slide in order, for review before publishing.
export async function contactSheet(results: RenderResult[]): Promise<Buffer> {
  if (!results.length) throw new Error('contactSheet needs at least one rendered card.');
  const gap = 16;
  const columns = results.length <= 4 ? results.length : results.length <= 8 ? 4 : 5;
  const cell  = Math.min(400, Math.floor((1200 - gap * (columns + 1)) / columns));
  const thumbs = await Promise.all(results.map(async res =>
    sharp(res.buffer).resize({ width: cell }).png().toBuffer({ resolveWithObject: true })));
  const layers: sharp.OverlayOptions[] = [];
  let top = gap;
  for (let i = 0; i < thumbs.length; i += columns) {
    const row = thumbs.slice(i, i + columns);
    row.forEach((t, c) => layers.push({ input: t.data, top, left: gap + c * (cell + gap) }));
    top += Math.max(...row.map(t => t.info.height)) + gap;
  }
  return sharp({ create: { width: gap + columns * (cell + gap), height: top, channels: 3, background: '#8a8f99' } })
    .composite(layers)
    .jpeg({ quality: 80 })
    .toBuffer();
}

// ── Upload ───────────────────────────────────────────────────────────────────

export async function uploadRendered(result: RenderResult, { provider, account }: { provider?: string; account?: string } = {}): Promise<ComposeResult & { warnings: string[] }> {
  const { buffer, template, width, height, format, warnings } = result;
  const hash     = assets.hashBuffer(buffer);
  // The hash keeps slides uploaded in the same millisecond apart.
  const filename = `${template}-${Date.now()}-${hash.slice(0, 8)}.jpg`;
  const uploaded = await upload(null, provider ?? null, account ?? '', buffer, filename);
  // Asset registry (INIT-013): record the composed output — best-effort.
  try {
    assets.register({
      url: uploaded.url,
      hash,
      provider: uploaded.provider,
      source: 'compose',
      template,
      width, height,
      bytes: buffer.length,
      format,
      ...(account ? { account } : {}),
    });
  } catch { /* best-effort */ }
  return { ...uploaded, template, dimensions: { width, height }, warnings };
}

export async function compose(templateId: string, variables: Record<string, unknown> = {}, uploadOpts: { provider?: string; account?: string } = {}): Promise<ComposeResult & { warnings: string[] }> {
  return uploadRendered(await render(templateId, variables), uploadOpts);
}
