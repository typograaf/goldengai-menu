# Golden Gai menu editor

A static web page that lets the owners of Golden Gai edit their tri-fold menu and
export it for print and for screen. No server, no login, no build step.

Source of the design: `GG_MENU_V3.indd` / `GG_MENU_V3.pdf` (A4 landscape tri-fold,
2 mm bleed, PDF/X-1a, 19 Dec 2019).

## Interface

The interface follows the Figma file "Golden Gai menu editor UI" (key
`keQimTg13VrRMxrxdpiB7v`, frame 1:2): 559 px editor column, 36 px padding, 48 px
between blocks, 6 px gaps, 8/4 px radii, Knockout 30 for all interface text.
`style.css` carries those numbers; change the design there first.

Not in the design and therefore without a button: undo/redo (Cmd/Ctrl+Z still
works), "Vorige versies" and "Terug naar het originele menu" (code is still in
`js/app.js`: `versionsDialog`, `fileAction('reset')`).

## Run it

    cd ~/Documents/goldengai-menu
    python3 -m http.server 8137
    # open http://localhost:8137

It must be served over http(s); opening `index.html` from disk does not work.

## What the owners can change

- Drinks, Bites, Food: every item (name, extra, price, description). Items,
  tussentitels, opmerkingen and tekst can be added, removed and reordered inside
  the fixed sections (Bier, Sake, Natuurwijn, Fris, Warm, Hapjes, Ramen, Zoet).
- Bites: the "Werkt samen met" list and the note at the bottom.
- Buitenkant: the intro text and the address / opening hours.

Illustrations, logo, panel titles and section labels are fixed.

## How it stays safe

- One layout engine (`js/layout.js`) produces a list of drawing operations. The
  preview, the image export and the press PDF all draw that same list, using the
  glyph outlines and advance widths from the font files, not browser text.
- When a panel gets full the spacing is tightened in steps. If that is not
  enough, the type in that panel (or text frame) is set smaller in steps, down to
  85% (`SCALES` in `js/layout.js`), and a note says so. If it still does not fit,
  the panel is marked, a plain message says roughly how many lines are too many,
  and export is blocked.
- Characters the fonts do not have are reported per field and block export.
  Knockout has no curly quotes or dashes: those are mapped to straight ones.
- Everything is saved in the browser on every change, with undo/redo. A dated copy
  is kept on every export and before anything that replaces the whole menu
  (stored in the browser; no button for it in the current design).
- Two open windows stay in step: a save in one shows up in the other.
- The menu data is stored inside every exported PDF, so any PDF made here can be
  opened again with "Open bestand".
- `store.js: sanitize()` turns any input (old save, edited file, damaged storage)
  into a complete valid menu.

## Exports

- **PDF voor de drukker**: `assets/base.pdf` (the original press PDF with all text
  removed: CMYK artwork, crop marks, page boxes and output intent untouched) plus
  the text in 100% K, overprinting, fonts embedded as Type 1C like the original.
- **Exporteer JPEG**: a zip with Drinks, Bites and Food (1181 x 2481 px), the whole
  inside and the whole outside (3508 x 2481 px, 300 dpi), all JPEG, sRGB.

## Files

    index.html, style.css
    js/app.js            interface
    js/layout.js         layout engine and all measurements
    js/defaults.js       the original menu content
    js/static.js         fixed lettering, positions taken from the original PDF
    js/fonts.js          font metrics via fontkit
    js/render-canvas.js  preview and image export
    js/export-pdf.js     press PDF
    js/store.js          validation, browser storage, versions
    js/zip.js            zip writer for the image export
    assets/base.pdf      artwork-only press PDF
    assets/*.jpg         sRGB renders of the artwork (preview and image export)
    fonts/               Knockout 30, Bergen Mono, Flicker
    vendor/              pdf-lib 1.17.1, @pdf-lib/fontkit 1.1.1
    tools/               scripts that built the assets (need pikepdf, pymupdf, ImageMagick)
    test/                headless checks

## Checks

    node test/export.mjs            # default menu -> test/out.pdf, with the browser's own code
    node test/fuzz.mjs 4000         # thousands of awkward menus: no crashes, nothing off the page, no overlaps

## Rebuilding the assets

    python tools/build_base.py GG_MENU_V3.pdf assets/base.pdf
    python tools/build_rgb.py assets/base.pdf fogra39.icc sRGB.icc assets /tmp

The artwork is tagged Coated FOGRA39 in the illustrator's PSD; the sRGB renders are
converted from that profile. (`magick "menu GG_CMYKflat_FINAL.psd[0]" fogra39.icc`
extracts it.)

## Publishing

Live at https://typograaf.github.io/goldengai-menu/ (repo `typograaf/goldengai-menu`, public).

    ./deploy.sh        # or: npm run deploy

`main` holds the source without `fonts/`; `deploy.sh` pushes the complete site,
fonts included, to the `gh-pages` branch. Commit, push and deploy after every change.

## Still open

- **Fonts.** The Knockout file came with a readme from a free-font download site
  and the Flicker file is a DEMO cut. They are now served from a public site and
  sit in the public `gh-pages` branch: proper licences are needed (Knockout web/app
  licence, the full Flicker, and a licence check for Bergen Mono).
- **Artwork.** The client's illustration is in the public repo.
- **Printer.** The PDF keeps the structure of the original PDF/X-1a file, but it
  has not been through an Acrobat preflight. Send one test file to the printer
  before relying on it.
