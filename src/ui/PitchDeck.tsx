// The Pitch tab's deck builder: the slides in order, an editor for the one that is selected, the people the deck is
// sent to, and a live preview drawn by the deck's own runtime (the same code the file you send will run). Loaded on
// its own (React.lazy), so the runtime and its stylesheet are not in the app's first download.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Project, SlideLayout, SlideSpec } from '../engine/types';
import { withPitch } from '../engine/pitch';
import {
  ASK_NO_GRANTS,
  ASK_WITHOUT_GRANTS,
  ASK_WITH_GRANTS,
  deckData,
  deckWarnings,
  defaultSlides,
  slugify,
  type DeckWarning,
} from '../engine/deckData';
import { deckChecks, type AiProblem } from '../engine/aiDeck';
import { pathFor } from '../engine/pathMath';
import { sponsorNet } from '../engine/waterfall';
import {
  addCard,
  addSlide,
  deleteSlide,
  duplicateSlide,
  highlightChoices,
  layoutName,
  moveSlide,
  moveSlideTo,
  neighbourId,
  patchSlide,
  readRecipients,
  readSlides,
  setSlideHidden,
  validRecipients,
} from '../engine/deckEdit';
import type { DeckData } from '../deck-runtime/data';
import { fillAsk } from '../deck-runtime/runtime';
import { money } from '../deck-runtime/format';
import DeckSend from './DeckSend';
import { ReadMyDeck, kindLabel, type PersonContext, type ReadItem } from './DeckAssist';
import { fontsLeftOut } from '../engine/deckExport';
import { PANEL, UNDO_KEY, focusSoon, goToId, goToPanel } from './jump';
import { People } from './DeckPeople';
import { SlideEditor } from './SlideEditor';
import { DeckPreview } from './DeckPreview';
import { SlideList, AddSlide } from './DeckSlideList';
import { type Place, type Go, type Fit, labelOf, overflowText } from './pitchDeckShared';

type Pitch = NonNullable<Project['pitch']>;
type SetPitch = (f: (x: Pitch) => Pitch) => void;
interface Fix {
  slideId: string;
  message: string;
  where?: string;
}
interface Status {
  text: string;
  undo?: { reselect: string | null };
  seq: number;
}

const localDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

let remembered: string | null = null; // the slide that was selected when the Pitch tab was last left (this session only)

