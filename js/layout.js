// Layout engine. Pure: (menu, fonts) -> drawing operations + issues.
// The same output drives the on-screen preview, the image export and the press PDF,
// so what the owners see is what gets printed.
//
// All coordinates are in PostScript points from the top-left of the trimmed A4
// landscape page (841.89 x 595.28), y pointing down. Measurements come from
// GG_MENU_V3.pdf.

import { STATIC } from './static.js';

export const PAGE = { w: 841.8898, h: 595.2756 };

// Fold panels of the inside page (100 / 100 / 97 mm).
export const PANELS = {
  drinks: { x0: 0, x1: 283.4646 },
  bites: { x0: 283.4646, x1: 566.9291 },
  food: { x0: 566.9291, x1: 841.8898 },
};

// Fixed sections. `small` = how items under a tussentitel are set in that section.
export const SECTIONS = {
  bier: { label: 'BIER', title: 'Bier' },
  sake: { label: 'SAKE', title: 'Sake' },
  natuurwijn: { label: 'natuurwijn', title: 'Natuurwijn', small: 'caps' },
  fris: { label: 'FRIS', title: 'Fris' },
  warm: { label: 'WARM', title: 'Warm' },
  hapjes: { label: 'hapjes', title: 'Hapjes' },
  ramen: { label: 'RAMEN', title: 'Ramen', small: 'dash' },
  zoet: { label: 'zoet', title: 'Zoet', dx: -1.9 },
};

const COL = {
  drinks: { x: 59.8, right: 250.8, top: 130.4, maxY: 578, descW: 168.6, descLead: 9, descFirst: 9, extraGap: 6.3, extraTr: 0 },
  bites: { x: 343.6, right: 534.7, top: 131.2, maxY: 233, descW: 149.6, descLead: 10, descFirst: 10, extraGap: 6.3, extraTr: 0 },
  food: { x: 627.0, right: 810.0, top: 129.9, maxY: 578, descW: 136.1, descLead: 10, descFirst: 12, extraGap: 2.6, extraTr: -30 },
};

const T = {
  name: { f: 'k', s: 9, tr: 30 },
  mono: { f: 'm', s: 6.5, tr: -30 },
  extra: { f: 'm', s: 6.5, tr: 0 },
  price: { f: 'm', s: 7, tr: 0 },
  label: { f: 'f', s: 5, tr: 0 },
  intro: { f: 'm', s: 6.5, tr: -20 },
  contact: { f: 'm', s: 6.5, tr: 0 },
  para: { f: 'm', s: 6.5, tr: -40 },
  cat: { f: 'k', s: 7, tr: 30 },
};

// When spacing alone cannot make a text fit, the type is set smaller, down to 85%.
const SCALES = [1, 0.96, 0.92, 0.88, 0.85];
const LABEL_PITCH = 7.1;
const LABEL_DX = 24.9;
const NOTE_SKEW = 12;

const BOX = { x: 344.0, y: 247.8, w: 160.7, minBottom: 536.0, maxBottom: 550, textX: 357.7, textRight: 493.2, first: 333.7, tail: 16.3 };
const ALLERGEN = { x: 341.6, y: 567.2, w: 170.7, lead: 10, maxLines: 2 };
const INTRO = { x: 86.3, y: 276.0, w: 98.7, lead: 10, maxY: 376.5 };
const CONTACT = { x: 440.8, y: 400.6, w: 93.4, lead: 9, blank: 5, maxY: 490.5 };

// ---------------------------------------------------------------- text utils

const KNOCKOUT_MAP = { '\u2019': "'", '\u2018': "'", '\u201C': '"', '\u201D': '"', '\u2013': '-', '\u2014': '-', '\u00B4': "'", '`': "'" };

export function clean(str) {
  return String(str == null ? '' : str)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u2028\u2029\u000B\u000C]/g, '\n')
    .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\t\u00A0\u2000-\u200A\u202F]/g, ' ');
}

const oneLine = (s) => clean(s).replace(/\n/g, ' ').replace(/ +/g, ' ').trim();
const multiLine = (s) => clean(s).split('\n').map((l) => l.replace(/ +/g, ' ').trim());

