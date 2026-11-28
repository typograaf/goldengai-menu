// Draws layout operations on a 2D canvas using the real glyph outlines from the
// font files (not browser text), so the preview is the print, glyph for glyph.

const paths = new Map();

function glyphPath(fonts, f, cp) {
  const key = f + cp;
  let p = paths.get(key);
  if (!p) { p = new Path2D(fonts[f].glyph(cp).path.toSVG()); paths.set(key, p); }
  return p;
}

// view: { scale (px per pt), ox, oy (pt offset of the visible area) }
export function drawOps(ctx, ops, fonts, view, opts = {}) {
  const { scale, ox, oy } = view;
  const active = opts.activeRef;
  if (active) {
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, -ox * scale, -oy * scale);
    ctx.fillStyle = 'rgba(255, 214, 0, 0.45)';
    for (const op of ops) {
      if (op.t !== 'text' || !op.ref || !(op.ref === active || op.ref.startsWith(active + '.'))) continue;
      ctx.fillRect(op.x - 2, op.y - op.s * 0.95, op.w + 4, op.s * 1.3);
    }
    ctx.restore();
  }
  ctx.fillStyle = opts.ink || '#1d1d1b';
  ctx.strokeStyle = opts.ink || '#1d1d1b';
  for (const op of ops) {
    if (op.t === 'rect') {
      ctx.setTransform(scale, 0, 0, scale, -ox * scale, -oy * scale);
      ctx.lineWidth = op.lw;
      ctx.strokeRect(op.x, op.y, op.w, op.h);
      continue;
    }
    const font = fonts[op.f];
    const k = (op.s / font.upm) * scale;
    const skew = op.skew ? Math.tan((op.skew * Math.PI) / 180) : 0;
    const tc = (op.tr * op.s) / 1000;
    let x = op.x;
    for (const ch of op.str) {
      const cp = ch.codePointAt(0);
      if (ch !== ' ') {
        ctx.setTransform(k, 0, k * skew, -k, (x - ox) * scale, (op.y - oy) * scale);
        ctx.fill(glyphPath(fonts, op.f, cp));
      }
      x += font.adv(cp) * op.s + tc;
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

// Which editable field is under this point (in pt)? Returns a ref or null.
export function hitTest(ops, x, y) {
  let best = null, bestD = 6;
  for (const op of ops) {
    if (op.t !== 'text' || !op.ref) continue;
    const dx = x < op.x ? op.x - x : x > op.x + op.w ? x - (op.x + op.w) : 0;
    const top = op.y - op.s * 0.9, bottom = op.y + op.s * 0.3;
    const dy = y < top ? top - y : y > bottom ? y - bottom : 0;
    const d = Math.max(dx, dy);
    if (d < bestD) { bestD = d; best = op.ref; }
  }
  return best;
}
