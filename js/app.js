import { layout, SECTIONS, PANELS, PAGE, formatPrice } from './layout.js';
import { makeFonts, FONT_FILES } from './fonts.js';
import { drawOps, hitTest } from './render-canvas.js';
import { buildPdf, readMenuFromPdf } from './export-pdf.js';
import { zip } from './zip.js';
import { sanitize, loadMenu, saveMenu, keepVersion, listVersions, clone, LIMITS, KEY } from './store.js';
import { DEFAULT_MENU } from './defaults.js';

const $ = (id) => document.getElementById(id);
const TABS = [
  { id: 'drinks', name: 'Drinks' },
  { id: 'bites', name: 'Bites' },
  { id: 'food', name: 'Food' },
  { id: 'outside', name: 'Buitenkant' },
];
const TAB_NAME = Object.fromEntries(TABS.map((t) => [t.id, t.name]));
const MAX_PREVIEW_SCALE = 2.4; // px per pt in "Dit paneel"

const state = { menu: null, tab: 'drinks', view: 'panel', result: null, activeRef: null, undo: [], redo: [], lastKey: null, lastAt: 0, lastRow: null };
let fonts = null;
const images = {};
const cache = {};

// ------------------------------------------------------------------ helpers

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
}

async function fetchBytes(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' (' + r.status + ')');
  return new Uint8Array(await r.arrayBuffer());
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(url));
    img.src = url;
  });
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// ------------------------------------------------------------------ data access

function locate(ref) {
  const p = ref.split('.');
  if (p[0] === 'outside') return [state.menu.outside, p[1]];
  if (p[0] === 'bites' && p[1] === 'note') return [state.menu.bites, 'note'];
  if (p[0] === 'bites' && p[1] === 'p') return [state.menu.bites.partners[+p[2]], p[3]];
  const sec = state.menu[p[0]] && state.menu[p[0]].sections[+p[1]];
  return [sec && sec.rows[+p[2]], p[3]];
}
function setRef(ref, value) {
  const [obj, key] = locate(ref);
  if (obj && key) obj[key] = value;
}

// ------------------------------------------------------------------ history

function record(key) {
  const now = Date.now();
  if (!(key && key === state.lastKey && now - state.lastAt < 2500)) {
    state.undo.push(JSON.stringify(state.menu));
    if (state.undo.length > 200) state.undo.shift();
  }
  state.redo.length = 0;
  state.lastKey = key || null;
  state.lastAt = now;
}
// Put a different menu in place (undo, redo, another window) without losing the
// user's place: go to the tab that changed and keep the cursor in its field.
function swapMenu(next, said) {
  const before = state.menu;
  const focused = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.ref : null;
  state.menu = next;
  state.lastKey = null;
  const changed = TABS.map((t) => t.id).filter((id) => JSON.stringify(before[id]) !== JSON.stringify(next[id]));
  const jump = changed.length && !changed.includes(state.tab);
  if (jump) state.tab = changed[0];
  renderForm();
  if (jump) { $('editor').scrollTop = 0; $('stage').scrollTop = 0; state.activeRef = null; }
  update();
  const el = focused && !jump ? $('form').querySelector(`[data-ref="${focused}"]`) : null;
  if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) { /* not a text field */ } }
  if (jump && said) toast(`${said} in ${TAB_NAME[state.tab]}.`);
}
function undo() {
  if (!state.undo.length) return;
  state.redo.push(JSON.stringify(state.menu));
  swapMenu(JSON.parse(state.undo.pop()), 'Ongedaan gemaakt');
}
function redo() {
  if (!state.redo.length) return;
  state.undo.push(JSON.stringify(state.menu));
  swapMenu(JSON.parse(state.redo.pop()), 'Opnieuw gedaan');
}
function replaceMenu(menu, why) {
  keepVersion(state.menu, why);
  record(null);
  state.menu = sanitize(menu);
  renderForm();
  update();
}

// ------------------------------------------------------------------ saving

let saveTimer = null;
let saveWarned = false;
let savedJson = null; // the menu as it was last written to, or read from, this browser
function saveNow() {
  clearTimeout(saveTimer);
  const json = JSON.stringify(state.menu);
  if (json === savedJson) return;
  if (saveMenu(state.menu)) { savedJson = json; return; }
  if (saveWarned) return;
  saveWarned = true;
  toast('Bewaren in deze browser lukt niet. Gebruik \u201CBewaar als bestand\u201D.');
}
function scheduleSave() {
  clearTimeout(saveTimer);
  if (JSON.stringify(state.menu) !== savedJson) saveTimer = setTimeout(saveNow, 350);
}
// Another window saved the menu: show that version here too, so two windows never
// drift apart and quietly overwrite each other.
function adoptFromOtherWindow(raw) {
  let other;
  try { other = sanitize(JSON.parse(raw).menu); } catch (e) { return; }
  const json = JSON.stringify(other);
  if (json === JSON.stringify(state.menu)) { savedJson = json; return; }
  clearTimeout(saveTimer);
  record(null);
  savedJson = json;
  swapMenu(other);
  toast('Het menu is in een ander venster aangepast. Dit venster toont nu die versie.', 'Ongedaan maken', undo);
}

