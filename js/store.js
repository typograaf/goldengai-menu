// Menu data: validation and safe-keeping in the browser.
import { DEFAULT_MENU } from './defaults.js';

export const KEY = 'goldengai-menu';
const VERSIONS_KEY = 'goldengai-menu-versions';
const MAX_VERSIONS = 15;
const ROW_TYPES = new Set(['item', 'sub', 'text', 'note']);
export const LIMITS = { rows: 40, partners: 30, text: 1200 };

const str = (v, max = LIMITS.text) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '').slice(0, max);
export const clone = (o) => JSON.parse(JSON.stringify(o));

// Whatever comes in (old save, hand-edited file, damaged storage), a complete and
// valid menu comes out. Sections are fixed: unknown ones are ignored, missing ones
// come back with their original content.
export function sanitize(input) {
  const base = clone(DEFAULT_MENU);
  if (!input || typeof input !== 'object') return base;
  const out = { version: 1, outside: { ...base.outside } };
  if (input.outside && typeof input.outside === 'object') {
    if ('intro' in input.outside) out.outside.intro = str(input.outside.intro);
    if ('contact' in input.outside) out.outside.contact = str(input.outside.contact);
  }
  for (const panel of ['drinks', 'bites', 'food']) {
    const src = input[panel] && typeof input[panel] === 'object' ? input[panel] : {};
    const srcSections = Array.isArray(src.sections) ? src.sections : [];
    out[panel] = {
      sections: base[panel].sections.map((sec) => {
        const found = srcSections.find((s) => s && s.key === sec.key);
        if (!found || !Array.isArray(found.rows)) return sec;
        return {
          key: sec.key,
          rows: found.rows.filter((r) => r && typeof r === 'object').slice(0, LIMITS.rows).map((r) => {
            const type = ROW_TYPES.has(r.type) ? r.type : 'item';
            return type === 'item'
              ? { type, name: str(r.name, 200), extra: str(r.extra, 120), price: str(r.price, 60), desc: str(r.desc) }
              : { type, name: str(r.name) };
          }),
        };
      }),
    };
  }
  const b = input.bites && typeof input.bites === 'object' ? input.bites : {};
  out.bites.partners = Array.isArray(b.partners)
    ? b.partners.filter((p) => p && typeof p === 'object').slice(0, LIMITS.partners).map((p) => ({ cat: str(p.cat, 120), name: str(p.name, 300) }))
    : base.bites.partners;
  out.bites.note = 'note' in b ? str(b.note, 300) : base.bites.note;
  return out;
}

function read(key) {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
}

export function loadMenu() {
  const saved = read(KEY);
  return { menu: sanitize(saved && saved.menu), existed: !!(saved && saved.menu) };
}
export const saveMenu = (menu) => write(KEY, { menu, savedAt: Date.now() });

export function listVersions() {
  const v = read(VERSIONS_KEY);
  return Array.isArray(v) ? v.filter((x) => x && x.menu && x.at) : [];
}
// Keep a dated copy. Called before anything that replaces the whole menu, and on export.
export function keepVersion(menu, label) {
  const list = listVersions();
  const json = JSON.stringify(menu);
  if (list.length && JSON.stringify(list[0].menu) === json) { list[0] = { ...list[0], at: Date.now(), label }; }
  else list.unshift({ at: Date.now(), label, menu: clone(menu) });
  return write(VERSIONS_KEY, list.slice(0, MAX_VERSIONS));
}
