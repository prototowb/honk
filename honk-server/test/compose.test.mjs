import test   from 'node:test';
import assert from 'node:assert/strict';
import http   from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp  from 'sharp';

process.env.HONK_DATA_DIR = mkdtempSync(join(tmpdir(), 'honk-compose-'));

const { render, renderSet, contactSheet, inspect, inkBox, getTemplate, listTemplateIds, luminance,
        readableColors, resolvePalette, resolveVisualVars, uploadRendered } = await import('../media/compose.js');
const assets = await import('../lib/assets.js');
const { contrast, worstContrast } = await import('../media/color.js');
const { isBlockedAddress, loadImage, fetchImage } = await import('../media/remote.js');

const png = async (width, height, background = '#ff7a45') =>
  'data:image/png;base64,' + (await sharp({ create: { width, height, channels: 3, background } }).png().toBuffer()).toString('base64');
const ICON = await png(100, 100);
const LOGO = await png(300, 100);

// Assertions are on geometry, never on pixels or exact sizes: fonts differ per machine.
const SHORT = {
  'square-dark': { headline: 'Ship faster today' },
  'square-tall': { headline: 'Ship faster today' },
  'story-dark':  { headline: 'Ship faster today' },
  'banner-wide': { headline: 'Ship faster today' },
  'square-news': { headline: 'Ship faster today' },
  cover: { headline: 'Ship faster today' },
  stat:  { stat: '-20%', label: 'Junior openings' },
  list:  { headline: 'Before you merge', items: ['Read the diff', 'Run it once'] },
  quote: { quote: 'Delete more code' },
  code:  { headline: 'One line', code: 'npm test' },
  cta:   { headline: 'Ship faster today' },
};
const HOOK = 'The dev job market split in two. Which side are you on?';
const BODY = 'Senior roles grew while junior openings shrank.';
const FULL = { kicker: 'Für Entwickler', handle: '@prototowb', source: 'Source: Developer Survey 2025', page: '2/7', icon_url: ICON, logo_url: LOGO };
const LONG = {
  'square-dark': { ...FULL, headline: HOOK, subtext: BODY },
  'square-tall': { ...FULL, headline: HOOK, subtext: BODY },
  'story-dark':  { ...FULL, headline: HOOK, subtext: BODY },
  'banner-wide': { headline: 'The dev job market split in two', subtext: 'Junior openings shrank.', handle: '@prototowb' },
  'square-news': { ...FULL, headline: HOOK, subtext: BODY },
  cover: { ...FULL, headline: HOOK, subtext: 'What we measured across 40 pull requests.' },
  stat:  { ...FULL, stat: '-20%', label: 'Junior developer openings since 2024', context: 'Senior roles went the other way.' },
  list:  { ...FULL, headline: 'Größere Änderungen prüfen', items: ['Split the refactor', 'Explain why, not what', 'Remove debug logging', 'Add a failing test', 'Link the ticket'] },
  quote: { ...FULL, quote: 'The hard part was never typing the code. It was knowing which code should exist.', attribution: 'Jürgen Müller, Entwickler' },
  code:  { ...FULL, headline: 'Undo your last commit', code: '$ git reset --soft HEAD~1\n$ git status\n  modified: src/index.ts', subtext: 'Your work stays.' },
  cta:   { ...FULL, headline: HOOK, subtext: 'Tell me in the comments.', cta: 'Follow for more' },
};

const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const block = (card, role) => card.texts.find(t => t.role === role);
const wordsOf = t => t.lines.join(' ');