// ------------------------------------------------------------------ update cycle

function update() {
  state.result = layout(state.menu, fonts);
  renderTabs();
  renderIssues();
  markFields();
  drawPreview();
  scheduleSave();
}

function errorsFor(tab) {
  return state.result.issues.filter((i) => i.ref.split('.')[0] === tab);
}

function tabStatus(id) {
  const errs = errorsFor(id).filter((i) => i.level === 'error');
  let used, tight = 0, over = false, scale = 1;
  if (id === 'outside') { used = Math.max(state.result.usage.intro, state.result.usage.contact); scale = state.result.usage.outsideScale; }
  else ({ used, tight, over, scale } = state.result.usage[id]);
  if (errs.length) over = true;
  let label = 'Ruimte';
  if (over) label = errs.some((i) => /te vol|te lang/.test(i.msg)) ? 'Past niet' : 'Probleem';
  else if (scale < 1) label = `Letters ${Math.round(scale * 100)}%`;
  else if (tight > 0) label = 'Compact';
  else if (used > 0.9) label = 'Bijna vol';
  return { used: Math.min(1, Math.max(0.04, used)), cls: over ? 'over' : tight > 0 || scale < 1 ? 'tight' : '', label };
}

function renderTabs() {
  const nav = $('tabs');
  if (!nav.children.length) {
    for (const t of TABS) {
      nav.append(h('button', { 'data-tab': t.id, role: 'tab', onclick: () => setTab(t.id) },
        h('span', { class: 't-row' }, h('span', { class: 't-name', text: t.name }), h('span', { class: 't-state' })), h('span', { class: 'meter' }, h('i'))));
    }
  }
  for (const btn of nav.children) {
    const id = btn.dataset.tab;
    const s = tabStatus(id);
    btn.className = (id === state.tab ? 'on ' : '') + s.cls;
    btn.setAttribute('aria-selected', id === state.tab);
    btn.querySelector('.t-state').textContent = s.label;
    btn.querySelector('.meter i').style.width = Math.round(s.used * 100) + '%';
  }
}

function renderIssues() {
  const box = $('issues');
  const ed = $('editor');
  const typing = $('form').contains(document.activeElement) ? document.activeElement : null;
  const topBefore = typing ? typing.getBoundingClientRect().top : 0;
  box.textContent = '';
  const here = errorsFor(state.tab).filter((i) => !i.soft);
  for (const i of here.filter((x) => x.level === 'error').concat(here.filter((x) => x.level !== 'error'))) {
    box.append(h('button', { class: 'issue ' + (i.level === 'error' ? '' : 'warn'), text: i.msg, onclick: () => focusRef(i.ref) }));
  }
  for (const t of TABS) {
    if (t.id === state.tab) continue;
    const n = errorsFor(t.id).filter((x) => x.level === 'error').length;
    if (n) box.append(h('button', { class: 'issue', onclick: () => setTab(t.id) }, h('b', { text: t.name + ': ' }), n === 1 ? 'er is daar 1 probleem. Bekijk het.' : `er zijn daar ${n} problemen. Bekijk ze.`));
  }
  // a card appearing or disappearing above the form must not move the field under the cursor
  if (typing) ed.scrollTop += typing.getBoundingClientRect().top - topBefore;
}

function markFields() {
  const bad = new Set(state.result.issues.filter((i) => i.level === 'error').map((i) => i.ref));
  const hint = new Map(state.result.issues.filter((i) => i.soft).map((i) => [i.ref, i.msg]));
  for (const el of $('form').querySelectorAll('[data-ref]')) {
    el.classList.toggle('bad', bad.has(el.dataset.ref));
    el.classList.toggle('hint', hint.has(el.dataset.ref));
    if (hint.has(el.dataset.ref)) el.title = hint.get(el.dataset.ref); else el.removeAttribute('title');
  }
}

// ------------------------------------------------------------------ form

function autosize(el) {
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}

function field(ref, value, cls, placeholder, extra) {
  return h('input', { class: 'f ' + cls, 'data-ref': ref, value: value || '', placeholder, autocomplete: 'off', spellcheck: 'true', 'aria-label': placeholder, ...(extra || {}) });
}
function area(ref, value, cls, placeholder) {
  return h('textarea', { class: 'f ' + cls, 'data-ref': ref, rows: '1', placeholder, 'aria-label': placeholder, spellcheck: 'true' }, value || '');
}

