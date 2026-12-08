import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { SlideLayout } from '../engine/types';
import { type Place } from './pitchDeckShared';

// ---------- the editor ----------

type Part = string | { label: string; to: Place };
interface Spec {
  head: boolean; // the small label, the headline, the second line
  body?: [label: string, hint?: string];
  closing?: [label: string, hint?: string];
  from?: Part[]; // where the rest of the slide comes from, with links to it
}
export const SPEC: Record<SlideLayout, Spec> = {
  cover: {
    head: false,
    from: [
      "The title is the film's name, at the top of the page. The line under it is the first sentence of the ",
      { label: 'logline', to: { panel: 'write' } },
      ". The line above the title says who the deck is for: the month you send it, or a person's own cover line (",
      { label: 'People you send it to', to: { panel: 'people' } },
      ').',
    ],
  },
  photo: { head: true, body: ['Paragraph', 'A short one. It sits under the headline, over the picture.'] },
  look: {
    head: true,
    from: [
      'The pictures, their captions and their credits come from the ',
      { label: 'Look book', to: { panel: 'lookbook' } },
      '.',
    ],
  },
  text: { head: true, body: ['Paragraphs', 'Leave an empty line between paragraphs.'], closing: ['Last line'] },
  cards: { head: true },
  ways: {
    head: true,
    from: [
      'Each person you send it to can have one of these cards highlighted: choose it under ',
      { label: 'People you send it to', to: { panel: 'people' } },
      '.',
    ],
  },
  stats: { head: true, body: ['Paragraph beside the numbers'], closing: ['Note under the numbers'] },
  timeline: {
    head: true,
    closing: ['Note under the milestones'],
    from: [
      'Shoot days, scenes, sets and speaking parts come from the ',
      { label: 'Stripboard tab', to: { tab: 'board' } },
      '; the cash budget comes from the ',
      { label: 'Top sheet & budget tab', to: { tab: 'topsheet' } },
      '; the crew count comes from the ',
      { label: 'Deal tab', to: { tab: 'deal' } },
      ' and the agreement from the ',
      { label: 'SAG tier tab', to: { tab: 'sag' } },
      '.',
    ],
  },
  comps: {
    head: true,
    closing: ['Highlighted line', 'One sentence on what the films have in common.'],
    from: ['The bars and the table come from ', { label: 'Comparable films', to: { panel: 'comps' } }, '.'],
  },
  team: { head: true, from: ['Team members come from ', { label: 'The team', to: { panel: 'team' } }, '.'] },
  model: {
    head: true,
    body: ['Paragraph above the steps'],
    closing: ['Last line'],
    from: ['Who gets paid, and in what order, comes from the ', { label: 'Deal tab', to: { tab: 'deal' } }, '.'],
  },
  numbers: {
    head: true,
    body: ['Paragraph beside the figures'],
    closing: ['Note under the cases', 'Leave empty for the standard note about fees.'],
    from: [
      'The figures come from your budget (the ',
      { label: 'Top sheet & budget tab', to: { tab: 'topsheet' } },
      '), the funding sources on the ',
      { label: 'Deal tab', to: { tab: 'deal' } },
      ' and ',
      { label: 'What it could make', to: { panel: 'revenue' } },
      '. The line at the foot saying the figures are illustrative is always shown.',
    ],
  },
  ask: { head: true },
  closing: {
    head: true,
    from: [
      "The title is the film's name. The sign-off under it comes from the ",
      { label: 'Design system', to: { panel: 'design' } },
      '.',
    ],
  },
};

export function Field({
  label,
  value,
  onChange,
  hint,
  placeholder,
  rows,
  className,
  field,
  invalid,
  problem,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: ReactNode;
  placeholder?: string;
  rows?: number;
  className?: string;
  field?: string;
  invalid?: boolean;
  problem?: string;
}) {
  const id = useId(),
    hid = useId();
  const described = hint || problem ? hid : undefined;
  return (
    <div className={`ctl ${className ?? ''}`}>
      <label htmlFor={id}>{label}</label>
      {rows ? (
        <textarea
          id={id}
          rows={rows}
          value={value}
          placeholder={placeholder}
          data-field={field}
          aria-invalid={invalid || undefined}
          aria-describedby={described}
          onChange={e => onChange(e.target.value)}
        />
      ) : (
        <input
          id={id}
          value={value}
          placeholder={placeholder}
          data-field={field}
          aria-invalid={invalid || undefined}
          aria-describedby={described}
          onChange={e => onChange(e.target.value)}
        />
      )}
      {(hint || problem) && (
        <div className={problem ? 'pd-bad small' : 'hint'} id={hid}>
          {problem ? `✕ ${problem}` : hint}
        </div>
      )}
    </div>
  );
}

/** The up, down and remove buttons every item in a slide's lists has. */
export function ItemTools({
  what,
  index,
  count,
  onMove,
  onRemove,
}: {
  what: string;
  index: number;
  count: number;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  return (
    <span className="pd-tools">
      <button
        type="button"
        className="pd-mini"
        aria-label={`Move ${what} earlier`}
        aria-disabled={index === 0}
        title="Earlier"
        onClick={() => {
          if (index > 0) onMove(-1);
        }}
      >
        ↑
      </button>
      <button
        type="button"
        className="pd-mini"
        aria-label={`Move ${what} later`}
        aria-disabled={index === count - 1}
        title="Later"
        onClick={() => {
          if (index < count - 1) onMove(1);
        }}
      >
        ↓
      </button>
      <button type="button" className="pd-mini" aria-label={`Remove ${what}`} title="Remove" onClick={onRemove}>
        ×
      </button>
    </span>
  );
}

/** A part of a slide most slides do without: a button until it is asked for or has something in it. */
export function Optional({
  add,
  legend,
  filled,
  children,
}: {
  add: string;
  legend: string;
  filled: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(filled);
  const box = useRef<HTMLFieldSetElement>(null);
  const opened = useRef(false);
  useEffect(() => {
    if (open && opened.current) {
      opened.current = false;
      box.current?.querySelector<HTMLElement>('input, textarea, button')?.focus();
    }
  }, [open]);
  if (!open && !filled)
    return (
      <div className="pd-optional">
        <button
          type="button"
          className="btn small"
          onClick={() => {
            opened.current = true;
            setOpen(true);
          }}
        >
          {add}
        </button>
      </div>
    );
  return (
    <fieldset className="pd-set" ref={box}>
      <legend>{legend}</legend>
      {children}
    </fieldset>
  );
}