for (const id of listTemplateIds()) {
  test(`${id}: nothing leaves its box, the card or touches a neighbour (short and long copy)`, async () => {
    assert.ok(SHORT[id] && LONG[id], `add test copy for ${id}`);
    const { dimensions, safe } = getTemplate(id).meta;
    for (const vars of [SHORT[id], LONG[id]]) {
      const card = await inspect(id, vars);
      const boxes = [...card.texts, ...card.images];
      for (const b of boxes) {
        assert.ok(b.x >= 0 && b.x + b.width <= dimensions.width, `${b.role} inside the card horizontally`);
        assert.ok(b.y >= (safe?.top ?? 24) && b.y + b.height <= dimensions.height - (safe?.bottom ?? 14), `${b.role} inside the card vertically`);
      }
      for (const [i, a] of boxes.entries())
        for (const b of boxes.slice(i + 1)) assert.ok(!overlaps(a, b), `${a.role} overlaps ${b.role}`);
      for (const t of card.texts) {
        const ink = await inkBox(t, card.width, card.height);
        assert.ok(ink, `${t.role} draws something`);
        const slack = 4 + t.size * 0.08;
        assert.ok(ink.x >= t.x - slack && ink.x + ink.width <= t.x + t.width + slack, `${t.role} ink inside its width`);
        assert.ok(ink.y >= t.y - slack && ink.y + ink.height <= t.y + t.height + slack, `${t.role} ink inside its height`);
      }
    }
  });

  test(`${id}: short copy leaves no dead half`, async () => {
    const { texts, height } = await inspect(id, SHORT[id]);
    const { safe } = getTemplate(id).meta;
    const from = safe?.top ?? 0, to = height - (safe?.bottom ?? 0);
    const spans = texts.map(t => [t.y, t.y + t.height]).sort((a, b) => a[0] - b[0]);
    let gap = 0, y = from;
    for (const [top, end] of [...spans, [to, to]]) { gap = Math.max(gap, top - y); y = Math.max(y, end); }
    assert.ok(gap < (to - from) * 0.45, `largest empty stretch is ${Math.round(gap)} of ${to - from}px`);
  });

  test(`${id}: renders a JPEG at the template size, 4:4:4`, async () => {
    const res = await render(id, LONG[id]);
    const { width, height } = getTemplate(id).meta.dimensions;
    assert.deepEqual([res.width, res.height, res.template, res.format], [width, height, id, 'jpeg']);
    assert.deepEqual(res.warnings, []);
    const meta = await sharp(res.buffer).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height, meta.chromaSubsampling, meta.space, meta.hasAlpha],
      ['jpeg', width, height, '4:4:4', 'srgb', false]);
  });

  test(`${id}: text keeps 4.5:1 contrast on dark, light, mid-tone and mixed palettes`, async () => {
    for (const colors of [{}, { bg_color: '#f5f7fb' }, { bg_color: '#f5f7fb', surface: '#ffffff' }, { bg_color: '#777777', accent: '#888888' },
      { bg_color: '#ffffff', surface: '#121b33' }, { bg_color: '#fff7ed', accent: '#e2491d' }, { bg_image_url: await png(40, 50, '#ffffff') }]) {
      const card = await inspect(id, { ...LONG[id], ...colors });
      for (const t of card.texts)
        assert.ok(worstContrast(t.color, t.grounds) >= 4.5, `${t.role} ${t.color} on ${t.grounds} with ${JSON.stringify(colors).slice(0, 80)}`);
    }
  });
}

// ── Text fitting ─────────────────────────────────────────────────────────────

test('the headline that was once published cut off is shown in full', async () => {
  for (const id of ['square-dark', 'square-tall', 'square-news', 'cover'])
    assert.equal(wordsOf(block(await inspect(id, { headline: HOOK }), 'headline')), HOOK);
});