function toolButtons(path, index, count, addLabel) {
  return h('div', { class: 'tools' },
    h('button', { 'data-act': 'insert', 'data-path': path, title: addLabel, 'aria-label': addLabel, text: '+' }),
    h('button', { 'data-act': 'up', 'data-path': path, title: 'Omhoog', 'aria-label': 'Omhoog', disabled: index === 0, text: '↑' }),
    h('button', { 'data-act': 'down', 'data-path': path, title: 'Omlaag', 'aria-label': 'Omlaag', disabled: index === count - 1, text: '↓' }),
    h('button', { class: 'del', 'data-act': 'delete', 'data-path': path, title: 'Verwijderen', 'aria-label': 'Verwijderen', text: '×' }));
}

function renderSection(panel, si) {
  const sec = state.menu[panel].sections[si];
  const def = SECTIONS[sec.key];
  const rows = h('div', { class: 'rows', 'data-list': `${panel}.${si}` });
  sec.rows.forEach((r, ri) => {
    const path = `${panel}.${si}.${ri}`;
    const tools = toolButtons(path, ri, sec.rows.length, 'Nieuw item hieronder');
    let row;
    if (r.type === 'sub') {
      row = h('div', { class: 'row sub' }, field(path + '.name', r.name, 'name', 'Tussentitel'), tools);
    } else if (r.type === 'text') {
      row = h('div', { class: 'row long' }, h('div', { class: 'row-fields' }, area(path + '.name', r.name, 'para', 'Tekst')), tools);
    } else if (r.type === 'note') {
      row = h('div', { class: 'row long' }, h('div', { class: 'row-fields' }, area(path + '.name', r.name, 'para', 'Opmerking (wordt schuin gezet)')), tools);
    } else {
      row = h('div', { class: 'row item' },
        h('div', { class: 'row-fields' },
          h('div', { class: 'row-main' },
            field(path + '.name', r.name, 'name', 'Naam'),
            field(path + '.extra', r.extra, 'extra', panel === 'food' ? 'Extra, bv. [veggie]' : panel === 'drinks' ? 'Extra, bv. 33cl' : 'Extra'),
            field(path + '.price', formatPrice(r.price), 'price', 'Prijs', { inputmode: 'decimal' })),
          area(path + '.desc', r.desc, 'desc', 'Beschrijving')),
        tools);
    }
    rows.append(row);
  });
  if (!sec.rows.length) rows.append(h('p', { class: 'empty', text: 'Leeg. Dit onderdeel staat nu niet op het menu.' }));
  const full = sec.rows.length >= LIMITS.rows;
  const add = (type, label) => h('button', { 'data-act': 'add', 'data-path': `${panel}.${si}`, 'data-type': type, disabled: full, text: label });
  rows.append(h('div', { class: 'add' }, add('item', '+ Item'), add('sub', '+ Tussentitel'), add('note', '+ Opmerking'), add('text', '+ Tekst')));
  return h('div', { class: 'sec' }, h('h2', { text: def.title }), rows);
}

function renderForm() {
  const form = $('form');
  const scroller = $('editor');
  const keepScroll = scroller.scrollTop;
  form.textContent = '';
  const tab = state.tab;
  if (tab === 'outside') {
    const block = (title, ref, value) => h('div', { class: 'sec' }, h('h2', { text: title }),
      h('div', { class: 'rows' }, h('div', { class: 'row' }, h('div', { class: 'row-fields' }, area(ref, value, 'para', title)))));
    form.append(
      block('Introtekst', 'outside.intro', state.menu.outside.intro),
      block('Adres en openingsuren', 'outside.contact', state.menu.outside.contact));
  } else {
    state.menu[tab].sections.forEach((_, si) => form.append(renderSection(tab, si)));
    if (tab === 'bites') {
      const list = state.menu.bites.partners;
      const rows = h('div', { class: 'rows', 'data-list': 'bites.p' });
      list.forEach((p, i) => {
        const path = `bites.p.${i}`;
        rows.append(h('div', { class: 'row item' },
          h('div', { class: 'row-fields' }, h('div', { class: 'row-main' }, field(path + '.cat', p.cat, 'name', 'Wat')), area(path + '.name', p.name, 'desc', 'Wie')),
          toolButtons(path, i, list.length, 'Nieuwe regel hieronder')));
      });
      if (!list.length) rows.append(h('p', { class: 'empty', text: 'Leeg.' }));
      rows.append(h('div', { class: 'add' }, h('button', { 'data-act': 'add', 'data-path': 'bites.p', disabled: list.length >= LIMITS.partners, text: '+ Regel' })));
      form.append(
        h('div', { class: 'sec' }, h('h2', { text: 'Werkt samen met' }), rows),
        h('div', { class: 'sec' }, h('h2', { text: 'Opmerking onderaan' }),
          h('div', { class: 'rows' }, h('div', { class: 'row' }, field('bites.note', state.menu.bites.note, '', 'Opmerking onderaan')))));
    }
  }
  form.querySelectorAll('textarea').forEach(autosize);
  scroller.scrollTop = keepScroll;
}

