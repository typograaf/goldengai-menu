"""Preflight of an exported press PDF against the PDF/X-1a:2001 rules and the
original file. Not a replacement for the printer's own preflight, but it checks
the same things a PDF/X-1a profile checks, plus a few print-safety ones.

Usage: preflight.py <exported.pdf> <original GG_MENU_V3.pdf> [fonts dir]
Needs pikepdf, pymupdf, fonttools."""
import sys, re, io
import pikepdf, pymupdf
from fontTools.cffLib import CFFFontSet
from fontTools.pens.basePen import NullPen

path, ref_path = sys.argv[1], sys.argv[2]
pdf = pikepdf.open(path)
ref = pikepdf.open(ref_path)
results = []

def check(name, ok, detail=''):
    results.append(ok)
    print(('PASS  ' if ok else 'FAIL  ') + name + ((' :: ' + str(detail)) if detail != '' else ''))

def info(name, detail):
    print('info  ' + name + ' :: ' + str(detail))

raw = open(path, 'rb').read()

# ---------------------------------------------------------------- file level
check('header is PDF 1.3', raw[:8] == b'%PDF-1.3', raw[:8])
check('not encrypted', not pdf.is_encrypted)
check('classic cross-reference table, no object streams (PDF 1.5 features)', b'/ObjStm' not in raw and b'/XRef' not in raw)
check('file has an ID in the trailer', '/ID' in pdf.trailer)
problems = pdf.check_pdf_syntax()
check('syntax check (qpdf)', not problems, problems)

d = pdf.docinfo
check('Info: GTS_PDFXVersion = PDF/X-1:2001', str(d.get('/GTS_PDFXVersion')) == 'PDF/X-1:2001', d.get('/GTS_PDFXVersion'))
check('Info: GTS_PDFXConformance = PDF/X-1a:2001', str(d.get('/GTS_PDFXConformance')) == 'PDF/X-1a:2001')
check('Info: Trapped is True or False', str(d.get('/Trapped')) in ('/True', '/False'), d.get('/Trapped'))
check('Info: Title present', bool(str(d.get('/Title', ''))), d.get('/Title'))
date = re.compile(r"^D:\d{14}([Z+-].*)?$")
check('Info: CreationDate and ModDate present and well-formed', bool(date.match(str(d.get('/CreationDate', '')))) and bool(date.match(str(d.get('/ModDate', '')))), (str(d.get('/CreationDate')), str(d.get('/ModDate'))))

ois = pdf.Root.get('/OutputIntents')
x = [o for o in (ois or []) if str(o.get('/S')) == '/GTS_PDFX']
check('exactly one GTS_PDFX output intent', len(x) == 1)
if x:
    o = x[0]
    check('output intent has OutputConditionIdentifier', bool(str(o.get('/OutputConditionIdentifier', ''))), str(o.get('/OutputConditionIdentifier')) + ' / ' + str(o.get('/Info')))
    prof = o.get('/DestOutputProfile')
    if prof is not None:
        b = prof.read_bytes()
        check('output profile is a CMYK ICC profile', b[16:20] == b'CMYK' and int(prof.get('/N', 0)) == 4, (b[12:16], b[16:20], len(b)))

root_keys = set(str(k) for k in pdf.Root.keys())
check('no JavaScript, actions, forms or embedded files in the catalog', not (root_keys & {'/OpenAction', '/AA', '/AcroForm', '/Names', '/JavaScript'}), sorted(root_keys))

# ---------------------------------------------------------------- pages
ALLOWED_CS = {'/DeviceCMYK', '/DeviceGray'}
BAD_FILTERS = {'/LZWDecode', '/JBIG2Decode', '/JPXDecode'}

def cs_ok(cs):
    if isinstance(cs, pikepdf.Name):
        return str(cs) in ALLOWED_CS, str(cs)
    if isinstance(cs, pikepdf.Array):
        kind = str(cs[0])
        if kind in ('/Separation', '/DeviceN'):
            return cs_ok(cs[2])[0], kind + ' -> ' + str(cs[2] if isinstance(cs[2], pikepdf.Name) else cs[2][0])
        if kind == '/Indexed':
            return cs_ok(cs[1])[0], 'Indexed ' + str(cs[1])
        if kind == '/Pattern':
            return True, 'Pattern'
        return False, kind
    return False, str(cs)