test('copy that cannot fit throws, naming the field and a character budget', async () => {
  const huge = 'too many words here '.repeat(60);
  const cases = [
    ['square-dark', { headline: huge }, /headline is too long.*\d+ characters, about \d+ too many.*Aim for \d+ characters/],
    ['square-dark', { headline: 'Hi', subtext: huge }, /subtext is too long/],
    ['cover', { headline: 'Hi', kicker: huge }, /kicker is too long/],
    ['cover', { headline: 'Hi', handle: '@' + 'x'.repeat(90) }, /handle does not fit.*characters without a break/],
    ['cover', { headline: 'x'.repeat(80) }, /headline does not fit.*soft hyphens/],
    ['stat', { stat: '-20%', label: huge }, /label is too long/],
    ['stat', { stat: '-20%', headline: huge }, /headline is too long/],
    ['stat', { stat: '123,456,789,012,345,678,901', label: 'Hi' }, /stat does not fit/],
    ['list', { headline: 'Hi', items: [huge, 'b'] }, /items are too long.*per item/],
    ['quote', { quote: huge }, /quote is too long/],
    ['code', { headline: 'Hi', code: 'ok\n' + 'x'.repeat(200) }, /code line 2 is too long.*200 characters/],
    ['code', { headline: 'Hi', code: 'x\n'.repeat(80) }, /code is too long.*80 lines/],
    ['cta', { headline: 'Hi', cta: huge }, /cta is too long/],
    ['cta', { headline: 'Hi', source: huge }, /source is too long/],
  ];
  for (const [id, vars, message] of cases) await assert.rejects(render(id, vars), message, `${id} ${Object.keys(vars)}`);
});

test('the suggested budget is honest: copy of that length fits', async () => {
  const text = 'review the diff before you merge it '.repeat(30).trim();
  const message = await render('square-dark', { headline: text }).then(() => assert.fail('must throw'), e => e.message);
  const budget = Number(/Aim for (\d+)/.exec(message)[1]);
  assert.ok(budget > 20 && budget < text.length, message);
  await render('square-dark', { headline: text.slice(0, budget).trim() });
});

test('explicit line breaks survive and shorter copy never gets smaller type', async () => {
  assert.deepEqual(block(await inspect('cover', { headline: 'One\nTwo words\nThree' }), 'headline').lines, ['One', 'Two words', 'Three']);
  const size = async headline => block(await inspect('cover', { headline }), 'headline').size;
  assert.ok(await size('Ship it') >= await size(HOOK));
});

test('soft hyphens allow a break and stay invisible otherwise', async () => {
  const shown = async headline => block(await inspect('cover', { headline }), 'headline').lines.join('|');
  // Short enough to reach full size in any font; a longer word may break to gain size.
  assert.equal(await shown('Mit\u00ADte'), 'Mitte');
  assert.match(await shown('Rindfleisch\u00ADetikettierungs\u00ADüberwachungs\u00ADaufgaben'), /-\|/);
});

test('missing required content is refused', async () => {
  await assert.rejects(render('square-tall', {}), /headline is required/);
  await assert.rejects(render('square-tall', { headline: ' \u200B\n' }), /headline is required/);
  await assert.rejects(render('stat', { label: 'x' }), /stat is required/);
  await assert.rejects(render('code', { headline: 'x', code: '\n \n' }), /code is required/);
  await assert.rejects(render('list', { headline: 'x', items: ['one'] }), /2 to 5/);
  await assert.rejects(render('nope', { headline: 'x' }), /Template not found/);
  await assert.rejects(render('../templates/cover', { headline: 'x' }), /Template not found/);
});

// ── Escaping ─────────────────────────────────────────────────────────────────

test('markup, template syntax, emoji and umlauts are drawn as text', async () => {
  const nasty = `a < b && c > d "q" 's' $& $$ {{accent}} ÄÖÜß 🚀`;
  for (const id of listTemplateIds()) {
    const vars = id === 'stat' ? { stat: '<5&%', label: nasty } : { ...SHORT[id], [id === 'quote' ? 'quote' : 'headline']: nasty };
    assert.ok((await inspect(id, vars)).texts.some(t => wordsOf(t) === nasty), id);
    await render(id, vars);
  }
  assert.ok(!(await inspect('cover', { headline: '</text><script>x</script>' })).svg.includes('<script>'));
});

test('control characters and lone surrogates do not break the SVG', async () => {
  await render('cover', { headline: 'a\u0000b\u0007 \uD800c \uFFFE' });
});