function setTab(id) {
  if (state.tab !== id) {
    state.tab = id;
    state.activeRef = null;
    state.lastRow = null;
    $('editor').scrollTop = 0;
    renderForm();
    $('stage').scrollTop = 0;
  }
  update();
}

function focusRef(ref) {
  const tab = ref.split('.')[0];
  if (tab !== state.tab) setTab(tab);
  showPane('edit');
  const form = $('form');
  const el = form.querySelector(`[data-ref="${ref}"]`) || form.querySelector(`[data-ref^="${ref}."]`) || form.querySelector(`[data-ref^="${ref}"]`);
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.focus({ preventScroll: true });
  if (el.select && el.tagName === 'INPUT') el.select();
}

// add / move / delete
function listOf(path) {
  const p = path.split('.');
  if (p[0] === 'bites' && p[1] === 'p') return { list: state.menu.bites.partners, base: 'bites.p', index: p[2] == null ? null : +p[2], partner: true, max: LIMITS.partners };
  return { list: state.menu[p[0]].sections[+p[1]].rows, base: `${p[0]}.${p[1]}`, index: p[2] == null ? null : +p[2], max: LIMITS.rows };
}
function blank(type, partner) {
  if (partner) return { cat: '', name: '' };
  return type === 'item' ? { type, name: '', extra: '', price: '', desc: '' } : { type, name: '' };
}

let lastDelete = 0;
function act(action, path, type) {
  const { list, base, index, partner, max } = listOf(path);
  if (action === 'add' || action === 'insert') {
    if (list.length >= max) return;
    record(null);
    const at = action === 'insert' ? index + 1 : list.length;
    list.splice(at, 0, blank(type || 'item', partner));
    renderForm();
    update();
    focusRef(`${base}.${at}.${partner ? 'cat' : 'name'}`);
    return;
  }
  if (action === 'delete') {
    if (Date.now() - lastDelete < 500) return;
    lastDelete = Date.now();
    $('form').classList.add('cooldown');
    setTimeout(() => $('form').classList.remove('cooldown'), 500);
    record(null);
    const [gone] = list.splice(index, 1);
    state.lastRow = null;
    renderForm();
    update();
    const what = (gone.name || gone.cat || '').split('\n')[0].trim();
    toast(what ? `“${what.slice(0, 40)}” is verwijderd.` : 'Verwijderd.', 'Ongedaan maken', undo);
    return;
  }
  const to = index + (action === 'up' ? -1 : 1);
  if (to < 0 || to >= list.length) return;
  record(null);
  [list[index], list[to]] = [list[to], list[index]];
  renderForm();
  update();
  const btn = $('form').querySelector(`[data-act="${action}"][data-path="${base}.${to}"]`);
  if (btn && !btn.disabled) btn.focus(); else focusRef(`${base}.${to}`);
}

// ------------------------------------------------------------------ preview

function currentView() {
  const page = state.tab === 'outside' ? 0 : 1;
  if (page === 1 && state.view === 'panel') return { page, x0: PANELS[state.tab].x0, x1: PANELS[state.tab].x1, y0: 0, y1: PAGE.h, fit: 'width' };
  return { page, x0: 0, x1: PAGE.w, y0: 0, y1: PAGE.h, fit: 'width' };
}

let viewScale = 1;
function drawPreview() {
  if (!state.result) return;
  const stage = $('stage');
  const canvas = $('canvas');
  const v = currentView();
  const pad = parseFloat(getComputedStyle(stage).paddingLeft) * 2;
  const availW = Math.max(120, stage.clientWidth - pad);
  const availH = Math.max(120, stage.clientHeight - pad);
  const w = v.x1 - v.x0;
  let scale = availW / w;
  const hgt = v.y1 - v.y0;
  if (v.fit === 'contain') scale = Math.min(scale, availH / hgt);
  else scale = Math.min(scale, MAX_PREVIEW_SCALE);
  viewScale = scale;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const cssW = Math.round(w * scale), cssH = Math.round(hgt * scale);
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const img = images[v.page === 0 ? 'outside' : 'inside'];
  const ip = img.naturalWidth / PAGE.w;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, v.x0 * ip, v.y0 * ip, w * ip, hgt * ip, 0, 0, canvas.width, canvas.height);
  drawOps(ctx, state.result.pages[v.page].ops, fonts, { scale: scale * dpr, ox: v.x0, oy: v.y0 }, { activeRef: state.activeRef });
}