export default function PitchDeck({
  project,
  setPitch,
  onTab,
  onUndo,
  undoDepth = 0,
  ai = false,
}: {
  project: Project;
  setPitch: SetPitch;
  onTab?: (tab: string) => void;
  onUndo?: () => void;
  undoDepth?: number;
  ai?: boolean;
}) {
  const p = withPitch(project);
  const pitch = p.pitch!;
  const authored = readSlides(pitch.slides);
  const own = authored.length > 0;
  const slides = own ? authored : readSlides(defaultSlides(p));
  const today = useMemo(localDate, []);
  const [selectedId, setSelectedId] = useState<string | null>(() => remembered);
  const lastIndex = useRef(0);
  const found = slides.findIndex(s => s.id === selectedId);
  const selected: SlideSpec | undefined =
    found >= 0 ? slides[found] : slides[Math.min(lastIndex.current, slides.length - 1)]; // a slide that has gone (an undo, a delete): the one now in its place
  useEffect(() => {
    if (found >= 0) lastIndex.current = found;
  }, [found]);
  useEffect(() => {
    remembered = selected?.id ?? null;
  }, [selected?.id]);
  const [fits, setFits] = useState<Fit[]>([]);
  const [adding, setAdding] = useState(false);
  const warnings: DeckWarning[] = deckWarnings(p);
  const people = readRecipients(pitch.recipients);
  const sendable = validRecipients(pitch.recipients);
  const setSlides = (f: (s: SlideSpec[]) => SlideSpec[]) =>
    setPitch(x => ({ ...x, slides: f(Array.isArray(x.slides) ? x.slides : []) }));
  const visible = slides.filter(s => !s.hidden);
  const numberOf = (id: string) => {
    const i = visible.findIndex(s => s.id === id);
    return i < 0 ? null : i + 1;
  };
  const nameOf = (s: SlideSpec) => `${layoutName(s.layout)}${labelOf(s) ? `, ${labelOf(s)}` : ''}`;
  const go: Go = to => {
    if ('panel' in to) goToPanel(to.panel);
    else onTab?.(to.tab);
  };

  // ---- what just happened, with a way back ----
  const [status, setStatus] = useState<Status | null>(null);
  const seq = useRef(0);
  const say = (text: string, undo?: { reselect: string | null }) => setStatus({ text, undo, seq: ++seq.current });
  // the Undo button takes back the last change to the project: it is offered only while that is still the thing the message is about
  const stamp = useRef<{ seq: number; depth: number; slides: unknown; recipients: unknown } | null>(null);
  useEffect(() => {
    if (status && stamp.current?.seq !== status.seq)
      stamp.current = { seq: status.seq, depth: undoDepth, slides: pitch.slides, recipients: pitch.recipients };
  });
  const canUndoIt =
    !!status?.undo &&
    !!onUndo &&
    (stamp.current?.seq !== status.seq ||
      (stamp.current.depth === undoDepth &&
        stamp.current.slides === pitch.slides &&
        stamp.current.recipients === pitch.recipients));
  useEffect(() => {
    if (!status) return;
    const t = window.setTimeout(
      () => setStatus(s => (s && s.seq === status.seq ? null : s)),
      status.undo ? 15000 : 8000,
    );
    return () => window.clearTimeout(t);
  }, [status]);
  const undoIt = () => {
    if (!status?.undo || !onUndo) return;
    const back = status.undo.reselect;
    onUndo();
    if (back) setSelectedId(back);
    say('Undone.');
  };

  const build = () => {
    if (
      own &&
      !window.confirm(
        `Rebuild the deck from what is on the Pitch tab? The ${slides.length} slide${slides.length === 1 ? '' : 's'} you have ${slides.length === 1 ? 'is' : 'are'} replaced. Undo (${UNDO_KEY}) brings ${slides.length === 1 ? 'it' : 'them'} back.`,
      )
    )
      return;
    const built = defaultSlides(p);
    setPitch(x => ({ ...x, slides: built }));
    setSelectedId(built[0]?.id ?? null);
    say(
      `Your deck has ${built.length} slides. Every one of them is yours to edit.`,
      own ? { reselect: selected?.id ?? null } : undefined,
    );
  };
  const move = (s: SlideSpec, dir: -1 | 1) => {
    const at = slides.findIndex(x => x.id === s.id),
      to = at + dir;
    if (to < 0 || to >= slides.length) return;
    setSlides(x => moveSlide(x, s.id, dir));
    say(`${nameOf(s)} moved ${dir < 0 ? 'up' : 'down'}, to place ${to + 1} of ${slides.length}.`, { reselect: s.id });
  };
  const drop = (id: string, overId: string, after: boolean) => {
    const from = slides.findIndex(x => x.id === id),
      t = slides.findIndex(x => x.id === overId);
    if (from < 0 || t < 0) return;
    const pos = t + (after ? 1 : 0),
      to = pos > from ? pos - 1 : pos;
    if (to === from) return;
    const target = slides[to].id; // the slide whose place it takes, found again in the list as stored
    setSlides(x =>
      moveSlideTo(
        x,
        id,
        x.findIndex(y => !!y && y.id === target),
      ),
    );
    say(`${nameOf(slides[from])} moved to place ${to + 1} of ${slides.length}.`, { reselect: id });
  };
  const add = (layout: SlideLayout) => {
    const before = selected?.id ?? null;
    const id = addSlide(pitch.slides, layout, before ?? undefined).id; // the id the update below gives it: both read the same list
    setSlides(x => addSlide(x, layout, before ?? undefined).slides);
    setSelectedId(id);
    setAdding(false);
    say(`Added: ${layoutName(layout)}.`, { reselect: before });
    focusSoon('.pd-editor input:not([type="file"]):not([type="range"]), .pd-editor textarea');
  };
  const copy = (s: SlideSpec) => {
    const made = duplicateSlide(pitch.slides, s.id);
    if (!made.id) return;
    setSlides(x => duplicateSlide(x, s.id).slides);
    setSelectedId(made.id);
    say(`Copied ${nameOf(s)}. The copy is selected.`, { reselect: s.id });
  };
  const remove = (s: SlideSpec) => {
    if (slides.length <= 1) return;
    const next = neighbourId(slides, s.id);
    setSlides(x => deleteSlide(x, s.id));
    setSelectedId(next);
    say(`Deleted ${nameOf(s)}.`, { reselect: s.id });
  };
  const hide = (s: SlideSpec) => {
    setSlides(x => setSlideHidden(x, s.id, !s.hidden));
    say(
      s.hidden
        ? `${nameOf(s)} is back on the deck.`
        : `${nameOf(s)} is hidden: it stays in the list and is left off the deck.`,
      { reselect: s.id },
    );
  };

  const fixes: Fix[] = [
    ...warnings,
    ...fits
      .filter(f => visible.some(s => s.id === f.id))
      .map(f => ({ slideId: f.id, message: overflowText(f), where: 'overflow' })),
  ];
  const flagged = new Set(fixes.map(f => f.slideId));
  const openFix = (f: Fix) => {
    if (f.where?.startsWith('recipient:')) {
      goToId(PANEL.people);
      focusSoon(`#pd-slug-${f.where.slice(10)}`);
      return;
    }
    const s = slides.find(x => x.id === f.slideId);
    if (!s) {
      if (f.where === 'design') go({ panel: 'design' });
      return;
    }
    setSelectedId(s.id);
    // the field the note is about, when the editor has it on show; else the top of the editor
    const field =
      !f.where || ['overflow', 'revenue', 'deal', 'other'].includes(f.where)
        ? ''
        : f.where === 'numbers'
          ? '[data-field="lead"], .pd-editor [data-field^="stat:"]'
          : `[data-field="${f.where.replace(/["\\]/g, '')}"]`;
    window.setTimeout(() => {
      const el =
        (field ? document.querySelector<HTMLElement>(`.pd-editor ${field}`) : null) ??
        document.querySelector<HTMLElement>('.pd-editor h3');
      if (!el) return;
      el.focus({ preventScroll: true });
      el.scrollIntoView({
        block: 'center',
        behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    }, 80);
  };
  /** The link a note starts with: the slide it is about (or the list of people), which opens it. */
  const fixLink = (f: Fix): ReactNode => {
    const s = slides.find(x => x.id === f.slideId);
    const n = s ? numberOf(s.id) : null;
    if (s)
      return (
        <>
          <button type="button" className="pd-link" onClick={() => openFix(f)}>
            {n ? `Slide ${n}` : 'Hidden slide'}, {nameOf(s)}
          </button>
          :{' '}
        </>
      );
    if (f.where?.startsWith('recipient:'))
      return (
        <>
          <button type="button" className="pd-link" onClick={() => openFix(f)}>
            People you send it to
          </button>
          :{' '}
        </>
      );
    return null;
  };

  // ---- AI assist and the checks behind Read my deck: the deck's words only, worked out when asked for ----
  const goAi = () => goToPanel('ai', 'summary');
  const hasGrants = sponsorNet(p.waterfall) > 0;
  const wordsOnly = () => deckData({ ...p, pitch: { ...pitch, lookbook: [] } }, { today }); // no picture is read to get at the words
  const personContext = (): PersonContext => {
    const d = wordsOnly();
    const ask = d.slides.find(s => s.layout === 'ask') as
      Extract<DeckData['slides'][number], { layout: 'ask' }> | undefined;
    const grants = d.paths.sources.find(s => s.key === 'grants');
    const filled = (template: string, on: boolean) =>
      fillAsk(
        template,
        money(pathFor(d.paths, grants ? { grants: on } : {}).investors, d.currency),
        grants ? money(Math.min(grants.amount, d.paths.cashBudget), d.currency) : null,
      )
        .map(x => x.text)
        .join('');
    return {
      film: d.film,
      logline: pitch.logline,
      hasGrants: !!grants,
      askWith: filled(ask?.withGrants ?? (grants ? ASK_WITH_GRANTS : ASK_NO_GRANTS), true),
      askWithout: filled(ask?.withoutGrants ?? (grants ? ASK_WITHOUT_GRANTS : ASK_NO_GRANTS), false),
    };
  };
  const FIELD: Record<string, string> = { ask: 'body', tagline: 'byline', numbers: 'numbers' };
  const checks = (): ReadItem[] => [
    ...fixes.map(f => ({ slideId: f.slideId, where: f.where, message: f.message })),
    ...deckChecks(wordsOnly()).map(c =>
      c.slideId.startsWith('recipient:')
        ? {
            slideId: c.slideId,
            where: `recipient:${Math.max(
              0,
              people.findIndex(r => slugify(r.slug) === c.slideId.slice(10)),
            )}`,
            message: c.message,
          }
        : { slideId: c.slideId, where: FIELD[c.field] ?? c.field, message: c.message },
    ),
  ];
  const aiItem = (x: AiProblem): ReadItem => ({
    slideId: x.slideId,
    where: FIELD[x.field] ?? x.field,
    message: x.message,
    label: kindLabel(x),
  });
  const elsewhere = (f: Fix): { label: string; to: Place } | null =>
    f.where === 'revenue'
      ? { label: 'Go to What it could make', to: { panel: 'revenue' } }
      : f.where === 'deal'
        ? { label: 'Open the Deal tab', to: { tab: 'deal' } }
        : f.where === 'picture' || f.where === 'looks'
          ? { label: 'Go to Look book', to: { panel: 'lookbook' } }
          : f.where === 'design'
            ? { label: 'Go to Design system', to: { panel: 'design' } }
            : null;

  // a hidden slide that is selected is shown in the preview (and only there: the deck that is sent never has it), so it can be edited by eye
  const hiddenId = own && selected?.hidden ? selected.id : null;
  const previewProject = useMemo(
    () => (hiddenId ? { ...p, pitch: { ...pitch, slides: setSlideHidden(pitch.slides, hiddenId, false) } } : p),
    [project, hiddenId],
  ); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="panel pd" id={PANEL.deck}>
      <div className="pd-top">
        <h2>Pitch deck</h2>
        {own && (
          <button type="button" className="pd-link pd-quiet" onClick={build}>
            Rebuild from scratch
          </button>
        )}
      </div>
      <p className="help">
        <b>Pitch deck: the one you edit and send.</b> This is the deck you send to investors. You write the words; the
        money figures come from your budget and update by themselves.
      </p>
      {!own && (
        <div className="row">
          <button type="button" className="btn small primary" onClick={build}>
            Build my deck
          </button>
          <span className="hint">
            Until you press it, this is only a draft that updates as you fill in the page above.
          </span>
        </div>
      )}
      <div className={`pd-status${status ? ' on' : ''}`} role="status" aria-live="polite">
        {status && (
          <>
            <span>{status.text}</span>
            {canUndoIt && (
              <button type="button" className="btn small" onClick={undoIt}>
                Undo <span className="pd-key">{UNDO_KEY}</span>
              </button>
            )}
            <button type="button" className="pd-mini" aria-label="Dismiss this message" onClick={() => setStatus(null)}>
              ×
            </button>
          </>
        )}
      </div>

      <div className="pd-grid">
        <div className="pd-side">
          <h3 id="pd-slides-h">{own ? 'Slides' : 'Slides in the draft'}</h3>
          <SlideList
            slides={slides}
            own={own}
            selectedId={selected?.id ?? null}
            flagged={flagged}
            numberOf={numberOf}
            nameOf={nameOf}
            onSelect={setSelectedId}
            onMove={move}
            onDrop={drop}
          />
          {own && (
            <p className="hint">
              Drag a slide to move it. With the keyboard: the arrow keys choose a slide, and Alt with an arrow moves it.
            </p>
          )}
          {own && <AddSlide open={adding} setOpen={setAdding} onAdd={add} />}
          <h3 id="pd-fixes-h" tabIndex={-1}>
            Things to fix
          </h3>
          {fixes.length === 0 ? (
            <p className="hint">Nothing to fix.</p>
          ) : (
            <ul className="pd-fixes">
              {fixes.map((f, i) => {
                const s = slides.find(x => x.id === f.slideId);
                const more = elsewhere(f);
                const person = f.where?.startsWith('recipient:');
                return (
                  <li key={i}>
                    {s && fixLink(f)}
                    {f.message}
                    {person && (
                      <>
                        {' '}
                        <button type="button" className="pd-link" onClick={() => openFix(f)}>
                          Go to their link ending
                        </button>
                      </>
                    )}
                    {more && (
                      <>
                        {' '}
                        <button type="button" className="pd-link" onClick={() => go(more.to)}>
                          {more.label}
                        </button>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <ReadMyDeck ai={ai} checks={checks} deck={wordsOnly} link={fixLink} toItem={aiItem} goAi={goAi} />
        </div>

        <div className={`pd-main${own ? '' : ' draft'}`}>
          {selected && own && (
            <SlideEditor
              key={selected.id}
              slide={selected}
              number={numberOf(selected.id)}
              pictures={Array.isArray(pitch.lookbook) ? pitch.lookbook : []}
              film={p.name}
              go={go}
              patch={f => setSlides(x => patchSlide(x, selected.id, f))}
              onAddCard={() => setSlides(x => addCard(x, selected.id))}
              onHide={() => hide(selected)}
              onCopy={() => copy(selected)}
              onDelete={() => remove(selected)}
              only={slides.length <= 1}
              overflow={fits.find(f => f.id === selected.id)}
              ai={ai}
              goAi={goAi}
              onSaid={text => say(text, { reselect: selected.id })}
            />
          )}
          {selected && !own && (
            <p className="hint pd-draftnote">
              This is slide {numberOf(selected.id)} of the draft: {nameOf(selected)}. Press Build my deck to edit it.
            </p>
          )}
          <DeckPreview
            project={previewProject}
            today={today}
            selectedId={selected?.id ?? null}
            hiddenId={hiddenId}
            people={sendable}
            onSlide={setSelectedId}
            onFit={setFits}
            draft={!own}
            leftOut={fontsLeftOut(p).map(f => f.family)}
            go={go}
            movement={
              pitch.deckMotion?.entrance === 'none' ? 'none' : pitch.deckMotion?.pace === 'brisk' ? 'brisk' : 'calm'
            }
            onMovement={v => {
              setPitch(x => {
                const { deckMotion: _m, ...rest } = x;
                return v === 'calm'
                  ? rest
                  : {
                      ...rest,
                      deckMotion:
                        v === 'brisk' ? { pace: 'brisk', entrance: 'rise' } : { pace: 'calm', entrance: 'none' },
                    };
              });
              say(
                v === 'none'
                  ? 'The deck has no movement of its own now. A slide you gave movement keeps it.'
                  : `The whole deck is ${v} now.`,
                { reselect: selected?.id ?? null },
              );
            }}
          />
        </div>
      </div>

      <People
        list={people}
        choices={highlightChoices(slides)}
        say={say}
        ai={ai}
        hasGrants={hasGrants}
        context={personContext}
        goAi={goAi}
        set={f => setPitch(x => ({ ...x, recipients: f(readRecipients(x.recipients)) }))}
      />

      <DeckSend
        project={project}
        today={today}
        people={people}
        sendable={sendable}
        fixes={fixes.map(f => `${f.slideId}: ${f.message}`)}
        fixesId="pd-fixes-h"
      />
    </div>
  );
}
