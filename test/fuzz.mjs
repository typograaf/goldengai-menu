// Throws thousands of awkward menus at the layout engine. It must never crash,
// and a menu it calls export-ready must sit entirely inside the safe area of the page.
//   node test/fuzz.mjs [count]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const fontkit = require(path.join(root, 'vendor/fontkit.umd.min.js'));
const PDFLib = require(path.join(root, 'vendor/pdf-lib.min.js'));
const { layout, PAGE } = await import(path.join(root, 'js/layout.js'));
const { makeFonts, FONT_FILES } = await import(path.join(root, 'js/fonts.js'));
const { sanitize } = await import(path.join(root, 'js/store.js'));
const { buildPdf } = await import(path.join(root, 'js/export-pdf.js'));
const { DEFAULT_MENU } = await import(path.join(root, 'js/defaults.js'));
const bytes = {};
for (const [k, f] of Object.entries(FONT_FILES)) bytes[k] = new Uint8Array(fs.readFileSync(path.join(root, f)));
const fonts = makeFonts(bytes, fontkit);
const base = fs.readFileSync(path.join(root, 'assets/base.pdf'));

let seed = 12345;
const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const cp = (n) => String.fromCodePoint(n);
const WORDS = ['ramen', 'Supercalifragilisticexpialidociousbroth', 'miso', 'ei', cp(0x1f35c), 'caf' + cp(0xe9), 'S' + cp(0x14d) + 'ba', cp(0x20ac), 'a/b', '', ' ', '\t', 'x\ny', '[veggie]', cp(0x2019) + 't', '100%', cp(0x65e5) + cp(0x672c), 'W'.repeat(50), '-', cp(0x2028), cp(0xad)];
const MILD = ['ramen', 'miso', 'ei', 'huisgemaakte', 'komkommer', 'met', 'en', 'geroosterde', 'bloemkool', '33cl', '[veggie]', 'Vi' + cp(0xf1) + 'a', 'cr' + cp(0xe8) + 'me', 'sake,', 'shiitake.', 'buikspek', 'van', 'de'];
let mild = false;
const text = (n) => Array.from({ length: Math.floor(rnd() * (mild ? n / 2 : n)) }, () => pick(mild ? MILD : WORDS)).join(pick(mild ? [' '] : [' ', ' ', '\n']));
const junk = () => pick([null, undefined, 42, {}, [], 'x', true, { rows: 'no' }, { key: 'bier', rows: [null, 3, { type: 'zzz', name: {} }] }]);

function randomMenu() {
  mild = rnd() < 0.6; // most cases look like something an owner would really type
  const m = JSON.parse(JSON.stringify(DEFAULT_MENU));
  for (const p of ['drinks', 'bites', 'food']) {
    for (const s of m[p].sections) {
      const n = Math.floor(rnd() * (mild ? 7 : 14));
      if (rnd() < 0.7) s.rows = Array.from({ length: n }, () => {
        const type = pick(['item', 'item', 'item', 'sub', 'note', 'text']);
        return type === 'item'
          ? { type, name: text(6), extra: text(3), price: pick(mild ? ['', '5', '2.5', '7/18,50', '14,5'] : ['', '5', '2.5', '7/18,50', 'dagprijs', '9'.repeat(21), text(2)]), desc: text(20) }
          : { type, name: text(25) };
      });
    }
    if (!mild && rnd() < 0.1) m[p].sections = junk();
    if (!mild && rnd() < 0.05) m[p] = junk();
  }
  if (m.bites && typeof m.bites === 'object' && !Array.isArray(m.bites)) {
    if (rnd() < 0.6) m.bites.partners = Array.from({ length: Math.floor(rnd() * (mild ? 16 : 24)) }, () => ({ cat: text(4), name: text(6) }));
    if (rnd() < 0.3) m.bites.note = text(30);
    if (rnd() < 0.05) m.bites.partners = junk();
  }
  if (rnd() < 0.5) m.outside = { intro: text(mild ? 50 : 40), contact: text(30) };
  if (rnd() < 0.05) m.outside = junk();
  return m;
}

const N = +(process.argv[2] || 3000);
let blocked = 0, clean = 0, pdfs = 0;
for (let i = 0; i < N; i++) {
  const menu = sanitize(i === 0 ? null : i === 1 ? 'garbage' : randomMenu());
  const res = layout(menu, fonts);
  const errors = res.issues.filter((x) => x.level === 'error');
  for (const [pi, page] of res.pages.entries()) {
    for (const op of page.ops) {
      if (!Number.isFinite(op.x) || !Number.isFinite(op.y) || !Number.isFinite(op.w)) throw new Error('case ' + i + ': non-finite geometry');
      if (errors.length) continue;
      // an export-ready layout stays inside the trimmed page with a safety margin
      const bottom = op.t === 'rect' ? op.y + op.h : op.y;
      if (op.x < 8 || op.x + op.w > PAGE.w - 8 || op.y < 8 || bottom > PAGE.h - 10)
        throw new Error('case ' + i + ': page ' + pi + ' draws outside the safe area: ' + JSON.stringify(op));
    }
  }
  if (!errors.length) {
    // nothing may print on top of something else: no two pieces of text on one baseline overlap
    for (const page of res.pages) {
      const rows = new Map();
      for (const op of page.ops) if (op.t === 'text') { const k = op.y.toFixed(2); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(op); }
      for (const ops of rows.values()) {
        ops.sort((a, b) => a.x - b.x);
        for (let j = 1; j < ops.length; j++) if (ops[j].x < ops[j - 1].x + ops[j - 1].w - 0.6)
          throw new Error('case ' + i + ': overlapping text: ' + JSON.stringify([ops[j - 1], ops[j]]));
      }
    }
  }
  if (errors.length) blocked++;
  else {
    clean++;
    if (pdfs < 25) { await buildPdf({ PDFLib, baseBytes: base, fonts, result: res, menu }); pdfs++; }
  }
}
console.log(N + ' menus: ' + clean + ' export-ready and inside the safe area, ' + blocked + ' blocked with a message, ' + pdfs + ' PDFs built, 0 crashes');
