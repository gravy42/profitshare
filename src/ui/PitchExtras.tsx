// The parts of the Pitch tab that feed the investor deck: AI assist (opt-in, your own key), the look book, the design
// system, research, the team and the ask. PitchView composes them.
import { Suspense, lazy, useRef, useState } from 'react';
import type { DeckRules, LookImage, PitchDesign, Project, ResearchItem, TeamMember } from '../engine/types';
import {
  withPitch,
  defaultDesign,
  defaultDeckRules,
  newLookImage,
  newResearch,
  newTeamMember,
  LOOK_SECTIONS,
  RESEARCH_KINDS,
  projectBytes,
} from '../engine/pitch';
import { parseBrandText, applyBrand } from '../engine/brand';
import { pdfText, pdfPages } from './brandPdf';
import { Boundary } from './Boundary';
import { plainColor } from './color';
import { isEmbeddedImage } from './address';
import { mb } from './format';

// font files, the card colour, the papers and the palette-from-pictures flow load with the Pitch tab, not with the app
const FontFiles = lazy(() => import('./DesignBuilder').then(m => ({ default: m.FontFiles })));
const GoogleFontPick = lazy(() => import('./GoogleFonts').then(m => ({ default: m.GoogleFontPick }))); // the button only: the picker and its list load when it is pressed
const PaletteBuilder = lazy(() => import('./DesignBuilder').then(m => ({ default: m.PaletteBuilder })));
const CardColor = lazy(() => import('./DesignBuilder').then(m => ({ default: m.CardColor })));
const PaperChooser = lazy(() => import('./DesignBuilder').then(m => ({ default: m.PaperChooser })));

type Pitch = NonNullable<Project['pitch']>;
type SetPitch = (f: (x: Pitch) => Pitch) => void;

// ---------- images ----------

/** Resize to at most `max` px on the long side and return a JPEG data URL, so twenty pictures stay a few MB, not fifty. */
async function resizeImage(file: File, max = 1600, quality = 0.82): Promise<string> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale),
    h = Math.round(bmp.height * scale);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return c.toDataURL('image/jpeg', quality);
}