for n, (page, rpage) in enumerate(zip(pdf.pages, ref.pages), 1):
    box = lambda p, k: [round(float(v), 3) for v in p[k]] if k in p else None
    media, trim, bleed = box(page, '/MediaBox'), box(page, '/TrimBox'), box(page, '/BleedBox')
    check(f'p{n}: has a TrimBox and no ArtBox', trim is not None and '/ArtBox' not in page, 'ArtBox present' if '/ArtBox' in page else trim)
    inside = lambda a, b: a[0] >= b[0] - 0.01 and a[1] >= b[1] - 0.01 and a[2] <= b[2] + 0.01 and a[3] <= b[3] + 0.01
    check(f'p{n}: trim inside bleed inside media', inside(trim, bleed) and inside(bleed, media))
    mm = lambda v: round(v / 72 * 25.4, 2)
    check(f'p{n}: trim size is A4 landscape, bleed 2 mm all round', abs(mm(trim[2] - trim[0]) - 297) < 0.05 and abs(mm(trim[3] - trim[1]) - 210) < 0.05 and all(abs(mm(abs(trim[i] - bleed[i])) - 2) < 0.05 for i in range(4)), (mm(trim[2] - trim[0]), mm(trim[3] - trim[1]), [mm(abs(trim[i] - bleed[i])) for i in range(4)]))
    check(f'p{n}: boxes identical to the original file', all(box(page, k) == box(rpage, k) for k in ('/MediaBox', '/TrimBox', '/BleedBox')))
    check(f'p{n}: no annotations', len(page.get('/Annots', [])) == 0)
    check(f'p{n}: no transparency group or page-level actions', '/Group' not in page and '/AA' not in page)

    res = page.Resources
    # colour spaces named in resources
    bad = []
    for name, cs in (res.get('/ColorSpace') or {}).items():
        ok, what = cs_ok(cs)
        if not ok: bad.append((str(name), what))
    check(f'p{n}: resource colour spaces are CMYK, gray or spot only', not bad, bad or {str(k): cs_ok(v)[1] for k, v in (res.get('/ColorSpace') or {}).items()})
    # images
    bad, dpi = [], []
    for name, xo in (res.get('/XObject') or {}).items():
        if str(xo.get('/Subtype')) != '/Image': bad.append((str(name), 'non-image XObject ' + str(xo.get('/Subtype')))); continue
        ok, what = cs_ok(xo.ColorSpace)
        f = xo.get('/Filter'); filters = {str(f)} if isinstance(f, pikepdf.Name) else {str(i) for i in (f or [])}
        if not ok or (filters & BAD_FILTERS) or '/SMask' in xo or '/OPI' in xo or xo.get('/Interpolate', False):
            bad.append((str(name), what, filters))
    check(f'p{n}: images are CMYK/gray, no soft masks, no LZW/JBIG2/JPEG2000, no OPI', not bad, bad)
    # content stream: colour operators and graphics states
    ops = pikepdf.parse_content_stream(page)
    rgb = [str(o.operator) for o in ops if str(o.operator) in ('rg', 'RG')]
    check(f'p{n}: no RGB colour operators in the page content', not rgb, len(rgb))
    cs_used = {str(o.operands[0]) for o in ops if str(o.operator) in ('cs', 'CS')}
    check(f'p{n}: colour spaces selected in content are allowed ones', all(c in ALLOWED_CS or c in {str(k) for k in (res.get("/ColorSpace") or {})} or c == '/Pattern' for c in cs_used), cs_used)
    gs_bad = []
    for name, gs in (res.get('/ExtGState') or {}).items():
        ca, CA, bm, sm = float(gs.get('/ca', 1)), float(gs.get('/CA', 1)), str(gs.get('/BM', '/Normal')), str(gs.get('/SMask', '/None'))
        if ca != 1 or CA != 1 or bm not in ('/Normal', '/Compatible') or sm != '/None' or '/TR' in gs or '/TR2' in gs or '/HT' in gs:
            gs_bad.append((str(name), ca, CA, bm, sm))
    check(f'p{n}: no transparency, transfer curves or halftones in graphics states', not gs_bad, gs_bad)
    inline = [o for o in ops if str(o.operator) == 'INLINE IMAGE']
    check(f'p{n}: no inline images', not inline)

    # fonts
    fonts = res.get('/Font') or {}
    for name, f in fonts.items():
        label = f'p{n}: font {str(f.BaseFont)[1:]}'
        fd = f.get('/FontDescriptor')
        prog = fd is not None and (fd.get('/FontFile3') or fd.get('/FontFile') or fd.get('/FontFile2'))
        check(label + ' is embedded', bool(prog), str(f.Subtype))
        if not prog: continue
        cff = CFFFontSet(); cff.decompile(io.BytesIO(prog.read_bytes()), None)
        top = cff[cff.fontNames[0]]
        check(label + ': name in the PDF matches the embedded program', cff.fontNames[0] == str(f.BaseFont)[1:] == str(fd.FontName)[1:], cff.fontNames[0])
        cs = top.CharStrings
        first, widths = int(f.FirstChar), [float(w) for w in f.Widths]
        diffs = list(f.Encoding.Differences)
        names, code = {}, None
        for item in diffs:
            if isinstance(item, pikepdf.Name): names[code] = str(item)[1:]; code += 1
            else: code = int(item)
        missing = [g for g in names.values() if g not in cs]
        check(label + ': every encoded glyph exists in the font program', not missing, missing[:5])
        wrong = []
        for c, g in names.items():
            if g not in cs: continue
            t2 = cs[g]; t2.draw(NullPen())  # drawing resolves the width against nominalWidthX
            w = t2.width
            if abs(w - widths[c - first]) > 0.6: wrong.append((g, w, widths[c - first]))
        check(label + f': widths in the PDF equal the widths in the font ({len(names)} glyphs)', not wrong, wrong[:4])
        check(label + ' has a ToUnicode map (text stays searchable)', '/ToUnicode' in f)

    # text operators: colour and overprint state for everything this tool added
    text_fill = set(); in_text = False; fill = None; gs_now = None; text_gs = set(); sizes = set()
    for o in ops:
        op = str(o.operator)
        if op == 'k': fill = tuple(round(float(v), 3) for v in o.operands)
        elif op in ('g', 'rg', 'sc', 'scn'): fill = (op,) + tuple(str(v) for v in o.operands)
        elif op == 'gs': gs_now = str(o.operands[0])
        elif op == 'BT': in_text = True
        elif op == 'ET': in_text = False
        elif op == 'Tf': sizes.add(round(float(o.operands[1]), 2))
        elif op in ('Tj', 'TJ') and in_text: text_fill.add(fill); text_gs.add(gs_now)
    check(f'p{n}: all text is 100% black only (0 0 0 1)', text_fill == {(0.0, 0.0, 0.0, 1.0)}, text_fill)
    gsd = res.get('/ExtGState') or {}
    check(f'p{n}: all text overprints (OP true, OPM 1)', all(g in gsd and bool(gsd[g].get('/OP')) and bool(gsd[g].get('/op')) and int(gsd[g].get('/OPM', 0)) == 1 for g in text_gs), text_gs)
    info(f'p{n}: text sizes used (pt)', sorted(sizes))

