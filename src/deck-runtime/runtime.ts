// The deck's runtime: draws a DeckData into a DOM element as 16:9 slides. No framework, no network, no markup
// built from strings: every piece of the author's text goes in as a text node. The same file is mounted in the
// app as a live preview and inlined into the exported .html, so it may import nothing but the two pure math
// modules below (and types).
//
// The data is treated as untrusted: a hand-edited or hostile file must never throw here. Every text field goes
// through `str()`, every list through `list()`, and the funding inputs and recipients are rebuilt by
// `cleanPaths()` and `cleanRecipients()` before anything reads them.
import { pathFor } from '../engine/pathMath';
import type { PathResult } from '../engine/pathMath';
import type { DeckData, DeckRecipient, PaperShade, PaperStyle } from './data';
import { money, moneyParts } from './format';
import { HAND_FAMILY } from './fonts';
import { cleanDeckMotion, cleanMotion } from './motion';
import { cleanPaper, cleanPaperShade, dealPapers, dealShade } from './paper';
import {
  type Lead,
  str,
  obj,
  list,
  has,
  imageOk,
  cleanPaths,
  cleanRecipients,
  parseHash,
  initialSwitches,
} from './read';
import { safeColor, fontStack, deckColors } from './color';
import { VEILED, scrimLight } from './veil';
import { type TakenFaces, takeFaces } from './faces';
import { GRANTS_KEY } from './read';
import { DEFAULT_SCRIM, MIN_SCRIM } from './veil';
import type { Kid, Part, Timer } from './parts';
import { makeCounts } from './counts';
import { makeFit } from './fit';
import { makeLayouts } from './layouts';
import { makeCards } from './cards';
export type { Lead } from './read';
export {
  str,
  cleanPaths,
  reservedSlug,
  cleanRecipients,
  parseHash,
  initialSwitches,
  fillAsk,
  overflows,
  CENTRE_UNDER,
  shouldCentre,
} from './read';
export {
  safeColor,
  fontStack,
  parseColor,
  contrastRatio,
  mixColors,
  textSafe,
  readableOn,
  deckColors,
  PAPER_INK_MIN,
  PAPER_SMALL_MIN,
  paperColors,
  paperUnder,
} from './color';
export type { Box } from './veil';
export {
  VEILED,
  VEIL_PAD,
  VEIL_SNAP,
  scrimLight,
  VEIL_LABEL,
  VEIL_NEAR,
  veilBoxes,
  SHADE_SPARE,
  TURN_FROM,
  TURN_GAIN,
  readColor,
  shadeNeeded,
} from './veil';
export { cleanFontFaces, namedFontFaces } from './faces';
export { MAX_SOURCES } from './read';
export { DEFAULT_LEGAL } from './layouts';

export { cleanDeckMotion, cleanMotion, cleanPaper, cleanPaperShade, dealPapers, HAND_FAMILY };

