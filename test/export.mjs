// Headless check: lay out a menu and write the press PDF with the same code the
// browser runs.  node test/export.mjs [menu.json] [out.pdf]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const PDFLib = require(path.join(root, 'vendor/pdf-lib.min.js'));
const fontkit = require(path.join(root, 'vendor/fontkit.umd.min.js'));
const { layout } = await import(path.join(root, 'js/layout.js'));
const { makeFonts, FONT_FILES } = await import(path.join(root, 'js/fonts.js'));
const { buildPdf, readMenuFromPdf } = await import(path.join(root, 'js/export-pdf.js'));
const { DEFAULT_MENU } = await import(path.join(root, 'js/defaults.js'));

const menu = process.argv[2] && process.argv[2] !== '-' ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) : DEFAULT_MENU;
const out = process.argv[3] || path.join(root, 'test/out.pdf');
const bytes = {};
for (const [k, f] of Object.entries(FONT_FILES)) bytes[k] = new Uint8Array(fs.readFileSync(path.join(root, f)));
const fonts = makeFonts(bytes, fontkit);
const result = layout(menu, fonts);
console.log('usage', JSON.stringify(result.usage));
console.log('issues', result.issues);
const pdf = await buildPdf({ PDFLib, fontkit, baseBytes: fs.readFileSync(path.join(root, 'assets/base.pdf')), fonts, result, menu });
fs.writeFileSync(out, pdf);
const back = await readMenuFromPdf({ PDFLib, bytes: pdf });
console.log('written', out, pdf.length, 'bytes; menu round-trip', JSON.stringify(back) === JSON.stringify(menu));
