// Press PDF: the original artwork PDF (CMYK, bleed, crop marks, output intent)
// with the text set on top in 100% black, overprinting, fonts embedded.
//
// Fonts are embedded the way InDesign embedded them in the original file: as
// simple Type 1C fonts (the bare CFF program plus a one-byte encoding). That is
// the most widely supported construct there is, and it avoids pdf-lib's own
// OpenType embedding, which produces font programs that Poppler rejects.

const INFO_KEY = 'GGMenuData';
const TRIM = { x: 26.6693, top: 621.9447 }; // trim box inside the media box, in PDF space
const FIRST_CODE = 33;
const PER_ENCODING = 223; // codes 33..255

function cffTable(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = dv.getUint16(4);
  for (let i = 0; i < n; i++) {
    const o = 12 + i * 16;
    if (String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]) === 'CFF ')
      return bytes.subarray(dv.getUint32(o + 8), dv.getUint32(o + 8) + dv.getUint32(o + 12));
  }
  throw new Error('Font has no CFF table');
}

const hex2 = (n) => n.toString(16).toUpperCase().padStart(2, '0');
const hex4 = (n) => n.toString(16).toUpperCase().padStart(4, '0');
function utf16hex(cp) {
  if (cp <= 0xffff) return hex4(cp);
  const c = cp - 0x10000;
  return hex4(0xd800 + (c >> 10)) + hex4(0xdc00 + (c & 0x3ff));
}

function toUnicodeCMap(cps) {
  const rows = cps.map((cp, i) => `<${hex2(FIRST_CODE + i)}> <${utf16hex(cp)}>`);
  const blocks = [];
  for (let i = 0; i < rows.length; i += 100) {
    const part = rows.slice(i, i + 100);
    blocks.push(`${part.length} beginbfchar\n${part.join('\n')}\nendbfchar`);
  }
  return [
    '/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def', '/CMapType 2 def',
    '1 begincodespacerange', '<00> <FF>', 'endcodespacerange',
    ...blocks, 'endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end',
  ].join('\n');
}

// Embed one font for the characters actually used. Returns code lookup per character.
function embedFont(L, doc, font, usedCps) {
  const ctx = doc.context;
  const fk = font.font;
  const name = fk.postscriptName;
  const k = 1000 / font.upm;
  const file = ctx.register(ctx.flateStream(cffTable(font.bytes), { Subtype: 'Type1C' }));
  const descriptor = ctx.register(ctx.obj({
    Type: 'FontDescriptor', FontName: name, Flags: 4,
    FontBBox: [fk.bbox.minX * k, fk.bbox.minY * k, fk.bbox.maxX * k, fk.bbox.maxY * k].map(Math.round),
    ItalicAngle: 0, Ascent: Math.round(fk.ascent * k), Descent: Math.round(fk.descent * k),
    CapHeight: Math.round((fk.capHeight || fk.ascent) * k), StemV: 80, FontFile3: file,
  }));
  const cps = [...usedCps].sort((a, b) => a - b);
  const lookup = new Map(); // code point -> { enc, code }
  const refs = [];
  for (let e = 0; e * PER_ENCODING < cps.length; e++) {
    const chunk = cps.slice(e * PER_ENCODING, (e + 1) * PER_ENCODING);
    chunk.forEach((cp, i) => lookup.set(cp, { enc: e, code: FIRST_CODE + i }));
    const dict = ctx.obj({
      Type: 'Font', Subtype: 'Type1', BaseFont: name,
      FirstChar: FIRST_CODE, LastChar: FIRST_CODE + chunk.length - 1,
      Widths: chunk.map((cp) => Math.round(font.adv(cp) * 1000 * 1000) / 1000),
      Encoding: { Type: 'Encoding', Differences: [FIRST_CODE, ...chunk.map((cp) => font.glyph(cp).name)] },
      FontDescriptor: descriptor,
      ToUnicode: ctx.register(ctx.flateStream(toUnicodeCMap(chunk))),
    });
    refs.push(ctx.register(dict));
  }
  return { lookup, refs };
}

export async function buildPdf({ PDFLib, baseBytes, fonts, result, menu }) {
  const L = PDFLib;
  const doc = await L.PDFDocument.load(baseBytes, { updateMetadata: false });

  const used = {};
  for (const page of result.pages)
    for (const op of page.ops)
      if (op.t === 'text') for (const ch of op.str) (used[op.f] || (used[op.f] = new Set())).add(ch.codePointAt(0));
  const embedded = {};
  for (const key of Object.keys(used)) embedded[key] = embedFont(L, doc, fonts[key], used[key]);

  doc.getPages().forEach((page, pi) => {
    const keys = {};
    const fontKey = (f, enc) => {
      const id = f + enc;
      if (!keys[id]) keys[id] = page.node.newFontDictionary('GG' + f.toUpperCase() + enc, embedded[f].refs[enc]);
      return keys[id];
    };
    const gs = page.node.newExtGState('GGop', doc.context.obj({ Type: 'ExtGState', OP: true, op: true, OPM: 1 }));
    const ops = [L.pushGraphicsState(), L.setGraphicsState(gs), L.setFillingCmykColor(0, 0, 0, 1), L.setStrokingCmykColor(0, 0, 0, 1)];
    for (const op of result.pages[pi].ops) {
      const y = TRIM.top - op.y;
      if (op.t === 'rect') {
        ops.push(L.setLineWidth(op.lw), L.rectangle(TRIM.x + op.x, y - op.h, op.w, op.h), L.stroke());
        continue;
      }
      const font = fonts[op.f];
      const tc = (op.tr * op.s) / 1000;
      const skew = op.skew ? Math.tan((op.skew * Math.PI) / 180) : 0;
      // split the run wherever the one-byte encoding changes (practically never)
      let x = TRIM.x + op.x, runX = x, run = '', enc = -1;
      const flush = () => {
        if (!run) return;
        ops.push(L.beginText(), L.setFontAndSize(fontKey(op.f, enc), op.s), L.setCharacterSpacing(tc),
          L.setTextMatrix(1, 0, skew, 1, runX, y), L.showText(L.PDFHexString.of(run)), L.endText());
        run = '';
      };
      for (const ch of op.str) {
        const cp = ch.codePointAt(0);
        const g = embedded[op.f].lookup.get(cp);
        if (g.enc !== enc) { flush(); enc = g.enc; runX = x; }
        run += hex2(g.code);
        x += font.adv(cp) * op.s + tc;
      }
      flush();
    }
    ops.push(L.popGraphicsState());
    page.pushOperators(...ops);
  });

  doc.setTitle('Golden Gai menu');
  doc.setModificationDate(new Date());
  doc.setProducer('Golden Gai menu editor');
  // The menu travels inside the PDF, so any exported PDF can be reopened in the editor.
  doc.getInfoDict().set(L.PDFName.of(INFO_KEY), L.PDFHexString.fromText(JSON.stringify(menu)));

  const out = await doc.save({ useObjectStreams: false });
  // Keep the original's PDF 1.3 header: nothing newer than 1.3 is used.
  if (out[0] === 0x25 && out[5] === 0x31 && out[6] === 0x2e) out[7] = 0x33;
  return out;
}

// Read the menu back out of a PDF made by this tool. Returns null if there is none.
export async function readMenuFromPdf({ PDFLib, bytes }) {
  const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
  const v = doc.getInfoDict().lookup(PDFLib.PDFName.of(INFO_KEY));
  if (!v || typeof v.decodeText !== 'function') return null;
  try { return JSON.parse(v.decodeText()); } catch (e) { return null; }
}