export function LookBookPanel({ project, setPitch }: { project: Project; setPitch: SetPitch }) {
  const pitch = withPitch(project).pitch!;
  const imgs = pitch.lookbook ?? [];
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [section, setSection] = useState<LookImage['section']>('tone');
  const bytes = projectBytes(project);
  const [bad, setBad] = useState('');
  const add = async (files: FileList | File[]) => {
    const list = [...files].filter(f => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name));
    if (!list.length) return;
    setBusy(true);
    setBad('');
    const failed: string[] = [];
    try {
      const urls: string[] = [];
      for (const f of list) {
        if (/heic|heif/i.test(f.type) || /\.(heic|heif)$/i.test(f.name)) {
          failed.push(`${f.name} (HEIC: export it as JPEG from Photos first)`);
          continue;
        }
        try {
          urls.push(await resizeImage(f));
        } catch {
          failed.push(f.name);
        }
      }
      if (urls.length)
        setPitch(x => ({ ...x, lookbook: [...(x.lookbook ?? []), ...urls.map(u => newLookImage(u, section))] }));
      if (failed.length) setBad(`Could not read ${failed.join(', ')}.`);
    } finally {
      setBusy(false);
    }
  };
  const pdfRef = useRef<HTMLInputElement>(null);
  const addPdf = async (f: File) => {
    setBusy(true);
    setBad('');
    try {
      const urls = await pdfPages(await f.arrayBuffer(), 1600, 40);
      setPitch(x => ({
        ...x,
        lookbook: [
          ...(x.lookbook ?? []),
          ...urls.map((u, i) => ({
            ...newLookImage(u, section),
            caption: `${f.name.replace(/\.pdf$/i, '')} · page ${i + 1}`,
          })),
        ],
      }));
    } catch (e) {
      setBad(`Could not read ${f.name}: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const patch = (id: string, f: Partial<LookImage>) =>
    setPitch(x => ({ ...x, lookbook: (x.lookbook ?? []).map(i => (i.id === id ? { ...i, ...f } : i)) }));
  const cover = pitch.design?.deck?.coverImageId;
  const setRules = (f: (r: DeckRules) => DeckRules) =>
    setPitch(x => {
      const d = x.design ?? defaultDesign();
      return { ...x, design: { ...d, deck: f(d.deck ?? defaultDeckRules()) } };
    });
  const move = (id: string, dir: -1 | 1) =>
    setPitch(x => {
      const a = [...(x.lookbook ?? [])];
      const i = a.findIndex(y => y.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= a.length) return x;
      [a[i], a[j]] = [a[j], a[i]];
      return { ...x, lookbook: a };
    });
  return (
    <div
      className="panel lookbook"
      id="pitch-lookbook"
      onDragOver={e => {
        if ([...e.dataTransfer.items].some(i => i.kind === 'file' && /^image\//.test(i.type))) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      onDrop={e => {
        const fs = [...e.dataTransfer.files].filter(f => /^image\//.test(f.type));
        if (fs.length) {
          e.preventDefault();
          e.stopPropagation();
          void add(fs);
        }
      }}
    >
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2>Look book</h2>
        <span className="row" style={{ gap: 8 }}>
          <select
            value={section}
            onChange={e => setSection(e.target.value as LookImage['section'])}
            title="Which part of the deck new pictures go to"
          >
            {LOOK_SECTIONS.map(s => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <button className="btn small" disabled={busy} onClick={() => fileRef.current?.click()}>
            {busy ? 'Adding…' : 'Add pictures'}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*,.heic,.heif"
            multiple
            hidden
            onChange={e => {
              if (e.target.files) void add(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            className="btn small"
            disabled={busy}
            title="Every page of a PDF (a look book, a deck) as a picture"
            onClick={() => pdfRef.current?.click()}
          >
            Add the pages of a PDF
          </button>
          <input
            ref={pdfRef}
            type="file"
            accept="application/pdf"
            hidden
            onChange={e => {
              const f = e.target.files?.[0];
              if (f) void addPdf(f);
              e.target.value = '';
            }}
          />
        </span>
      </div>
      <p className="help">
        Stills, references, frames, the poster comp: the film in pictures. Drop images here (or Add pictures); each is
        resized to 1600 px. Pictures are kept in the browser's big store (as many as you like) and go inside the .json
        when you Save, so the file carries the whole pitch. The arrows set their order, which is the order a Look book
        slide in your pitch deck takes them in; mark one <b>Cover</b> to put it behind the cover of a new deck.{' '}
        {bytes > 3_500_000 && (
          <b className="warn">
            The project text alone is {mb(bytes)}; the browser keeps about 5 MB of it a site, so Save the .json.
          </b>
        )}
        {bad && <b className="warn"> {bad}</b>}
      </p>
      {imgs.length === 0 && (
        <div className="droptarget">
          <b>Drop pictures here</b>
        </div>
      )}
      <div className="lookgrid">
        {imgs.map((img, i) => (
          <figure key={img.id}>
            {img.dataUrl.startsWith('data:') ? (
              <img src={img.dataUrl} alt={img.caption} />
            ) : (
              <div className="missing">
                {img.dataUrl ? 'loading…' : 'picture missing from this browser; it is still in any .json you saved'}
              </div>
            )}
            <input
              aria-label={`Caption, picture ${i + 1}`}
              value={img.caption}
              placeholder="caption"
              onChange={e => patch(img.id, { caption: e.target.value })}
            />
            <div className="row" style={{ gap: 4 }}>
              <select
                aria-label={`Part of the deck, picture ${i + 1}`}
                value={img.section}
                onChange={e => patch(img.id, { section: e.target.value as LookImage['section'] })}
              >
                {LOOK_SECTIONS.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
              <input
                aria-label={`Credit, picture ${i + 1}`}
                value={img.credit ?? ''}
                placeholder="credit"
                style={{ width: 90 }}
                onChange={e => patch(img.id, { credit: e.target.value })}
              />
              <button
                className={`btn small ${cover === img.id ? 'primary' : ''}`}
                title="The picture behind the cover of a new pitch deck"
                onClick={() => setRules(r => ({ ...r, coverImageId: cover === img.id ? undefined : img.id }))}
              >
                {cover === img.id ? 'Cover ✓' : 'Cover'}
              </button>
              <button className="btn small" disabled={i === 0} onClick={() => move(img.id, -1)} aria-label="earlier">
                ←
              </button>
              <button
                className="btn small"
                disabled={i === imgs.length - 1}
                onClick={() => move(img.id, 1)}
                aria-label="later"
              >
                →
              </button>
              <button
                className="x"
                aria-label="remove picture"
                onClick={() => setPitch(x => ({ ...x, lookbook: (x.lookbook ?? []).filter(y => y.id !== img.id) }))}
              >
                ×
              </button>
            </div>
          </figure>
        ))}
      </div>
    </div>
  );
}

// ---------- design system ----------

export function DesignPanel({ project, setPitch }: { project: Project; setPitch: SetPitch }) {
  const base = defaultDesign();
  const raw = withPitch(project).pitch!.design ?? base;
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  // a hand-edited file can hold anything here: every field is read as the kind of thing it should be
  const d: PitchDesign = {
    ...raw,
    name: text(raw.name),
    notes: text(raw.notes),
    fonts: { title: text(raw.fonts?.title), body: text(raw.fonts?.body) },
    colors: {
      bg: text(raw.colors?.bg) || base.colors.bg,
      ink: text(raw.colors?.ink) || base.colors.ink,
      accent: text(raw.colors?.accent) || base.colors.accent,
      accent2: text(raw.colors?.accent2) || base.colors.accent2,
      muted: text(raw.colors?.muted) || base.colors.muted,
    },
  };
  const rules = { ...defaultDeckRules(), ...(d.deck && typeof d.deck === 'object' ? d.deck : {}) };
  const set = (f: (x: PitchDesign) => PitchDesign) => setPitch(x => ({ ...x, design: f(x.design ?? defaultDesign()) }));
  const setRules = (f: (r: NonNullable<PitchDesign['deck']>) => NonNullable<PitchDesign['deck']>) =>
    set(x => ({ ...x, deck: f(x.deck ?? defaultDeckRules()) }));
  const logoRef = useRef<HTMLInputElement>(null);
  const pdfRef = useRef<HTMLInputElement>(null);
  const [withPages, setWithPages] = useState(false);
  const [building, setBuilding] = useState(false);
  const [status, setStatus] = useState('');
  const lb = withPitch(project).pitch!.lookbook;
  const lookbook = (Array.isArray(lb) ? lb : []).filter(i => !!i && typeof i === 'object' && typeof i.id === 'string');
  const loadPdf = async (f: File) => {
    setStatus('Reading…');
    try {
      const data = await f.arrayBuffer();
      const text = await pdfText(data.slice(0));
      const found = parseBrandText(text, f.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '));
      set(x => applyBrand(x, found));
      let pages = 0;
      if (withPages) {
        const urls = await pdfPages(data.slice(0));
        pages = urls.length;
        setPitch(x => ({
          ...x,
          lookbook: [
            ...(x.lookbook ?? []),
            ...urls.map((u, i) => ({
              ...newLookImage(u, 'reference'),
              caption: `${found.name || 'Brand system'} · page ${i + 1}`,
            })),
          ],
        }));
      }
      const roles = Object.entries(found.colors)
        .filter(([, v]) => v)
        .map(([k, v]) => `${k} ${v}`)
        .join(', ');
      setStatus(
        `Read "${found.name}": ${found.swatches.length} named colours (${roles || 'no roles recognised, darkest as ground and lightest as ink'})${found.night && found.day ? '; night and day sets found, the deck takes night' : ''}${found.faces.length ? `; faces: ${found.faces.join(', ')}` : '; no type face recognised'}${pages ? `; ${pages} pages added to the look book as references` : ''}. Check the swatch and change anything it got wrong.`,
      );
    } catch (e) {
      setStatus(`Could not read that PDF: ${(e as Error).message}`);
    }
  };
  const colors: { k: keyof PitchDesign['colors']; label: string }[] = [
    { k: 'bg', label: 'Background' },
    { k: 'ink', label: 'Text' },
    { k: 'accent', label: 'Accent' },
    { k: 'accent2', label: 'Second accent' },
    { k: 'muted', label: 'Muted' },
  ];
  const hex6 = (v: string, fallback: string) => (/^#[0-9a-f]{6}$/i.test(v) ? v : fallback);
  return (
    <div className="panel design" id="pitch-design">
      <h2>Design system</h2>
      <p className="help">
        The look of the deck: your colours, your type, your mark, and how the slides are built. Start from a brand book
        if you have one, or from your pictures. For fonts, type the font's name as your computer lists it; a font that
        is not on every computer can be picked from Google Fonts, or attached under Font files. The preview on the right
        is a slide corner.
      </p>
      <div className="design-start">
        <button type="button" className="btn small" onClick={() => pdfRef.current?.click()}>
          I have a brand book (PDF)
        </button>
        <button
          type="button"
          className="btn small"
          aria-expanded={building}
          aria-controls="palette-builder"
          onClick={() => setBuilding(b => !b)}
        >
          Build one from my pictures
        </button>
      </div>
      <input
        ref={pdfRef}
        type="file"
        accept="application/pdf"
        hidden
        aria-label="A brand book, as a PDF"
        onChange={e => {
          const f = e.target.files?.[0];
          if (f) void loadPdf(f);
          e.target.value = '';
        }}
      />
      <div className="row brandpdf">
        <label className="small" htmlFor="ds-pages">
          <input id="ds-pages" type="checkbox" checked={withPages} onChange={e => setWithPages(e.target.checked)} />{' '}
          also add the brand book's pages to the look book as references
        </label>
        <span className="hint">
          A brand book is read for its colours by the role the page gives them (surface, ink, accent, signal, muted,
          line), a night set and a day set when there are both, and the type faces it names.
        </span>
      </div>
      <div role="status" aria-live="polite">
        {status && (
          <p className="small" style={{ marginTop: 6 }}>
            {status}
          </p>
        )}
      </div>
      {building && (
        <Boundary what="The deck style builder">
          <Suspense fallback={<p className="help">Loading…</p>}>
            <PaletteBuilder project={project} setPitch={setPitch} onClose={() => setBuilding(false)} />
          </Suspense>
        </Boundary>
      )}
      <div className="row" style={{ alignItems: 'flex-start', gap: 18 }}>
        <div style={{ flex: '1 1 420px' }}>
          <div className="row">
            <div className="ctl" style={{ flex: 1 }}>
              <label htmlFor="ds-name">System name</label>
              <input
                id="ds-name"
                value={d.name}
                placeholder="Salt Flat Universe"
                onChange={e => set(x => ({ ...x, name: e.target.value }))}
              />
            </div>
          </div>
          <div className="row">
            {colors.map(c => (
              <div className="ctl" key={c.k}>
                <label htmlFor={`ds-${c.k}`}>{c.label}</label>
                <span className="row" style={{ gap: 4 }}>
                  <input
                    id={`ds-${c.k}`}
                    type="color"
                    value={hex6(d.colors[c.k], base.colors[c.k])}
                    onChange={e => set(x => ({ ...x, colors: { ...x.colors, [c.k]: e.target.value } }))}
                  />
                  <input
                    aria-label={`${c.label}, as a hex colour`}
                    value={d.colors[c.k]}
                    style={{ width: 84 }}
                    onChange={e => set(x => ({ ...x, colors: { ...x.colors, [c.k]: e.target.value } }))}
                  />
                </span>
              </div>
            ))}
            <Boundary what="The card colour">
              <Suspense fallback={null}>
                <CardColor design={d} set={set} />
              </Suspense>
            </Boundary>
          </div>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div className="ctl" style={{ flex: 1 }}>
              <label htmlFor="ds-title-font">Title font</label>
              <input
                id="ds-title-font"
                value={d.fonts.title}
                placeholder='"Special Elite", monospace'
                onChange={e => set(x => ({ ...x, fonts: { ...x.fonts, title: e.target.value } }))}
              />
              <Boundary what="The font picker">
                <Suspense fallback={null}>
                  <GoogleFontPick role="title" design={d} set={set} film={project.name} />
                </Suspense>
              </Boundary>
            </div>
            <div className="ctl" style={{ flex: 1 }}>
              <label htmlFor="ds-body-font">Body font</label>
              <input
                id="ds-body-font"
                value={d.fonts.body}
                placeholder='"Work Sans", sans-serif'
                onChange={e => set(x => ({ ...x, fonts: { ...x.fonts, body: e.target.value } }))}
              />
              <Boundary what="The font picker">
                <Suspense fallback={null}>
                  <GoogleFontPick role="body" design={d} set={set} film={project.name} />
                </Suspense>
              </Boundary>
            </div>
          </div>
          <Boundary what="The paper chooser">
            <Suspense fallback={null}>
              <PaperChooser design={d} set={set} />
            </Suspense>
          </Boundary>
          <Boundary what="Font files">
            <Suspense fallback={null}>
              <FontFiles design={d} set={set} />
            </Suspense>
          </Boundary>
          <div className="row">
            <div className="ctl">
              <span className="ctl-label" id="ds-logo-label">
                Logo
              </span>
              <span className="row" style={{ gap: 6 }}>
                <button className="btn small" aria-describedby="ds-logo-label" onClick={() => logoRef.current?.click()}>
                  {d.logoDataUrl ? 'Replace the logo' : 'Add a logo'}
                </button>
                {d.logoDataUrl && (
                  <button
                    className="btn small ghost"
                    onClick={() =>
                      set(x => {
                        const { logoDataUrl: _l, ...rest } = x;
                        return rest;
                      })
                    }
                  >
                    Remove the logo
                  </button>
                )}
              </span>
              <input
                ref={logoRef}
                type="file"
                accept="image/*"
                hidden
                aria-label="A logo picture"
                onChange={async e => {
                  const f = e.target.files?.[0];
                  if (f) {
                    const u = await resizeImage(f, 600, 0.9);
                    set(x => ({ ...x, logoDataUrl: u }));
                  }
                  e.target.value = '';
                }}
              />
            </div>
            <div className="ctl" style={{ flex: 1 }}>
              <label htmlFor="ds-notes">Rules, in a sentence or two</label>
              <input
                id="ds-notes"
                value={d.notes}
                placeholder="Night palette for the deck; gold only for numbers; the typewriter face for titles."
                onChange={e => set(x => ({ ...x, notes: e.target.value }))}
              />
            </div>
          </div>
          <h3 style={{ margin: '12px 0 4px' }}>Pictures a new pitch deck starts with</h3>
          <div className="row">
            <div className="ctl">
              <label htmlFor="ds-cover">Cover picture</label>
              <select
                id="ds-cover"
                aria-describedby="ds-cover-hint"
                value={rules.coverImageId ?? ''}
                onChange={e => setRules(r => ({ ...r, coverImageId: e.target.value || undefined }))}
              >
                <option value="">none</option>
                {lookbook.map((i, n) => (
                  <option key={i.id} value={i.id}>
                    {i.caption || `picture ${n + 1}`}
                  </option>
                ))}
              </select>
              <div className="hint" id="ds-cover-hint">
                a deck you have already started keeps the pictures you chose on its slides
              </div>
            </div>
            <div className="ctl">
              <label htmlFor="ds-closing">Closing picture</label>
              <select
                id="ds-closing"
                value={rules.closingImageId ?? ''}
                onChange={e => setRules(r => ({ ...r, closingImageId: e.target.value || undefined }))}
              >
                <option value="">none</option>
                {lookbook.map((i, n) => (
                  <option key={i.id} value={i.id}>
                    {i.caption || `picture ${n + 1}`}
                  </option>
                ))}
              </select>
            </div>
            <div className="ctl" style={{ flex: 1 }}>
              <label htmlFor="ds-signoff">Sign-off on the closing slide</label>
              <input
                id="ds-signoff"
                value={rules.signoff ?? ''}
                placeholder={`from the world of ${project.name || 'the film'}`}
                onChange={e => setRules(r => ({ ...r, signoff: e.target.value }))}
              />
            </div>
          </div>
        </div>
        <div
          className="swatch"
          style={{
            backgroundColor: plainColor(d.colors.bg, base.colors.bg),
            color: plainColor(d.colors.ink, base.colors.ink),
            fontFamily: d.fonts.body || undefined,
          }}
        >
          {isEmbeddedImage(d.logoDataUrl) && <img src={d.logoDataUrl} alt="" />}
          <div
            className="t"
            style={{
              fontFamily: d.fonts.title || 'var(--font-title)',
              color: plainColor(d.colors.accent, base.colors.accent),
            }}
          >
            {project.name || 'The film'}
          </div>
          <div style={{ color: plainColor(d.colors.accent2, base.colors.accent2) }}>Why this film, why now</div>
          <div style={{ color: plainColor(d.colors.muted, base.colors.muted) }} className="small">
            {d.name || 'your design system'}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- research, team, the ask ----------

export function ResearchPanel({ project, setPitch }: { project: Project; setPitch: SetPitch }) {
  const items = withPitch(project).pitch!.research ?? [];
  const patch = (id: string, f: Partial<ResearchItem>) =>
    setPitch(x => ({ ...x, research: (x.research ?? []).map(r => (r.id === id ? { ...r, ...f } : r)) }));
  return (
    <div className="panel research">
      <h2>Research</h2>
      <p className="help">
        Market size, audience data, what a comp did and where, a press quote: anything you've found that an investor
        should see. Paste it in with where it came from; the deck gives research its own slides and the AI assist reads
        it when it drafts.
      </p>
      {items.map(r => (
        <div className="item" key={r.id}>
          <div className="row">
            <select
              aria-label="Kind of finding"
              value={r.kind}
              onChange={e => patch(r.id, { kind: e.target.value as ResearchItem['kind'] })}
            >
              {RESEARCH_KINDS.map(k => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
            <input
              className="l"
              style={{ flex: 1 }}
              value={r.title}
              placeholder="Finding, in one line"
              onChange={e => patch(r.id, { title: e.target.value })}
            />
            <input
              value={r.url ?? ''}
              placeholder="source url"
              style={{ width: 200 }}
              onChange={e => patch(r.id, { url: e.target.value })}
            />
            <button
              className="x"
              aria-label="remove"
              onClick={() => setPitch(x => ({ ...x, research: (x.research ?? []).filter(y => y.id !== r.id) }))}
            >
              ×
            </button>
          </div>
          <textarea
            rows={3}
            value={r.body}
            placeholder="The detail: the number, the quote, what it means for this film."
            onChange={e => patch(r.id, { body: e.target.value })}
          />
        </div>
      ))}
      <button
        className="btn small"
        onClick={() => setPitch(x => ({ ...x, research: [...(x.research ?? []), newResearch()] }))}
      >
        Add a finding
      </button>
    </div>
  );
}

export function TeamPanel({ project, setPitch }: { project: Project; setPitch: SetPitch }) {
  const team = withPitch(project).pitch!.team ?? [];
  const patch = (id: string, f: Partial<TeamMember>) =>
    setPitch(x => ({ ...x, team: (x.team ?? []).map(t => (t.id === id ? { ...t, ...f } : t)) }));
  return (
    <div className="panel team" id="pitch-team">
      <h2>The team</h2>
      {team.map(t => (
        <div className="item" key={t.id}>
          <div className="row">
            <input
              className="l"
              value={t.name}
              placeholder="Name"
              style={{ width: 200 }}
              onChange={e => patch(t.id, { name: e.target.value })}
            />
            <input
              className="l"
              value={t.role}
              placeholder="Role"
              style={{ width: 200 }}
              onChange={e => patch(t.id, { role: e.target.value })}
            />
            <button
              className="x"
              aria-label="remove"
              onClick={() => setPitch(x => ({ ...x, team: (x.team ?? []).filter(y => y.id !== t.id) }))}
            >
              ×
            </button>
          </div>
          <textarea
            rows={2}
            value={t.bio}
            placeholder="Two or three sentences an investor needs."
            onChange={e => patch(t.id, { bio: e.target.value })}
          />
        </div>
      ))}
      <button
        className="btn small"
        onClick={() => setPitch(x => ({ ...x, team: [...(x.team ?? []), newTeamMember()] }))}
      >
        Add a person
      </button>
    </div>
  );
}