# ---------------------------------------------------------------- geometry of the text (MuPDF)
doc = pymupdf.open(path)
FOLDS = {0: [274.96, 558.43], 1: [283.46, 566.93]}  # from the InDesign fold guides
for n, page in enumerate(doc):
    tb = page.trimbox
    words = page.get_text('words')
    left = min(w[0] for w in words) - tb.x0; right = tb.x1 - max(w[2] for w in words)
    top = min(w[1] for w in words) - tb.y0; bottom = tb.y1 - max(w[3] for w in words)
    mm = lambda v: round(v / 72 * 25.4, 1)
    check(f'p{n+1}: all text at least 5 mm inside the trim edge', min(left, right, top, bottom) >= 5 / 25.4 * 72, f'left {mm(left)} right {mm(right)} top {mm(top)} bottom {mm(bottom)} mm')
    crossing = [w[4] for w in words for f in FOLDS[n] if w[0] - tb.x0 < f - 0.5 and w[2] - tb.x0 > f + 0.5]
    near = min(min(abs(w[0] - tb.x0 - f), abs(w[2] - tb.x0 - f)) for w in words for f in FOLDS[n])
    check(f'p{n+1}: no text crosses a fold', not crossing, crossing[:3] or f'nearest text is {mm(near)} mm from a fold')

# ---------------------------------------------------------------- ink (MuPDF, no colour management)
pymupdf.TOOLS.set_icc(False)
for n, page in enumerate(doc):
    page.set_cropbox(page.trimbox)
    pix = page.get_pixmap(dpi=72, colorspace=pymupdf.csCMYK, alpha=False)
    s = pix.samples; total = len(s) // 4
    over300 = over320 = 0; mx = 0
    for i in range(0, len(s), 4):
        t = (s[i] + s[i + 1] + s[i + 2] + s[i + 3]) * 100 // 255
        if t > mx: mx = t
        if t > 300: over300 += 1
        if t > 320: over320 += 1
    info(f'p{n+1}: total ink coverage (artwork, unchanged from the original)', f'max {mx}%, {over300 * 100 / total:.2f}% of the page above 300%, {over320 * 100 / total:.2f}% above 320%')

print()
print(f'{sum(results)} of {len(results)} checks passed')
sys.exit(0 if all(results) else 1)
