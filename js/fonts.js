// Font metrics straight from the font files (via fontkit), so line breaks and
// positions never depend on how a browser happens to render text.

export const FONT_FILES = { k: 'fonts/knockout30.otf', m: 'fonts/bergenmono.otf', f: 'fonts/flicker.otf' };

export function makeFonts(bytes, fontkit) {
  const out = {};
  for (const key of Object.keys(FONT_FILES)) {
    const font = fontkit.create(bytes[key]);
    const upm = font.unitsPerEm;
    const cache = new Map();
    const glyph = (cp) => {
      let g = cache.get(cp);
      if (!g) { g = font.glyphForCodePoint(cp); cache.set(cp, g); }
      return g;
    };
    out[key] = {
      font, upm, bytes: bytes[key],
      // "has" means it would actually print: some font files map a character to an empty glyph
      has: (cp) => font.hasGlyphForCodePoint(cp) && (glyph(cp).path.commands.length > 0 || glyph(cp).advanceWidth > 0 && /\s/.test(String.fromCodePoint(cp))),
      adv: (cp) => glyph(cp).advanceWidth / upm,
      gid: (cp) => glyph(cp).id,
      glyph,
    };
  }
  return out;
}
