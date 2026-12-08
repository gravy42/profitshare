import { useEffect, useRef, useState } from 'react';
import { PrintPortal, ScheduleReport } from './print';
import { shootDates, shortDate, withCalendar } from '../engine/calendar';
import { applyDeal, withDeal } from '../engine/deal';
import { topSheet } from '../engine/budget';
import { adoptBoardDays, syncCastDaysFromBoard } from '../engine/board';
import { money } from './format';
import type { Board, Project, Scene, SceneUnit, Strip } from '../engine/types';
import {
  autoDayBreaks,
  fitDayBreaks,
  clearDayBreaks,
  eighthsToText,
  insertDayBreak,
  removeStrip,
  shootDays,
  totalEighths,
  firstUnitEighths,
  parkedStart,
  parkedScenes,
  setSceneUnit,
  UNIT_LABEL,
  UNIT_SHORT,
  moveStrips,
  moveDay,
  dayOfIndex,
  splitStrip,
  unsplitScene,
  setPartEighths,
  stripPart,
  stripEighths,
} from '../engine/board';
import { AiBreakdown } from './AiBreakdown';
import { autoTagBoard } from '../engine/breakdown';
import { Tagger } from './BoardTagger';
import { DoodTable, DoodPopout } from './DoodTable';

type SetProject = (f: (p: Project) => Project) => void;

const stripClass = (s: Scene) => {
  const night = /NIGHT|EVENING|DUSK|LATE/i.test(s.tod);
  return `strip ${night ? 'night' : 'day'}-${s.ie === 'EXT' ? 'ext' : 'int'}`;
};

