// Cards and headlines: a card dressed as its paper, a row of cards, and a slide's headline.
import type { PaperShade, PaperStyle } from './data';
import { paperMarks, tornEdge, unevenEdge } from './paper';
import { type Obj, str, list, has, paragraphs } from './read';
import { paperColors } from './color';
import type { Kid } from './parts';

const SHORT_BODY = 48; // a card's text this short is a note, and can be handwritten; longer text stays in the body face

/** What makeCards borrows from the mount. */
export interface CardKit {
  el: (tag: string, cls?: string, ...kids: Kid[]) => HTMLElement;
  theme: Obj;
  tilt: boolean;
  rise: <T extends HTMLElement | null>(e: T, cls?: string) => T;
  txt: (tag: string, cls: string, text: unknown) => HTMLElement | null;
  hidden: (text: string) => HTMLElement;
  cell: <T extends HTMLElement | null>(e: T) => T;
  readonly slideAt: number;
  readonly slideShade: PaperShade;
  readonly typed: boolean;
  readonly slidePapers: (n: number) => PaperStyle[];
}

export function makeCards(kit: CardKit) {
  const { el, theme, tilt, rise, txt, hidden, cell } = kit;
  // --- papers: a card is dressed as the paper its slide (or the deck) names. Everything drawn is an empty element
  //     the stylesheet shapes; the only values set here are colours worked out from the theme and edges worked out
  //     from the card's place in the deck. ---
  const tones = new Map<string, Record<string, string>>();
  const TILTS = [-0.6, 0.5, -0.4, 0.7];
  const bit = (cls: string, ...kids: Kid[]): HTMLElement => el('i', cls, ...kids);
  const dress = <T extends HTMLElement>(card: T, style: PaperStyle, at = 0): T => {
    const seed = kit.slideAt * 8 + at;
    const shade = kit.slideShade,
      toneKey = `${style} ${shade}`;
    let tone = tones.get(toneKey);
    if (!tone) {
      tone = paperColors(theme.colors, style, shade);
      tones.set(toneKey, tone);
    }
    for (const k of Object.keys(tone)) card.style.setProperty(k, tone[k]);
    card.dataset.paper = style;
    if (shade !== 'theme') card.dataset.shade = shade; // a paper of a fixed tone; a card that says nothing is the theme's own
    const layer = el(
      'span',
      'psd-pp',
      bit('psd-pp-edge'),
      style === 'torn' ? bit('psd-pp-rip') : null,
      bit('psd-pp-sheet'),
    );
    layer.setAttribute('aria-hidden', 'true');
    if (style === 'torn') layer.style.setProperty('--psd-pp-cut', tornEdge(seed));
    if (style === 'letter') {
      layer.style.setProperty('--psd-pp-cut', unevenEdge(seed));
      layer.append(
        bit('psd-pp-fold psd-pp-fold-a'),
        bit('psd-pp-fold psd-pp-fold-b'),
        bit('psd-pp-fold psd-pp-fold-v'),
      );
    }
    if (style === 'notebook') layer.append(bit('psd-pp-margin'));
    if (style === 'postcard')
      layer.append(
        bit('psd-pp-divider'),
        bit('psd-pp-address'),
        bit('psd-pp-stamp', bit('psd-pp-stamp-art')),
        bit('psd-pp-postmark'),
      );
    const marks = paperMarks(seed, shade);
    if (marks) layer.style.setProperty('--psd-pp-marks', marks);
    card.insertBefore(layer, card.firstChild);
    if (tilt) card.style.setProperty('--r', `${TILTS[seed % TILTS.length]}deg`);
    return card;
  };
  /** A card's text: its last paragraph runs to the foot of the card (on a ruled paper the lines go on under it), and a
   *  line short enough to be a note is marked as one. */
  const cardBodies = (bodies: (HTMLElement | null)[]): (HTMLElement | null)[] => {
    const have = bodies.filter((b): b is HTMLElement => !!b);
    have.forEach((b, i) => {
      if (i === have.length - 1) b.classList.add('psd-card-fill');
      if ((b.textContent ?? '').length <= SHORT_BODY) b.classList.add('psd-short');
    });
    return bodies;
  };

  // --- shared pieces ---
  const head = (s: Obj, headline: unknown = s.headline, lone = true): HTMLElement | null => {
    if (!has(s.eyebrow) && !has(headline) && !has(s.punch)) return null;
    const h = el('header', 'psd-head');
    const lines = has(headline) || has(s.punch);
    // a slide has one heading: its headline, or the small label when that is all there is
    if (has(s.eyebrow)) h.appendChild(rise(el(lines || !lone ? 'p' : 'h2', 'psd-eyebrow', str(s.eyebrow).trim())));
    if (lines) {
      const a = str(headline).trim().length,
        b = str(s.punch).trim().length;
      const size =
        Math.max(a, b) > 80 || a + b > 130 ? ' psd-h-xlong' : Math.max(a, b) > 45 || a + b > 80 ? ' psd-h-long' : '';
      if (!kit.typed)
        h.appendChild(
          rise(el('h2', `psd-h${size}`, txt('span', 'psd-h1', headline), txt('span', 'psd-punch', s.punch))),
        );
      else {
        // typed out: the whole headline is there for a screen reader from the start; the copy that appears letter
        // by letter is for the eye only, and takes its full room before the first letter shows
        let c = 0;
        const letters = (cls: string, text: unknown): HTMLElement | null =>
          has(text)
            ? el(
                'span',
                cls,
                ...[...str(text).trim()].map(ch => {
                  if (/\s/.test(ch)) return ch;
                  const e = el('span', 'psd-ch', ch);
                  e.style.setProperty('--c', String(c++));
                  return e;
                }),
              )
            : null;
        const seen = el('span', 'psd-typed', letters('psd-h1', headline), letters('psd-punch', s.punch));
        seen.setAttribute('aria-hidden', 'true');
        const h2 = el(
          'h2',
          `psd-h${size}`,
          hidden(
            [headline, s.punch]
              .filter(has)
              .map(t => str(t).trim())
              .join(' '),
          ),
          seen,
        );
        h2.style.setProperty('--psd-type', `${Math.round(Math.min(34, 1700 / Math.max(1, c)))}ms`);
        h.appendChild(h2);
      }
    }
    return h;
  };
  const paras = (text: unknown, cls: string): HTMLElement[] => paragraphs(text).map(p => rise(el('p', cls, p)));
  const cardEl = (cd: Obj, i: number, style: PaperStyle): HTMLElement => {
    const e = cell(
      el(
        'article',
        'psd-card',
        txt('p', 'psd-kicker', cd.kicker),
        txt('h3', 'psd-card-title', cd.title),
        ...cardBodies([txt('p', 'psd-card-body', cd.body)]),
        txt('p', 'psd-card-foot', cd.footnote),
      ),
    );
    e.dataset.cardId = str(cd.id);
    return rise(dress(e, style, i), 'psd-drop');
  };
  /** A slide's cards, side by side in one row: two to four across, each as tall as the tallest. */
  const cardRow = (cards: unknown): HTMLElement | null => {
    const shown = list(cards)
      .filter(cd => has(cd.title) || has(cd.body))
      .slice(0, 4);
    if (!shown.length) return null;
    const row = el('div', 'psd-cards');
    row.style.setProperty('--n', String(shown.length));
    row.dataset.n = String(shown.length);
    const papers = kit.slidePapers(shown.length);
    shown.forEach((cd, i) => row.appendChild(cardEl(cd, i, papers[i])));
    return row;
  };
  return { dress, bit, head, paras, cardRow, cardBodies };
}