export function formatPrice(raw) {
  const s = oneLine(raw);
  if (!s) return '';
  return s
    .split('/')
    .filter((part) => part.trim())
    .map((part) => {
      const p = part.trim();
      const q = p.toLowerCase().replace(/\u20AC|euro?s?\b|eur\b/g, '').replace(/\s/g, '').replace(/[.,][-\u2013\u2014]+$/, '');
      const m = q.match(/^(\d+)(?:[.,](\d{1,2}))?$/);
      if (!m) return p;
      const dec = m[2];
      if (!dec || /^0+$/.test(dec)) return '\u20AC' + m[1];
      return '\u20AC' + m[1] + ',' + (dec.length === 1 ? dec + '0' : dec);
    })
    .join('/');
}

// ---------------------------------------------------------------- engine

export function layout(menu, fonts) {
  const pages = [{ ops: [] }, { ops: [] }];
  const issues = [];
  const usage = {};
  const badSeen = new Set();
  const scales = {};

  // Make a string safe for a font: map look-alikes, uppercase if asked, drop and
  // report characters the font does not have.
  function prep(str, style, ref, upper) {
    const font = fonts[style.f];
    let out = '';
    for (const ch of str) {
      let set = style.f === 'k' && KNOCKOUT_MAP[ch] ? KNOCKOUT_MAP[ch] : ch;
      if (upper) set = set.toLocaleUpperCase('nl');
      if (ch === ' ' || [...set].every((c) => font.has(c.codePointAt(0)))) out += set;
      else {
        const key = ref + '|' + ch;
        if (!badSeen.has(key)) {
          badSeen.add(key);
          issues.push({ level: 'error', ref, msg: `Het teken \u201C${ch}\u201D bestaat niet in dit lettertype. Vervang of verwijder het.` });
        }
      }
    }
    return out;
  }

  function width(str, style) {
    const font = fonts[style.f];
    let w = 0;
    for (const ch of str) w += font.adv(ch.codePointAt(0)) * style.s + (style.tr * style.s) / 1000;
    return w;
  }

  // Greedy word wrap. Words longer than the line are split.
  function wrapLine(str, style, maxW) {
    const lines = [];
    let cur = '';
    for (let word of str.split(' ')) {
      if (word === '') continue;
      let trial = cur ? cur + ' ' + word : word;
      if (width(trial, style) <= maxW) { cur = trial; continue; }
      if (cur) { lines.push(cur); cur = ''; }
      while (width(word, style) > maxW && [...word].length > 1) {
        const chars = [...word];
        let n = chars.length - 1;
        while (n > 1 && width(chars.slice(0, n).join(''), style) > maxW) n--;
        lines.push(chars.slice(0, n).join(''));
        word = chars.slice(n).join('');
      }
      cur = word;
    }
    if (cur) lines.push(cur);
    return lines;
  }

  // Wrap text that may contain the owner's own line breaks.
  // Returns [{str, hard}] where hard = the line ends a paragraph.
  function wrap(lines, style, maxW) {
    const out = [];
    for (const l of lines) {
      const w = wrapLine(l, style, maxW);
      if (!w.length) { out.push({ str: '', hard: true }); continue; }
      w.forEach((str, i) => out.push({ str, hard: i === w.length - 1 }));
    }
    return out;
  }

  function text(page, str, x, y, style, ref, extra) {
    if (!str) return 0;
    const w = width(str, style);
    pages[page].ops.push({ t: 'text', f: style.f, s: style.s, tr: style.tr, x, y, w, str, ref, ...(extra || {}) });
    return w;
  }

  // ---- outside -------------------------------------------------------------

  for (const [x, y, s, ch] of STATIC.outside) text(0, ch, x, y, { f: 'f', s, tr: 0 });

  {
    const ref = 'outside.intro';
    const src = multiLine(menu.outside.intro).map((l) => prep(l, T.intro, ref));
    while (src.length && !src[src.length - 1]) src.pop();
    const max = Math.floor((INTRO.maxY - INTRO.y) / INTRO.lead) + 1;
    let lines, st, k;
    for (k of SCALES) {
      st = { ...T.intro, s: T.intro.s * k };
      lines = wrap(src, st, INTRO.w);
      if (k === 1) usage.intro = lines.length / max;
      if (INTRO.y + (lines.length - 1) * INTRO.lead * k <= INTRO.maxY + 0.05) break;
    }
    lines.forEach((l, i) => text(0, l.str, INTRO.x, INTRO.y + i * INTRO.lead * k, st, ref));
    const over = INTRO.y + (lines.length - 1) * INTRO.lead * k - INTRO.maxY;
    scales.intro = k;
    if (over > 0.05) {
      const n = Math.max(1, Math.ceil(over / (INTRO.lead * k)));
      issues.push({ level: 'error', ref, msg: `De introtekst is te lang voor het kader, ook met kleinere letters: ongeveer ${n} ${n === 1 ? 'regel' : 'regels'} te veel.` });
    } else if (k < 1) issues.push({ level: 'warn', ref, msg: `De introtekst is lang: de letters staan op ${Math.round(k * 100)}% zodat alles in het kader past.` });
  }

  {
    const ref = 'outside.contact';
    const src = multiLine(menu.outside.contact).map((l) => prep(l, T.contact, ref));
    while (src.length && !src[src.length - 1]) src.pop();
    const run = (k) => {
      const st = { ...T.contact, s: T.contact.s * k };
      const out = [];
      let y = CONTACT.y, first = true, prevBlank = false;
      for (const l of wrap(src, st, CONTACT.w)) {
        if (!l.str) { if (!prevBlank && !first) y += CONTACT.blank * k; prevBlank = true; continue; }
        if (!first) y += CONTACT.lead * k;
        out.push([l.str, y, st]);
        first = false; prevBlank = false;
      }
      return { out, y };
    };
    let res, k;
    for (k of SCALES) {
      res = run(k);
      if (k === 1) usage.contact = (res.y - CONTACT.y) / (CONTACT.maxY - CONTACT.y);
      if (res.y <= CONTACT.maxY + 0.05) break;
    }
    for (const [str, y, st] of res.out) text(0, str, CONTACT.x, y, st, ref);
    scales.contact = k;
    if (res.y > CONTACT.maxY + 0.05) {
      const n = Math.max(1, Math.ceil((res.y - CONTACT.maxY) / (CONTACT.lead * k)));
      issues.push({ level: 'error', ref, msg: `De contacttekst is te lang, ook met kleinere letters: ongeveer ${n} ${n === 1 ? 'regel' : 'regels'} te veel. Ze loopt over de icoontjes onderaan het kader.` });
    } else if (k < 1) issues.push({ level: 'warn', ref, msg: `De contacttekst is lang: de letters staan op ${Math.round(k * 100)}% zodat alles in het kader past.` });
  }

  // ---- inside --------------------------------------------------------------

  for (const [x, y, s, ch] of STATIC.inside) text(1, ch, x, y, { f: 'f', s, tr: 0 });

  // Lay out one column at tightness t (0 = as designed, 1 = as compact as allowed).
  // Returns the ops and the lowest baseline used.
  // k < 1 sets the whole column in smaller type: it is laid out in a column that
  // is 1/k as large and then scaled down around its top-left corner.
  function flow(panel, t, k = 1) {
    const c0 = COL[panel];
    const c = k === 1 ? c0 : { ...c0, right: c0.x + (c0.right - c0.x) / k, maxY: c0.top + (c0.maxY - c0.top) / k, descW: c0.descW / k };
    const ops = [];
    const gaps = { section: 14 - 7 * t, item: 6 - 3 * t, text: 17.5 - 8 * t, note: 10 - 4 * t };
    const put = (str, x, y, style, ref, extra) => {
      if (!str) return 0;
      const w = width(str, style);
      ops.push({ t: 'text', f: style.f, s: style.s, tr: style.tr, x, y, w, str, ref, ...(extra || {}) });
      return w;
    };
    const colW = c.right - c.x;
    let y = null;          // last baseline used in the column
    let labelEnd = -1e9;   // last baseline of the previous section label

    menu[panel].sections.forEach((sec, si) => {
      const def = SECTIONS[sec.key];
      if (!def) return;
      const rows = sec.rows
        .map((r, ri) => ({ r, ri }))
        .filter(({ r }) => oneLine(r.name) || (r.type === 'item' && (oneLine(r.price) || oneLine(r.desc))));
      if (!rows.length) return;

      let start = y == null ? c.top : y + 12 + gaps.section;
      if (start < labelEnd + 14) start = labelEnd + 14;
      let cy = start;
      let prev = null;
      let underSub = false;

      rows.forEach(({ r, ri }, idx) => {
        const ref = `${panel}.${si}.${ri}`;
        const hasDesc = r.type === 'item' && !!oneLine(r.desc);
        const small = r.type === 'item' && underSub && def.small ? def.small : null;
        const kind = r.type === 'item' ? (small ? 'small' : 'big') : r.type;

        // distance from the previous baseline to this row's first baseline
        if (idx > 0) {
          let lead = 12;
          if (kind === 'small') lead = prev.kind === 'sub' ? (small === 'caps' ? 11 : 10) : (small === 'caps' ? 9 : 10);
          if (kind === 'text') lead = 9;
          if (kind === 'note') lead = c.descLead;
          let gap = 0;
          if (prev.kind === 'text') gap = gaps.text;
          else if (prev.kind === 'note') gap = gaps.note;
          else if (kind === 'sub' || kind === 'text') gap = gaps.item;
          else if ((kind === 'big' || kind === 'small') && (prev.kind === 'big' || prev.kind === 'small') && (prev.hasDesc || hasDesc)) gap = gaps.item;
          cy += lead + gap;
        }

        if (kind === 'sub') {
          underSub = true;
          const lines = wrapLine(prep(oneLine(r.name), T.name, ref + '.name', true), T.name, colW);
          lines.forEach((l, i) => { if (i) cy += 11; put(l, c.x, cy, T.name, ref + '.name'); });
        } else if (kind === 'text') {
          const lines = wrap(multiLine(r.name).map((l) => prep(l, T.para, ref + '.name')), T.para, colW);
          lines.forEach((l, i) => {
            if (i) cy += 9;
            const words = l.str.split(' ').filter(Boolean);
            const natural = width(l.str, T.para);
            const slack = (colW - natural) / Math.max(1, words.length - 1);
            const space = width(' ', T.para);
            if (l.hard || words.length < 2 || slack > space * 1.6) { put(l.str, c.x, cy, T.para, ref + '.name'); return; }
            let x = c.x;
            for (const wd of words) x += put(wd, x, cy, T.para, ref + '.name') + space + slack;
          });
        } else if (kind === 'note') {
          const style = T.mono;
          if (idx > 0) { put('-', c.x, cy, style, ref + '.name'); cy += c.descLead; }
          const lines = wrap(multiLine(r.name).map((l) => prep(l, style, ref + '.name')), style, c.descW);
          lines.forEach((l, i) => { if (i) cy += c.descLead; put(l.str, c.x, cy, style, ref + '.name', { skew: NOTE_SKEW }); });
        } else {
          // item
          const price = prep(formatPrice(r.price), T.price, ref + '.price');
          const priceW = width(price, T.price);
          if (priceW > colW * 0.6 && !badSeen.has(ref + '|price')) {
            badSeen.add(ref + '|price');
            issues.push({ level: 'error', ref: ref + '.price', msg: 'Deze prijs is te lang voor de kolom.' });
          }
          const nameMax = Math.max(40, colW - (price ? priceW + 8 : 0));
          put(price, c.right - priceW, cy, T.price, ref + '.price');

          if (kind === 'big') {
            const name = prep(oneLine(r.name), T.name, ref + '.name', true);
            const extraStyle = { ...T.extra, tr: c.extraTr };
            const extra = prep(oneLine(r.extra), extraStyle, ref + '.extra');
            const extraW = width(extra, extraStyle);
            const lines = wrapLine(name, T.name, nameMax);
            let lastW = 0;
            lines.forEach((l, i) => { if (i) cy += 11; lastW = put(l, c.x, cy, T.name, ref + '.name'); });
            if (extra) {
              const gap = lines.length ? c.extraGap : 0;
              if (lastW + gap + extraW <= nameMax) put(extra, c.x + lastW + gap, cy, extraStyle, ref + '.extra');
              else {
                const el = wrapLine(extra, extraStyle, nameMax);
                el.forEach((l) => { cy += 9; put(l, c.x, cy, extraStyle, ref + '.extra'); });
              }
            }
          } else {
            const nm = oneLine(r.name);
            let str = small === 'caps' ? prep(nm, T.mono, ref + '.name', true) : prep(nm ? '- ' + nm : '', T.mono, ref + '.name');
            const extra = prep(oneLine(r.extra), T.mono, ref + '.extra');
            const lines = wrapLine(str, T.mono, nameMax);
            let lastW = 0;
            lines.forEach((l, i) => { if (i) cy += 9; lastW = put(l, c.x, cy, T.mono, ref + '.name'); });
            if (extra) {
              const gap = lines.length ? width(' ', T.mono) : 0;
              if (lastW + gap + width(extra, T.mono) <= nameMax) put(extra, c.x + lastW + gap, cy, T.mono, ref + '.extra');
              else wrapLine(extra, T.mono, nameMax).forEach((l) => { cy += 9; put(l, c.x, cy, T.mono, ref + '.extra'); });
            }
          }

          if (hasDesc) {
            const lines = wrap(multiLine(r.desc).map((l) => prep(l, T.mono, ref + '.desc')), T.mono, Math.min(c.descW, colW));
            while (lines.length && !lines[lines.length - 1].str) lines.pop();
            lines.forEach((l, i) => { cy += i ? c.descLead : (kind === 'small' ? 9 : c.descFirst); put(l.str, c.x, cy, T.mono, ref + '.desc'); });
          }
        }
        prev = { kind, hasDesc };
        if (kind === 'text' || kind === 'note') underSub = false;
      });

      // vertical section label, one letter per line, centred on its axis
      const firstKind = rows[0].r.type;
      let ly = start + (firstKind === 'text' ? 0.7 : -1.9);
      // A label taller than its section may hang below it, but not off the column:
      // then it is bottom-aligned with the section instead (as ZOET is in the original).
      const hang = ly + (def.label.length - 1) * LABEL_PITCH;
      if (hang > c.maxY && hang > cy) ly = Math.max(labelEnd + 14, ly - (hang - Math.max(cy - 1, 0)));
      for (const ch of def.label) {
        const w = width(ch, T.label);
        put(ch, c.x - LABEL_DX - (def.dx || 0) - w / 2, ly, T.label, null, { axis: c.x - LABEL_DX - (def.dx || 0) });
        ly += LABEL_PITCH;
      }
      labelEnd = ly - LABEL_PITCH;
      y = cy;
    });

    let bottom = y == null ? c.top : Math.max(y, labelEnd);
    if (k !== 1) {
      for (const op of ops) {
        op.s *= k; op.w *= k;
        op.y = c0.top + (op.y - c0.top) * k;
        op.x = op.axis != null ? op.axis - op.w / 2 : c0.x + (op.x - c0.x) * k; // section labels stay on their axis
      }
      bottom = c0.top + (bottom - c0.top) * k;
    }
    return { ops, bottom };
  }

  const STEPS = [0, 0.2, 0.4, 0.6, 0.8, 1];
  const NAMES = { drinks: 'Drinks', bites: 'Bites', food: 'Food' };

  // First tighten the spacing, then, if that is not enough, set the type smaller.
  function fit(panel, what) {
    const c = COL[panel];
    const natural = flow(panel, 0);
    let res = natural, t = 0, k = 1;
    const ok = () => res.bottom <= c.maxY + 0.05;
    for (const step of STEPS) { if (ok()) break; if (step === 0) continue; t = step; res = flow(panel, t); }
    for (const sc of SCALES) { if (ok()) break; if (sc === 1) continue; k = sc; res = flow(panel, 1, k); }
    const over = res.bottom - c.maxY;
    pages[1].ops.push(...res.ops);
    const u = (natural.bottom - c.top) / (c.maxY - c.top);
    if (over > 0.05) {
      const n = Math.max(1, Math.ceil(over / (10 * k)));
      issues.push({ level: 'error', ref: panel, msg: `${what} is te vol, ook met kleinere letters: er ${n === 1 ? 'is ongeveer 1 regel' : `zijn ongeveer ${n} regels`} te veel. Verwijder een item of kort een beschrijving in.` });
    } else if (k < 1) issues.push({ level: 'warn', ref: panel, msg: `${what} is vol: de letters staan op ${Math.round(k * 100)}% zodat alles past.` });
    return { used: u, tight: t, scale: k, over: over > 0.05 };
  }

  usage.drinks = fit('drinks', 'Het paneel Drinks');
  const hap = fit('bites', 'Het blok Hapjes');
  usage.food = fit('food', 'Het paneel Food');

  // ---- bites: "werkt samen met" box ---------------------------------------

  function partners(pitch, cont, k = 1) {
    const ops = [];
    const put = (str, x, y, style, ref) => {
      if (!str) return 0;
      const w = width(str, style);
      ops.push({ t: 'text', f: style.f, s: style.s, tr: style.tr, x, y, w, str, ref });
      return w;
    };
    const maxW = (BOX.textRight - BOX.textX) / k;
    let y = null;
    menu.bites.partners.forEach((p, i) => {
      const ref = `bites.p.${i}`;
      const cat = prep(oneLine(p.cat), T.cat, ref + '.cat', true);
      const nameLines = multiLine(p.name).map((l) => prep(l, T.mono, ref + '.name')).filter(Boolean);
      if (!cat && !nameLines.length) return;
      y = y == null ? BOX.first : y + pitch;
      let x = BOX.textX;
      const catLines = wrapLine(cat, T.cat, maxW);
      let lastW = 0;
      catLines.forEach((l, k) => { if (k) y += cont; lastW = put(l, x, y, T.cat, ref + '.cat'); });
      if (!nameLines.length) return;
      const DASH = 10.6; // "  -  " between category and name
      const all = nameLines.flatMap((nl) => wrapLine(nl, T.mono, maxW));
      if (!all.length) return;
      const inline = !!cat && lastW + DASH + width(all[0], T.mono) <= maxW;
      if (inline) {
        const dw = width('-', { ...T.cat, s: 8 });
        put('-', x + lastW + (DASH - dw) / 2 - 0.4, y, { ...T.cat, s: 8 }, ref + '.cat');
        put(all[0], x + lastW + DASH, y, T.mono, ref + '.name');
      }
      all.slice(inline ? 1 : 0).forEach((l, k) => {
        if (cat || inline || k > 0) y += cont;
        put(l, x, y, T.mono, ref + '.name');
      });
    });
    if (k !== 1) {
      for (const op of ops) { op.s *= k; op.w *= k; op.x = BOX.textX + (op.x - BOX.textX) * k; op.y = BOX.first + (op.y - BOX.first) * k; }
      if (y != null) y = BOX.first + (y - BOX.first) * k;
    }
    return { ops, last: y };
  }

  {
    let res, tight = 0, k = 1;
    const tries = [[14, 9], [13, 9], [12, 8.5], [11, 8]];
    const ok = () => res.last == null || res.last + BOX.tail <= BOX.maxBottom + 0.05;
    for (let i = 0; i < tries.length; i++) {
      res = partners(...tries[i]); tight = i / (tries.length - 1);
      if (ok()) break;
    }
    for (const sc of SCALES) { if (ok()) break; if (sc === 1) continue; k = sc; res = partners(11, 8, k); }
    const bottom = Math.max(BOX.minBottom, (res.last == null ? 0 : res.last) + BOX.tail);
    const natural = partners(14, 9);
    const used = natural.last == null ? 0 : (natural.last + BOX.tail - BOX.first) / (BOX.maxBottom - BOX.first);
    const over = bottom > BOX.maxBottom + 0.05;
    pages[1].ops.push({ t: 'rect', x: BOX.x, y: BOX.y, w: BOX.w, h: Math.min(bottom, BOX.maxBottom) - BOX.y, lw: 1 });
    pages[1].ops.push(...res.ops);
    if (over) {
      const n = Math.max(1, Math.ceil((bottom - BOX.maxBottom) / 11));
      issues.push({ level: 'error', ref: 'bites.p', msg: `Het kader \u201CWerkt samen met\u201D is te vol, ook met kleinere letters: er ${n === 1 ? 'is ongeveer 1 regel' : `zijn ongeveer ${n} regels`} te veel.` });
    } else if (k < 1) issues.push({ level: 'warn', ref: 'bites.p', msg: `Het kader \u201CWerkt samen met\u201D is vol: de letters staan op ${Math.round(k * 100)}% zodat alles past.` });
    usage.bites = { used: Math.max(hap.used, used), tight: Math.max(hap.tight, tight), scale: Math.min(hap.scale, k), over: hap.over || over };
  }

  {
    const ref = 'bites.note';
    const lines = wrap(multiLine(menu.bites.note).map((l) => prep(l, T.mono, ref)), T.mono, ALLERGEN.w).filter((l) => l.str);
    lines.forEach((l, i) => text(1, l.str, ALLERGEN.x, ALLERGEN.y + i * ALLERGEN.lead, T.mono, ref, { skew: NOTE_SKEW }));
    if (lines.length > ALLERGEN.maxLines) issues.push({ level: 'error', ref, msg: `De opmerking onderaan is te lang (maximaal ${ALLERGEN.maxLines} regels).` });
  }

  // gentle hints that never block an export
  for (const p of ['drinks', 'bites', 'food']) {
    menu[p].sections.forEach((sec, si) => sec.rows.forEach((r, ri) => {
      if (r.type === 'item' && !oneLine(r.name) && (oneLine(r.price) || oneLine(r.desc)))
        issues.push({ level: 'warn', soft: true, ref: `${p}.${si}.${ri}.name`, msg: 'Dit item heeft nog geen naam.' });
      if (r.type === 'item' && oneLine(r.name) && !oneLine(r.price))
        issues.push({ level: 'warn', soft: true, ref: `${p}.${si}.${ri}.price`, msg: `\u201C${oneLine(r.name)}\u201D heeft geen prijs.` });
    }));
  }

  usage.outsideScale = Math.min(scales.intro, scales.contact);
  return { pages, issues, usage, names: NAMES };
}