test('code keeps its indentation and blank lines', async () => {
  const card = await inspect('code', { headline: 'x', code: '\nif (a) {\n\treturn  1;\n\n}\n' });
  assert.deepEqual(block(card, 'code').lines.map(l => l.replaceAll('\u00A0', ' ')), ['if (a) {', '  return  1;', '', '}']);
});

test('colour variables must be hex, so they cannot inject markup', async () => {
  await assert.rejects(render('cover', { headline: 'x', accent: '"/><image href="x' }), /accent must be a hex colour/);
});

// ── Images ───────────────────────────────────────────────────────────────────

test('a missing icon leaves no gap', async () => {
  for (const id of ['square-news', 'cover']) {
    const vars = { headline: 'Hi there', subtext: 'Body', handle: '@prototowb', kicker: 'News' };
    const without  = await inspect(id, vars);
    const withIcon = await inspect(id, { ...vars, icon_url: ICON });
    const icon = withIcon.images.find(i => i.role === 'icon');
    assert.equal(without.images.length, 0);
    assert.ok(block(withIcon, 'handle').x >= icon.x + icon.width, `${id}: handle clears the icon`);
    assert.equal(block(without, 'handle').x, block(without, 'headline').x, `${id}: without an icon the handle sits on the margin`);
  }
});

test('a broken icon or logo is a warning, a broken backdrop an error', async () => {
  const bad = 'data:image/png;base64,AAAA';
  const { warnings } = await render('cover', { headline: 'Hi', icon_url: bad, logo_url: 'http://127.0.0.1/logo.png?token=secret' });
  assert.equal(warnings.length, 2);
  assert.match(warnings.join('\n'), /icon_url skipped/);
  assert.match(warnings.join('\n'), /logo_url skipped.*private or reserved/);
  assert.ok(!warnings.join().includes('secret'));
  await assert.rejects(render('cover', { headline: 'Hi', bg_image_url: bad }), /bg_image_url/);
});

test('a backdrop is actually visible', async () => {
  const brightness = async vars => {
    const { buffer } = await render('cover', { headline: 'Hi', ...vars });
    return (await sharp(await sharp(buffer).extract({ left: 1000, top: 20, width: 8, height: 8 }).toBuffer()).stats()).channels[0].mean;
  };
  assert.ok(await brightness({ bg_image_url: await png(40, 50, '#ffffff') }) > await brightness({}) + 30);
});

