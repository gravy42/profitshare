// The deck's colours: reading a colour safely, contrast, and the inks worked out for the slides and the papers.
import type { PaperShade, PaperStyle } from './data';
import { cleanPaperShade } from './paper';
import { str, obj } from './read';

const COLOR_OK = /^(#[0-9a-f]{3,8}|[a-z]+|(rgb|rgba|hsl|hsla|oklch|oklab|lab|lch)\([0-9a-z.,%\s/+-]*\))$/i;
/** A colour that is safe to put in a custom property: nothing that could load a URL or close the declaration. */
export function safeColor(value: unknown, fallback: string): string {
  const v = typeof value === 'string' ? value.trim() : '';
  return v && COLOR_OK.test(v) ? v : fallback;
}
/** A font stack with anything but names, quotes, commas and hyphens taken out, followed by the built-in fallback. */
export function fontStack(value: unknown, fallback: string): string {
  const v =
    typeof value === 'string'
      ? value
          .replace(/[^A-Za-z0-9 ,'"_-]/g, '')
          .trim()
          .replace(/^,+|,+$/g, '')
      : '';
  const balanced = v && (v.match(/"/g) ?? []).length % 2 === 0 && (v.match(/'/g) ?? []).length % 2 === 0;
  return balanced ? `${v}, ${fallback}` : fallback;
}

// ---------- colour: contrast is worked out from the theme, whatever the theme is ----------

export type RGB = [number, number, number];
const BLACK = '#000000',
  WHITE = '#ffffff'; // the two ends of the scale, for a theme whose own ink cannot be read

/** Red, green and blue (0 to 255) of a hex or rgb() colour; null for anything else (a name, oklch(), ...). */
export function parseColor(color: string): RGB | null {
  const s = str(color).trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,8})$/.exec(s);
  if (hex && [3, 4, 6, 8].includes(hex[1].length)) {
    const h = hex[1].length < 6 ? [...hex[1]].map(ch => ch + ch).join('') : hex[1];
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) as RGB;
  }
  const m = /^rgba?\(\s*(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)/.exec(s);
  return m ? ([1, 2, 3].map(i => Math.min(255, +m[i])) as RGB) : null;
}
const hexOf = (c: RGB) => `#${c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
export function luminance(c: RGB): number {
  const [r, g, b] = c.map(v => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** The WCAG contrast ratio of two colours (1 to 21); 0 when either cannot be read as a colour. */
export function contrastRatio(a: string, b: string): number {
  const x = parseColor(a),
    y = parseColor(b);
  if (!x || !y) return 0;
  const la = luminance(x),
    lb = luminance(y);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** `a` with `t` (0 to 1) of `b` mixed in, as hex; `a` unchanged when either cannot be read as a colour. */
export function mixColors(a: string, b: string, t: number): string {
  const x = parseColor(a),
    y = parseColor(b);
  if (!x || !y) return a;
  const k = Math.max(0, Math.min(1, t));
  return hexOf(x.map((v, i) => v + (y[i] - v) * k) as RGB);
}
export const worst = (color: string, surfaces: string[]) =>
  Math.min(21, ...surfaces.map(s => contrastRatio(color, s)).filter(r => r > 0));
/** `color`, moved toward `toward` only as far as it takes to reach `min` contrast against every surface. A colour
 *  that already passes comes back untouched. When even `toward` falls short, black or white, whichever reads better. */
export function textSafe(color: string, surfaces: string[], toward: string, min = 4.5): string {
  if (!parseColor(color)) return parseColor(toward) ? toward : color;
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const c = t === 0 ? color : mixColors(color, toward, t);
    if (worst(c, surfaces) >= min) return c;
  }
  return worst(BLACK, surfaces) >= worst(WHITE, surfaces) ? BLACK : WHITE;
}
/** Of two candidate inks, the one that reads better on `surface` (the first when the colours cannot be compared). */
export function readableOn(surface: string, a: string, b: string): string {
  return contrastRatio(surface, b) > contrastRatio(surface, a) ? b : a;
}

/** Every colour the stylesheet uses, as custom properties, worked out from the theme. The theme's accent, second
 *  accent and muted colours are used as they are for fills only; text gets a `-text` version that is the same
 *  colour moved toward the ink until it reaches 4.5:1 on the background (and on the faint panels drawn over it).
 *  `picture` is how much of a picture can show through under the text of a picture slide (0 to 1); with it, only
 *  the text colours are returned, safe on the background with that much of anything, dark or light, behind it. */
export function deckColors(colors: unknown, picture = 0): Record<string, string> {
  const c = obj(colors);
  const bg = safeColor(c.bg, WHITE),
    rawInk = safeColor(c.ink, '#111111');
  const accent = safeColor(c.accent, rawInk),
    accent2 = safeColor(c.accent2, accent),
    muted = safeColor(c.muted, rawInk);
  const card = safeColor(c.card, bg);
  const on = picture > 0 ? [bg, mixColors(bg, BLACK, picture), mixColors(bg, WHITE, picture)] : [bg];
  const ink = textSafe(rawInk, on, rawInk);
  const surfaces = [...on, ...on.map(s => mixColors(s, ink, 0.07))]; // the page, and the faint panels (toggles, steps) on it
  const t = (color: string) => textSafe(color, surfaces, ink);
  const text = {
    '--psd-ink': ink,
    '--psd-accent-text': t(accent),
    '--psd-accent2-text': t(accent2),
    '--psd-muted-text': t(muted),
    '--psd-soft': t(mixColors(ink, bg, 0.18)),
    '--psd-legal': t(mixColors(ink, bg, 0.25)),
  };
  if (picture > 0) return text;
  const cardInk = textSafe(safeColor(c.cardInk, rawInk), [card], rawInk);
  const row = mixColors(bg, accent, 0.15);
  const onFill = (fill: string) => textSafe(readableOn(fill, bg, ink), [fill], ink);
  return {
    ...text,
    '--psd-bg': bg,
    '--psd-accent': accent,
    '--psd-accent2': accent2,
    '--psd-muted': muted,
    '--psd-line': safeColor(c.line, rawInk),
    '--psd-card': card,
    '--psd-card-ink': cardInk,
    '--psd-card-accent': textSafe(accent, [card], cardInk),
    '--psd-card-muted': textSafe(mixColors(cardInk, card, 0.3), [card], cardInk),
    '--psd-on-accent': onFill(accent),
    '--psd-on-accent2': onFill(accent2),
    '--psd-row': row,
    '--psd-row-text': textSafe(accent, [row], ink),
    '--psd-row-ink': textSafe(ink, [row], ink),
    '--psd-seg1': mixColors(accent2, ink, 0.5),
    '--psd-seg2': mixColors(accent2, bg, 0.5),
  };
}

// ---------- papers: every tone a paper is drawn in, and proof that its words can be read on all of them ----------

export const PAPER_INK_MIN = 7,
  PAPER_SMALL_MIN = 4.5;
/** The colours one paper is drawn in, as custom properties for its card, worked out from the theme's card colours.
 *  `--psd-pp-shade` is the darkest (on a dark card, the lightest) tone anything drawn under the words may reach: an
 *  aged corner, a crease, a ruled line. The ink reaches 7:1 on the paper, on that shade and on the ruled line; the
 *  small print and the accent reach 4.5:1 on all three. When no ink could reach 7:1 on the card colour itself (a
 *  mid grey), the paper moves away from the ink until one does. The stamp's colours are fills, never under words. */
export function paperColors(colors: unknown, style: PaperStyle, tone: PaperShade = 'theme'): Record<string, string> {
  if (cleanPaperShade(tone) !== 'theme') return shadeColors(colors, style, cleanPaperShade(tone) as FixedShade);
  const c = obj(colors);
  const bg = safeColor(c.bg, WHITE),
    rawInk = safeColor(c.ink, '#111111');
  const hex = (v: unknown, fallback: string): string => {
    const x = parseColor(safeColor(v, fallback));
    return x ? hexOf(x) : fallback;
  }; // a colour this arithmetic can read, or the fallback
  const accent = hex(c.accent, hex(rawInk, '#111111')),
    accent2 = hex(c.accent2, accent);
  let paper = hex(c.card, hex(bg, WHITE));
  const end = contrastRatio(paper, BLACK) >= contrastRatio(paper, WHITE) ? BLACK : WHITE; // the end of the scale the ink is nearer
  const far = end === BLACK ? WHITE : BLACK;
  // room for the shade as well as the ink: the paper itself must stand well clear of 7:1
  for (let t = 0.05; contrastRatio(mixColors(paper, end, 0.12), end) < PAPER_INK_MIN + 0.5 && t <= 1.0001; t += 0.05)
    paper = mixColors(paper, far, 0.05);
  const within = (tone: string, ink: string, min: number) => {
    let x = tone;
    for (let i = 0; i < 20 && contrastRatio(x, ink) < min; i++) x = mixColors(x, paper, 0.25);
    return contrastRatio(x, ink) < min ? paper : x;
  };
  const asked = textSafe(safeColor(c.cardInk, rawInk), [paper], end, PAPER_INK_MIN);
  // how much the paper may darken under the words: more on a letter (it is aged), a little on the others
  const shade = within(mixColors(paper, end, style === 'letter' ? 0.1 : 0.05), end, PAPER_INK_MIN + 0.3);
  const rule =
    style === 'notebook' || style === 'torn'
      ? within(mixColors(mixColors(paper, accent2, 0.4), end, 0.08), end, PAPER_INK_MIN + 0.3)
      : shade;
  const under = [paper, shade, rule];
  const ink = textSafe(asked, under, end, PAPER_INK_MIN);
  return {
    '--psd-card': paper,
    '--psd-card-ink': ink,
    '--psd-card-accent': textSafe(accent, under, ink, PAPER_SMALL_MIN),
    '--psd-card-muted': textSafe(mixColors(ink, paper, 0.3), under, ink, PAPER_SMALL_MIN),
    '--psd-pp-shade': shade,
    '--psd-pp-rule': rule,
    '--psd-pp-edge': mixColors(paper, ink, 0.35),
    '--psd-pp-light': mixColors(paper, far, 0.55),
    '--psd-pp-margin': mixColors(paper, accent, 0.6),
    '--psd-pp-stamp': mixColors(paper, ink, 0.14),
    '--psd-pp-sky': mixColors(accent2, paper, 0.4),
    '--psd-pp-sun': accent,
    '--psd-pp-dune': mixColors(accent, ink, 0.4),
    '--psd-pp-dune2': mixColors(accent2, ink, 0.55),
    '--psd-pp-post': mixColors(paper, ink, 0.6),
  };
}

type FixedShade = Exclude<PaperShade, 'theme'>;
/** The papers of a fixed tone. `paper` is the sheet; `deep` the darkest its uneven tone, its creases and its worn
 *  patches reach; `stain` and `fox` an old stain and a foxing spot; `burn` the browned rim, which is drawn only in
 *  the margin of a card, outside its words; `rule` and `margin` the lines of a ruled page; `fade` how far the
 *  stamp's colours have gone toward the paper. */
const SHADES: Record<
  FixedShade,
  {
    paper: string;
    deep: string;
    stain: string;
    fox: string;
    burn: string;
    rule: string;
    margin: string;
    ink: string;
    fade: number;
  }
> = {
  white: {
    paper: '#fbfaf5',
    deep: '#f0eee6',
    stain: '#f0eee6',
    fox: '#f0eee6',
    burn: '#d9d6cb',
    rule: '#aebfd8',
    margin: '#dc8c86',
    ink: '#1b1a18',
    fade: 0,
  },
  cream: {
    paper: '#f5ebd4',
    deep: '#eadcbc',
    stain: '#eadcbc',
    fox: '#eadcbc',
    burn: '#cdb88c',
    rule: '#b3bcc6',
    margin: '#cf8272',
    ink: '#201a12',
    fade: 0.1,
  },
  aged: {
    paper: '#e9d6aa',
    deep: '#d2b885',
    stain: '#cfb37c',
    fox: '#c79f69',
    burn: '#8f6a3b',
    rule: '#9aa7ad',
    margin: '#b0563f',
    ink: '#1e160c',
    fade: 0.35,
  },
  kraft: {
    paper: '#cfab7c',
    deep: '#bf9967',
    stain: '#bd9562',
    fox: '#b58c58',
    burn: '#8a6537',
    rule: '#a48c6c',
    margin: '#9c4a34',
    ink: '#140d05',
    fade: 0.3,
  },
  newsprint: {
    paper: '#dedbd0',
    deep: '#cbc7b9',
    stain: '#c9c3b0',
    fox: '#c4bca6',
    burn: '#a59a7c',
    rule: '#a3acb4',
    margin: '#a9645a',
    ink: '#17171a',
    fade: 0.3,
  },
};
/** The tones of a paper that can lie under its words: the sheet, every mark of age on it, the darkest any of them
 *  can come to where they overlap (`floor`: no mix of colours is darker in any channel than the darkest of each),
 *  and the ruled line. The browned rim is not among them: it is drawn in the card's margin only. */
export function paperUnder(t: Record<string, string>): string[] {
  const sheet = ['--psd-card', '--psd-pp-shade', '--psd-pp-stain', '--psd-pp-fox']
    .map(k => t[k])
    .filter((v): v is string => !!v);
  const parsed = sheet.map(parseColor).filter((x): x is RGB => !!x);
  const floor = parsed.length ? hexOf([0, 1, 2].map(i => Math.min(...parsed.map(x => x[i]))) as RGB) : t['--psd-card'];
  return [...new Set([...sheet, floor, t['--psd-pp-rule']].filter(Boolean))];
}
/** The colours of a paper of a fixed tone. The tone is the shade's own, whatever the theme; the ink is the shade's
 *  dark ink, at 7:1 on every tone under the words (`paperUnder`); the small print and the label (the theme's accent,
 *  moved toward the ink as far as it takes) reach 4.5:1 on all of them. Marks of age that would cost the words
 *  their contrast are pulled back toward the paper until they do not. The ink also reads at 4.5:1 on the rim. */
function shadeColors(colors: unknown, style: PaperStyle, shade: FixedShade): Record<string, string> {
  const c = obj(colors),
    s = SHADES[shade],
    paper = s.paper;
  const hex = (v: unknown, fallback: string): string => {
    const x = parseColor(safeColor(v, fallback));
    return x ? hexOf(x) : fallback;
  };
  const accent = hex(c.accent, s.ink),
    accent2 = hex(c.accent2, accent);
  const ruled = style === 'notebook' || style === 'torn';
  let deep = s.deep,
    stain = s.stain,
    fox = s.fox,
    rule = ruled ? s.rule : s.deep,
    burn = s.burn;
  const tones = (): Record<string, string> => ({
    '--psd-card': paper,
    '--psd-pp-shade': deep,
    '--psd-pp-stain': stain,
    '--psd-pp-fox': fox,
    '--psd-pp-rule': rule,
  });
  for (let i = 0; i < 40 && worst(s.ink, paperUnder(tones())) < PAPER_INK_MIN + 0.3; i++) {
    deep = mixColors(deep, paper, 0.15);
    stain = mixColors(stain, paper, 0.15);
    fox = mixColors(fox, paper, 0.15);
    rule = mixColors(rule, paper, 0.15);
  }
  for (let i = 0; i < 40 && contrastRatio(s.ink, burn) < PAPER_SMALL_MIN + 0.2; i++)
    burn = mixColors(burn, paper, 0.05);
  const under = paperUnder(tones());
  const ink = textSafe(s.ink, under, BLACK, PAPER_INK_MIN);
  const faded = (color: string) => mixColors(color, paper, s.fade);
  return {
    ...tones(),
    '--psd-card-ink': ink,
    '--psd-card-accent': textSafe(accent, under, ink, PAPER_SMALL_MIN),
    '--psd-card-muted': textSafe(mixColors(ink, paper, 0.3), under, ink, PAPER_SMALL_MIN),
    '--psd-pp-burn': burn,
    '--psd-pp-edge': mixColors(paper, ink, 0.35),
    '--psd-pp-light': mixColors(paper, WHITE, 0.55),
    '--psd-pp-margin': s.margin,
    '--psd-pp-stamp': mixColors(paper, ink, 0.14),
    '--psd-pp-sky': faded(mixColors(accent2, paper, 0.4)),
    '--psd-pp-sun': faded(accent),
    '--psd-pp-dune': faded(mixColors(accent, ink, 0.4)),
    '--psd-pp-dune2': faded(mixColors(accent2, ink, 0.55)),
    '--psd-pp-post': mixColors(paper, ink, 0.6 - s.fade * 0.5),
  };
}
