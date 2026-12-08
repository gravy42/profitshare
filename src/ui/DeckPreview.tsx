import { useEffect, useId, useRef, useState } from 'react';
import type { Project } from '../engine/types';
import { deckData } from '../engine/deckData';
import type { DeckData } from '../deck-runtime/data';
import { mountDeck, type DeckHandle, type Lead } from '../deck-runtime/runtime';
import deckCss from '../deck-runtime/deck.css?inline';
import { blobUrlOf } from './deckFiles';
import { LESS_MOTION } from './DeckAssist';
import { type Go, type Fit, type Person } from './pitchDeckShared';

// ---------- the preview ----------

const signature = (d: DeckData): string =>
  JSON.stringify({
    ...d,
    images: d.images.map(i => [i.id, i.alt, i.src.length, i.src.slice(-32)]),
    theme: {
      ...d.theme,
      fontFaces: (d.theme.fontFaces ?? []).map(f => [f.family, f.role, f.src.length, f.src.slice(-32)]),
    },
  });

type DeckPace = 'calm' | 'brisk' | 'none';
export function DeckPreview({
  project,
  today,
  selectedId,
  hiddenId,
  people,
  onSlide,
  onFit,
  draft,
  leftOut,
  go,
  movement,
  onMovement,
}: {
  project: Project;
  today: string;
  selectedId: string | null;
  hiddenId: string | null;
  people: Person[];
  onSlide: (id: string) => void;
  onFit: (fits: Fit[]) => void;
  draft: boolean;
  leftOut: string[];
  go: Go; // font files the preview draws with and a sent file leaves behind
  movement: DeckPace;
  onMovement: (v: DeckPace) => void;
}) {
  const host = useRef<HTMLDivElement>(null),
    frame = useRef<HTMLDivElement>(null);
  const handle = useRef<DeckHandle | null>(null);
  const sig = useRef('');
  const urls = useRef(new Map<string, string>());
  const [ids, setIds] = useState<string[]>([]);
  const [hasGrants, setHasGrants] = useState(false);
  const [who, setWho] = useState(''); // a person's id (not their link ending: that can be edited while they are on show)
  const [lead, setLead] = useState<Lead | null>(null);
  const [index, setIndex] = useState(0);
  const [full, setFull] = useState(false);
  const [broken, setBroken] = useState(false);
  const person = people.find(x => x.id === who);
  const latest = useRef({ selectedId, slug: person?.slug ?? '', lead, index, full, onSlide, onFit });
  latest.current = { selectedId, slug: person?.slug ?? '', lead, index, full, onSlide, onFit };
  const fitToken = useRef(0);
  const whoId = useId(),
    askName = useId(),
    paceId = useId();
  const [played, setPlayed] = useState('');
  const play = () => {
    const how = handle.current?.play(index) ?? 'still';
    setPlayed(
      how === 'played'
        ? `Playing the movement on slide ${index + 1}.`
        : how === 'reduced'
          ? 'This computer is set to show less motion, so there is nothing to play: you are seeing what readers with that setting see, everything at once.'
          : 'There is nothing to play here.',
    );
  };
  useEffect(() => {
    if (!played) return;
    const t = window.setTimeout(() => setPlayed(''), 7000);
    return () => window.clearTimeout(t);
  }, [played]);

  // draw the deck a moment after the last change; a render that changes nothing the deck shows draws nothing
  useEffect(() => {
    const draw = () => {
      const el = host.current;
      if (!el) return;
      const d = deckData(project, { today, fonts: 'all' }); // the preview shows every attached font; a deck that is sent carries only those cleared to travel
      const now = latest.current;
      const slug = d.recipients.some(r => r.slug === now.slug) ? now.slug : '';
      const s = `${now.full ? 'm' : 's'}|${slug}|${signature(d)}`;
      if (s === sig.current) return;
      sig.current = s;
      const used = new Set<string>();
      const images = d.images.map(i => {
        let u = urls.current.get(i.src);
        if (!u) {
          u = blobUrlOf(i.src) ?? undefined;
          if (u) urls.current.set(i.src, u);
        }
        if (!u) return i;
        used.add(i.src);
        return { ...i, src: u };
      });
      const slideIds = d.slides.map(x => x.id);
      let startAt = now.selectedId ? slideIds.indexOf(now.selectedId) : -1;
      if (startAt < 0) startAt = Math.max(0, Math.min(now.index, slideIds.length - 1));
      const h = mountDeck(
        el,
        { ...d, images },
        {
          css: deckCss,
          stacked: false,
          pageKeys: false,
          motion: now.full,
          startAt,
          recipient: slug || undefined,
          lead: now.lead ?? undefined,
          onSlide: i => {
            setIndex(i);
            const id = slideIds[i];
            if (id) latest.current.onSlide(id);
          },
        },
      );
      handle.current = h;
      for (const [k, u] of [...urls.current])
        if (!used.has(k)) {
          URL.revokeObjectURL(u);
          urls.current.delete(k);
        } // the deck that used them has gone
      setIds(slideIds);
      setIndex(startAt);
      setHasGrants(d.paths.sources.some(x => x.key === 'grants'));
      if (now.full) el.shadowRoot?.querySelector<HTMLElement>('.psd')?.focus();
      // the fit check, once the deck has settled and the typefaces are in; with a rough count of what would fit
      const token = ++fitToken.current;
      const check = () => {
        if (token !== fitToken.current || handle.current !== h) return;
        const sections = el.shadowRoot?.querySelectorAll<HTMLElement>('section.psd-slide');
        latest.current.onFit(
          h
            .checkOverflow()
            .map(i => {
              const box = sections?.[i]?.querySelector<HTMLElement>('.psd-box');
              const words = (box?.textContent ?? '').split(/\s+/).filter(Boolean).length;
              const share = box && box.scrollHeight > box.clientHeight + 2 ? box.clientHeight / box.scrollHeight : 1;
              return {
                id: slideIds[i],
                words,
                fits: share < 0.98 && words > 20 ? Math.max(10, Math.floor((words * share) / 10) * 10) : null,
              };
            })
            .filter(f => !!f.id),
        );
      };
      window.setTimeout(check, 350);
      void document.fonts?.ready.then(() => window.setTimeout(check, 50));
    };
    // drawn on a timer, where the page's error boundary cannot see: a failure here is caught and said in the frame
    const safe = () => {
      try {
        draw();
        setBroken(false);
      } catch (err) {
        console.error('The preview could not be drawn', err);
        sig.current = '';
        setBroken(true);
      }
    };
    const t = window.setTimeout(safe, sig.current ? 250 : 0);
    return () => window.clearTimeout(t);
  }, [project, today, full, person?.slug]);
  useEffect(() => {
    const live = urls.current;
    return () => {
      fitToken.current++;
      handle.current?.destroy();
      handle.current = null;
      sig.current = '';
      for (const u of live.values()) URL.revokeObjectURL(u);
      live.clear();
    };
  }, []);

  // the list picks a slide: the preview goes there
  useEffect(() => {
    const i = selectedId ? ids.indexOf(selectedId) : -1;
    if (i >= 0 && i !== latest.current.index) handle.current?.goTo(i);
  }, [selectedId, ids]);

  useEffect(() => {
    const on = () => setFull(!!frame.current && document.fullscreenElement === frame.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  const shownLead: Lead = lead ?? person?.lead ?? 'with-grants';
  const pickWho = (id: string) => {
    setWho(id);
    setLead(null);
  }; // the draw above follows: another person is another deck
  const pickLead = (l: Lead) => {
    setLead(l);
    handle.current?.setLead(l);
  };
  const canFull = typeof document !== 'undefined' && !!document.fullscreenEnabled;
  const count = ids.length;
  const onHidden = !!hiddenId && ids[index] === hiddenId;

  return (
    <div className="pd-preview">
      <div className="pd-controls">
        <div className="ctl">
          <label htmlFor={whoId}>See it as</label>
          <select id={whoId} value={person ? who : ''} onChange={e => pickWho(e.target.value)}>
            <option value="">Anyone (no name on it)</option>
            {people.map(r => (
              <option key={r.id} value={r.id}>
                {r.name || r.slug}
              </option>
            ))}
          </select>
        </div>
        {hasGrants && (
          <fieldset className="pd-ask">
            <legend>Ask shown first</legend>
            <div className="pd-ask-row">
              {(['with-grants', 'without-grants'] as Lead[]).map(l => (
                <label key={l}>
                  <input type="radio" name={askName} checked={shownLead === l} onChange={() => pickLead(l)} />{' '}
                  {l === 'with-grants' ? (
                    'With grants'
                  ) : (
                    <>
                      Without<span className="pd-vh"> grants</span>
                    </>
                  )}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div className="ctl">
          <label htmlFor={paceId}>Movement for the whole deck</label>
          <select
            id={paceId}
            value={movement}
            onChange={e =>
              onMovement(e.target.value === 'brisk' ? 'brisk' : e.target.value === 'none' ? 'none' : 'calm')
            }
          >
            <option value="calm">Calm</option>
            <option value="brisk">Brisk</option>
            <option value="none">None</option>
          </select>
        </div>
        <div className="pd-pager">
          <button
            type="button"
            className="pd-mini"
            aria-label="Previous slide"
            title="Previous slide"
            disabled={index <= 0}
            onClick={() => handle.current?.goTo(index - 1)}
          >
            ‹
          </button>
          <span className="pd-count" aria-live="polite" aria-atomic="true">
            <span className="pd-vh">Slide </span>
            {count ? `${index + 1} / ${count}` : 'No slides'}
          </span>
          <button
            type="button"
            className="pd-mini"
            aria-label="Next slide"
            title="Next slide"
            disabled={index >= count - 1}
            onClick={() => handle.current?.goTo(index + 1)}
          >
            ›
          </button>
          <button
            type="button"
            className="btn small"
            disabled={!count}
            title="Play this slide's movement here, once"
            onClick={play}
          >
            Play<span className="pd-vh"> this slide's movement</span>
          </button>
          {canFull && (
            <button
              type="button"
              className="btn small"
              onClick={() => void frame.current?.requestFullscreen?.().catch(() => undefined)}
            >
              Full screen
            </button>
          )}
        </div>
      </div>
      <div className={`pd-frame${onHidden ? ' is-hidden' : ''}`} ref={frame}>
        <div className="pd-host" ref={host} />
        {onHidden && <div className="pd-hiddenbanner">Hidden. Not on the deck.</div>}
        {broken && (
          <div className="pd-hiddenbanner" role="alert">
            The preview could not be drawn: something in this project is not in a form it can read. Your slides are
            still here and can still be edited.
          </div>
        )}
      </div>
      {leftOut.length > 0 && (
        <p className="hint pd-fontnote">
          The preview uses {leftOut.join(' and ')}; the files you send will not, because{' '}
          {leftOut.length > 1 ? 'their boxes under Design system are' : 'its box under Design system is'} not ticked.{' '}
          <button type="button" className="pd-link" onClick={() => go({ panel: 'design' })}>
            Go to Design system
          </button>
        </p>
      )}
      <p className="hint pd-played" role="status" aria-live="polite">
        {played}
      </p>
      <p className="hint pd-caption">
        The preview holds still while you edit; Play shows the slide's movement. {LESS_MOTION}
      </p>
      <p className="hint pd-caption">
        {person ? <b>As {person.name || person.slug} sees it. </b> : null}
        {draft ? 'A draft, not saved as slides yet. ' : ''}Click the slide, then use the arrow keys. Buttons on the
        slide work as they will for your reader. Paging here also selects the slide in the list.
      </p>
    </div>
  );
}