test('unreadable explicit text colours are replaced with a warning, usable ones kept', async () => {
  const bad = await inspect('cover', { headline: 'Hi', bg_color: '#ffffff', heading_color: '#f4f8ff' });
  assert.match(bad.warnings.join(), /heading_color #f4f8ff.*used/);
  const kept = await inspect('cover', { headline: 'Hi', bg_color: '#ffffff', heading_color: '#123456' });
  assert.equal(block(kept, 'headline').color, '#123456');
  assert.deepEqual(kept.warnings, []);
});

// ── Remote loader ────────────────────────────────────────────────────────────

test('loader: private, loopback, link-local and mapped addresses are blocked', () => {
  for (const ip of ['127.0.0.1', '127.9.9.9', '0.0.0.0', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254',
    '100.64.0.1', '224.0.0.1', '255.255.255.255', '::1', '::', '[::1]', 'fe80::1', 'fe80::1%eth0', 'fc00::1', 'fd12::1', '::ffff:127.0.0.1',
    '::ffff:8.8.8.8', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', 'not-an-ip'])
    assert.equal(isBlockedAddress(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111']) assert.equal(isBlockedAddress(ip), false, ip);
});

test('loader: refuses private targets however they are written, and other schemes', async () => {
  for (const url of ['http://127.0.0.1/a.png', 'http://localhost/a.png', 'http://2130706433/a.png', 'http://0x7f.1/a.png', 'http://[::1]/a.png', 'http://192.168.0.1/a.png']) {
    await assert.rejects(loadImage(url, {}), /private or reserved address/, url);
    await assert.rejects(fetchImage(url), /private or reserved address/, url);
  }
  await assert.rejects(loadImage('file:///etc/passwd', {}), /only http/);
  await assert.rejects(loadImage('nonsense', {}), /not a valid URL/);
});

test('loader: size cap, deadline, redirects and content type against a local server', async t => {
  const image = await sharp({ create: { width: 20, height: 10, channels: 3, background: '#fff' } }).jpeg().toBuffer();
  const server = http.createServer((req, res) => {
    const redirect = location => res.writeHead(302, { location }).end();
    switch (req.url) {
      case '/ok':      return res.writeHead(200, { 'content-type': 'text/html' }).end(image);
      case '/hop':     return redirect('/ok');
      case '/loop':    return redirect('/loop');
      case '/inside':  return redirect('http://10.0.0.1/x.png');
      case '/file':    return redirect('file:///etc/passwd');
      case '/text':    return res.writeHead(200, { 'content-type': 'image/png' }).end('not an image');
      case '/drip': {
        const timer = setInterval(() => res.write('x'), 20);
        return res.on('close', () => clearInterval(timer));
      }
      // No content-length: the cap has to work on the stream.
      case '/big':     for (let i = 0; i < 40; i++) res.write(Buffer.alloc(1024)); return res.end();
      default:         return res.writeHead(404).end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const opts = { isBlocked: ip => ip !== '127.0.0.1' && isBlockedAddress(ip), timeoutMs: 10_000 };

  const decoded = await loadImage(`${base}/hop`, {}, opts);
  assert.deepEqual([decoded.width, decoded.height], [20, 10]);
  const original = await fetchImage(`${base}/ok`, opts);
  assert.ok(original.buffer.equals(image), 'fetchImage returns the original bytes');
  assert.equal(original.contentType, 'image/jpeg', 'content type comes from the bytes, not the header');

  await assert.rejects(loadImage(`${base}/ok`, {}), /private or reserved/);
  await assert.rejects(loadImage(`${base}/inside`, {}, opts), /10\.0\.0\.1 is a private/);
  await assert.rejects(loadImage(`${base}/file`, {}, opts), /only http/);
  await assert.rejects(loadImage(`${base}/loop`, {}, opts), /redirects/);
  await assert.rejects(loadImage(`${base}/missing`, {}, opts), /HTTP 404/);
  await assert.rejects(fetchImage(`${base}/text`, opts), /could not load image/);
  await assert.rejects(loadImage(`${base}/big`, {}, { ...opts, maxBytes: 8192 }), /larger than/);
  await assert.rejects(loadImage(`${base}/drip`, {}, { ...opts, timeoutMs: 300 }), /timed out/);
});

// ── Carousels ────────────────────────────────────────────────────────────────

test('renderSet numbers the pages, shares variables and lets slides override them', async () => {
  const slides = [
    { template: 'cover', headline: 'Hook' },
    { template: 'stat', stat: '3', label: 'reviews', handle: undefined },
    { template: 'cta', headline: 'Bye', page: 'End' },
  ];
  const results = await renderSet(slides, { handle: '@prototowb', page: '9/9' });
  assert.deepEqual(results.map(r => r.template), ['cover', 'stat', 'cta']);
  const singles = [
    { headline: 'Hook', handle: '@prototowb', page: '1/3' },
    { stat: '3', label: 'reviews', handle: '@prototowb', page: '2/3' },
    { headline: 'Bye', handle: '@prototowb', page: 'End' },
  ];
  for (const [i, vars] of singles.entries())
    assert.ok(results[i].buffer.equals((await render(slides[i].template, vars)).buffer), `slide ${i + 1} equals the same card rendered alone`);

  const sheet = await sharp(await contactSheet(results)).metadata();
  assert.equal(sheet.format, 'jpeg');
  assert.ok(sheet.width <= 1200 && sheet.width > sheet.height);
});

test('renderSet reports every broken slide in one error', async () => {
  const error = await renderSet([
    { template: 'cover', headline: 'Fine' },
    { template: 'cover' },
    { template: 'square-dark', headline: 'Wrong size' },
    { template: 'nope', headline: 'x' },
    { template: 'list', headline: 'x', items: [] },
  ]).then(() => assert.fail('must throw'), e => e.message);
  assert.match(error, /4 problems/);
  assert.match(error, /Slide 2 \(cover\): headline is required/);
  assert.match(error, /Slide 3 \(square-dark\): is 1080×1080, but slide 1 is 1080×1350/);
  assert.match(error, /Slide 4 \(nope\): Template not found/);
  assert.match(error, /Slide 5 \(list\): items needs/);
  assert.ok(!error.includes('Slide 1 ('));
});

test('renderSet needs 2 to 20 slides', async () => {
  const slide = { template: 'cover', headline: 'x' };
  await assert.rejects(renderSet([slide]), /2 to 20/);
  await assert.rejects(renderSet(Array(21).fill(slide)), /2 to 20/);
});

// ── Colours and variables ────────────────────────────────────────────────────

test('square-tall (4:5) template is registered at 1080×1350', () => {
  assert.ok(listTemplateIds().includes('square-tall'));
  assert.deepEqual(getTemplate('square-tall').meta.dimensions, { width: 1080, height: 1350 });
});

test('readableColors reaches 4.5:1 on any background', () => {
  for (const bg of ['#05091e', '#ffffff', '#777777', '#808080', '#1df7ed', '#e2491d', '#ff0000'])
    for (const [role, color] of Object.entries(readableColors(bg))) assert.ok(contrast(color, bg) >= 4.5, `${role} on ${bg}`);
});

test('luminance orders dark < light and tolerates bad input', () => {
  assert.ok(luminance('#000000') < luminance('#777777'));
  assert.ok(luminance('#777777') < luminance('#ffffff'));
  assert.equal(luminance('not-a-color'), 0); // unknown → dark (text defaults light)
  assert.ok(Math.abs(luminance('#fff') - luminance('#ffffff')) < 1e-9); // 3-digit hex
});

test('readableColors gives light text on dark bg and dark text on light bg', () => {
  assert.ok(luminance(readableColors('#05091e').text) > 0.5, 'dark bg → light heading');
  assert.ok(luminance(readableColors('#f3f0ea').text) < 0.5, 'light bg → dark heading');
});

test('all templates expose the shared layout + palette system', () => {
  for (const id of ['square-dark', 'square-tall', 'story-dark', 'banner-wide', 'square-news', 'cover', 'stat', 'list', 'quote', 'code', 'cta']) {
    const meta = getTemplate(id).meta;
    assert.equal(meta.id, id);
    for (const { min, max } of Object.values(meta.layout)) assert.ok(min > 0 && min < max, `${id} declares sane type sizes`);
    const ids = meta.variables.map(v => v.id);
    for (const k of ['surface', 'heading_color', 'body_color', 'accent', 'bg_color']) {
      assert.ok(ids.includes(k), `${id} declares the ${k} variable`);
    }
  }
});

test('a custom background derives legible heading without an explicit color', async () => {
  // Renders cleanly (the derivation path) at the right size on a light bg.
  const { width, height } = await render('square-tall', { headline: 'Hi', bg_color: '#ffffff' });
  assert.equal(width, 1080);
  assert.equal(height, 1350);
});

// ── resolvePalette: the color-precedence rules (the headline-feature core) ──
const tallMeta = getTemplate('square-tall').meta; // defaults: bg #05091e, heading #f4f8ff, body #8ac0dd

test('palette: no colors → the on-brand template defaults (no derivation)', () => {
  const p = resolvePalette({}, tallMeta);
  assert.equal(p.heading_color, '#f4f8ff');
  assert.equal(p.body_color, '#8ac0dd');
});

test('palette: a kit that restates the DEFAULT bg keeps the brand palette (the regression the advisor caught)', () => {
  const p = resolvePalette({ bg_color: '#05091e' }, tallMeta);
  assert.equal(p.heading_color, '#f4f8ff', 'default bg must not trigger derivation');
  assert.equal(p.body_color, '#8ac0dd', 'brand body #8ac0dd must survive');
});

test('palette: a genuinely custom bg derives legible text when colors are unset', () => {
  const p = resolvePalette({ bg_color: '#ffffff' }, tallMeta);
  assert.ok(luminance(p.heading_color) < 0.5, 'light bg → dark heading');
  assert.ok(luminance(p.body_color) < 0.5, 'light bg → dark body');
});

test('palette: an explicit text color always wins, custom bg or not', () => {
  const p = resolvePalette({ bg_color: '#ffffff', heading_color: '#123456' }, tallMeta);
  assert.equal(p.heading_color, '#123456');
  assert.ok(luminance(p.body_color) < 0.5); // body still derived for the light bg
});

// ── resolveVisualVars: arg ▸ kit.visual ▸ default merge (the kit→compose path) ──
test('visual vars: a brand kit supplies identity so the caller passes none', () => {
  const visual = { bg_color: '#05091e', accent: '#1df7ed', handle: '@brand', default_template: 'square-tall' };
  const { template, variables, appliedFromKit } = resolveVisualVars({ headline: 'Hi' }, visual);
  assert.equal(template, 'square-tall');           // from kit default_template
  assert.equal(variables.bg_color, '#05091e');     // from kit
  assert.equal(variables.handle, '@brand');        // from kit
  assert.equal(variables.accent, '#1df7ed');       // from kit
  assert.ok(appliedFromKit.includes('handle') && appliedFromKit.includes('default_template'));
  // end-to-end: those kit colors survive into the resolved palette (default bg)
  assert.equal(resolvePalette(variables, tallMeta).body_color, '#8ac0dd');
});

test('visual vars: explicit args override the kit', () => {
  const visual = { accent: '#1df7ed', handle: '@brand' };
  const { variables, appliedFromKit } = resolveVisualVars({ headline: 'Hi', accent: '#ff0000' }, visual);
  assert.equal(variables.accent, '#ff0000');       // arg wins
  assert.ok(!appliedFromKit.includes('accent'));   // not counted as kit-applied
  assert.ok(appliedFromKit.includes('handle'));    // handle still from kit
});

test('visual vars: content fields of the newer templates pass through', () => {
  const { variables } = resolveVisualVars({ headline: 'Hi', stat: '3', items: ['a', 'b'], source: 's' }, { handle: '@brand' });
  assert.deepEqual([variables.stat, variables.items, variables.source, 'code' in variables], ['3', ['a', 'b'], 's', false]);
});

test('uploadRendered sends the JPEG, keeps warnings and registers the asset', async t => {
  const realFetch = globalThis.fetch;
  process.env.HONKTEST__IMGBB_API_KEY = 'test-key';
  t.after(() => { globalThis.fetch = realFetch; delete process.env.HONKTEST__IMGBB_API_KEY; });
  let sent;
  globalThis.fetch = async (url, init) => {
    sent = Buffer.from(init.body.get('image'), 'base64');
    return new Response(JSON.stringify({ success: true, data: { url: 'https://i.example/card.jpg' } }));
  };
  const card = await render('cover', { headline: 'Hi', icon_url: 'http://127.0.0.1/x.png' });
  const result = await uploadRendered(card, { provider: 'imgbb', account: 'honktest' });
  assert.ok(sent.equals(card.buffer));
  assert.deepEqual([result.url, result.template, result.dimensions, result.warnings.length],
    ['https://i.example/card.jpg', 'cover', { width: 1080, height: 1350 }, 1]);
  const [asset] = assets.list({ source: 'compose' });
  assert.deepEqual([asset.url, asset.format, asset.width, asset.height], ['https://i.example/card.jpg', 'jpeg', 1080, 1350]);
});
