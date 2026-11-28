"""Render assets/base.pdf to sRGB rasters for the on-screen preview and the image
export. Renders in CMYK (values untouched), then converts with the artwork's own
profile (Coated FOGRA39, taken from the illustration PSD) to sRGB via ImageMagick.
Usage: build_rgb.py <base.pdf> <fogra39.icc> <srgb.icc> <out_dir> <tmp_dir>"""
import sys, subprocess, pymupdf
base, cmyk_icc, srgb_icc, out, tmp = sys.argv[1:6]
DPI = 300
pymupdf.TOOLS.set_icc(False)  # no colour management inside MuPDF: keep the CMYK values as they are
doc = pymupdf.open(base)
for i, name in enumerate(['outside', 'inside']):
    page = doc[i]
    page.set_cropbox(page.trimbox)
    pix = page.get_pixmap(dpi=DPI, colorspace=pymupdf.csCMYK, alpha=False)
    psd = f'{tmp}/{name}.psd'; pix.save(psd)
    common = ['magick', psd + '[0]', '+profile', '*', '-profile', cmyk_icc, '-profile', srgb_icc, '-strip']
    subprocess.check_call(common + ['-quality', '90', f'{out}/{name}.jpg'])
    subprocess.check_call(common + ['-resize', '50%', '-quality', '86', f'{out}/{name}-preview.jpg'])
    print(name, pix.width, pix.height)