function followActive() {
  if (!state.activeRef || !state.result) return;
  const v = currentView();
  const ops = state.result.pages[v.page].ops.filter((o) => o.ref && (o.ref === state.activeRef || o.ref.startsWith(state.activeRef + '.')));
  if (!ops.length) return;
  const stage = $('stage');
  const canvas = $('canvas');
  const top = (Math.min(...ops.map((o) => o.y)) - v.y0) * viewScale + canvas.offsetTop;
  const bottom = (Math.max(...ops.map((o) => o.y)) - v.y0) * viewScale + canvas.offsetTop;
  if (top - 60 < stage.scrollTop) stage.scrollTo({ top: Math.max(0, top - 120), behavior: 'smooth' });
  else if (bottom + 60 > stage.scrollTop + stage.clientHeight) stage.scrollTo({ top: bottom + 120 - stage.clientHeight, behavior: 'smooth' });
}

function showPane(which) {
  $('body').classList.toggle('show-preview', which === 'preview');
  $('show-edit').classList.toggle('on', which !== 'preview');
  $('show-preview').classList.toggle('on', which === 'preview');
  if (which === 'preview') requestAnimationFrame(drawPreview);
}

// ------------------------------------------------------------------ dialogs and toast

let focusBeforeDialog = null;
function openDialog(...content) {
  const d = $('dialog');
  if ($('overlay').hidden) focusBeforeDialog = document.activeElement;
  d.textContent = '';
  d.append(...content.flat().filter(Boolean));
  $('overlay').hidden = false;
  const buttons = d.querySelectorAll('button:not(:disabled)');
  if (buttons.length) buttons[buttons.length - 1].focus();
  else { d.tabIndex = -1; d.focus(); }
}
function closeDialog() {
  if ($('overlay').hidden) return;
  $('overlay').hidden = true;
  if (focusBeforeDialog && document.contains(focusBeforeDialog)) focusBeforeDialog.focus({ preventScroll: true });
  focusBeforeDialog = null;
}
function trapTab(e) {
  if ($('overlay').hidden) return false;
  const buttons = [...$('dialog').querySelectorAll('button:not(:disabled)')];
  e.preventDefault();
  if (!buttons.length) return true;
  const i = buttons.indexOf(document.activeElement);
  buttons[(i + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
  return true;
}

let toastTimer = null;
function toast(msg, actionLabel, action) {
  const t = $('toast');
  t.textContent = '';
  t.append(h('span', { text: msg }));
  if (actionLabel) t.append(h('button', { text: actionLabel, onclick: () => { t.hidden = true; action(); } }));
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 7000);
}

function confirmDialog(title, text, yes, onYes) {
  openDialog(h('h2', { text: title }), h('p', { text }),
    h('div', { class: 'actions' }, h('button', { class: 'btn', text: 'Annuleren', onclick: closeDialog }),
      h('button', { class: 'btn primary', text: yes, onclick: () => { closeDialog(); onYes(); } })));
}

// ------------------------------------------------------------------ export

async function exportPdf() {
  if (!cache.base) cache.base = await fetchBytes('assets/base.pdf');
  const bytes = await buildPdf({ PDFLib: window.PDFLib, baseBytes: cache.base, fonts, result: state.result, menu: state.menu });
  download(new Blob([bytes], { type: 'application/pdf' }), `golden-gai-menu-${today()}.pdf`);
}

function pageCanvas(page, img) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  drawOps(ctx, state.result.pages[page].ops, fonts, { scale: img.naturalWidth / PAGE.w, ox: 0, oy: 0 });
  return c;
}
// Browsers write JPEGs tagged 72 dpi. The images are made at 300 dpi, so say so:
// layout programs then place them at their real size.
function tagDpi(bytes, dpi) {
  const jfif = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes[3] === 0xe0 && bytes[6] === 0x4a && bytes[7] === 0x46 && bytes[8] === 0x49 && bytes[9] === 0x46 && bytes[10] === 0;
  if (jfif) { bytes[13] = 1; bytes[14] = dpi >> 8; bytes[15] = dpi & 255; bytes[16] = dpi >> 8; bytes[17] = dpi & 255; }
  return bytes;
}
function canvasBytes(canvas, type, quality) {
  return new Promise((resolve, reject) => canvas.toBlob(async (b) => (b ? resolve(tagDpi(new Uint8Array(await b.arrayBuffer()), 300)) : reject(new Error('Afbeelding maken mislukt'))), type, quality));
}
async function exportImages() {
  if (!cache.outside) cache.outside = await loadImage('assets/outside.jpg');
  if (!cache.inside) cache.inside = await loadImage('assets/inside.jpg');
  const files = [];
  const inside = pageCanvas(1, cache.inside);
  const k = inside.width / PAGE.w;
  for (const id of ['drinks', 'bites', 'food']) {
    const x0 = Math.round(PANELS[id].x0 * k), x1 = Math.round(PANELS[id].x1 * k);
    const c = document.createElement('canvas');
    c.width = x1 - x0;
    c.height = inside.height;
    c.getContext('2d').drawImage(inside, x0, 0, x1 - x0, inside.height, 0, 0, x1 - x0, inside.height);
    files.push({ name: `golden-gai-${id}.jpg`, bytes: await canvasBytes(c, 'image/jpeg', 0.95) });
  }
  files.push({ name: 'golden-gai-binnenkant.jpg', bytes: await canvasBytes(inside, 'image/jpeg', 0.95) });
  files.push({ name: 'golden-gai-buitenkant.jpg', bytes: await canvasBytes(pageCanvas(0, cache.outside), 'image/jpeg', 0.92) });
  download(zip(files), `golden-gai-menu-afbeeldingen-${today()}.zip`);
}