interface MountOptions {
  recipient?: string; // a DeckRecipient.slug
  lead?: Lead; // overrides the recipient's lead
  static?: boolean; // no motion, every slide in its final state, print-safe (for PDF)
  useHash?: boolean; // read and follow location.hash (default false; the exported file turns it on)
  fixedRecipient?: boolean; // a file made for one person (or for nobody): a link ending can switch the ask, never who the deck is for
  css?: string; // the stylesheet text; when omitted the caller has already provided styles
  pageKeys?: boolean; // also page on arrow keys pressed while nothing on the page has focus (for a page that is only the deck)
  stacked?: boolean; // the stacked reading layout: true always; false never (a scaled preview: small print has no pixel floor
  // either, so `checkOverflow` says what is true at full size); left out, it follows the size of the host
  startAt?: number; // the slide to open on (an index into the slides drawn); the deck is there at once, with no scroll to watch
  motion?: boolean; // false: nothing rises or drops in, every slide is in its final state, and the deck still pages and switches (an editor's preview)
  onSlide?: (index: number) => void; // told when another slide becomes the current one, by paging or by scrolling
  swatch?: boolean; // a sample, not a deck: the first slide's cards fill the host with nothing around them (a paper shown in a chooser)
}
/** Why `play` did nothing: the reader asked their computer for less motion, or the deck is one that never moves. */
type PlayResult = 'played' | 'reduced' | 'still';
export interface DeckHandle {
  destroy(): void;
  /** Shows the deck as tailored for one recipient (null, or a slug nobody has: the general deck). Every switch goes
   *  back to how that recipient's deck opens (the saved sources, grants off for a without-grants lead) and a lead
   *  set earlier with `setLead` or `opts.lead` is forgotten. */
  setRecipient(slug: string | null): void;
  /** Sets the grants switch only: on as saved for 'with-grants', off for 'without-grants'. Every other switch and the
   *  recipient stay as they are. The lead holds until the next `setRecipient` (or link change). */
  setLead(lead: Lead): void;
  setSwitch(key: string, on: boolean): void;
  goTo(index: number): void;
  /** Plays one slide's movement again from the start (the current slide when no index is given), even in a deck
   *  mounted with `motion: false`. Never in a static or stacked deck, and never for a reader who asked for less motion. */
  play(index?: number): PlayResult;
  readonly slideCount: number;
  /** Fits every slide now (real browsers only): steps a slide's type down while its content spills, sets
   *  `data-overflow` on each and returns the indexes that still overflow at the smallest size. */
  checkOverflow(): number[];
}
const TITLE_FALLBACK = '"Special Elite", "Courier New", monospace';
const BODY_FALLBACK = '"Work Sans", system-ui, sans-serif';
const ONE_BY_ONE = 140; // milliseconds between parts that arrive one at a time, when the slide names no gap
const PLAY_MS = 6000; // the longest a slide's movement runs: a still deck is still again after this
const PAGE_STYLE_ID = 'psd-page-style';
// A named page, so the rule changes nothing else the host document prints.
const PAGE_CSS = '@page psd-deck{size:1600px 900px;margin:0}';

const live = new WeakMap<HTMLElement, DeckHandle>(); // one deck per host
const pageStyles = new WeakMap<Document, { st: HTMLStyleElement; n: number }>(); // one @page rule per document, counted

// ---------- the mount ----------

export function mountDeck(host: HTMLElement, data: DeckData, opts: MountOptions = {}): DeckHandle {
  const doc = host.ownerDocument;
  // font files are taken before the deck this one replaces lets go of its own, so a face both use is never dropped and read again
  const taken = takeFaces(doc, doc.defaultView, obj(obj(data).theme));
  try {
    return mountWith(host, data, opts, taken);
  } catch (err) {
    taken.release();
    throw err;
  } // a mount that fails leaves nothing registered behind it
}