export function BoardView({
  project,
  raw,
  setProject,
  notify,
  onStarter,
}: {
  project: Project;
  raw?: Project;
  setProject: SetProject;
  notify?: (m: string, sticky?: boolean) => void;
  onStarter?: () => void;
}) {
  const board = project.board;
  const setBoard = (f: (b: Board) => Board) => setProject(p => ({ ...p, board: f(p.board) }));
  const byId = new Map(board.scenes.map(s => [s.id, s]));
  const days = shootDays(board);
  const dayDates = shootDates(board, withCalendar(project).calendar!);
  const [printSched, setPrintSched] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const [dragDay, setDragDay] = useState<number | null>(null); // a whole day being lifted (1-based)
  const [over, setOver] = useState<number | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set()); // strip indices picked to move together
  const [lastPick, setLastPick] = useState<number | null>(null);
  const [target, setTarget] = useState(board.targetEighthsPerDay);
  const [pagesText, setPagesText] = useState(String(board.targetEighthsPerDay / 8)); // typed freely, committed on blur / Enter so 5.5 never passes through 5
  const commitPages = () => {
    const v = parseFloat(pagesText);
    if (!(v > 0)) {
      setPagesText(String(target / 8));
      return;
    }
    const t = Math.round(v * 8);
    setTarget(t);
    setPagesText(String(t / 8));
    setBoard(b => ({ ...b, targetEighthsPerDay: t }));
  };
  const [showDood, setShowDood] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [doodOpen, setDoodOpen] = useState(false);
  const [aiFor, setAiFor] = useState<{ only?: string[] } | null>(null); // the AI breakdown window: the whole board, or one scene
  const [howto, setHowto] = useState<boolean>(() => {
    try {
      return localStorage.getItem('profitshare.boardHowto') !== 'closed';
    } catch {
      return true;
    }
  });
  const rememberHowto = (open: boolean) => {
    setHowto(open);
    try {
      localStorage.setItem('profitshare.boardHowto', open ? 'open' : 'closed');
    } catch {
      /* private window */
    }
  };
  const total = totalEighths(board);
  const firstUnit = firstUnitEighths(board);
  const cut = parkedStart(board); // strips from here on are VFX / 2nd unit / omitted: off the day count
  const parked = parkedScenes(board);
  const hasText = board.scenes.some(s => s.text);
  const UNITS: (SceneUnit | undefined)[] = [undefined, 'vfx', 'second', 'omit'];
  const cycleUnit = (sc: Scene) => {
    const next = UNITS[(UNITS.indexOf(sc.unit) + 1) % UNITS.length];
    reschedule(
      next ? `Scene ${sc.number} handed to ${UNIT_LABEL[next]}` : `Scene ${sc.number} back on the first unit`,
      b => setSceneUnit(b, sc.id, next),
    );
  };
  const tagCount = (s: Scene) => Object.values(s.elements).reduce((n, v) => n + v.length, 0);

  // running day index per strip position, for the day banners
  let dayIdx = 1;
  const dayOfStrip: number[] = board.strips.map(s => {
    const d = dayIdx;
    if (s.type === 'daybreak') dayIdx++;
    return d;
  });

  const clearSel = () => {
    setSelected(new Set());
    setLastPick(null);
  };
  /** What a new board does to the money: the board owns cast and follower days, so a schedule change reprices the film. */
  const priceOf = (b: Board) => {
    const base = raw ?? project;
    return topSheet(applyDeal(syncCastDaysFromBoard(adoptBoardDays({ ...withDeal(base), board: b })))).cashBudget;
  };
  /** Apply a whole-board change and say what it did, in dollars, with the way back. */
  const reschedule = (what: string, f: (b: Board) => Board): Board => {
    const next = f(board);
    const before = priceOf(board),
      after = priceOf(next);
    const breaksBefore = board.strips.filter(x => x.type === 'daybreak').length,
      breaksAfter = next.strips.filter(x => x.type === 'daybreak').length;
    setBoard(() => next);
    const delta = after - before;
    const dayWord = (n: number) => `${n} day break${n === 1 ? '' : 's'}`;
    const breaks = breaksAfter === breaksBefore ? '' : `${dayWord(breaksAfter)} (was ${breaksBefore}); `;
    if (delta === 0 && !breaks)
      notify?.(
        `${what}. Nothing repriced: the same days and cast days as before. Undo (⌘Z) brings the old order back.`,
        false,
      );
    else
      notify?.(
        `${what}: ${breaks}cast days recounted; Budget to raise ${delta === 0 ? 'unchanged' : `${delta > 0 ? '+' : '−'}${money(Math.abs(delta))}`}. Undo (⌘Z) brings the old board back.`,
        true,
      );
    return next;
  };
  /** Move strips `block` so they land where strip `to` is (the parked tail rules apply), as a drop does. Returns
   *  what to say and the change, or nothing when the board would come out the same. */
  const stripMove = (block: number[], to: number) => {
    const scenesIn = block
      .map(i => board.strips[i])
      .filter((x): x is Extract<Strip, { type: 'scene' }> => x.type === 'scene')
      .map(x => byId.get(x.sceneId)!)
      .filter(Boolean);
    const names = scenesIn.map(x => x.number);
    // the parked tail stays a tail: a first-unit strip never lands after it, and a parked scene dropped into the schedule comes back to the first unit
    const intoSchedule = to <= cut;
    const returning = intoSchedule ? scenesIn.filter(x => x.unit) : [];
    const dest = intoSchedule ? to : scenesIn.every(x => x.unit) ? to : cut;
    const what =
      block.length > 1
        ? `Moved ${block.length} strips (sc ${names.join(', ')})${returning.length ? ', back on the first unit' : ''}`
        : `Moved scene ${names[0] ?? ''}${returning.length ? ' back on the first unit' : ''}`;
    const f = (b: Board) => {
      let n = moveStrips(b, block, dest);
      for (const sc of returning)
        n = { ...n, scenes: n.scenes.map(x => (x.id === sc.id ? (({ unit: _u, ...rest }) => rest)(x) : x)) };
      return n;
    };
    const after = f(board);
    const same = after.scenes === board.scenes && after.strips.every((x, k) => x === board.strips[k]);
    return same ? null : { what, f };
  };
  const onDrop = (to: number) => {
    if (drag !== null) {
      const move = stripMove(selected.has(drag) ? [...selected] : [drag], to);
      if (move) reschedule(move.what, move.f);
      clearSel();
    }
    setDrag(null);
    setOver(null);
  };
  /** Drop a lifted day: before the day that holds strip `at` (a scene), after it (a day bar), or last (the end). */
  const onDropDay = (where: { beforeDayOf?: number; afterDay?: number; end?: boolean }) => {
    if (dragDay !== null) {
      const n = days.length;
      const pos = where.end
        ? n
        : where.afterDay != null
          ? where.afterDay
          : dayOfIndex(board, where.beforeDayOf ?? 0) - 1; // block slot in the current order
      const toDay = pos - (pos > dragDay - 1 ? 1 : 0) + 1;
      reschedule(`Moved Day ${dragDay} to Day ${toDay}`, b => moveDay(b, dragDay, toDay));
      clearSel();
    }
    setDragDay(null);
    setOver(null);
  };
  // The keyboard's way to do what dragging does: a strip's ⋮⋮ grip, a day bar's "⋮⋮ day" grip and a row on the Days
  // table each take focus, and the up and down arrow keys move that strip (or the picked strips with it), or that
  // day, one place. Focus follows what moved, so the arrows can keep going.
  const focusNext = useRef<{ strip: Strip } | { day: number; where: 'bar' | 'row' } | null>(null);
  useEffect(() => {
    const want = focusNext.current;
    if (!want) return;
    focusNext.current = null;
    let sel: string;
    if ('strip' in want) sel = `[data-grip="s${board.strips.indexOf(want.strip)}"]`;
    else if (want.where === 'row') sel = `[data-grip="r${want.day}"]`;
    else {
      // the last day has no day bar of its own: its first strip's grip stands in
      const bar = board.strips.findIndex((x, k) => x.type === 'daybreak' && dayOfStrip[k] === want.day);
      sel =
        bar >= 0
          ? `[data-grip="d${want.day}"]`
          : `[data-grip="s${board.strips.findIndex((x, k) => x.type === 'scene' && dayOfStrip[k] === want.day)}"]`;
    }
    document.querySelector<HTMLElement>(sel)?.focus();
  });
  const stepStrip = (i: number, dir: -1 | 1) => {
    const block = (selected.has(i) ? [...selected] : [i]).sort((a, b) => a - b);
    const to = dir < 0 ? block[0] - 1 : block[block.length - 1] + 2;
    if (to < 0 || to > board.strips.length) return;
    const move = stripMove(block, to);
    if (!move) return;
    const lifted = block.map(k => board.strips[k]);
    const next = reschedule(move.what, move.f);
    if (selected.has(i)) setSelected(new Set(lifted.map(x => next.strips.indexOf(x))));
    setLastPick(null);
    focusNext.current = { strip: board.strips[i] };
  };
  const stepDay = (d: number, dir: -1 | 1, where: 'bar' | 'row') => {
    const to = d + dir;
    if (to < 1 || to > days.length) return;
    reschedule(`Moved Day ${d} to Day ${to}`, b => moveDay(b, d, to));
    clearSel();
    focusNext.current = { day: to, where };
  };
  /** Up and down arrows on a grip move it; Enter or Space says how, since a grip has nothing else to press. */
  const gripKeys = (move: (dir: -1 | 1) => void, how: string) => (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      move(e.key === 'ArrowUp' ? -1 : 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      notify?.(how, false);
    }
  };
  const pick = (i: number, shift: boolean) => {
    setSelected((prev: Set<number>) => {
      const next = new Set(prev);
      if (shift && lastPick !== null) {
        const [lo, hi] = [Math.min(lastPick, i), Math.max(lastPick, i)];
        for (let j = lo; j <= hi; j++) if (board.strips[j].type === 'scene') next.add(j);
      } else if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
    setLastPick(i);
  };
  const dropAny = (e: React.DragEvent, i: number, bar: boolean) => {
    e.preventDefault();
    if (dragDay !== null) onDropDay(bar ? { afterDay: dayOfStrip[i] } : { beforeDayOf: i });
    else onDrop(i);
  };

  if (!board.scenes.length)
    return (
      <div className="panel">
        <h2>Stripboard</h2>
        <p className="help">No scenes yet. Import a Final Draft .fdx or a Movie Magic .sex board from the toolbar.</p>
      </div>
    );

  return (
    <div>
      <div className="panel">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>
            Stripboard{' '}
            <span className="figures">
              <b>{board.scenes.length - parked.length}</b> scenes · <b>{eighthsToText(firstUnit)}</b> pages ·{' '}
              <b>{days.length}</b> {days.length === 1 ? 'day' : 'days'}
              {days.length !== project.shootDays ? <span className="warn"> of {project.shootDays} planned</span> : null}
              {parked.length ? (
                <span className="muted">
                  {' '}
                  · {parked.length} off the first unit ({eighthsToText(total - firstUnit)} pgs)
                </span>
              ) : null}
            </span>
          </h2>
          <div className="row">
            <div className="ctl" style={{ minWidth: 80 }}>
              <label>Shoot days</label>
              <input
                type="number"
                min={1}
                value={project.shootDays}
                onChange={e => setProject(p => ({ ...p, shootDays: Math.max(1, +e.target.value || 1) }))}
                style={{ width: 80 }}
              />
            </div>
            <div className="ctl" style={{ minWidth: 90 }}>
              <label>Pages / day</label>
              <input
                type="number"
                step={0.5}
                min={0.5}
                value={pagesText}
                onChange={e => setPagesText(e.target.value)}
                onBlur={commitPages}
                onKeyDown={e => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                }}
                title="The target for Auto day breaks; commits when you leave the field"
              />
            </div>
            <button
              className="btn"
              title="The board as a shooting schedule, one block per day, as a PDF"
              onClick={() => setPrintSched(true)}
            >
              Print schedule
            </button>
            <button
              className="btn"
              title={`Place a day break whenever the running pages pass ${target / 8} a day, keeping your order`}
              onClick={() => reschedule('Auto day breaks', b => autoDayBreaks(b, target))}
            >
              Auto day breaks
            </button>
            <button
              className={`btn ${days.length <= 1 && project.shootDays > 1 ? 'primary' : ''}`}
              title={`Split into exactly ${project.shootDays} days, keeping order, with the heaviest day as light as possible`}
              onClick={() => reschedule(`Fit to ${project.shootDays} days`, b => fitDayBreaks(b, project.shootDays))}
            >
              Fit to {project.shootDays} days
            </button>
            <button
              className="btn"
              disabled={days.length <= 1}
              title="Take every day break off the board (Undo brings them back)"
              onClick={() => reschedule('Clear day breaks', clearDayBreaks)}
            >
              Clear day breaks
            </button>
            {hasText && (
              <button
                className="btn"
                title="First-pass breakdown of every scene from the script text: props, vehicles, wardrobe, sounds, extras and the rest. Keeps tags you've added."
                onClick={() => setBoard(autoTagBoard)}
              >
                Auto-tag all scenes
              </button>
            )}
            {hasText && (
              <button
                className="btn"
                title="The model reads every scene and proposes the breakdown, story days, synopses and silent cast. Uses your own Anthropic key; you review every item before it lands."
                onClick={() => setAiFor({})}
              >
                AI breakdown
              </button>
            )}
            {onStarter && project.lines.length === 0 && board.scenes.length > 0 && (
              <button
                className="btn primary"
                title="Draw a first budget around this board: crew, cast at SAG scale, what the tags imply, allowances. The settings are on the Top sheet."
                onClick={onStarter}
              >
                Budget from this board
              </button>
            )}
            <span
              className="small muted"
              title="Cast shoot days and followers (a studio teacher, an animal wrangler) are rewritten on the top sheet and in the points schedule after every edit here. Rehearsal and fitting days live on their own budget line."
            >
              cast days flow to the budget automatically
            </span>
          </div>
        </div>
        {days.length <= 1 && board.scenes.length > 1 && (
          <div className="notice">
            <b>No day breaks yet.</b> The {board.scenes.length} strips are in order but on one day.{' '}
            <b>Fit to {project.shootDays} days</b> places the breaks for a {project.shootDays}-day schedule and you can
            drag them after; or drop one yourself with a strip's ⏎ button.
          </div>
        )}
        <details className="howto" open={howto} onToggle={e => rememberHowto((e.target as HTMLDetailsElement).open)}>
          <summary className="help small">How the board works</summary>
          <p className="help">
            Drag strips to reorder; tick the boxes (shift-click for a run) to pick several and drag them as one block;
            grab ⋮⋮ day on a day bar to lift the whole day and drop it before a strip or after another day bar. On the
            keyboard, Tab to a strip's ⋮⋮ (or a day's) and the up and down arrow keys move it one place. Open a strip's
            ⌄ to read the scene and tag it: select any words in the script and pick a category, the way Final Draft's
            tagger works. Drop a day break with the ⏎ button on any strip (it goes in above it). ½ splits a strip so one
            scene shoots over two days: drag the second part below a day break, set each part's pages, and the cast and
            tags count on both days. The ◎ unit button hands a scene to VFX, a second unit or the omitted pile: it drops
            below the schedule, off the day count, the DOOD and the breakdowns (the schedule print lists them at the
            end); drag it back into a day to put it on the first unit again. Auto day breaks keeps your scene order and
            splits at the target; Fit to {project.shootDays} days keeps the order and balances the pages across the
            schedule; {eighthsToText(total)} pages over {project.shootDays} days is{' '}
            {(total / 8 / project.shootDays).toFixed(1)} pages a day.
          </p>
        </details>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="legend">
            <span className="di">Day int</span>
            <span className="ni">Night int</span>
            <span className="de">Day ext</span>
            <span className="ne">Night ext</span>
          </div>
          {selected.size > 0 && (
            <span className="small">
              <b>{selected.size} picked</b> · drag any of them to move the group ·{' '}
              <button className="btn small" onClick={clearSel}>
                clear
              </button>
            </span>
          )}
        </div>
      </div>

      <div className="board">
        <div className="strips" onDragOver={e => e.preventDefault()}>
          {board.strips.map((strip, i) => {
            const common = {
              draggable: true,
              onDragStart: () => setDrag(i),
              onDragOver: (e: React.DragEvent) => {
                e.preventDefault();
                setOver(i);
              },
              onDragLeave: () => setOver(o => (o === i ? null : o)),
              onDrop: (e: React.DragEvent) => dropAny(e, i, strip.type === 'daybreak'),
            };
            if (strip.type === 'daybreak') {
              const d = days[dayOfStrip[i] - 1];
              const heavy = d && d.eighths > target * 1.15;
              return (
                <div
                  key={strip.id}
                  className={`daybreak ${over === i ? 'dragover' : ''} ${dragDay === dayOfStrip[i] ? 'lifting' : ''}`}
                  {...common}
                >
                  <span>
                    <span
                      className="handle daygrip"
                      role="button"
                      tabIndex={0}
                      data-grip={`d${dayOfStrip[i]}`}
                      aria-label={`Move Day ${dayOfStrip[i]} (up and down arrow keys)`}
                      aria-keyshortcuts="ArrowUp ArrowDown"
                      onKeyDown={gripKeys(
                        dir => stepDay(dayOfStrip[i], dir, 'bar'),
                        `The up and down arrow keys move all of Day ${dayOfStrip[i]} one day earlier or later.`,
                      )}
                      draggable
                      title={`Drag to move all of Day ${dayOfStrip[i]} (drop on a strip to go before that day, on a day bar to go after it)`}
                      onDragStart={e => {
                        e.stopPropagation();
                        setDragDay(dayOfStrip[i]);
                      }}
                      onDragEnd={() => {
                        setDragDay(null);
                        setOver(null);
                      }}
                    >
                      ⋮⋮ day
                    </span>{' '}
                    End of Day {dayOfStrip[i]}
                    {dayDates.get(dayOfStrip[i]) ? (
                      <span className="daydate"> · {shortDate(dayDates.get(dayOfStrip[i])!)}</span>
                    ) : null}{' '}
                    · {d ? eighthsToText(d.eighths) : '0'} pgs · {d?.castIds.length ?? 0} cast{' '}
                    {heavy && <span className="warn">· heavy</span>}
                  </span>
                  <span className="row" style={{ gap: 6 }}>
                    <input
                      placeholder="label"
                      title="A note for this day (the date comes from the Calendar tab)"
                      value={strip.label ?? ''}
                      onChange={e =>
                        setBoard(b => ({
                          ...b,
                          strips: b.strips.map((s, j) =>
                            j === i && s.type === 'daybreak' ? { ...s, label: e.target.value } : s,
                          ),
                        }))
                      }
                    />
                    <button
                      className="x"
                      title={`Remove this day break (Day ${dayOfStrip[i]} joins Day ${dayOfStrip[i] + 1})`}
                      aria-label={`Remove the day break after Day ${dayOfStrip[i]}`}
                      onClick={() =>
                        reschedule(`Removed the day break after Day ${dayOfStrip[i]}`, b => removeStrip(b, i))
                      }
                    >
                      ×
                    </button>
                  </span>
                </div>
              );
            }
            if (strip.type === 'banner')
              return (
                <div key={strip.id} className="daybreak" {...common}>
                  {strip.text}
                </div>
              );
            const s = byId.get(strip.sceneId);
            if (!s) return null;
            const isOpen = openId === s.id;
            const { part, parts } = stripPart(board, i);
            const e = stripEighths(board, strip, byId);
            return (
              <div key={`${strip.sceneId}:${i}`}>
                {i === cut &&
                  cut > 0 &&
                  board.strips[cut - 1]?.type !== 'daybreak' &&
                  days.length > 0 &&
                  (() => {
                    const d = days[days.length - 1];
                    const heavy = d.eighths > target * 1.15;
                    return (
                      <div
                        className="daybreak wrap"
                        onDragOver={ev => {
                          ev.preventDefault();
                          setOver(cut);
                        }}
                        onDragLeave={() => setOver(o => (o === cut ? null : o))}
                        onDrop={ev => {
                          ev.preventDefault();
                          if (dragDay !== null) onDropDay({ end: true });
                          else onDrop(cut);
                        }}
                      >
                        <span>
                          End of Day {d.index} · {eighthsToText(d.eighths)} pgs · {d.castIds.length} cast{' '}
                          {heavy && <span className="warn">· heavy</span>} · wrap
                        </span>
                        <span className="small muted">last day of the schedule</span>
                      </div>
                    );
                  })()}
                {i === cut && (
                  <div
                    className="daybreak parkedhead"
                    onDragOver={ev => {
                      ev.preventDefault();
                      setOver(cut);
                    }}
                    onDrop={ev => {
                      ev.preventDefault();
                      onDrop(cut);
                    }}
                    title="Scenes handed to another unit sit here, off the day count, the DOOD and the breakdowns. Drag one back into a day, or press its unit button, to put it on the first unit again."
                  >
                    <span>
                      Not on the first unit · {parked.length} scene{parked.length === 1 ? '' : 's'} ·{' '}
                      {eighthsToText(total - firstUnit)} pgs
                    </span>
                    <span className="small muted">
                      {(['vfx', 'second', 'omit'] as SceneUnit[])
                        .map(u => ({ u, n: parked.filter(x => x.unit === u).length }))
                        .filter(x => x.n)
                        .map(x => `${UNIT_LABEL[x.u]} ${x.n}`)
                        .join(' · ')}
                    </span>
                  </div>
                )}
                <div
                  className={`${stripClass(s)} ${s.unit ? `parked u-${s.unit}` : ''} ${over === i ? 'dragover' : ''} ${isOpen ? 'open' : ''} ${selected.has(i) ? 'sel' : ''} ${dragDay === dayOfStrip[i] ? 'lifting' : ''}`}
                  {...common}
                >
                  <span
                    className="handle"
                    title={
                      selected.size > 1 && selected.has(i)
                        ? `drag moves all ${selected.size} picked strips`
                        : 'drag to move; tick the box to pick several and move them together'
                    }
                  >
                    <input
                      type="checkbox"
                      className="pick"
                      aria-label={`Pick scene ${s.number} to move`}
                      checked={selected.has(i)}
                      onChange={() => undefined}
                      onClick={e => {
                        e.stopPropagation();
                        pick(i, e.shiftKey);
                      }}
                      onMouseDown={e => e.stopPropagation()}
                    />
                    <span
                      className="grip"
                      role="button"
                      tabIndex={0}
                      data-grip={`s${i}`}
                      aria-label={
                        selected.size > 1 && selected.has(i)
                          ? `Move the ${selected.size} picked strips, scene ${s.number} among them (up and down arrow keys)`
                          : `Move scene ${s.number} (up and down arrow keys)`
                      }
                      aria-keyshortcuts="ArrowUp ArrowDown"
                      onKeyDown={gripKeys(
                        dir => stepStrip(i, dir),
                        `The up and down arrow keys move scene ${s.number} one place${selected.size > 1 && selected.has(i) ? `, and the other picked strips with it` : ''}.`,
                      )}
                    >
                      ⋮⋮
                    </span>
                  </span>
                  <span className="num">
                    {s.number}
                    {parts > 1 && (
                      <span className="part" title={`part ${part} of ${parts}: this scene shoots over ${parts} days`}>
                        {part}/{parts}
                      </span>
                    )}
                  </span>
                  <span>{s.ie}</span>
                  <span className="set">
                    {s.set}
                    <small>{s.synopsis}</small>
                  </span>
                  <span className="small muted">{s.tod}</span>
                  {parts > 1 ? (
                    <span
                      className="small"
                      title={`this part's pages, in eighths (scene is ${eighthsToText(s.eighths)})`}
                    >
                      <input
                        className="eighths"
                        type="number"
                        min={0}
                        max={s.eighths}
                        value={e}
                        onChange={ev => setBoard(b => setPartEighths(b, i, +ev.target.value || 0))}
                        onMouseDown={ev => ev.stopPropagation()}
                      />
                      /8
                    </span>
                  ) : (
                    <span className="small">{eighthsToText(s.eighths)} pg</span>
                  )}
                  <span className="cast" title={s.cast.map(c => c.name).join(', ')}>
                    {s.cast.map(c => c.id ?? c.name.slice(0, 3)).join(', ')}
                  </span>
                  <button
                    className="btn small act"
                    aria-label={
                      isOpen
                        ? `Close scene ${s.number}`
                        : `Read and tag scene ${s.number}${tagCount(s) ? ` (${tagCount(s)} tags)` : ''}`
                    }
                    title={isOpen ? 'Close the scene' : 'Read the scene and tag it'}
                    onClick={() => setOpenId(isOpen ? null : s.id)}
                  >
                    <span className="glyph">{isOpen ? '⌃' : '⌄'}</span>
                    <span className="word">{isOpen ? 'close' : 'tag'}</span>
                    {tagCount(s) ? <span className="count">{tagCount(s)}</span> : null}
                  </button>
                  <span className="row" style={{ gap: 4 }}>
                    <button
                      className={`btn small act ${s.unit ? 'on' : ''}`}
                      aria-label={`Scene ${s.number}: ${s.unit ? UNIT_LABEL[s.unit] : 'first unit'}; change unit`}
                      title={`${s.unit ? UNIT_LABEL[s.unit] : 'First unit'}. Click to cycle: first unit → VFX only → 2nd unit → omitted. Anything but first unit comes off the day count, the DOOD and the breakdowns.`}
                      onClick={() => cycleUnit(s)}
                    >
                      <span className="glyph">{s.unit ? '⊘' : '◎'}</span>
                      <span className="word">{s.unit ? UNIT_SHORT[s.unit] : 'unit'}</span>
                    </button>
                    {!s.unit && (
                      <button
                        className="btn small act"
                        aria-label={`Day break above scene ${s.number}`}
                        title="Start a new day here (a day break above this strip)"
                        onClick={() => reschedule(`Day break above scene ${s.number}`, b => insertDayBreak(b, i))}
                      >
                        <span className="glyph">⏎</span>
                        <span className="word">day</span>
                      </button>
                    )}
                    <button
                      className="btn small act"
                      aria-label={parts > 1 ? `Split scene ${s.number} again` : `Shoot scene ${s.number} over two days`}
                      title={
                        parts > 1
                          ? 'Split this part again (a third day)'
                          : 'Shoot this scene over two days: splits the strip in two'
                      }
                      onClick={() => reschedule(`Scene ${s.number} split over two days`, b => splitStrip(b, i))}
                    >
                      <span className="glyph">½</span>
                      <span className="word">split</span>
                    </button>
                    {parts > 1 && (
                      <button
                        className="btn small act"
                        aria-label={`Put scene ${s.number} back on one strip`}
                        title="Put the scene back on one strip"
                        onClick={() => reschedule(`Scene ${s.number} back on one strip`, b => unsplitScene(b, s.id))}
                      >
                        <span className="glyph">⊕</span>
                        <span className="word">join</span>
                      </button>
                    )}
                  </span>
                </div>
                {isOpen && <Tagger scene={s} setBoard={setBoard} onAi={() => setAiFor({ only: [s.id] })} />}
              </div>
            );
          })}
          {days.length > 0 &&
            cut === board.strips.length &&
            board.strips[board.strips.length - 1]?.type !== 'daybreak' &&
            (() => {
              const d = days[days.length - 1];
              const heavy = d.eighths > target * 1.15;
              return (
                <div
                  className="daybreak wrap"
                  onDragOver={e => {
                    e.preventDefault();
                    setOver(board.strips.length);
                  }}
                  onDragLeave={() => setOver(o => (o === board.strips.length ? null : o))}
                  onDrop={e => {
                    e.preventDefault();
                    if (dragDay !== null) onDropDay({ end: true });
                    else onDrop(board.strips.length);
                  }}
                >
                  <span>
                    End of Day {d.index} · {eighthsToText(d.eighths)} pgs · {d.castIds.length} cast{' '}
                    {heavy && <span className="warn">· heavy</span>} · wrap
                  </span>
                  <span className="small muted">last day of the schedule</span>
                </div>
              );
            })()}
          <div
            style={{ height: 30 }}
            onDragOver={e => e.preventDefault()}
            onDrop={() => (dragDay !== null ? onDropDay({ end: true }) : onDrop(board.strips.length))}
          />
        </div>

        <div>
          <div className="panel">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2>Days</h2>
              <button className="btn small" onClick={() => setShowDood(v => !v)}>
                {showDood ? 'hide DOOD' : 'show DOOD'}
              </button>
            </div>
            <table className="dayrows">
              <thead>
                <tr>
                  <th>Day</th>
                  <th>Scenes</th>
                  <th>Pages</th>
                  <th>Cast</th>
                </tr>
              </thead>
              <tbody>
                {days.map(d => (
                  <tr
                    key={d.index}
                    className={`${d.eighths > target * 1.15 ? 'hl' : ''} ${dragDay === d.index ? 'lifting' : ''}`}
                    draggable
                    title="drag to reorder the days"
                    onDragStart={() => setDragDay(d.index)}
                    onDragEnd={() => setDragDay(null)}
                    onDragOver={e => e.preventDefault()}
                    onDrop={e => {
                      e.preventDefault();
                      if (dragDay !== null) {
                        const from = dragDay;
                        reschedule(`Moved Day ${from} to Day ${d.index}`, b => moveDay(b, from, d.index));
                        setDragDay(null);
                        clearSel();
                      }
                    }}
                  >
                    <td>
                      <span
                        className="handle"
                        role="button"
                        tabIndex={0}
                        data-grip={`r${d.index}`}
                        aria-label={`Move Day ${d.index} (up and down arrow keys)`}
                        aria-keyshortcuts="ArrowUp ArrowDown"
                        onKeyDown={gripKeys(
                          dir => stepDay(d.index, dir, 'row'),
                          `The up and down arrow keys move all of Day ${d.index} one day earlier or later.`,
                        )}
                      >
                        ⋮⋮
                      </span>{' '}
                      {d.index}
                      {d.label ? ` · ${d.label}` : ''}
                    </td>
                    <td>{d.scenes.length}</td>
                    <td>{eighthsToText(d.eighths)}</td>
                    <td>{d.castIds.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {showDood && (
            <div className="panel dood">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <h2>Day out of days</h2>
                <button className="btn small" title="open the full day-out-of-days" onClick={() => setDoodOpen(true)}>
                  ⤢ pop out
                </button>
              </div>
              <DoodTable board={board} days={days} compact />
              <p className="help small">
                W = work day, H = hold day between work days. Cast on SAG weekly deals are paid through holds, so a long
                span costs more than a short one. Pop out to see every day, and to renumber the cast.
              </p>
            </div>
          )}
        </div>
      </div>
      {aiFor && (
        <AiBreakdown
          project={project}
          setProject={setProject}
          only={aiFor.only}
          notify={notify}
          onClose={() => setAiFor(null)}
        />
      )}
      {doodOpen && (
        <DoodPopout project={project} setProject={setProject} notify={notify} onClose={() => setDoodOpen(false)} />
      )}
      {printSched && (
        <PrintPortal title={`${project.name} · Shooting schedule`} landscape onDone={() => setPrintSched(false)}>
          <ScheduleReport p={project} />
        </PrintPortal>
      )}
    </div>
  );
}