const EXPORTS = {
  pdf: { run: exportPdf, done: 'De PDF staat bij je downloads. Stuur dat bestand naar de drukker: A4 liggend, drieluik, CMYK, met 2 mm afloop en snijtekens.' },
  jpg: { run: exportImages, done: 'Het zip-bestand met de JPEG-afbeeldingen staat bij je downloads: Drinks, Bites en Food apart, plus de hele binnen- en buitenkant.' },
};

async function runExport(kind) {
  const close = () => h('div', { class: 'actions' }, h('button', { class: 'btn primary', text: 'Sluiten', onclick: closeDialog }));
  const errors = state.result.issues.filter((i) => i.level === 'error');
  if (errors.length) {
    openDialog(h('h2', { text: 'Nog niet klaar' }),
      h('div', { class: 'blocked' }, 'Eerst nog even dit oplossen:', h('ul', {}, errors.map((e) => h('li', { text: `${TAB_NAME[e.ref.split('.')[0]]}: ${e.msg}` })))), close());
    return;
  }
  openDialog(h('h2', { text: 'Exporteren' }), h('div', { class: 'busy' }, h('div', { class: 'spin' }), h('span', { text: 'Bezig met maken. Dit duurt enkele seconden.' })));
  try {
    await new Promise((r) => setTimeout(r, 30));
    await EXPORTS[kind].run();
    keepVersion(state.menu, 'Geëxporteerd');
    openDialog(h('h2', { text: 'Klaar' }), h('p', { text: EXPORTS[kind].done }), close());
  } catch (e) {
    console.error(e);
    openDialog(h('h2', { text: 'Dat lukte niet' }), h('p', { text: 'Het bestand kon niet gemaakt worden. Controleer de internetverbinding en probeer opnieuw. Je menu is niet verloren.' }),
      h('div', { class: 'actions' }, h('button', { class: 'btn', text: 'Sluiten', onclick: closeDialog }), h('button', { class: 'btn primary', text: 'Opnieuw proberen', onclick: () => runExport(kind) })));
  }
}

// ------------------------------------------------------------------ file menu

async function openFile(file) {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let data;
    if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
      data = await readMenuFromPdf({ PDFLib: window.PDFLib, bytes });
      if (!data) throw new Error('no menu in pdf');
    } else {
      data = JSON.parse(new TextDecoder().decode(bytes));
      if (data && data.menu) data = data.menu;
      if (!data || typeof data !== 'object' || !(data.drinks || data.food || data.bites || data.outside)) throw new Error('not a menu');
    }
    replaceMenu(data, 'Voor het openen van een bestand');
    toast('Bestand geopend.', 'Ongedaan maken', undo);
  } catch (e) {
    console.error(e);
    openDialog(h('h2', { text: 'Dit bestand kan niet geopend worden' }),
      h('p', { text: 'Kies een menu dat je hier bewaard hebt (.json) of een PDF die met deze pagina gemaakt is. Je huidige menu is niet veranderd.' }),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', text: 'Sluiten', onclick: closeDialog })));
  }
}

function versionsDialog() {
  const list = listVersions();
  const fmt = new Intl.DateTimeFormat('nl-BE', { dateStyle: 'long', timeStyle: 'short' });
  openDialog(h('h2', { text: 'Vorige versies' }),
    h('p', { text: list.length ? 'Bij elke export en voor elke grote wijziging wordt hier een kopie bewaard, in deze browser.' : 'Er zijn nog geen vorige versies. Er wordt er een bewaard bij elke export.' }),
    list.length ? h('ul', { class: 'versions' }, list.map((v) => h('li', {},
      h('span', {}, fmt.format(new Date(v.at)), h('small', { text: v.label || '' })),
      h('button', { class: 'btn small', text: 'Terugzetten', onclick: () => { closeDialog(); replaceMenu(v.menu, 'Voor het terugzetten van een versie'); toast('Versie teruggezet.', 'Ongedaan maken', undo); } })))) : null,
    h('div', { class: 'actions' }, h('button', { class: 'btn', text: 'Sluiten', onclick: closeDialog })));
}

