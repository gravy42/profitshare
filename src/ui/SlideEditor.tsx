import { useId, useRef } from 'react';
import type { LookImage, SlideCard, SlideMilestone, SlideSpec, SlideStat } from '../engine/types';
import { LOOK_SECTIONS } from '../engine/pitch';
import { MAX_CARDS, MAX_LOOKS, lookPictures } from '../engine/deckData';
import { PROMISE_TEXT, promiseOfReturns } from '../engine/promise';
import { LAYOUTS, PAPER_CHOICES, SHADE_CHOICES, hasPaper, layoutName, moveItem, nextItemId } from '../engine/deckEdit';
import { Movement, SecondLine } from './DeckAssist';
import { type Go, type Fit, overflowText } from './pitchDeckShared';
import { SPEC, Field, ItemTools, Optional } from './slideFields';

export function SlideEditor({
  slide: s,
  number,
  pictures,
  film,
  go,
  patch,
  onAddCard,
  onHide,
  onCopy,
  onDelete,
  only,
  overflow,
  ai,
  goAi,
  onSaid,
}: {
  slide: SlideSpec;
  number: number | null;
  pictures: LookImage[];
  film: string;
  go: Go;
  patch: (f: Partial<SlideSpec>) => void;
  onAddCard: () => void;
  onHide: () => void;
  onCopy: () => void;
  onDelete: () => void;
  only: boolean;
  overflow?: Fit;
  ai: boolean;
  goAi: () => void;
  onSaid: (text: string) => void;
}) {
  const spec = SPEC[s.layout] ?? { head: true };
  const cards = s.cards ?? [],
    stats = s.stats ?? [],
    miles = s.milestones ?? [],
    cols = s.columns ?? [];
  const setCard = (i: number, f: Partial<SlideCard>) =>
    patch({ cards: cards.map((c, j) => (j === i ? { ...c, ...f } : c)) });
  const setStat = (i: number, f: Partial<SlideStat>) =>
    patch({ stats: stats.map((c, j) => (j === i ? { ...c, ...f } : c)) });
  const setMile = (i: number, f: Partial<SlideMilestone>) =>
    patch({ milestones: miles.map((c, j) => (j === i ? { ...c, ...f } : c)) });
  const lead = s.lead ?? { value: '', text: '', source: '' };
  const setLead = (f: Partial<typeof lead>) => {
    const next = { ...lead, ...f };
    patch({ lead: next.value || next.text || next.source ? next : undefined });
  };
  const quote = s.quote ?? { text: '', by: '' };
  const setQuote = (f: Partial<typeof quote>) => {
    const next = { ...quote, ...f };
    patch({ quote: next.text || next.by ? next : undefined });
  };
  const aside = s.aside ?? { title: '', lines: [] as string[] };
  const setAside = (f: Partial<{ title: string; lines: string[]; footnote: string }>) => {
    const next = { ...aside, ...f };
    patch({
      aside:
        next.title || next.lines.length || next.footnote
          ? { title: next.title, lines: next.lines, ...(next.footnote ? { footnote: next.footnote } : {}) }
          : undefined,
    });
  };
  const linesOf = (v: string) => v.split('\n');
  const shown = pictures.filter(
    i =>
      !!i &&
      typeof i === 'object' &&
      typeof i.id === 'string' &&
      typeof i.dataUrl === 'string' &&
      i.dataUrl.startsWith('data:'),
  );
  const scrim = typeof s.scrim === 'number' ? s.scrim : 0.7;
  const scrimId = useId(),
    paperId = useId(),
    shadeId = useId(),
    lookId = useId();
  const picked = Array.isArray(s.looks) ? s.looks.filter(id => shown.some(i => i.id === id)) : []; // the ones chosen by hand that are still in the look book
  const lostPicture = !!s.imageId && !pictures.some(i => !!i && i.id === s.imageId);
  const askBox = useRef<HTMLDivElement>(null);
  const insert = (token: string) => {
    const ta = askBox.current?.querySelector('textarea');
    const text = s.body ?? '';
    const a = ta ? ta.selectionStart : text.length,
      b = ta ? ta.selectionEnd : text.length;
    patch({ body: text.slice(0, a) + token + text.slice(b) });
    window.setTimeout(() => {
      if (ta) {
        ta.focus();
        ta.setSelectionRange(a + token.length, a + token.length);
      }
    }, 0);
  };

  return (
    <section
      className="pd-editor"
      aria-label={`Edit ${number ? `slide ${number}` : 'the hidden slide'}: ${layoutName(s.layout)}`}
    >
      <h3 tabIndex={-1}>
        {number ? `Slide ${number}` : 'Hidden slide'} · {layoutName(s.layout)}
      </h3>
      <div className="pd-actions">
        <button type="button" className="btn small" aria-pressed={!!s.hidden} onClick={onHide}>
          {s.hidden ? 'Show on the deck' : 'Hide'}
        </button>
        <button type="button" className="btn small" onClick={onCopy}>
          Duplicate
        </button>
        <button type="button" className="btn small" disabled={only} onClick={onDelete}>
          Delete
        </button>
        {only && <span className="hint">A deck needs one slide: add another before deleting this one.</span>}
      </div>
      <p className="hint">
        {LAYOUTS.find(l => l.id === s.layout)?.about}
        {s.hidden ? ' This slide is hidden: it is left off the deck until you show it.' : ''}
      </p>
      {overflow && <p className="pd-bad small">{overflowText(overflow)}</p>}
      {spec.from && (
        <p className="pd-from">
          {spec.from.map((part, i) =>
            typeof part === 'string' ? (
              part
            ) : (
              <button key={i} type="button" className="pd-link" onClick={() => go(part.to)}>
                {part.label}
              </button>
            ),
          )}
        </p>
      )}

      {spec.head && (
        <div className="pd-fields">
          <Field
            label="Small label above"
            value={s.eyebrow ?? ''}
            onChange={v => patch({ eyebrow: v })}
            className="full"
            field="eyebrow"
          />
          <Field
            label={s.layout === 'ask' ? 'Line above the ask' : 'Headline'}
            value={s.headline ?? ''}
            onChange={v => patch({ headline: v })}
            className="full"
            field="headline"
          />
          <Field
            label="Second line"
            value={s.punch ?? ''}
            onChange={v => patch({ punch: v })}
            className="full"
            hint="Shown under the headline, in colour."
            field="punch"
            problem={promiseOfReturns(s.punch).flagged ? PROMISE_TEXT : undefined}
          />
          <SecondLine
            ai={ai}
            headline={s.headline ?? ''}
            onUse={v => {
              patch({ punch: v });
              onSaid('Second line filled in.');
            }}
            body={[
              s.body,
              ...cards.map(c => [c.title, c.body].filter(Boolean).join(': ')),
              lead.text && `${lead.value} ${lead.text}`,
              ...stats.map(x => `${x.value} ${x.label}`),
              quote.text,
              s.closing,
            ]
              .filter(Boolean)
              .join('\n')}
          />
        </div>
      )}
      {s.layout === 'cover' && (
        <div className="pd-fields">
          <Field
            label="Who made it"
            value={s.byline ?? ''}
            onChange={v => patch({ byline: v })}
            placeholder="Written and directed by Ada Example"
            className="full"
            field="byline"
            hint={`Beside ${film || 'the title'}.`}
          />
        </div>
      )}

      {s.layout === 'stats' && (
        <Optional add="Add a big number" legend="The big number" filled={!!(lead.value || lead.text || lead.source)}>
          <div className="pd-fields">
            <Field label="Number" value={lead.value} onChange={v => setLead({ value: v })} placeholder="7 in 10" />
            <Field label="What it counts" value={lead.text} onChange={v => setLead({ text: v })} className="wide" />
            <Field
              label="Source"
              value={lead.source}
              onChange={v => setLead({ source: v })}
              className="full"
              field="lead"
              invalid={!!(lead.value || lead.text) && !lead.source.trim()}
              hint="Where the number comes from."
              problem={
                (lead.value || lead.text) && !lead.source.trim()
                  ? 'No source yet, so this number is left off the deck.'
                  : undefined
              }
            />
          </div>
        </Optional>
      )}

      {s.layout === 'ask' && (
        <div className="pd-fields" ref={askBox}>
          <Field
            label="The ask, in your words"
            value={s.body ?? ''}
            onChange={v => patch({ body: v })}
            rows={3}
            className="full"
            field="body"
            hint="Leave it empty for the standard wording."
          />
          <div className="full pd-insert">
            <button type="button" className="btn small" onClick={() => insert('{investors}')}>
              Insert the amount investors fund
            </button>
            <button type="button" className="btn small" onClick={() => insert('{grants}')}>
              Insert the grants amount
            </button>
            <span className="hint">
              These put {'{investors}'} and {'{grants}'} in your text; the deck shows the live amounts in their place
              and keeps them right when a switch changes.
            </span>
          </div>
        </div>
      )}
      {spec.body && (
        <div className="pd-fields">
          <Field
            label={spec.body[0]}
            value={s.body ?? ''}
            onChange={v => patch({ body: v })}
            rows={s.layout === 'text' ? 6 : 3}
            className="full"
            hint={spec.body[1]}
            field="body"
          />
        </div>
      )}

      {s.layout === 'stats' && (
        <Optional add="Add a quote" legend="Quote" filled={!!(quote.text || quote.by)}>
          <div className="pd-fields">
            <Field
              label="What was said"
              value={quote.text}
              onChange={v => setQuote({ text: v })}
              rows={2}
              className="full"
            />
            <Field label="Who said it" value={quote.by} onChange={v => setQuote({ by: v })} className="full" />
          </div>
        </Optional>
      )}

      {(s.layout === 'cards' || s.layout === 'ways') && (
        <fieldset className="pd-set">
          <legend>Cards</legend>
          {cards.map((c, i) => (
            <div className="pd-item" key={c.id || i}>
              <div className="pd-itemhead">
                <b>Card {i + 1}</b>
                {i >= MAX_CARDS && <span className="pd-bad small">Left off: a slide holds {MAX_CARDS}.</span>}
                <ItemTools
                  what={`card ${i + 1}`}
                  index={i}
                  count={cards.length}
                  onMove={d => patch({ cards: moveItem(cards, i, d) })}
                  onRemove={() => patch({ cards: cards.filter((_, j) => j !== i) })}
                />
              </div>
              <div className="pd-fields">
                <Field label="Small label above" value={c.kicker ?? ''} onChange={v => setCard(i, { kicker: v })} />
                <Field
                  label="Title"
                  value={c.title ?? ''}
                  onChange={v => setCard(i, { title: v })}
                  className="wide"
                  field={i === 0 ? 'cards' : undefined}
                />
                <Field
                  label="Text"
                  value={c.body ?? ''}
                  onChange={v => setCard(i, { body: v })}
                  rows={2}
                  className="full"
                />
                <Field
                  label="Small print"
                  value={c.footnote ?? ''}
                  onChange={v => setCard(i, { footnote: v })}
                  className="full"
                />
              </div>
            </div>
          ))}
          <div className="row">
            <button type="button" className="btn small" disabled={cards.length >= MAX_CARDS} onClick={onAddCard}>
              Add a card
            </button>
            {cards.length >= MAX_CARDS && <span className="hint">A slide holds {MAX_CARDS} cards.</span>}
          </div>
        </fieldset>
      )}

      {s.layout === 'stats' && (
        <fieldset className="pd-set">
          <legend>Numbers</legend>
          {stats.map((x, i) => {
            const begun = !!(x.value || x.label),
              missing = begun && !x.source.trim();
            return (
              <div className="pd-item" key={x.id || i}>
                <div className="pd-itemhead">
                  <b>Number {i + 1}</b>
                  <ItemTools
                    what={`number ${i + 1}`}
                    index={i}
                    count={stats.length}
                    onMove={d => patch({ stats: moveItem(stats, i, d) })}
                    onRemove={() => patch({ stats: stats.filter((_, j) => j !== i) })}
                  />
                </div>
                <div className="pd-fields">
                  <Field label="Number" value={x.value} onChange={v => setStat(i, { value: v })} placeholder="41%" />
                  <Field
                    label="What it counts"
                    value={x.label}
                    onChange={v => setStat(i, { label: v })}
                    className="wide"
                  />
                  <Field
                    label="Source"
                    value={x.source}
                    onChange={v => setStat(i, { source: v })}
                    className="full"
                    field={`stat:${x.id}`}
                    invalid={missing}
                    hint="A number with no source is left off the deck."
                    problem={missing ? 'No source yet, so this number is left off the deck.' : undefined}
                  />
                </div>
              </div>
            );
          })}
          <button
            type="button"
            className="btn small"
            onClick={() =>
              patch({ stats: [...stats, { id: nextItemId('stat', stats), value: '', label: '', source: '' }] })
            }
          >
            Add a number
          </button>
        </fieldset>
      )}

      {s.layout === 'timeline' && (
        <fieldset className="pd-set">
          <legend>Milestones</legend>
          <p className="hint">
            Leave empty to show your shoot dates (and the California credit window, if you use it).
          </p>
          {miles.map((m, i) => (
            <div className="pd-item" key={m.id || i}>
              <div className="pd-itemhead">
                <b>Milestone {i + 1}</b>
                <ItemTools
                  what={`milestone ${i + 1}`}
                  index={i}
                  count={miles.length}
                  onMove={d => patch({ milestones: moveItem(miles, i, d) })}
                  onRemove={() => patch({ milestones: miles.filter((_, j) => j !== i) })}
                />
              </div>
              <div className="pd-fields">
                <Field label="When" value={m.when} onChange={v => setMile(i, { when: v })} placeholder="Spring 2031" />
                <Field label="What" value={m.what} onChange={v => setMile(i, { what: v })} className="wide" />
              </div>
            </div>
          ))}
          <button
            type="button"
            className="btn small"
            onClick={() => patch({ milestones: [...miles, { id: nextItemId('ms', miles), when: '', what: '' }] })}
          >
            Add a milestone
          </button>
        </fieldset>
      )}

      {s.layout === 'timeline' && (
        <div className="pd-fields">
          <label className="pd-tick full">
            <input
              type="checkbox"
              checked={s.agreement !== false}
              onChange={e => patch({ agreement: e.target.checked ? undefined : false })}
            />{' '}
            Say which SAG-AFTRA agreement the film is budgeted under
          </label>
        </div>
      )}

      {s.layout === 'look' && (
        <fieldset className="pd-set">
          <legend>Pictures</legend>
          {shown.length === 0 ? (
            <p className="hint">
              The look book has no pictures yet: add some to the{' '}
              <button type="button" className="pd-link" onClick={() => go({ panel: 'lookbook' })}>
                Look book
              </button>
              .
            </p>
          ) : (
            <>
              <div className="pd-fields">
                <div className="ctl full">
                  <label htmlFor={lookId}>Which pictures</label>
                  <select
                    id={lookId}
                    data-field="looks"
                    value={Array.isArray(s.looks) ? 'pick' : (s.lookSection ?? '')}
                    onChange={e => {
                      const v = e.target.value;
                      if (v === 'pick') patch({ looks: lookPictures(s, shown).map(i => i.id), lookSection: undefined });
                      else patch({ looks: undefined, lookSection: (v || undefined) as SlideSpec['lookSection'] });
                    }}
                  >
                    <option value="">The first {MAX_LOOKS} in the look book</option>
                    {LOOK_SECTIONS.map(x => (
                      <option key={x.id} value={x.id}>
                        The first {MAX_LOOKS} under {x.label}
                      </option>
                    ))}
                    <option value="pick">Ones I choose</option>
                  </select>
                  <div className="hint">
                    A slide holds one to {MAX_LOOKS} pictures and lays them out by how many there are. To change their
                    order in a section, move them in the Look book.
                  </div>
                </div>
              </div>
              {Array.isArray(s.looks) && (
                <>
                  <p className="hint">
                    {picked.length} of {MAX_LOOKS} chosen. They appear in the order you choose them.
                  </p>
                  <ul className="thumbs" aria-label="Pictures on this slide">
                    {shown.map((img, n) => {
                      const at = picked.indexOf(img.id),
                        on = at >= 0;
                      return (
                        <li key={img.id}>
                          <button
                            type="button"
                            className="thumb"
                            aria-pressed={on}
                            disabled={!on && picked.length >= MAX_LOOKS}
                            onClick={() =>
                              patch({ looks: on ? picked.filter(id => id !== img.id) : [...picked, img.id] })
                            }
                          >
                            <img
                              src={img.dataUrl}
                              alt={
                                (typeof img.caption === 'string' ? img.caption.trim() : '') ||
                                `Look book picture ${n + 1}`
                              }
                              loading="lazy"
                            />
                            <span className="thumb-mark">{on ? `✓ Picture ${at + 1}` : 'Choose'}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
              <div className="pd-fields">
                <label className="pd-tick full">
                  <input
                    type="checkbox"
                    checked={s.captions !== false}
                    onChange={e => patch({ captions: e.target.checked ? undefined : false })}
                  />{' '}
                  Show captions and credits under the pictures
                </label>
              </div>
            </>
          )}
        </fieldset>
      )}

      {s.layout === 'text' && (
        <Optional add="Add small columns" legend="Small columns under the text" filled={cols.length > 0}>
          {cols.map((c, i) => (
            <div className="pd-item" key={i}>
              <div className="pd-itemhead">
                <b>Column {i + 1}</b>
                <ItemTools
                  what={`column ${i + 1}`}
                  index={i}
                  count={cols.length}
                  onMove={d => patch({ columns: moveItem(cols, i, d) })}
                  onRemove={() => patch({ columns: cols.filter((_, j) => j !== i) })}
                />
              </div>
              <div className="pd-fields">
                <Field
                  label="Label"
                  value={c.label}
                  onChange={v => patch({ columns: cols.map((x, j) => (j === i ? { ...x, label: v } : x)) })}
                  placeholder="Where"
                />
                <Field
                  label="Lines, one on each line"
                  value={c.lines.join('\n')}
                  onChange={v => patch({ columns: cols.map((x, j) => (j === i ? { ...x, lines: linesOf(v) } : x)) })}
                  rows={2}
                  className="wide"
                />
              </div>
            </div>
          ))}
          <button
            type="button"
            className="btn small"
            disabled={cols.length >= 4}
            onClick={() => patch({ columns: [...cols, { label: '', lines: [] }] })}
          >
            Add a column
          </button>
        </Optional>
      )}

      {s.layout === 'team' && (
        <Optional
          add="Add a card beside the team"
          legend="Card beside the team"
          filled={!!(aside.title || aside.lines.length || aside.footnote)}
        >
          <div className="pd-fields">
            <Field
              label="Title"
              value={aside.title}
              onChange={v => setAside({ title: v })}
              placeholder="Also attached"
              className="full"
            />
            <Field
              label="Lines, one on each line"
              value={aside.lines.join('\n')}
              onChange={v => setAside({ lines: v ? linesOf(v) : [] })}
              rows={3}
              className="full"
              hint="Who you hope to cast, who has said yes."
            />
            <Field
              label="Small print"
              value={aside.footnote ?? ''}
              onChange={v => setAside({ footnote: v })}
              className="full"
            />
          </div>
        </Optional>
      )}

      {s.layout === 'ask' && (
        <div className="pd-fields">
          <Field
            label="Next step"
            value={s.nextStep ?? ''}
            onChange={v => patch({ nextStep: v })}
            className="full"
            field="nextStep"
            placeholder="A twenty-minute call this month."
            hint="What you want the reader to do next."
          />
          <Field
            label="How to reach you"
            value={s.contact ?? ''}
            onChange={v => patch({ contact: v })}
            className="full"
            field="contact"
            placeholder="ada@example.com"
          />
        </div>
      )}

      {spec.closing && (
        <div className="pd-fields">
          <Field
            label={spec.closing[0]}
            value={s.closing ?? ''}
            onChange={v => patch({ closing: v })}
            className="full"
            hint={spec.closing[1]}
            field="closing"
          />
        </div>
      )}

      <Optional add="Add small print" legend="Small print" filled={!!s.footnote}>
        <div className="pd-fields">
          <Field
            label="Small print, at the foot of the slide"
            value={s.footnote ?? ''}
            onChange={v => patch({ footnote: v })}
            className="full"
            field="footnote"
          />
        </div>
      </Optional>

      {s.layout === 'look' ? null : shown.length === 0 && !lostPicture ? (
        <p className="hint pd-optional">
          No pictures to put behind this slide yet: add some to the{' '}
          <button type="button" className="pd-link" onClick={() => go({ panel: 'lookbook' })}>
            Look book
          </button>
          .
        </p>
      ) : (
        <Optional add="Add a picture" legend="Picture" filled={!!s.imageId}>
          {lostPicture && (
            <p className="pd-bad small">
              The picture chosen for this slide is no longer in the look book. Pick another, or No picture.
            </p>
          )}
          <ul className="thumbs" aria-label="Picture for this slide">
            <li>
              <button
                type="button"
                className="thumb none"
                data-field="picture"
                aria-pressed={!s.imageId}
                onClick={() => patch({ imageId: undefined, scrim: undefined })}
              >
                <span className="thumb-none">No picture</span>
                <span className="thumb-mark">{!s.imageId ? '✓ Chosen' : 'Choose'}</span>
              </button>
            </li>
            {shown.map((img, n) => (
              <li key={img.id}>
                <button
                  type="button"
                  className="thumb"
                  aria-pressed={s.imageId === img.id}
                  onClick={() => patch({ imageId: img.id })}
                >
                  <img
                    src={img.dataUrl}
                    alt={(typeof img.caption === 'string' ? img.caption.trim() : '') || `Look book picture ${n + 1}`}
                    loading="lazy"
                  />
                  <span className="thumb-mark">{s.imageId === img.id ? '✓ Chosen' : 'Choose'}</span>
                </button>
              </li>
            ))}
          </ul>
          {s.imageId && !lostPicture && (
            <div className="ctl pd-scrim">
              <label htmlFor={scrimId}>How much the whole picture is faded: {Math.round(scrim * 100)}%</label>
              <input
                id={scrimId}
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(scrim * 100)}
                onChange={e => patch({ scrim: +e.target.value / 100 })}
              />
              <div className="hint">
                Higher fades the whole picture a little more. Behind the words the deck adds a soft shade by itself,
                only as dark as this picture needs for them to be readable: next to none on a dark picture, more on a
                pale one.
              </div>
            </div>
          )}
        </Optional>
      )}

      {hasPaper(s.layout) && (
        <div className="pd-fields pd-optional">
          <div className="ctl">
            <label htmlFor={paperId}>Paper</label>
            <select
              id={paperId}
              data-field="paper"
              style={{ maxWidth: 220 }}
              value={s.paper ?? ''}
              onChange={e => patch({ paper: (e.target.value || undefined) as SlideSpec['paper'] })}
            >
              {PAPER_CHOICES.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="ctl">
            <label htmlFor={shadeId}>Shade</label>
            <select
              id={shadeId}
              data-field="paperShade"
              style={{ maxWidth: 220 }}
              value={s.paperShade ?? ''}
              onChange={e => patch({ paperShade: (e.target.value || undefined) as SlideSpec['paperShade'] })}
            >
              {SHADE_CHOICES.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="ctl full">
            <div className="hint">
              {s.layout === 'cards' || s.layout === 'ways'
                ? "What this slide's cards are drawn on. A mix gives each card a different paper."
                : s.layout === 'cover'
                  ? "What the title's card is drawn on."
                  : s.layout === 'stats'
                    ? 'What the quote is drawn on.'
                    : 'What the card beside the team is drawn on.'}{' '}
              Deck default is the paper and the shade chosen under Design system. From my design is your own card
              colour.
            </div>
          </div>
        </div>
      )}

      <Movement
        slide={s}
        pictures={shown}
        ai={ai}
        patch={patch}
        onApplied={onSaid}
        goAi={goAi}
        goLookbook={() => go({ panel: 'lookbook' })}
      />
    </section>
  );
}
