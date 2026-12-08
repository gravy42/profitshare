import { useRef, useState, type KeyboardEvent } from 'react';
import type { SlideLayout, SlideSpec } from '../engine/types';
import { FROM_BUDGET, LAYOUTS, layoutName } from '../engine/deckEdit';
import { labelOf } from './pitchDeckShared';

// ---------- the list ----------

export function SlideList({
  slides,
  own,
  selectedId,
  flagged,
  numberOf,
  nameOf,
  onSelect,
  onMove,
  onDrop,
}: {
  slides: SlideSpec[];
  own: boolean;
  selectedId: string | null;
  flagged: Set<string>;
  numberOf: (id: string) => number | null;
  nameOf: (s: SlideSpec) => string;
  onSelect: (id: string) => void;
  onMove: (s: SlideSpec, dir: -1 | 1) => void;
  onDrop: (id: string, overId: string, after: boolean) => void;
}) {
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; after: boolean } | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const focusRow = (id: string) =>
    window.setTimeout(() => {
      for (const el of list.current?.querySelectorAll<HTMLElement>('.pd-row') ?? [])
        if (el.dataset.slide === id) el.querySelector<HTMLElement>('.pd-pick')?.focus();
    }, 0);
  // one tab stop: the arrow keys choose a slide, Alt with an arrow moves the one that is chosen
  const onKey = (e: KeyboardEvent, s: SlideSpec, i: number) => {
    const dir = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (dir && e.altKey && own) {
      e.preventDefault();
      onMove(s, dir);
      focusRow(s.id);
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const to = dir ? i + dir : e.key === 'Home' ? 0 : e.key === 'End' ? slides.length - 1 : -1;
    if (to < 0 || to >= slides.length || to === i) return;
    e.preventDefault();
    onSelect(slides[to].id);
    focusRow(slides[to].id);
  };
  return (
    <ol className="pd-list" aria-labelledby="pd-slides-h" ref={list}>
      {slides.map((s, i) => {
        const n = numberOf(s.id);
        const label = labelOf(s);
        const on = s.id === selectedId;
        const bad = flagged.has(s.id);
        return (
          <li
            key={s.id}
            data-slide={s.id}
            className={`pd-row${on ? ' on' : ''}${s.hidden ? ' off' : ''}${own ? ' can-drag' : ''}${drag === s.id ? ' dragging' : ''}${over?.id === s.id && drag && drag !== s.id ? (over.after ? ' drop-after' : ' drop-before') : ''}`}
            draggable={own}
            onDragStart={e => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', s.id);
              setDrag(s.id);
            }}
            onDragOver={e => {
              if (!drag) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              const r = e.currentTarget.getBoundingClientRect();
              const after = e.clientY > r.top + r.height / 2;
              if (over?.id !== s.id || over.after !== after) setOver({ id: s.id, after });
            }}
            onDrop={e => {
              if (!drag) return;
              e.preventDefault();
              e.stopPropagation();
              if (over) onDrop(drag, over.id, over.after);
              setDrag(null);
              setOver(null);
            }}
            onDragEnd={() => {
              setDrag(null);
              setOver(null);
            }}
          >
            {own && (
              <span className="pd-grip" aria-hidden="true" title="Drag to move this slide">
                ⠿
              </span>
            )}
            <span className="pd-n" aria-hidden="true">
              {n ?? '–'}
            </span>
            <button
              type="button"
              className="pd-pick"
              tabIndex={on ? 0 : -1}
              aria-current={on ? 'true' : undefined}
              onClick={() => onSelect(s.id)}
              onKeyDown={e => onKey(e, s, i)}
            >
              <span className="pd-vh">{n ? `Slide ${n}: ` : 'Hidden slide: '}</span>
              <b>{layoutName(s.layout)}</b>
              {on && <span className="pd-vh"> (selected)</span>}
              {label && <span className="pd-label">{label}</span>}
              {(s.hidden || FROM_BUDGET.has(s.layout)) && (
                <span className="pd-tags">
                  {s.hidden && <span className="pd-tag">hidden</span>}
                  {FROM_BUDGET.has(s.layout) && <span className="pd-tag">from your budget</span>}
                </span>
              )}
            </button>
            {bad && (
              <span className="pd-flag" title="Something to fix on this slide: see Things to fix">
                <span aria-hidden="true">!</span>
                <span className="pd-vh">Something to fix</span>
              </span>
            )}
            {own && (
              <span className="pd-moves">
                <button
                  type="button"
                  className="pd-mini"
                  tabIndex={on ? 0 : -1}
                  aria-label={`Move ${nameOf(s)} up`}
                  aria-disabled={i === 0}
                  title="Move up"
                  onClick={() => onMove(s, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="pd-mini"
                  tabIndex={on ? 0 : -1}
                  aria-label={`Move ${nameOf(s)} down`}
                  aria-disabled={i === slides.length - 1}
                  title="Move down"
                  onClick={() => onMove(s, 1)}
                >
                  ↓
                </button>
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function AddSlide({
  open,
  setOpen,
  onAdd,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  onAdd: (l: SlideLayout) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  return (
    <div
      className="pd-add"
      onKeyDown={e => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button ref={button} type="button" className="btn small" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Close' : 'Add a slide'}
      </button>
      {open && (
        <ul className="pd-layouts" aria-label="Kinds of slide. Escape closes this.">
          {LAYOUTS.map((l, i) => (
            <li key={l.id}>
              <button type="button" autoFocus={i === 0} onClick={() => onAdd(l.id)}>
                <b>{l.name}</b>
                <span>{l.about}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
