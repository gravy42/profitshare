import { useState } from 'react';
import type { Board, Scene } from '../engine/types';
import {
  BREAKDOWN_CATEGORIES,
  addCast,
  addElement,
  autoTag,
  categoryColor,
  namedAnimals,
  removeCast,
  removeElement,
} from '../engine/breakdown';

const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The tag menu in four rows a person can scan, instead of twenty-one buttons in a cloud. Categories already on the scene come first in their row. */
const TAG_GROUPS: { label: string; keys: string[] }[] = [
  { label: 'People', keys: ['Cast', 'Background Actors', 'Stunts', 'Additional Labor', 'Security'] },
  {
    label: 'Things',
    keys: [
      'Props',
      'Vehicles',
      'Animals',
      'Wardrobe',
      'Makeup/Hair',
      'Set Dressing',
      'Art Department',
      'Greenery',
      'Special Equipment',
    ],
  },
  { label: 'On set', keys: ['Special Effects', 'Mechanical Effects', 'Camera', 'Sound', 'Music'] },
  { label: 'Post & other', keys: ['Visual Effects', 'Notes'] },
];

/** The scene as written, with everything tagged on it lit up; select words to tag them. */
export function Tagger({
  scene: s,
  setBoard,
  onAi,
}: {
  scene: Scene;
  setBoard: (f: (b: Board) => Board) => void;
  onAi: () => void;
}) {
  const [pick, setPick] = useState<{ text: string; x: number; y: number } | null>(null);
  const [cat, setCat] = useState<string>('Props');
  const [item, setItem] = useState('');
  const tagged: { phrase: string; color: string; title: string }[] = [
    ...s.cast.map(c => ({ phrase: c.name, color: 'var(--plum)', title: `Cast ${c.id ?? ''}` })),
    ...Object.entries(s.elements).flatMap(([k, v]) => v.map(phrase => ({ phrase, color: categoryColor(k), title: k }))),
  ]
    .filter(t => t.phrase.length >= 2)
    .sort((a, b) => b.phrase.length - a.phrase.length);
  const parts: { text: string; tag?: (typeof tagged)[number] }[] = [];
  if (s.text) {
    const re = tagged.length ? new RegExp(`(${tagged.map(t => esc(t.phrase)).join('|')})`, 'gi') : null;
    let last = 0;
    if (re)
      for (const m of s.text.matchAll(re)) {
        if (m.index! > last) parts.push({ text: s.text.slice(last, m.index) });
        parts.push({ text: m[0], tag: tagged.find(t => t.phrase.toLowerCase() === m[0].toLowerCase()) });
        last = m.index! + m[0].length;
      }
    parts.push({ text: s.text.slice(last) });
  }
  const onSelect = () => {
    if (!s.text) return; // the placeholder is not a scene
    const sel = window.getSelection();
    const t = sel?.toString().replace(/\s+/g, ' ').trim() ?? '';
    if (!t || t.length > 60 || !sel || sel.rangeCount === 0) {
      setPick(null);
      return;
    }
    const r = sel.getRangeAt(0).getBoundingClientRect();
    setPick({ text: t, x: Math.min(r.left, window.innerWidth - 420), y: r.bottom + 6 });
  };
  const tagAs = (k: string) => {
    if (!pick) return;
    setBoard(b => (k === 'Cast' ? addCast(b, s.id, pick.text) : addElement(b, s.id, k, pick.text)));
    setPick(null);
    window.getSelection()?.removeAllRanges();
  };
  const cats = [...new Set([...BREAKDOWN_CATEGORIES.map(c => c.key as string), ...Object.keys(s.elements)])];
  return (
    <div
      className="tagger"
      onMouseDown={e => {
        if (!(e.target as HTMLElement).closest('.tagmenu')) setPick(null);
      }}
    >
      <div className="script" onMouseUp={onSelect}>
        {s.text ? (
          parts.map((p, i) =>
            p.tag ? (
              <mark key={i} style={{ background: p.tag.color }} title={p.tag.title}>
                {p.text}
              </mark>
            ) : (
              <span key={i}>{p.text}</span>
            ),
          )
        ) : (
          <span className="muted">
            No script text on this strip. A board from Movie Magic or Shamel carries its tags but not the pages; drop
            the script (.fdx, .pdf, .fountain or .txt) and the text comes with it.
          </span>
        )}
      </div>
      <div className="tags">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <b>Scene {s.number} breakdown</b>
          {s.text && (
            <span className="row" style={{ gap: 4 }}>
              <button
                className="btn small"
                title="Tag this scene from the script text; keeps what you've added"
                onClick={() =>
                  setBoard(b => ({
                    ...b,
                    scenes: b.scenes.map(x =>
                      x.id === s.id
                        ? {
                            ...x,
                            elements: autoTag(
                              x,
                              b.castList.map(c => c.name),
                              namedAnimals(b),
                            ),
                          }
                        : x,
                    ),
                  }))
                }
              >
                Auto-tag
              </button>
              <button
                className="btn small"
                title="The model reads this scene and proposes its breakdown; you review it before it lands (your own Anthropic key)"
                onClick={onAi}
              >
                AI tag
              </button>
            </span>
          )}
        </div>
        <div className="tagrow">
          <span className="tagcat" style={{ color: 'var(--plum)' }}>
            Cast
          </span>
          {s.cast.map(c => (
            <span key={c.name} className="chip" style={{ borderColor: 'var(--plum)' }}>
              {c.id ? `${c.id} ` : ''}
              {c.name}
              <button title="remove from this scene" onClick={() => setBoard(b => removeCast(b, s.id, c.name))}>
                ×
              </button>
            </span>
          ))}
        </div>
        {Object.entries(s.elements).map(([k, items]) => (
          <div className="tagrow" key={k}>
            <span className="tagcat" style={{ color: categoryColor(k) }}>
              {k}
            </span>
            {items.map(it => (
              <span key={it} className="chip" style={{ borderColor: categoryColor(k) }}>
                {it}
                <button title="remove" onClick={() => setBoard(b => removeElement(b, s.id, k, it))}>
                  ×
                </button>
              </span>
            ))}
          </div>
        ))}
        <form
          className="row"
          style={{ marginTop: 8 }}
          onSubmit={e => {
            e.preventDefault();
            if (!item.trim()) return;
            setBoard(b => (cat === 'Cast' ? addCast(b, s.id, item) : addElement(b, s.id, cat, item)));
            setItem('');
          }}
        >
          <select value={cat} onChange={e => setCat(e.target.value)}>
            <option>Cast</option>
            {cats.map(c => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <input placeholder="add an item" value={item} onChange={e => setItem(e.target.value)} style={{ flex: 1 }} />
          <button className="btn small" type="submit">
            Add
          </button>
        </form>
        <p className="help small">
          Select words in the script to tag them. Tags travel with the strip into the project file and any export.
        </p>
      </div>
      {pick && (
        <div className="tagmenu" style={{ left: pick.x, top: pick.y }}>
          <span className="muted small">“{pick.text}” is</span>
          {[
            ...TAG_GROUPS,
            {
              label: 'More',
              keys: BREAKDOWN_CATEGORIES.map(c => c.key as string).filter(
                k => !TAG_GROUPS.some(g => g.keys.includes(k)),
              ),
            },
          ]
            .filter(g => g.keys.length)
            .map(g => {
              const used = new Set(Object.keys(s.elements));
              const keys = [...g.keys].sort((a, b) => (used.has(b) ? 1 : 0) - (used.has(a) ? 1 : 0));
              return (
                <div className="taggroup" key={g.label}>
                  <span className="muted small">{g.label}</span>
                  {keys.map(k =>
                    k === 'Cast' ? (
                      <button key={k} style={{ borderColor: 'var(--plum)' }} onClick={() => tagAs('Cast')}>
                        Cast
                      </button>
                    ) : (
                      <button
                        key={k}
                        className={used.has(k) ? 'used' : ''}
                        style={{ borderColor: categoryColor(k) }}
                        onClick={() => tagAs(k)}
                      >
                        {k}
                      </button>
                    ),
                  )}
                </div>
              );
            })}
        </div>
      )}
    </div>
  );
}