function fileAction(actName) {
  if (actName === 'export-pdf') runExport('pdf');
  else if (actName === 'export-jpg') runExport('jpg');
  else if (actName === 'save-file') {
    download(new Blob([JSON.stringify({ app: 'goldengai-menu', savedAt: new Date().toISOString(), menu: state.menu }, null, 2)], { type: 'application/json' }), `golden-gai-menu-${today()}.json`);
  } else if (actName === 'open-file') {
    $('file-input').value = '';
    $('file-input').click();
  } else if (actName === 'versions') versionsDialog();
  else if (actName === 'reset') {
    confirmDialog('Terug naar het originele menu?', 'Alle teksten en prijzen worden vervangen door het originele menu. Je huidige menu wordt eerst bewaard bij Vorige versies.', 'Ja, terugzetten',
      () => { replaceMenu(clone(DEFAULT_MENU), 'Voor het terugzetten naar het origineel'); toast('Het originele menu staat terug.', 'Ongedaan maken', undo); });
  }
}

// ------------------------------------------------------------------ drag to reorder

// Drag a card by any part of it (except its buttons, or a field you are typing in)
// to move it within its list. Mouse and pen only: on touch the arrows do this, so
// that scrolling the page with a finger keeps working.
function wireDrag(form) {
  let drag = null;
  const rowsOf = (list) => [...list.children].filter((c) => c.classList.contains('row'));

  form.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.pointerType === 'touch') return;
    const row = e.target.closest('.row');
    if (!row || e.target.closest('button') || !row.parentElement.dataset.list) return;
    const fieldEl = e.target.closest('input, textarea');
    if (fieldEl && fieldEl === document.activeElement) return; // selecting text, not dragging
    drag = { row, list: row.parentElement, y: e.clientY, x: e.clientX, scroll: $('editor').scrollTop, active: false, to: null };
    document.body.classList.add('drag-armed'); // no text selection can start from this press
  });
  // The browser's own drag of selected text would move letters between fields.
  form.addEventListener('dragstart', (e) => e.preventDefault());
  // A press that may become a drag never selects text, on the page or inside a field.
  document.addEventListener('selectstart', (e) => { if (drag) e.preventDefault(); });

  const place = (e) => {
    const { row, list } = drag;
    const others = rowsOf(list).filter((r) => r !== row);
    let to = 0;
    for (const r of others) { const b = r.getBoundingClientRect(); if (e.clientY > b.top + b.height / 2) to++; }
    drag.to = to;
    const box = list.getBoundingClientRect();
    let y;
    if (!others.length) y = 0;
    else if (to === 0) y = others[0].getBoundingClientRect().top - box.top - 4;
    else y = others[to - 1].getBoundingClientRect().bottom - box.top + 2;
    drag.line.style.top = y + 'px';
    row.style.transform = `translateY(${e.clientY - drag.y + ($('editor').scrollTop - drag.scroll)}px)`;
  };

  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (e.buttons === 0) { end(false); return; } // the button was released where we could not see it
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      drag.active = true;
      const el = document.activeElement;
      // Firefox keeps a selection inside a field after it loses focus: collapse it first
      if (el && el.setSelectionRange) { try { el.setSelectionRange(0, 0); } catch (err) { /* not a text field */ } }
      if (el && el.blur) el.blur();
      const sel = window.getSelection();
      if (sel) sel.removeAllRanges();
      document.body.classList.add('dragging');
      drag.row.classList.add('drag');
      drag.line = h('div', { class: 'drop-line' });
      drag.list.append(drag.line);
    }
    e.preventDefault();
    const stray = window.getSelection();
    if (stray && !stray.isCollapsed) stray.removeAllRanges();
    const ed = $('editor');
    const r = ed.getBoundingClientRect();
    if (e.clientY < r.top + 50) ed.scrollTop -= 14;
    else if (e.clientY > r.bottom - 50) ed.scrollTop += 14;
    place(e);
  });

  function end(commit) {
    if (!drag) return;
    const d = drag;
    drag = null;
    document.body.classList.remove('drag-armed');
    if (!d.active) return;
    document.body.classList.remove('dragging');
    d.row.classList.remove('drag');
    d.row.style.transform = '';
    d.line.remove();
    const from = rowsOf(d.list).indexOf(d.row);
    if (!commit || d.to == null || d.to === from) return;
    const { list } = listOf(d.list.dataset.list);
    record(null);
    const [moved] = list.splice(from, 1);
    list.splice(d.to, 0, moved);
    state.lastRow = null;
    renderForm();
    update();
  }
  window.addEventListener('pointerup', () => end(true));
  window.addEventListener('pointercancel', () => end(false));
  window.addEventListener('blur', () => end(false));
  document.addEventListener('visibilitychange', () => end(false));
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag && drag.active) end(false); });
}