function mountWith(host: HTMLElement, data: DeckData, opts: MountOptions, taken: TakenFaces): DeckHandle {
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  const d = obj(data);
  const faces = taken.faces,
    faceLoads = taken.loads;
  live.get(host)?.destroy(); // a host shows one deck: the one before this goes first, with its listeners
  const isStatic = !!opts.static;
  const cur = str(d.currency) || 'USD';
  const film = str(d.film);
  const paths = cleanPaths(d.paths);
  const sources = paths.sources;
  const recipients = cleanRecipients(d.recipients);
  const grantsSource = sources.find(s => s.key === GRANTS_KEY);
  const theme = obj(d.theme);

  // --- state ---
  const findRecipient = (slug: unknown): DeckRecipient | null =>
    typeof slug === 'string' && slug ? (recipients.find(r => r.slug === slug) ?? null) : null;
  const asLead = (l: unknown): Lead => (l === 'without-grants' ? 'without-grants' : 'with-grants');
  let recipient: DeckRecipient | null = findRecipient(opts.recipient);
  let leadOverride: Lead | null = opts.lead == null ? null : asLead(opts.lead);
  const lead = (): Lead => leadOverride ?? recipient?.lead ?? 'with-grants';
  let switches = initialSwitches(sources, lead());
  let result: PathResult = pathFor(paths, switches);
  let current = 0;
  let destroyed = false;
  let stacked = opts.stacked === true;
  let unbounded = false;
  const cleanups: (() => void)[] = [];
  const timers = new Set<Timer>();
  const later = (fn: () => void, ms: number): Timer => {
    const t: Timer = setTimeout(() => {
      timers.delete(t);
      if (!destroyed) fn();
    }, ms);
    timers.add(t);
    return t;
  };
  const cancel = (t: Timer | null) => {
    if (t != null) {
      clearTimeout(t);
      timers.delete(t);
    }
  };
  cleanups.push(() => {
    for (const t of timers) clearTimeout(t);
    timers.clear();
  });
  cleanups.push(taken.release);
  const listen = (target: EventTarget, type: string, fn: (e: Event) => void, options?: AddEventListenerOptions) => {
    target.addEventListener(type, fn, options);
    cleanups.push(() => target.removeEventListener(type, fn, options));
  };

  const el = (tag: string, cls?: string, ...kids: Kid[]): HTMLElement => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids) if (k || k === '') e.appendChild(typeof k === 'string' ? doc.createTextNode(k) : k);
    return e;
  };
  const txt = (tag: string, cls: string, text: unknown): HTMLElement | null =>
    has(text) ? el(tag, cls, str(text).trim()) : null;
  const setText = (e: Element, text: string) => {
    if (e.textContent !== text) e.textContent = text;
  };
  /** A shape drawn by the stylesheet (a tick, a dash, a pointer, an arrow): no glyph, so no font has to have it. */
  const icon = (name: string): HTMLElement => {
    const i = el('i', `psd-ic psd-ic-${name}`);
    i.setAttribute('aria-hidden', 'true');
    return i;
  };
  const hidden = (text: string): HTMLElement => el('span', 'psd-vh', text);
  /** A currency symbol outside ASCII is set in the body typeface: a display face often has no glyph for it. */
  const symbol = (text: string): Kid => (/[^\x00-\x7f]/.test(text) ? el('span', 'psd-sym', text) : text);
  const moneyKids = (n: number): Kid[] => moneyParts(n, cur).map(p => (p.symbol ? symbol(p.text) : p.text));
  const symKids = (text: string): Kid[] => text.split(/(\p{Sc}+)/u).map((p, i) => (i % 2 ? symbol(p) : p));
  const putMoney = (e: Element, n: number) => {
    if (e.textContent !== money(n, cur)) e.replaceChildren(...(moneyKids(n).filter(Boolean) as (Node | string)[]));
  };
  // what the slide being built asked for (set before its layout runs): numbers that count up, a headline typed out, a picture that travels along the timeline
  let counting: HTMLElement[] | null = null;
  let typed = false;
  let marker: HTMLElement | null = null;
  /** The number inside `e`, wrapped so that a count can run over it without moving anything. */
  const numBox = (e: HTMLElement, ...kids: Kid[]): HTMLElement => {
    const n = el('span', 'psd-num', ...kids);
    e.appendChild(n);
    counting?.push(e);
    return n;
  };
  const val = (tag: string, cls: string, text: unknown): HTMLElement | null => {
    if (!has(text)) return null;
    const kids = symKids(str(text).trim());
    if (!counting) return el(tag, cls, ...kids);
    const e = el(tag, cls);
    numBox(e, ...kids);
    return e;
  };
  const cell = <T extends HTMLElement | null>(e: T): T => {
    if (e) e.dataset.cell = '';
    return e;
  }; // a column whose children must not stick out sideways
  let riseCount = 0;
  const rise = <T extends HTMLElement | null>(e: T, cls = 'psd-rise'): T => {
    if (e) {
      e.classList.add(cls);
      e.style.setProperty('--i', String(riseCount++));
    }
    return e;
  };

  // --- root ---
  const shadow: ShadowRoot | HTMLElement =
    typeof host.attachShadow === 'function' ? (host.shadowRoot ?? host.attachShadow({ mode: 'open' })) : host;
  while (shadow.firstChild) shadow.removeChild(shadow.firstChild);
  if (typeof opts.css === 'string') {
    const st = doc.createElement('style');
    st.textContent = opts.css;
    shadow.appendChild(st);
  }
  const root = el(
    'div',
    `psd${isStatic ? ' psd-static' : ''}${opts.stacked === false ? ' psd-scaled' : ''}${opts.motion === false ? ' psd-still' : ''}${opts.swatch ? ' psd-swatch' : ''}`,
  );
  const deckMotion = cleanDeckMotion(d.motion);
  const brisk = deckMotion?.pace === 'brisk';
  if (brisk) root.classList.add('psd-brisk');
  if (deckMotion && deckMotion.entrance !== 'rise') root.dataset.enter = deckMotion.entrance;
  root.setAttribute('role', 'region');
  root.setAttribute('aria-roledescription', 'slide deck');
  root.setAttribute('aria-label', `${film || 'Film'} pitch deck. Use the arrow keys to move between slides.`);
  if (!isStatic) root.tabIndex = 0;
  const fonts = obj(theme.fonts);
  // a font file goes in front of its role's stack, under the name it was registered with
  const withFaces = (role: 'title' | 'body', stack: string) =>
    [...new Set(faces.filter(f => f.role === role).map(f => `"${f.name}"`)), stack].join(', ');
  const titleFont = withFaces('title', fontStack(fonts.title, TITLE_FALLBACK));
  const vars: Record<string, string> = {
    ...deckColors(theme.colors),
    '--psd-title-font': titleFont,
    '--psd-body-font': withFaces('body', fontStack(fonts.body, BODY_FALLBACK)),
  };
  const hand = theme.hand === true,
    tilt = theme.tilt === true;
  if (hand) {
    root.classList.add('psd-hand');
    vars['--psd-hand-font'] = `"${HAND_FAMILY}", ${titleFont}`;
  }
  for (const k of Object.keys(vars)) root.style.setProperty(k, vars[k]);

  let slideAt = 0; // the slide being built: with a card's place on it, the seed its edge is cut from
  let slidePapers: (n: number) => PaperStyle[] = () => [];
  let slideShade: PaperShade = 'theme'; // the tone of the papers on the slide being built
  const { dress, bit, head, paras, cardRow, cardBodies } = makeCards({
    el,
    theme,
    tilt,
    rise,
    txt,
    hidden,
    cell,
    get slideAt() {
      return slideAt;
    },
    get slideShade() {
      return slideShade;
    },
    get typed() {
      return typed;
    },
    get slidePapers() {
      return slidePapers;
    },
  });

  const { layouts } = makeLayouts({
    el,
    d,
    setText,
    film,
    rise,
    dress,
    cell,
    txt,
    bit,
    head,
    paras,
    doc,
    cardRow,
    val,
    cardBodies,
    icon,
    sources,
    isStatic,
    moneyKids,
    listen,
    setSwitch,
    numBox,
    paths,
    hidden,
    cur,
    putMoney,
    grantsSource,
    symKids,
    theme,
    get recipient() {
      return recipient;
    },
    get slidePapers() {
      return slidePapers;
    },
    get images() {
      return images;
    },
    get marker() {
      return marker;
    },
    get switches() {
      return switches;
    },
    get result() {
      return result;
    },
  });

  // --- build ---
  const images = new Map(
    list(d.images)
      .filter(i => typeof i.src === 'string' && imageOk(i.src))
      .map(i => [str(i.id), i] as const),
  );
  const drawable = list(d.slides).filter(
    s => typeof s.layout === 'string' && Object.prototype.hasOwnProperty.call(layouts, s.layout),
  );
  const parts: Part[] = [];
  let pictureIn: () => void = () => {
    /* set once the deck can be measured again */
  };
  drawable.forEach((s, index) => {
    riseCount = 0;
    const layout = s.layout as string;
    const section = el('section', `psd-slide psd-l-${layout}`);
    const label = [s.eyebrow, s.headline, s.title].find(has);
    section.setAttribute('aria-label', label === undefined ? `Slide ${index + 1}` : str(label).trim());
    section.setAttribute('aria-roledescription', 'slide');
    section.dataset.slideId = str(s.id);
    section.dataset.layout = layout;
    const inner = el('div', 'psd-in');
    let veilHost: HTMLElement | undefined;
    let inks: Part['inks'];
    const img = has(s.imageId) ? images.get(str(s.imageId)) : undefined;
    if (img) {
      const pic = doc.createElement('img');
      pic.className = 'psd-bg';
      pic.alt = str(img.alt);
      pic.decoding = 'async';
      pic.addEventListener('load', () => pictureIn()); // the shade behind the words is set from the picture: measure again once it is there
      pic.src = img.src as string;
      const asked =
        typeof s.scrim === 'number' && Number.isFinite(s.scrim) ? Math.max(0, Math.min(1, s.scrim)) : DEFAULT_SCRIM;
      const k = Math.max(MIN_SCRIM, asked); // under the text; the author's value still sets the side with no text
      const scrim = el('div', 'psd-scrim');
      scrim.style.setProperty('--psd-scrim', `${Math.round(k * 100)}%`);
      scrim.style.setProperty('--psd-scrim-soft', `${Math.round(asked * 45)}%`);
      scrim.style.setProperty('--psd-scrim-light', `${scrimLight(asked)}%`);
      if (VEILED.has(layout)) {
        veilHost = el('span', 'psd-veils');
        veilHost.setAttribute('aria-hidden', 'true');
        scrim.appendChild(veilHost);
      }
      inner.append(pic, scrim);
      section.classList.add('psd-has-picture');
      const safe = deckColors(theme.colors, 1 - k); // text colours that hold with a picture showing through
      for (const key of Object.keys(safe)) section.style.setProperty(key, safe[key]);
      if (veilHost) {
        // the same words the other way round, for a picture that suits them better: the theme's ink as the shade, its
        // background as the ink (dark words on a pale picture, on a dark deck)
        const c = obj(theme.colors),
          turnedBg = safeColor(c.ink, '#111111');
        inks = { plain: safe, turned: deckColors({ ...c, bg: c.ink, ink: c.bg }, 1 - k), turnedBg };
        section.style.setProperty('--psd-turned-bg', turnedBg);
      }
    }
    const box = el('div', 'psd-box');
    const part: Part = { index, layout, section, box, cells: [], counts: [], veils: veilHost, inks };
    // movement: words from the fixed list become an attribute or a class, numbers are clamped and set as properties
    const mo = cleanMotion(s.motion, layout) ?? {};
    if (mo.entrance) section.dataset.enter = mo.entrance;
    const gap = mo.order === 'together' ? 0 : (mo.stagger ?? (mo.order ? ONE_BY_ONE : null));
    if (gap != null) section.style.setProperty('--psd-gap', `${gap}ms`);
    counting = mo.count ? part.counts : null;
    typed = mo.headline === 'type';
    const mk = mo.marker ? images.get(mo.marker.imageId) : undefined;
    marker = null;
    if (mo.marker && mk) {
      const im = doc.createElement('img');
      im.className = `psd-mark${mo.marker.end === 'settle' ? ' psd-mark-settle' : ''}`;
      im.alt = '';
      im.decoding = 'async';
      im.src = mk.src as string;
      im.setAttribute('aria-hidden', 'true');
      if (mo.marker.size != null) im.style.setProperty('--psd-mark', String(mo.marker.size));
      marker = im;
    }
    slideAt = index;
    slidePapers = n => dealPapers(theme.paper, s.paper, n);
    slideShade = dealShade(theme.paperShade, s.paperShade);
    for (const k of layouts[layout](s, part)) if (k) box.appendChild(typeof k === 'string' ? doc.createTextNode(k) : k);
    counting = null;
    typed = false;
    marker = null;
    // parts arrive in the order they are read (top to bottom), or last first
    const moving = [...box.querySelectorAll<HTMLElement>('.psd-rise, .psd-drop')];
    moving.forEach((e, i) => e.style.setProperty('--i', String(mo.order === 'reverse' ? moving.length - 1 - i : i)));
    // a slide that is only its headline: the headline is the slide
    if (box.children.length === 1 && box.firstElementChild!.classList.contains('psd-head'))
      section.classList.add('psd-only-head');
    const small = txt('p', 'psd-footnote', s.footnote);
    if (small) {
      box.appendChild(small);
      section.classList.add('psd-has-footnote');
    }
    part.cells = [...box.querySelectorAll<HTMLElement>('[data-cell]')];
    inner.append(
      box,
      el(
        'footer',
        'psd-foot',
        el('span', 'psd-foot-film', film),
        el('span', 'psd-foot-n', `${index + 1} / ${drawable.length}`),
      ),
    );
    section.appendChild(inner);
    root.appendChild(el('div', 'psd-stage', section));
    parts.push(part);
  });
  const updateAll = () => {
    for (const p of parts) p.update?.();
  };
  updateAll();
  shadow.appendChild(root);
  host.classList.add('psd-host');

  const { fitAll } = makeFit({
    win,
    doc,
    el,
    root,
    parts,
    get stacked() {
      return stacked;
    },
    get destroyed() {
      return destroyed;
    },
  });
  let stillT: Timer | null = null; // set while a still deck is playing one slide
  let refitT: Timer | null = null;
  const refit = () => {
    if (refitT == null)
      refitT = later(() => {
        refitT = null;
        fitAll();
      }, 0);
  };
  pictureIn = refit;

  const { stopCounts, startCounts } = makeCounts({
    win,
    cleanups,
    el,
    brisk,
    symKids,
    get destroyed() {
      return destroyed;
    },
    get stacked() {
      return stacked;
    },
    get reduced() {
      return reduced;
    },
  });

  // --- state changes ---
  const recompute = () => {
    stopCounts();
    result = pathFor(paths, switches);
    updateAll();
    refit();
  };
  function setSwitch(key: string, on: boolean) {
    if (destroyed || !sources.some(s => s.key === key)) return;
    switches = Object.assign(Object.create(null), switches, { [key]: !!on });
    recompute();
  }
  const applyAudience = (slug: string | null, newLead: Lead | null) => {
    recipient = findRecipient(slug);
    leadOverride = newLead;
    switches = initialSwitches(sources, lead());
    recompute();
  };

  // --- which slide is showing, and moving between them ---
  const stageOf = (i: number) => parts[i]?.section.parentElement as HTMLElement | undefined;
  const startAt =
    typeof opts.startAt === 'number' && Number.isFinite(opts.startAt)
      ? Math.max(0, Math.min(parts.length - 1, Math.round(opts.startAt)))
      : 0;
  current = startAt;
  let told = current; // the slide `onSlide` last heard about
  const reduced = () => isStatic || !!win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const paged = () => !isStatic && !stacked && !unbounded; // one slide on show at a time
  /** Marks the current slide. While one slide shows at a time the others are inert (nothing on a slide that is out
   *  of sight can be focused or pressed). Focus left behind on another slide moves to the deck itself: always when
   *  the deck is paged from here (`goTo`), and when the reader scrolls by hand only where one slide shows at a time. */
  const mark = (moveFocus = paged()) => {
    const page = paged();
    const active = 'activeElement' in shadow ? (shadow as ShadowRoot).activeElement : doc.activeElement;
    if (moveFocus && active && active !== root && root.contains(active) && !parts[current]?.section.contains(active))
      root.focus({ preventScroll: true });
    parts.forEach((p, i) => {
      p.section.toggleAttribute('data-current', i === current);
      p.section.toggleAttribute('inert', page && i !== current);
    });
    if (current !== told) {
      told = current;
      try {
        opts.onSlide?.(current);
      } catch {
        /* the listener's own trouble */
      }
    }
  };
  const scrolls = () => root.scrollHeight > root.clientHeight + 1;
  /** The slide at the top of the view: the last one that starts above the middle of it. */
  const nearest = () => {
    if (typeof root.getBoundingClientRect !== 'function') return current;
    const own = scrolls(),
      r = root.getBoundingClientRect();
    const view = own ? r.height : (win?.innerHeight ?? 0);
    if (!(r.width > 0) || !(view > 0)) return current; // not laid out
    const mid = (own ? r.top : 0) + view / 2;
    let best = 0;
    parts.forEach((_, i) => {
      const st = stageOf(i);
      if (st && st.getBoundingClientRect().top <= mid) best = i;
    });
    return best;
  };
  let flight: Timer | null = null; // set while a scroll this code started is on its way
  // While the host is being resized (a window drag, full screen) the browser snaps the scroll to whatever slide is
  // nearest at the new size. That is not the reader paging: nothing is followed until the deck is back where it was.
  let frozen = false;
  let thaw: Timer | null = null;
  let settle: Timer | null = null;
  const freeze = () => {
    frozen = true;
    cancel(settle);
    settle = null;
    cancel(thaw);
    thaw = null;
  };
  const land = () => {
    cancel(flight);
    flight = null;
  };
  function goTo(index: number) {
    if (destroyed || !parts.length) return;
    current = Math.max(0, Math.min(parts.length - 1, Math.round(index) || 0));
    mark(!isStatic);
    const stage = stageOf(current);
    if (!stage) return;
    cancel(flight);
    flight = later(() => {
      flight = null;
    }, 1500);
    const behavior: ScrollBehavior = reduced() ? 'auto' : 'smooth';
    if (scrolls() && typeof root.scrollTo === 'function') root.scrollTo({ top: stage.offsetTop, behavior });
    else if (typeof stage.scrollIntoView === 'function') stage.scrollIntoView({ block: 'start', behavior });
  }
  if (!isStatic) {
    const onKey = (ev: Event) => {
      const e = ev as KeyboardEvent;
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const onControl = !!(e.target as Element | null)?.closest?.('button, a, input, select, textarea');
      const space = e.key === ' ' || e.key === 'Spacebar';
      const fwd = ['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key) || (space && !onControl && !e.shiftKey);
      const back = ['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key) || (space && !onControl && e.shiftKey);
      const to =
        fwd || back
          ? (flight ? current : nearest()) + (fwd ? 1 : -1) // while a scroll is in flight, step from where it is going
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? parts.length - 1
              : null;
      if (to == null) return;
      e.preventDefault();
      goTo(to);
    };
    listen(root, 'keydown', onKey);
    // a page that is only the deck: keys pressed with nothing focused page it too, so it never has to take focus on load
    if (opts.pageKeys)
      listen(doc, 'keydown', e => {
        if (e.target === doc.body || e.target === doc.documentElement) onKey(e);
      });
    // the reader scrolls by hand: follow, once the scroll settles
    listen(
      root,
      'scroll',
      () => {
        if (flight || frozen || settle != null) return;
        settle = later(() => {
          settle = null;
          if (flight || frozen) return;
          const n = nearest();
          if (n !== current) {
            current = n;
            mark();
          }
        }, 120);
      },
      { passive: true },
    );
    listen(root, 'scrollend', land);
  }

  // --- motion: a slide gets `psd-seen` when it scrolls into view ---
  const IO = win && (win as unknown as { IntersectionObserver?: typeof IntersectionObserver }).IntersectionObserver;
  if (isStatic || !IO || opts.motion === false) for (const p of parts) p.section.classList.add('psd-seen');
  else {
    const io = new IO(
      entries => {
        for (const en of entries) {
          // a fifth of the slide, or (a slide taller than the view) two fifths of the view
          if (
            !en.isIntersecting ||
            !(
              en.intersectionRatio >= 0.2 ||
              (en.rootBounds && en.intersectionRect.height >= en.rootBounds.height * 0.4)
            )
          )
            continue;
          const sec = en.target as HTMLElement;
          if (sec.classList.contains('psd-seen')) continue;
          sec.classList.add('psd-seen');
          const p = parts.find(x => x.section === sec);
          if (p && !stacked && !reduced()) startCounts(p);
        }
      },
      { threshold: [0.02, 0.05, 0.1, 0.2] },
    );
    for (const p of parts) io.observe(p.section);
    cleanups.push(() => io.disconnect());
  }

  // --- sizing: fit the host's height when it has one; otherwise let the slides take the width and the page scroll.
  //     A small host (narrow, or too short for a readable slide) gets the stacked reading layout instead of slides. ---
  const layout = () => {
    if (destroyed) return;
    if (!isStatic && typeof root.getBoundingClientRect === 'function') {
      root.classList.remove('psd-unbounded');
      const r = root.getBoundingClientRect();
      unbounded = r.width > 0 && r.height < 1;
      root.classList.toggle('psd-unbounded', unbounded);
      if (opts.stacked == null)
        stacked = r.width > 0 && (r.width < 600 || Math.min((r.width * 9) / 16, unbounded ? Infinity : r.height) < 420);
    }
    root.classList.toggle('psd-stacked', stacked);
    mark();
    fitAll();
  };
  layout();
  // open on the slide asked for, at once: no scroll to watch (and none for `onSlide` to report)
  const jump = () => {
    const st = stageOf(current);
    if (st && current > 0 && !isStatic && typeof root.scrollTo === 'function' && scrolls())
      root.scrollTo({ top: st.offsetTop, behavior: 'instant' as ScrollBehavior });
  };
  if (startAt > 0) {
    flight = later(() => {
      flight = null;
    }, 300);
    jump();
  }
  // a slide's height follows the host's, so after a resize the same scroll offset is another slide: lay out again, go
  // back to the current slide, and only then start following the reader's own scrolling again
  let pending: Timer | null = null;
  const resized = () => {
    if (destroyed) return;
    freeze();
    if (pending == null)
      pending = later(() => {
        pending = null;
        layout();
        if (paged()) jump();
        thaw = later(() => {
          thaw = null;
          frozen = false;
        }, 300);
      }, 150);
  };
  const RO = win && (win as unknown as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
  if (RO) {
    // one observer: the host changing size is a resize; a block of words on a picture slide changing size only means
    // its scrim has to be measured again
    const ro = new RO((entries?: { target: Element }[]) => {
      if (!entries || !entries.length || entries.some(e => e.target === host)) resized();
      else refit();
    });
    ro.observe(host);
    for (const p of parts)
      if (p.veils) {
        for (const e of p.section.querySelectorAll('.psd-box > *, .psd-box > * > *, .psd-foot')) ro.observe(e);
      }
    cleanups.push(() => ro.disconnect());
  }
  if (!isStatic) listen(doc, 'fullscreenchange', resized);
  // the typefaces arrive after the first layout, and change what fits
  (doc as Document & { fonts?: { ready?: Promise<unknown> } }).fonts?.ready?.then(
    () => {
      fitAll();
    },
    () => {
      /* nothing to refit */
    },
  );
  if (faceLoads.length)
    void Promise.all(faceLoads).then(() => {
      fitAll();
    });
  // the words of a picture slide have their scrim where they were measured: when a face that loaded late may have
  // moved them they are measured again (a block that changed size is seen by the observer above)
  const fontSet = (doc as Document & { fonts?: EventTarget }).fonts;
  if (fontSet && typeof fontSet.addEventListener === 'function') {
    fontSet.addEventListener('loadingdone', refit);
    cleanups.push(() => fontSet.removeEventListener('loadingdone', refit));
  }

  // --- printing: @page does not apply from inside a shadow tree, so the (named, harmless elsewhere) page rule goes
  //     in the document, once, and stays until the last deck that needs it has gone ---
  if (doc.head) {
    let entry = pageStyles.get(doc);
    if (!entry || !entry.st.isConnected) {
      const st = doc.createElement('style');
      st.id = PAGE_STYLE_ID;
      st.textContent = PAGE_CSS;
      doc.head.appendChild(st);
      entry = { st, n: 0 };
      pageStyles.set(doc, entry);
    }
    entry.n++;
    const mine = entry;
    cleanups.push(() => {
      if (--mine.n <= 0) {
        mine.st.remove();
        if (pageStyles.get(doc) === mine) pageStyles.delete(doc);
      }
    });
  }

  // --- links: deck.html#slug, #slug-without, #without ---
  if (opts.useHash && win) {
    const slugs = recipients.map(r => r.slug);
    const fromHash = (initial: boolean) => {
      const raw = win.location?.hash ?? '';
      if (initial && !raw.replace(/^#/, '')) return; // no link ending: keep what the caller asked for
      const h = parseHash(raw, slugs);
      // a file made for one person stays theirs whatever the link ending says: only the ask can change
      applyAudience(opts.fixedRecipient ? (recipient?.slug ?? null) : h.slug, h.lead ?? null);
    };
    fromHash(true);
    listen(win, 'hashchange', () => fromHash(false));
  }

  const handle: DeckHandle = {
    get slideCount() {
      return parts.length;
    },
    setRecipient(slug) {
      if (!destroyed) applyAudience(slug, null);
    },
    setLead(l) {
      if (destroyed) return;
      leadOverride = asLead(l);
      if (grantsSource)
        switches = Object.assign(Object.create(null), switches, {
          [GRANTS_KEY]: leadOverride === 'with-grants' ? !!grantsSource.on : false,
        });
      recompute();
    },
    setSwitch,
    goTo,
    play(index) {
      const p = parts[index == null ? current : Math.round(index)];
      if (destroyed || !p || isStatic || stacked) return 'still';
      if (reduced()) return 'reduced';
      stopCounts();
      // back to where the slide starts, with nothing easing on the way there, then let it go
      p.section.classList.add('psd-reset');
      root.classList.remove('psd-still');
      p.section.classList.remove('psd-seen');
      void p.section.offsetWidth;
      p.section.classList.remove('psd-reset');
      void p.section.offsetWidth;
      p.section.classList.add('psd-seen');
      startCounts(p);
      if (opts.motion === false) {
        cancel(stillT);
        stillT = later(() => {
          stillT = null;
          root.classList.add('psd-still');
        }, PLAY_MS);
      }
      return 'played';
    },
    checkOverflow: fitAll,
    destroy() {
      if (destroyed) return; // a handle that has already gone (or was replaced by a newer mount) does nothing
      destroyed = true;
      for (const fn of cleanups.splice(0)) fn();
      if (live.get(host) === handle) {
        live.delete(host);
        while (shadow.firstChild) shadow.removeChild(shadow.firstChild);
        host.classList.remove('psd-host');
      }
      parts.length = 0;
    },
  };
  live.set(host, handle);
  return handle;
}
