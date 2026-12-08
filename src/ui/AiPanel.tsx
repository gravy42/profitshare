import { useEffect, useRef, useState } from 'react';
import type { Project } from '../engine/types';
import {
  aiSettings,
  ask,
  projectBrief,
  draftPrompt,
  SYSTEM,
  aiDocs,
  addAiDoc,
  removeAiDoc,
  draftWholePitch,
  type AiDoc,
  type DraftWhat,
  type WholePitch,
} from '../ai';
import { newSection } from '../engine/pitch';
import { AiKeyFields } from './AiKey';

type Pitch = NonNullable<Project['pitch']>;
type SetPitch = (f: (x: Pitch) => Pitch) => void;

// ---------- AI assist ----------

/** Key and model, kept in this browser only. */
export function AiPanel({
  onChange,
  project,
  setPitch,
}: {
  onChange: (ready: boolean) => void;
  project: Project;
  setPitch: SetPitch;
}) {
  const [s, setS] = useState(aiSettings());
  const [status, setStatus] = useState<string>('');
  const [open, setOpen] = useState(!s.key);
  const [docs, setDocs] = useState<AiDoc[]>([]);
  const [docStatus, setDocStatus] = useState('');
  const docRef = useRef<HTMLInputElement>(null);
  const [whole, setWhole] = useState<WholePitch | null>(null);
  const [drafting, setDrafting] = useState(false);
  useEffect(() => {
    void aiDocs().then(setDocs);
  }, []);
  useEffect(() => {
    onChange(!!s.key);
  }, [s.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const addDoc = async (f: File) => {
    setDocStatus('Keeping…');
    try {
      await addAiDoc(f);
      setDocs(await aiDocs());
      setDocStatus('');
    } catch (e) {
      setDocStatus((e as Error).message);
    }
  };
  const draftAll = async () => {
    setDrafting(true);
    setStatus('');
    try {
      setWhole(await draftWholePitch(project));
    } catch (e) {
      setStatus(`Could not draft: ${(e as Error).message}`);
    } finally {
      setDrafting(false);
    }
  };
  const useWhole = (w: WholePitch) => {
    setPitch(x => ({
      ...x,
      logline: w.logline || x.logline,
      why: w.why || x.why,
      audience: {
        primary: w.audience[0] || x.audience.primary,
        secondary: w.audience[1] || x.audience.secondary,
        notes: w.audience[2] || x.audience.notes,
      },
      sections: w.sections.length
        ? w.sections.map(sec => ({ ...newSection(sec.heading), body: sec.body }))
        : x.sections,
      ask: w.ask || x.ask,
    }));
    setWhole(null);
  };
  const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;
  return (
    <details
      className="panel ai"
      id="pitch-ai"
      open={open}
      onToggle={e => setOpen((e.target as HTMLDetailsElement).open)}
    >
      <summary>
        <h2>AI assist</h2>
        <span className="small muted">
          {s.key ? `on · ${s.model}` : 'off: paste your own Anthropic key to turn it on'}
        </span>
      </summary>
      <p className="help">
        Optional. With a key, every text box on this tab gets a <b>Draft</b> button that writes a first pass from what
        the project already knows: the logline and case so far, the budget figures, the schedule, the deal, the comps,
        the research. The key lives in this browser only, never in the project file. When you press Draft, a brief of
        the film (a few hundred words of your pitch and numbers) is sent to Anthropic, along with any PDFs you add
        below. Nothing else leaves your machine. Keys are at console.anthropic.com; usage is billed to you.
      </p>
      <AiKeyFields settings={s} onChange={setS} />
      {status && (
        <p className="small" style={{ marginTop: 6 }}>
          {status}
        </p>
      )}
      <h3 style={{ margin: '14px 0 4px' }}>Documents the AI reads</h3>
      <p className="help">
        Your look book, a treatment, an old deck: PDFs the model reads alongside the brief every time it drafts, so the
        logline, the story and the style come from your own pages. They stay in this browser only (not in the project
        file) and go to Anthropic with each Draft, so keep them to what you'd hand an investor. Up to about 30 MB and
        100 pages each.
      </p>
      <div className="row" style={{ alignItems: 'center' }}>
        {docs.map(d => (
          <span className="chip" key={d.id}>
            {d.name} <span className="muted small">{mb(d.size)}</span>
            <button
              title="forget this document"
              aria-label={`Forget ${d.name}`}
              onClick={async () => {
                await removeAiDoc(d.id);
                setDocs(await aiDocs());
              }}
            >
              ×
            </button>
          </span>
        ))}
        <button className="btn small" onClick={() => docRef.current?.click()}>
          Add a PDF
        </button>
        <input
          ref={docRef}
          type="file"
          accept="application/pdf"
          hidden
          onChange={e => {
            const f = e.target.files?.[0];
            if (f) void addDoc(f);
            e.target.value = '';
          }}
        />
        {docStatus && <span className="small warn">{docStatus}</span>}
      </div>
      <h3 style={{ margin: '14px 0 4px' }}>Draft the whole pitch</h3>
      <p className="help">
        One pass over everything written on this tab: the logline, why this film, the three audience boxes, three to
        five sections of the case, and the ask, from the brief and the documents above. You see it all before any of it
        lands.
      </p>
      <div className="row">
        <button className="btn small primary" disabled={!s.key || drafting} onClick={draftAll}>
          {drafting ? 'Drafting…' : 'Draft the whole pitch'}
        </button>
      </div>
      {whole && (
        <div className="proposal whole">
          <h4>Logline</h4>
          <p>{whole.logline}</p>
          <h4>Why this film, why now</h4>
          {whole.why.split(/\n{2,}/).map((x, i) => (
            <p key={i}>{x}</p>
          ))}
          <h4>Who it's for</h4>
          <p>
            <b>Primary.</b> {whole.audience[0]}
          </p>
          <p>
            <b>Secondary.</b> {whole.audience[1]}
          </p>
          <p>
            <b>How we reach them.</b> {whole.audience[2]}
          </p>
          {whole.sections.map((sec, i) => (
            <div key={i}>
              <h4>{sec.heading}</h4>
              {sec.body.split(/\n{2,}/).map((x, j) => (
                <p key={j}>{x}</p>
              ))}
            </div>
          ))}
          <h4>The ask</h4>
          <p>{whole.ask}</p>
          <div className="row">
            <button className="btn small primary" onClick={() => useWhole(whole)}>
              Use all of it
            </button>
            <button className="btn small" onClick={() => setWhole(null)}>
              Discard
            </button>
            <span className="hint">
              It replaces what is in those boxes (the sections too, when it wrote any). Undo (⌘Z) brings the old text
              back; edit everything before it goes anywhere.
            </span>
          </div>
        </div>
      )}
    </details>
  );
}

/** A Draft button for one text box: asks, shows the proposal, Use or Discard. */
export function Draft({
  what,
  project,
  extra,
  onUse,
  ready,
  label = 'Draft',
}: {
  what: DraftWhat;
  project: Project;
  extra?: string;
  onUse: (text: string) => void;
  ready: boolean;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState('');
  if (!ready) return null;
  const go = async () => {
    setBusy(true);
    setErr('');
    setText(null);
    try {
      setText(await ask(SYSTEM, draftPrompt(what, projectBrief(project), extra)));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="draft">
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={go}
        title="Write a first pass from what the project knows. You decide whether to use it."
      >
        {busy ? 'Drafting…' : label}
      </button>
      {err && <span className="small warn"> {err}</span>}
      {text != null && (
        <div className="proposal">
          <textarea
            rows={Math.min(14, Math.max(3, text.split('\n').length + 1))}
            value={text}
            onChange={e => setText(e.target.value)}
          />
          <div className="row">
            <button
              type="button"
              className="btn small primary"
              onClick={() => {
                onUse(text);
                setText(null);
              }}
            >
              Use it
            </button>
            <button type="button" className="btn small" onClick={() => setText(null)}>
              Discard
            </button>
            <span className="hint">A draft, not a fact. Edit before it goes anywhere.</span>
          </div>
        </div>
      )}
    </span>
  );
}
