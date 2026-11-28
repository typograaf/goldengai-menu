"""Build assets/base.pdf: the original press PDF with every text object and the
supplier-box outline removed. Artwork, crop marks, boxes and output intent stay
byte-identical. Usage: build_base.py <original.pdf> <out.pdf>"""
import sys, pikepdf
src, out = sys.argv[1], sys.argv[2]
pdf = pikepdf.open(src)
for n, page in enumerate(pdf.pages):
    ops = pikepdf.parse_content_stream(page)
    keep, in_text, i, dropped_box = [], False, 0, False
    while i < len(ops):
        o = ops[i]; op = str(o.operator)
        if op == 'BT': in_text = True
        elif op == 'ET': in_text = False; i += 1; continue
        if in_text: i += 1; continue
        # marked-content wrappers around text are harmless but empty: drop them
        if op in ('BDC', 'EMC', 'BMC'): i += 1; continue
        if n == 1 and op == 're' and i + 1 < len(ops) and str(ops[i+1].operator) == 'S':
            w, h = float(o.operands[2]), float(o.operands[3])
            if abs(w - 160.76) < 0.1 and abs(h - 288.18) < 0.1:
                dropped_box = True; i += 2; continue
        keep.append(o); i += 1
    page.Contents = pdf.make_stream(pikepdf.unparse_content_stream(keep))
    if '/Font' in page.Resources: del page.Resources['/Font']
    print('page', n + 1, 'ops', len(ops), '->', len(keep), 'box removed' if dropped_box else '')
pdf.remove_unreferenced_resources()
pdf.save(out, object_stream_mode=pikepdf.ObjectStreamMode.disable, compress_streams=True, force_version='1.3')
