// Numbers that count up when a slide arrives.
import type { Kid, Part, Count } from './parts';

/** What makeCounts borrows from the mount. */
export interface CountsKit {
  win: (Window & typeof globalThis) | null;
  cleanups: (() => void)[];
  el: (tag: string, cls?: string, ...kids: Kid[]) => HTMLElement;
  brisk: boolean;
  symKids: (text: string) => Kid[];
  readonly destroyed: boolean;
  readonly stacked: boolean;
  readonly reduced: () => boolean;
}

export function makeCounts(kit: CountsKit) {
  const { win, cleanups, el, brisk, symKids } = kit;
  // --- numbers that count up. Only what is drawn over the figure moves: the figure itself is in the document, whole,
  //     from the start (for a screen reader, for the fit, for print) and is what shows again when the count ends. ---
  const counts = new Set<Count>();
  let frame = 0;
  const raf = win && typeof win.requestAnimationFrame === 'function' ? win : null;
  function stopCounts() {
    for (const c of counts) {
      c.live.remove();
      c.e.classList.remove('psd-counting');
    }
    counts.clear();
    if (frame && raf) raf.cancelAnimationFrame(frame);
    frame = 0;
  }
  cleanups.push(stopCounts);
  function startCounts(p: Part) {
    if (!raf || kit.destroyed || !p.counts.length) return;
    for (const e of p.counts) {
      if ([...counts].some(c => c.e === e)) continue;
      const m = /^(\D*)(\d[\d,]*(?:\.\d+)?)([^]*)$/.exec(e.querySelector('.psd-num')?.textContent ?? '');
      const to = m ? parseFloat(m[2].replace(/,/g, '')) : NaN;
      if (!m || !Number.isFinite(to) || to <= 0) continue;
      const live = el('span', 'psd-count-live');
      live.setAttribute('aria-hidden', 'true');
      e.appendChild(live);
      e.classList.add('psd-counting');
      counts.add({
        e,
        live,
        pre: m[1],
        post: m[3],
        to,
        dec: (m[2].split('.')[1] ?? '').length,
        group: m[2].includes(','),
      });
    }
    const ms = brisk ? 700 : 1100;
    let t0 = -1;
    const show = (c: Count, k: number) => {
      const [whole, frac] = (c.to * k).toFixed(c.dec).split('.');
      const text = `${c.pre}${c.group ? whole.replace(/\B(?=(\d{3})+$)/g, ',') : whole}${frac ? `.${frac}` : ''}${c.post}`;
      if (c.live.textContent !== text) c.live.replaceChildren(...(symKids(text).filter(Boolean) as (Node | string)[]));
    };
    const step = (now: number) => {
      frame = 0;
      if (kit.destroyed) return;
      if (t0 < 0) t0 = now;
      const t = Math.min(1, (now - t0) / ms);
      if (t >= 1 || kit.stacked || kit.reduced()) {
        stopCounts();
        return;
      }
      for (const c of counts) show(c, 1 - (1 - t) ** 3);
      frame = raf.requestAnimationFrame(step);
    };
    for (const c of counts) show(c, 0);
    if (counts.size && !frame) frame = raf.requestAnimationFrame(step);
  }
  return { stopCounts, startCounts };
}
