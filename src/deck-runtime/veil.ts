// The shade under words on a picture: where the words are, and how much shade they need to stay readable.
import { str } from './read';
import { RGB, parseColor, luminance } from './color';

// ---------- the scrim over a picture: strong behind the words, light everywhere else ----------

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** The layouts whose picture shows around the words: on these the strong scrim is drawn behind each block of text only. */
export const VEILED: ReadonlySet<string> = new Set(['cover', 'photo', 'closing']);
export const VEIL_PAD = 0.5; // em: how far past the measured text the full-strength scrim reaches before it starts to fade
export const VEIL_SNAP = 3; // percent: a box that ends this near an edge of the slide runs off that edge
/** How much of the background colour lies over the parts of a picture that have no words on them, in percent: the
 *  author's "how much the picture is faded" (0 to 1), never under 10% and never over 30%. */
export function scrimLight(asked: unknown): number {
  const a = typeof asked === 'number' && Number.isFinite(asked) ? Math.max(0, Math.min(1, asked)) : DEFAULT_SCRIM;
  return Math.round(Math.max(10, Math.min(30, a * 40)));
}
export const VEIL_LABEL = 2.2; // em: a block no taller than this is a label (a small heading, a sign-off, a footnote)
export const VEIL_NEAR = 1.6; // em: blocks this close above or below one another share one box
/** Where the shade goes: one box for each group of text, as percentages of the slide (`frame`); `em` is the slide's
 *  type size in pixels. Each measured block is widened by `VEIL_PAD` on every side, rounded outward to a hundredth of
 *  a percent and cut at the slide's edges, so no pixel of the text is outside its box; from there a box only ever
 *  grows. Blocks that sit over or under one another, within `VEIL_NEAR`, are joined (one box round a heading and its
 *  paragraphs, so the shade has one plain shape and not a step for every line). A box that ends within `VEIL_SNAP`
 *  percent of an edge runs off that edge. A block with no size, or wholly off the slide, gets none; a frame with no
 *  size gets none at all (and the slide keeps its scrim everywhere). The footer's two labels are given to this function by themselves,
 *  and get a small box each. */
