import { useEffect, useRef, useState } from 'react';
import type { Board, Project } from '../engine/types';
import {
  dood,
  shootDays,
  castSceneCounts,
  castOrderByAppearance,
  castOrderByScenes,
  renumberCast,
  dropCastMember,
  unusedCast,
} from '../engine/board';
import { useModalFocus } from './modalFocus';

type SetProject = (f: (p: Project) => Project) => void;

/** The DOOD grid. Compact shows the first days that fit; the popout shows them all and lets rows be dragged to renumber. */
export function DoodTable({
  board,
  days,
  compact,
  onReorder,
  onRemove,
  say,
}: {
  board: Board;
  days: ReturnType<typeof shootDays>;
  compact?: boolean;
  onReorder?: (order: number[]) => void;
  onRemove?: (castId: number) => void;
  say?: (m: string, sticky?: boolean) => void;
}) {
  const rows = dood(board);
  const counts = castSceneCounts(board);
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  // from the keyboard: a row's ⋮⋮ grip takes focus and the up and down arrows move it one place; focus goes with it
  const table = useRef<HTMLTableElement>(null);
  const focusNext = useRef<number | null>(null);
  useEffect(() => {
    if (focusNext.current === null) return;
    table.current?.querySelector<HTMLElement>(`[data-grip="c${focusNext.current}"]`)?.focus();
    focusNext.current = null;
  });
  const step = (from: number, dir: -1 | 1) => {
    const to = from + dir;
    const ids = board.castList.map(c => c.id);
    if (!onReorder || to < 0 || to >= ids.length) return;
    const [id] = ids.splice(from, 1);
    ids.splice(to, 0, id);
    onReorder(ids);
    focusNext.current = to;
  };
  const drop = (to: number) => {
    if (drag === null || !onReorder) return;
    const ids = board.castList.map(c => c.id);
    const from = ids.indexOf(drag);
    if (from >= 0) {
      ids.splice(from, 1);
      ids.splice(to > from ? to - 1 : to, 0, drag);
      onReorder(ids);
    }
    setDrag(null);
    setOver(null);
  };
  return (
    <table className={compact ? '' : 'full'} ref={table}>
      <thead>
        <tr>
          <th className="l">Cast</th>
          {!compact && <th title="scenes in the script">Sc</th>}
          {days.map(d => (
            <th key={d.index} title={d.label || `Day ${d.index}`}>
              {d.index}
            </th>
          ))}
          <th>W</th>
          <th>Span</th>
        </tr>
      </thead>
      <tbody>
        {rows
          .filter(r => (compact ? r.total > 0 : true))
          .map((r, i) => (
            <tr
              key={r.castId}
              className={over === i ? 'dragover' : ''}
              draggable={!!onReorder}
              onDragStart={() => setDrag(r.castId)}
              onDragOver={e => {
                if (onReorder) {
                  e.preventDefault();
                  setOver(i);
                }
              }}
              onDragLeave={() => setOver(o => (o === i ? null : o))}
              onDrop={e => {
                e.preventDefault();
                drop(i);
              }}
            >
              <td className="l">
                {onReorder && (
                  <>
                    <span
                      className="handle"
                      role="button"
                      tabIndex={0}
                      data-grip={`c${i}`}
                      aria-label={`Move ${r.name}, number ${r.castId} (up and down arrow keys renumber)`}
                      aria-keyshortcuts="ArrowUp ArrowDown"
                      onKeyDown={e => {
                        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                          e.preventDefault();
                          step(i, e.key === 'ArrowUp' ? -1 : 1);
                        } else if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          say?.(`The up and down arrow keys move ${r.name} one place and renumber the cast.`, false);
                        }
                      }}
                    >
                      ⋮⋮
                    </span>{' '}
                  </>
                )}
                {r.castId} {r.name}
                {onRemove && (
                  <button
                    className="x"
                    title={
                      counts.get(r.castId)
                        ? `remove ${r.name} from the cast list and untag them from ${counts.get(r.castId)} scene${counts.get(r.castId) === 1 ? '' : 's'}`
                        : `remove ${r.name} from the cast list (no scenes)`
                    }
                    onClick={e => {
                      e.stopPropagation();
                      if (
                        !counts.get(r.castId) ||
                        window.confirm(
                          `${r.name} is tagged in ${counts.get(r.castId)} scene(s). Remove them from the cast list and untag those scenes?`,
                        )
                      )
                        onRemove(r.castId);
                    }}
                  >
                    ×
                  </button>
                )}
              </td>
              {!compact && <td className="muted">{counts.get(r.castId) ?? 0}</td>}
              {days.map(d => {
                const w = r.workDays.includes(d.index);
                const hold = !w && d.index > r.workDays[0] && d.index < r.workDays[r.workDays.length - 1];
                return (
                  <td key={d.index} className={w ? 'w' : hold ? 'h' : ''}>
                    {w ? 'W' : hold ? 'H' : ''}
                  </td>
                );
              })}
              <td>
                <b>{r.total}</b>
              </td>
              <td className="muted">{r.span}</td>
            </tr>
          ))}
      </tbody>
    </table>
  );
}

export function DoodPopout({
  project,
  setProject,
  notify,
  onClose,
}: {
  project: Project;
  setProject: SetProject;
  notify?: (m: string, sticky?: boolean) => void;
  onClose: () => void;
}) {
  const board = project.board;
  const days = shootDays(board);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const holds = dood(board).reduce((n, r) => n + Math.max(0, r.span - r.total), 0);
  const unused = unusedCast(board);
  const card = useModalFocus();
  return (
    <div
      className="modal"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card" ref={card} role="dialog" aria-modal="true" aria-label="Day out of days">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
          <h2>
            Day out of days · {board.castList.length} cast · {days.length} days · {holds} hold days
          </h2>
          <div className="row">
            <button
              className="btn small"
              title="1 = most scenes, the way a breakdown numbers a cast list"
              onClick={() => setProject(p => renumberCast(p, castOrderByScenes(p.board)))}
            >
              Number by scenes
            </button>
            <button
              className="btn small"
              title="1 = first to appear in the script"
              onClick={() => setProject(p => renumberCast(p, castOrderByAppearance(p.board)))}
            >
              Number by first appearance
            </button>
            {unused.length > 0 && (
              <button
                className="btn small"
                title={`Drop ${unused.map(id => board.castList.find(c => c.id === id)?.name).join(', ')}: on the cast list but tagged in no scene`}
                onClick={() => setProject(p => unusedCast(p.board).reduce((q, id) => dropCastMember(q, id), p))}
              >
                Remove {unused.length} unused
              </button>
            )}
            <button className="btn small" onClick={onClose}>
              Close (Esc)
            </button>
          </div>
        </div>
        <p className="help small">
          Drag a row to renumber by hand (or Tab to its ⋮⋮ and use the up and down arrow keys); scene tags and the
          points schedule follow the new numbers. × drops a character from the cast list (and untags their scenes). W =
          work day, H = hold day between work days (paid on SAG weekly deals).
        </p>
        <div className="dood dood-full">
          <DoodTable
            board={board}
            days={days}
            onReorder={order => setProject(p => renumberCast(p, order))}
            onRemove={id => setProject(p => dropCastMember(p, id))}
            say={notify}
          />
        </div>
      </div>
    </div>
  );
}