// ------------------------------------------------------------------ events

function wire() {
  const form = $('form');
  form.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.dataset || !el.dataset.ref) return;
    record('edit:' + el.dataset.ref);
    setRef(el.dataset.ref, el.value);
    if (el.tagName === 'TEXTAREA') autosize(el);
    update();
    followActive();
  });
  form.addEventListener('focusin', (e) => {
    const ref = e.target.dataset && e.target.dataset.ref;
    if (!ref) return;
    state.activeRef = ref;
    const p = ref.split('.');
    state.lastRow = p[0] === 'outside' || p[1] === 'note' ? null : p.slice(0, 3).join('.');
    drawPreview();
    followActive();
  });
  form.addEventListener('focusout', (e) => {
    const el = e.target;
    if (el.classList && el.classList.contains('price')) {
      const nice = formatPrice(el.value);
      if (nice !== el.value) { record('edit:' + el.dataset.ref); el.value = nice; setRef(el.dataset.ref, nice); update(); }
    }
    setTimeout(() => {
      if (!form.contains(document.activeElement) || !document.activeElement.dataset.ref) { state.activeRef = null; drawPreview(); }
    }, 0);
  });
  form.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (btn && !btn.disabled) act(btn.dataset.act, btn.dataset.path, btn.dataset.type);
  });
  form.addEventListener('keydown', (e) => {
    // Enter in a one-line field moves on instead of doing nothing
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
      e.preventDefault();
      const all = [...form.querySelectorAll('[data-ref]')];
      const next = all[all.indexOf(e.target) + 1];
      if (next) next.focus();
    }
  });

  wireDrag(form);

  $('canvas').addEventListener('click', (e) => {
    const r = $('canvas').getBoundingClientRect();
    const v = currentView();
    const ref = hitTest(state.result.pages[v.page].ops, v.x0 + (e.clientX - r.left) / viewScale, v.y0 + (e.clientY - r.top) / viewScale);
    if (ref) focusRef(ref);
  });
  new ResizeObserver(() => drawPreview()).observe($('stage'));

  $('show-edit').addEventListener('click', () => showPane('edit'));
  $('show-preview').addEventListener('click', () => showPane('preview'));
  $('actions').addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) fileAction(b.dataset.act); });
  $('file-input').addEventListener('change', (e) => { if (e.target.files[0]) openFile(e.target.files[0]); });
  $('overlay').addEventListener('mousedown', (e) => { if (e.target === $('overlay') && !$('dialog').querySelector('.busy')) closeDialog(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && trapTab(e)) return;
    if (!$('overlay').hidden && (e.metaKey || e.ctrlKey)) return; // no undo behind an open dialog
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    else if (e.key === 'Escape') { if (!$('dialog').querySelector('.busy')) closeDialog(); }
  });
  window.addEventListener('pagehide', saveNow);
  window.addEventListener('storage', (e) => { if (e.key === KEY && e.newValue) adoptFromOtherWindow(e.newValue); });
}

// ------------------------------------------------------------------ boot

async function boot() {
  $('boot-retry').hidden = true;
  $('boot-msg').textContent = 'Menu laden…';
  try {
    if (!window.fontkit || !window.PDFLib) throw new Error('libraries');
    const keys = Object.keys(FONT_FILES);
    const [fontBytes, inside, outside] = await Promise.all([
      Promise.all(keys.map((k) => fetchBytes(FONT_FILES[k]))),
      loadImage('assets/inside.jpg'),
      loadImage('assets/outside-preview.jpg'),
    ]);
    fonts = makeFonts(Object.fromEntries(keys.map((k, i) => [k, fontBytes[i]])), window.fontkit);
    images.inside = inside;
    images.outside = outside;
  } catch (e) {
    console.error(e);
    $('boot-msg').textContent = location.protocol === 'file:'
      ? 'Deze pagina werkt alleen via de website, niet als los bestand op de computer.'
      : 'Het laden lukte niet. Controleer de internetverbinding.';
    $('boot-retry').hidden = false;
    return;
  }
  const loaded = loadMenu();
  state.menu = loaded.menu;
  if (loaded.existed) savedJson = JSON.stringify(state.menu);
  $('boot').hidden = true;
  $('app').hidden = false;
  wire();
  renderForm();
  setTab(state.tab);
}

$('boot-retry').addEventListener('click', boot);
boot();
