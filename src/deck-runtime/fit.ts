// Fitting: a slide never scrolls, so its type steps down while its content spills; and the shade and turn of the
// words on a picture slide.
import { overflows, shouldCentre, CENTRED } from './read';
import { type Box, veilBoxes, SHADE_SPARE, TURN_FROM, TURN_GAIN, LARGE_TEXT, readColor, shadeNeeded } from './veil';
import type { Kid, Part } from './parts';

const FIT_STEPS = [1.4, 1.25, 1.1]; // a slide's base type size, in hundredths of its width; stepped down while it overflows

/** What makeFit borrows from the mount. */
export interface FitKit {
  win: (Window & typeof globalThis) | null;
  doc: Document;
  el: (tag: string, cls?: string, ...kids: Kid[]) => HTMLElement;
  root: HTMLElement;
  parts: Part[];
  readonly stacked: boolean;
  readonly destroyed: boolean;
}

export function makeFit(kit: FitKit) {
  const { win, doc, el, root, parts } = kit;
  // --- fit: a slide never scrolls, so its type steps down while its content spills, and it says so when that is not enough ---
  const spills = (p: Part): boolean =>
    overflows(
      { width: p.box.clientWidth, height: p.box.clientHeight },
      { width: p.box.scrollWidth, height: p.box.scrollHeight },
    ) || p.cells.some(c => c.clientWidth > 0 && c.scrollWidth > c.clientWidth + 2); // a child sticking out of its column
  /** How tall the slide's content is (its first part's top to its last part's foot, small print aside) and how much room it has. */
  const filled = (p: Part): { room: number; content: number } => {
    const kids = [...p.box.children].filter(
      k => !k.classList.contains('psd-footnote') && !(k as HTMLElement).hidden,
    ) as HTMLElement[];
    const note = p.box.querySelector<HTMLElement>(':scope > .psd-footnote');
    const cs = win?.getComputedStyle?.(p.box);
    const pad = cs ? (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) : 0;
    if (!kids.length) return { room: 0, content: 0 };
    const top = kids[0].getBoundingClientRect().top,
      foot = kids[kids.length - 1].getBoundingClientRect().bottom;
    return { room: p.box.clientHeight - pad - (note ? note.offsetHeight : 0), content: foot - top };
  };
  function fitPart(p: Part): boolean {
    p.section.style.removeProperty('--psd-fs');
    p.section.classList.remove('psd-centre'); // measured from the top, as it is laid out
    if (kit.stacked || !(p.box.clientHeight > 0)) {
      // the stacked layout grows with its content; a slide not laid out says nothing
      if (kit.stacked) p.section.dataset.overflow = 'false';
      veil(p, false);
      return false;
    }
    let bad = false;
    for (const fs of FIT_STEPS) {
      if (fs !== FIT_STEPS[0]) p.section.style.setProperty('--psd-fs', String(fs));
      bad = spills(p);
      if (!bad) break;
    }
    p.section.dataset.overflow = String(bad);
    // a slide with little on it: its content sits in the middle (a touch above), not in the top half of an empty slide
    if (!bad && CENTRED.has(p.layout) && !p.section.classList.contains('psd-only-head')) {
      const f = filled(p);
      p.section.classList.toggle('psd-centre', shouldCentre(f.room, f.content));
    }
    if ((p.layout === 'photo' || p.layout === 'closing') && p.section.classList.contains('psd-has-picture')) {
      // the scrim is full strength as far up as the text goes
      const top = p.box.querySelector('.psd-photo > *, .psd-closing-slide > *')?.getBoundingClientRect().top,
        r = p.section.getBoundingClientRect();
      if (top != null && r.height > 0)
        p.section.style.setProperty(
          '--psd-stop',
          `${Math.round(Math.max(30, Math.min(100, ((r.bottom - top) / r.height) * 100 + 8)))}%`,
        );
    }
    veil(p, true);
    return bad;
  }
  /** Turns the words of a picture slide the other way round (dark words and a pale shade on a dark deck, and the
   *  reverse on a light one), or back. */
  function turn(p: Part, on: boolean) {
    if (!p.inks) return;
    const set = on ? p.inks.turned : p.inks.plain;
    for (const key of Object.keys(set)) p.section.style.setProperty(key, set[key]);
    p.section.classList.toggle('psd-turned', on);
  }
  /** The picture of a slide, read small (64 across), as the slide crops it: what is behind any part of the slide.
   *  Null when it cannot be read (not loaded yet, no canvas, a picture the page may not read). */
  function pictureGrid(
    p: Part,
    frame: { width: number; height: number },
  ): { w: number; h: number; data: ArrayLike<number> } | null {
    try {
      const img = p.section.querySelector<HTMLImageElement>('img.psd-bg');
      if (
        !img ||
        !img.complete ||
        !(img.naturalWidth > 0) ||
        !(img.naturalHeight > 0) ||
        !(frame.width > 0) ||
        !(frame.height > 0)
      )
        return null;
      const w = 64,
        h = Math.max(1, Math.round((w * frame.height) / frame.width));
      const canvas = doc.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true } as CanvasRenderingContext2DSettings);
      if (!ctx) return null;
      const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight),
        sw = w / scale,
        sh = h / scale; // object-fit: cover, centred
      ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, 0, 0, w, h);
      return { w, h, data: ctx.getImageData(0, 0, w, h).data };
    } catch {
      return null;
    }
  }
  /** The pixels of that small picture under a rectangle of the slide (in the slide's own pixels). */
  function under(
    grid: { w: number; h: number; data: ArrayLike<number> },
    r: Box,
    frame: { left: number; top: number; width: number; height: number },
  ): number[] {
    const x0 = Math.max(0, Math.floor(((r.x - frame.left) / frame.width) * grid.w)),
      x1 = Math.min(grid.w, Math.ceil(((r.x + r.w - frame.left) / frame.width) * grid.w));
    const y0 = Math.max(0, Math.floor(((r.y - frame.top) / frame.height) * grid.h)),
      y1 = Math.min(grid.h, Math.ceil(((r.y + r.h - frame.top) / frame.height) * grid.h));
    const out: number[] = [];
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = (y * grid.w + x) * 4;
        out.push(grid.data[i], grid.data[i + 1], grid.data[i + 2], grid.data[i + 3]);
      }
    return out;
  }
  /** The shade of a picture slide, drawn where its words are: every block of text outside a card is measured where it
   *  will sit. The words of the slide get one soft shade round each group of them, and each of the footer's labels a
   *  small patch of its own (none when it reads without); each is only as strong as the picture behind it needs for those words to be readable (never stronger than
   *  the scrim a slide had before). The rest of the picture keeps only the light wash. Until a slide has been measured
   *  (and whenever it cannot be) the scrim is as it always was. */
  function veil(p: Part, on: boolean) {
    const host = p.veils;
    if (!host) return;
    turn(p, false); // measured first with the words as the theme has them
    const boxes: ReturnType<typeof veilBoxes> = [];
    const small: ReturnType<typeof veilBoxes> = [];
    let strong: number | null = null,
      footStrong: number | null = null;
    if (on && typeof doc.createRange === 'function') {
      const frame = p.section.getBoundingClientRect(),
        em = parseFloat(win?.getComputedStyle(host).fontSize ?? '') || 0;
      const blocks = new Set<Element>();
      for (const e of p.section.querySelectorAll('.psd-box *, .psd-foot *, .psd-foot')) {
        if (e.closest('.psd-card')) continue; // a card is its own surface
        if (![...e.childNodes].some(n => n.nodeType === 3 && (n.textContent ?? '').trim() !== '')) continue;
        blocks.add(e.closest('p, h1, h2, h3, li, figcaption, blockquote') ?? e);
      }
      const words: { rect: Box; el: Element; foot: boolean }[] = [];
      for (const b of blocks) {
        const range = doc.createRange();
        range.selectNodeContents(b);
        const r =
          typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : b.getBoundingClientRect();
        words.push({ rect: { x: r.left, y: r.top, w: r.width, h: r.height }, el: b, foot: !!b.closest('.psd-foot') });
      }
      if (em > 0 && blocks.size) {
        const f = { x: frame.left, y: frame.top, w: frame.width, h: frame.height };
        boxes.push(
          ...veilBoxes(
            words.filter(x => !x.foot).map(x => x.rect),
            f,
            em,
          ),
        );
        small.push(
          ...veilBoxes(
            words.filter(x => x.foot).map(x => x.rect),
            f,
            em,
          ),
        ); // the footer's labels: a small patch each, not a band
        // how strong: read from the picture behind each block of words, with the words as the theme has them and
        // then the other way round; the slide takes whichever needs clearly less shade
        const grid = pictureGrid(p, frame),
          look = win?.getComputedStyle(host);
        const wash = (parseFloat(look?.getPropertyValue('--psd-scrim-light') ?? '') || 0) / 100;
        const measure = (bg: string): { main: number; foot: number } | null => {
          if (!grid || !readColor(bg)) return null;
          let main = 0,
            foot = 0;
          for (const x of words) {
            if (!(x.rect.w > 0) || !(x.rect.h > 0)) continue;
            const cs = win?.getComputedStyle(x.el),
              size = parseFloat(cs?.fontSize ?? '') || 0;
            const need = shadeNeeded(under(grid, x.rect, frame), bg, cs?.color ?? '', size >= em * LARGE_TEXT, wash);
            if (x.foot) foot = Math.max(foot, need);
            else main = Math.max(main, need);
          }
          return { main, foot };
        };
        const plain = measure(look?.getPropertyValue('--psd-bg').trim() ?? '');
        let chosen = plain;
        if (plain && p.inks) {
          const worst = (m: { main: number; foot: number }) => (words.some(x => !x.foot) ? m.main : m.foot);
          if (worst(plain) >= TURN_FROM) {
            turn(p, true);
            const turned = measure(p.inks.turnedBg);
            if (turned && worst(turned) <= worst(plain) - TURN_GAIN) chosen = turned;
            else turn(p, false);
          }
        }
        if (chosen) {
          strong = chosen.main;
          footStrong = chosen.foot;
        }
      }
    }
    while (host.firstChild) host.removeChild(host.firstChild);
    for (const b of boxes) {
      const v = el('i', 'psd-veil');
      v.style.left = `${b.left}%`;
      v.style.top = `${b.top}%`;
      v.style.width = `${b.width}%`;
      v.style.height = `${b.height}%`;
      if (strong != null) v.style.setProperty('--k', String(strong));
      host.appendChild(v);
    }
    for (const b of small) {
      if (footStrong != null && footStrong <= SHADE_SPARE) continue; // readable as it is: nothing drawn
      const v = el('i', 'psd-veil psd-veil-small');
      v.style.left = `${b.left}%`;
      v.style.top = `${b.top}%`;
      v.style.width = `${b.width}%`;
      v.style.height = `${b.height}%`;
      if (footStrong != null) v.style.setProperty('--k', String(footStrong));
      host.appendChild(v);
    }
    if (boxes.length || small.length) p.section.dataset.veil = '';
    else delete p.section.dataset.veil;
  }
  function fitAll(): number[] {
    if (kit.destroyed) return [];
    root.classList.add('psd-measuring'); // parts waiting to rise are measured where they will land
    const bad = parts.filter(fitPart).map(p => p.index);
    root.classList.remove('psd-measuring');
    return bad;
  }
  return { fitAll };
}
