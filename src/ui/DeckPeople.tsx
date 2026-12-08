import { useId, useState, type ReactNode } from 'react';
import type { Recipient } from '../engine/types';
import { slugify } from '../engine/deckData';
import { linkEndingProblem, linkProblemText, newRecipient, renameRecipient } from '../engine/deckEdit';
import { PersonAssist, type PersonContext } from './DeckAssist';
import { PANEL, focusSoon } from './jump';

// ---------- the people the deck is sent to ----------

export function People({
  list,
  choices,
  set,
  say,
  ai,
  hasGrants,
  context,
  goAi,
}: {
  list: Recipient[];
  choices: { id: string; label: string }[];
  set: (f: (r: Recipient[]) => Recipient[]) => void;
  say: (t: string, undo?: { reselect: string | null }) => void;
  ai: boolean;
  hasGrants: boolean;
  context: () => PersonContext;
  goAi: () => void;
}) {
  const patch = (at: number, f: (r: Recipient) => Recipient) => set(all => all.map((r, i) => (i === at ? f(r) : r)));
  return (
    <div className="pd-people" id={PANEL.people}>
      <h3>People you send it to</h3>
      <p className="help">
        Add each person or fund you send the deck to. Each one gets a link and a file of their own, and never sees
        anyone else's name, note or cover line.
      </p>
      {list.map((r, i) => (
        <PersonRow
          key={r.id}
          at={i}
          r={r}
          others={list.filter((_, j) => j !== i).map(x => x.slug)}
          choices={choices}
          patch={f => patch(i, f)}
          assist={
            <PersonAssist
              r={r}
              ai={ai}
              hasGrants={hasGrants}
              context={context}
              goAi={goAi}
              onApply={sug => {
                patch(i, x => {
                  const { note: _n, ...rest } = x;
                  return { ...rest, coverLine: sug.coverLine, lead: sug.lead, ...(sug.note ? { note: sug.note } : {}) };
                });
                say(
                  `Applied to ${r.name.trim() || 'this person'}: the cover line, the note and which ask comes first.`,
                  { reselect: null },
                );
              }}
            />
          }
          onRemove={() => {
            set(all => all.filter((_, j) => j !== i));
            say(`Removed ${r.name.trim() || 'the person'}.`, { reselect: null });
          }}
        />
      ))}
      <button
        type="button"
        className="btn small"
        onClick={() => {
          set(all => [...all, newRecipient(all)]);
          focusSoon(`#pd-name-${list.length}`);
        }}
      >
        Add a person
      </button>
    </div>
  );
}

function PersonRow({
  at,
  r,
  others,
  choices,
  patch,
  onRemove,
  assist,
}: {
  at: number;
  r: Recipient;
  others: string[];
  choices: { id: string; label: string }[];
  patch: (f: (r: Recipient) => Recipient) => void;
  onRemove: () => void;
  assist: ReactNode;
}) {
  const problemId = useId(),
    coverId = useId(),
    noteId = useId(),
    leadId = useId(),
    cardId = useId();
  const [touched, setTouched] = useState(() => !!(r.name || r.slug));
  const found = linkEndingProblem(r.slug, others);
  const problem = found === 'empty' && !touched ? '' : found; // a new, blank person is not wrong yet
  const ending = slugify(r.slug);
  const known = !r.highlightCardId || choices.some(c => c.id === r.highlightCardId);
  return (
    <fieldset className="pd-person">
      <legend>{r.name.trim() || 'Someone new'}</legend>
      <div className="pd-fields">
        <div className="ctl">
          <label htmlFor={`pd-name-${at}`}>Name</label>
          <input
            id={`pd-name-${at}`}
            value={r.name}
            placeholder="Ada Example"
            onChange={e => {
              setTouched(true);
              patch(x => renameRecipient(x, e.target.value));
            }}
          />
        </div>
        <div className="ctl">
          <label htmlFor={`pd-slug-${at}`}>Link ending</label>
          <input
            id={`pd-slug-${at}`}
            value={r.slug}
            placeholder="ada-example"
            aria-invalid={problem ? true : undefined}
            aria-describedby={problemId}
            onChange={e => patch(x => ({ ...x, slug: e.target.value }))}
            onBlur={() => {
              setTouched(true);
              if (ending && ending !== r.slug) patch(x => ({ ...x, slug: ending }));
            }}
          />
          <div id={problemId} className={`small ${problem ? 'pd-bad' : 'hint'}`} role="status" aria-live="polite">
            {problem
              ? `✕ ${linkProblemText(problem, r.slug)}`
              : ending
                ? `Their link ends in #${ending}`
                : 'Suggested from the name; change it if you like.'}
          </div>
        </div>
        <div className="ctl full">
          <label htmlFor={coverId}>Cover line</label>
          <input
            id={coverId}
            value={r.coverLine}
            placeholder={`Prepared for ${r.name.trim() || 'Ada Example'}.`}
            onChange={e => patch(x => ({ ...x, coverLine: e.target.value }))}
          />
          <div className="hint">On the cover, above the title. Leave empty to show the general line.</div>
        </div>
        <div className="ctl full">
          <label htmlFor={noteId}>Note to them</label>
          <textarea
            id={noteId}
            rows={2}
            value={r.note ?? ''}
            onChange={e =>
              patch(x => {
                const { note: _n, ...rest } = x;
                return e.target.value ? { ...rest, note: e.target.value } : rest;
              })
            }
          />
          <div className="hint">Shown on the ask slide, in their copy only.</div>
        </div>
        <div className="ctl">
          <label htmlFor={leadId}>Ask shown first</label>
          <select
            id={leadId}
            value={r.lead}
            onChange={e =>
              patch(x => ({ ...x, lead: e.target.value === 'without-grants' ? 'without-grants' : 'with-grants' }))
            }
          >
            <option value="with-grants">With grants: the smaller raise</option>
            <option value="without-grants">Without grants: the whole raise</option>
          </select>
        </div>
        <div className="ctl wide">
          <label htmlFor={cardId}>Highlight a card for them</label>
          <select
            id={cardId}
            value={r.highlightCardId ?? ''}
            onChange={e =>
              patch(x => {
                const { highlightCardId: _h, ...rest } = x;
                return e.target.value ? { ...rest, highlightCardId: e.target.value } : rest;
              })
            }
          >
            <option value="">None</option>
            {choices.map(c => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
            {!known && <option value={r.highlightCardId}>A card that is no longer on the deck</option>}
          </select>
          <div className="hint">
            {choices.length
              ? 'Outlined in their copy only.'
              : 'There are no cards to highlight yet: a Cards or Ways to take part slide has them.'}
          </div>
        </div>
      </div>
      {assist}
      <button type="button" className="btn small" onClick={onRemove}>
        Remove {r.name.trim() || 'this person'}
      </button>
    </fieldset>
  );
}