export function veilBoxes(
  texts: Box[],
  frame: Box,
  em: number,
): { left: number; top: number; width: number; height: number }[] {
  if (!(frame.w > 0) || !(frame.h > 0)) return [];
  const unit = Number.isFinite(em) && em > 0 ? em : 0,
    p = unit * VEIL_PAD;
  const down = (v: number) => Math.floor(v * 100) / 100,
    up = (v: number) => Math.ceil(v * 100) / 100;
  interface Edge {
    l: number;
    r: number;
    a: number;
    b: number;
    label: boolean;
  }
  let boxes: Edge[] = [];
  for (const t of texts) {
    if (![t.x, t.y, t.w, t.h].every(Number.isFinite) || !(t.w > 0) || !(t.h > 0)) continue;
    const l = Math.max(0, down(((t.x - p - frame.x) / frame.w) * 100)),
      r = Math.min(100, up(((t.x + t.w + p - frame.x) / frame.w) * 100));
    const a = Math.max(0, down(((t.y - p - frame.y) / frame.h) * 100)),
      b = Math.min(100, up(((t.y + t.h + p - frame.y) / frame.h) * 100));
    if (r > l && b > a) boxes.push({ l, r, a, b, label: t.h <= unit * VEIL_LABEL });
  }
  // a block joins the nearest block it sits over or under, when that block is close
  const near = ((unit * VEIL_NEAR) / frame.h) * 100;
  for (let again = true; again;) {
    again = false;
    for (const x of boxes) {
      let best: Edge | null = null,
        bestGap = Infinity;
      for (const y of boxes) {
        if (y === x || Math.min(x.r, y.r) <= Math.max(x.l, y.l)) continue;
        const gap = Math.max(0, y.a - x.b, x.a - y.b);
        if (gap <= near && gap < bestGap) {
          best = y;
          bestGap = gap;
        }
      }
      if (!best) continue;
      const joined: Edge = {
        l: Math.min(x.l, best.l),
        r: Math.max(x.r, best.r),
        a: Math.min(x.a, best.a),
        b: Math.max(x.b, best.b),
        label: x.label && best.label,
      };
      boxes = boxes.filter(q => q !== x && q !== best);
      boxes.push(joined);
      again = true;
      break;
    }
  }
  const out: { left: number; top: number; width: number; height: number }[] = [],
    seen = new Set<string>();
  for (const q of boxes) {
    let { l, r, a, b } = q;
    if (l <= VEIL_SNAP) l = 0;
    if (r >= 100 - VEIL_SNAP) r = 100;
    if (a <= VEIL_SNAP) a = 0;
    if (b >= 100 - VEIL_SNAP) b = 100;
    const box = { left: l, top: a, width: Math.round((r - l) * 100) / 100, height: Math.round((b - a) * 100) / 100 },
      key = `${box.left} ${box.top} ${box.width} ${box.height}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(box);
    }
  }
  return out.sort((x, y) => x.top - y.top || x.left - y.left);
}
// ---------- how strong the shade has to be: read from the picture itself ----------

const SHADE_STEP = 0.05;
export const SHADE_SPARE = 0.05; // added to what was measured: the picture may move a little, and was read small
const SHADE_PASS = 0.95; // this share of the picture under the words has to pass
export const TURN_FROM = 0.3; // a slide whose words need at least this much shade is tried the other way round
export const TURN_GAIN = 0.2; // and stays that way only when it then needs this much less
export const LARGE_TEXT = 1.2; // times the slide's type size: words this large need 3 to 1, smaller ones 4.5 to 1
/** A colour as the browser reports it from a computed style: `rgb()`, `rgba()`, hex, or `color(srgb r g b)`. */
export function readColor(color: string): RGB | null {
  const plain = parseColor(color);
  if (plain) return plain;
  const m = /^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(str(color).trim().toLowerCase());
  return m ? ([1, 2, 3].map(i => Math.max(0, Math.min(255, +m[i] * 255))) as RGB) : null;
}
/** How much of the background colour (0 to `ceiling`, in steps of `SHADE_STEP`) has to lie over these pixels of the
 *  picture for words of this colour to be readable on them. `pixels` is RGBA, as a canvas gives it; `wash` (0 to 1)
 *  is the light wash already over the whole picture. The shade is enough when `SHADE_PASS` of the pixels give the
 *  words their contrast (4.5 to 1, or 3 to 1 for large words); `SHADE_SPARE` is added on top. Anything that cannot
 *  be read (no pixels, a colour that is not a colour) answers the ceiling, which is the shade a slide had before. */
export function shadeNeeded(
  pixels: ArrayLike<number>,
  bg: string,
  text: string,
  large: boolean,
  wash: number,
  ceiling = MIN_SCRIM,
): number {
  const b = readColor(bg),
    t = readColor(text),
    n = Math.floor((pixels?.length ?? 0) / 4);
  if (!b || !t || n < 1 || !Number.isFinite(wash)) return ceiling;
  const w = Math.max(0, Math.min(1, wash)),
    want = large ? 3 : 4.5,
    lt = luminance(t);
  const washed: RGB[] = [];
  for (let i = 0; i < n; i++) {
    const px = [pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2]];
    if (!px.every(Number.isFinite)) return ceiling;
    washed.push(px.map((v, c) => v + (b[c] - v) * w) as RGB);
  }
  const steps = Math.round(ceiling / SHADE_STEP);
  for (let s = 0; s <= steps; s++) {
    const k = Math.min(ceiling, s * SHADE_STEP);
    let ok = 0;
    for (const px of washed) {
      const l = luminance(px.map((v, c) => v + (b[c] - v) * k) as RGB);
      if ((Math.max(l, lt) + 0.05) / (Math.min(l, lt) + 0.05) >= want) ok++;
    }
    if (ok / n >= SHADE_PASS) return Math.min(ceiling, Math.round((k + SHADE_SPARE) * 100) / 100);
  }
  return ceiling;
}

export const DEFAULT_SCRIM = 0.7;
export const MIN_SCRIM = 0.85; // under the text of a picture slide, at least this much of the background colour
