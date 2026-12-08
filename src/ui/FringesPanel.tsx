import { useState, type MouseEvent } from 'react';
import type { FringeDef, LineItem, Project } from '../engine/types';
import { removeFringe, upsertFringe } from '../engine/budget';

type Setter = (f: (p: Project) => Project) => void;

export function FringePicker({
  line,
  fringes,
  onToggle,
}: {
  line: LineItem;
  fringes: FringeDef[];
  onToggle: (id: string) => void;
}) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const label = line.fringes.length ? `${line.fringes.length} fr.` : 'none';
  const toggleOpen = (e: MouseEvent<HTMLButtonElement>) => {
    if (pos) {
      setPos(null);
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    setPos({
      top: Math.min(r.bottom + 4, window.innerHeight - 420),
      left: Math.max(8, Math.min(r.right - 320, window.innerWidth - 330)),
    });
  };
  return (
    <span className="pick">
      <button className="linkish muted small" title={line.fringes.join(', ') || 'Pick fringes'} onClick={toggleOpen}>
        {label}
      </button>
      {pos && (
        <div className="pop" style={pos}>
          {fringes.length === 0 && (
            <div className="muted small">No fringes defined. Add them in the Fringes panel below.</div>
          )}
          {fringes.map(f => (
            <label key={f.id}>
              <input type="checkbox" checked={line.fringes.includes(f.id)} onChange={() => onToggle(f.id)} /> {f.name}{' '}
              <span className="muted">
                ({(f.rate * 100).toFixed(2)}%{f.cap ? ` to $${f.cap.toLocaleString()}` : ''})
              </span>
            </label>
          ))}
          <button className="btn small" style={{ alignSelf: 'flex-end' }} onClick={() => setPos(null)}>
            Done
          </button>
        </div>
      )}
    </span>
  );
}

export function FringesPanel({ project, setProject }: { project: Project; setProject: Setter }) {
  const [id, setId] = useState('');
  const [rate, setRate] = useState('');
  const [cap, setCap] = useState('');
  const used = (fid: string) => project.lines.filter(l => l.fringes.includes(fid)).length;
  const add = () => {
    const key = id.trim();
    if (!key || project.fringes.some(f => f.id === key)) return;
    setProject(p => upsertFringe(p, { id: key, name: key, rate: (+rate || 0) / 100, cap: +cap || null }));
    setId('');
    setRate('');
    setCap('');
  };
  return (
    <details className="panel">
      <summary style={{ cursor: 'pointer' }}>
        <h2 style={{ display: 'inline' }}>Fringes</h2>{' '}
        <span className="muted small">
          {project.fringes.length} defined · rates and per-line wage caps · click to edit
        </span>
      </summary>
      <p className="help">
        A fringe is a percentage on top of a line's wages. The cap is the wage base it applies to per line (FUI and SUI
        stop at $7,000 of wages; the rest are uncapped). Each line picks which fringes apply in its Fringes column.
        Removing a fringe here takes it off every line.
      </p>
      <table>
        <thead>
          <tr>
            <th className="l">Id</th>
            <th className="l">Name</th>
            <th>Rate %</th>
            <th>Cap $ (blank = none)</th>
            <th>Lines</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {project.fringes.map(f => (
            <tr key={f.id} className="line">
              <td className="l small muted">{f.id}</td>
              <td>
                <input
                  className="l"
                  value={f.name}
                  onChange={e => setProject(p => upsertFringe(p, { ...f, name: e.target.value }))}
                />
              </td>
              <td className="num">
                <input
                  type="number"
                  step="0.01"
                  value={Math.round(f.rate * 10000) / 100}
                  onChange={e => setProject(p => upsertFringe(p, { ...f, rate: (+e.target.value || 0) / 100 }))}
                />
              </td>
              <td className="num">
                <input
                  type="number"
                  step="1"
                  value={f.cap ?? ''}
                  placeholder="none"
                  onChange={e => setProject(p => upsertFringe(p, { ...f, cap: +e.target.value || null }))}
                />
              </td>
              <td>{used(f.id)}</td>
              <td>
                <button
                  className="btn small danger"
                  title="Remove this fringe from the project and every line"
                  onClick={() => {
                    if (!used(f.id) || confirm(`Remove ${f.name} from ${used(f.id)} lines?`))
                      setProject(p => removeFringe(p, f.id));
                  }}
                >
                  ×
                </button>
              </td>
            </tr>
          ))}
          <tr className="new">
            <td colSpan={6}>
              <input
                className="inline"
                placeholder="id, e.g. SUI (NY)"
                value={id}
                onChange={e => setId(e.target.value)}
                style={{ width: 160 }}
              />{' '}
              <input
                className="inline"
                type="number"
                step="0.01"
                placeholder="rate %"
                value={rate}
                onChange={e => setRate(e.target.value)}
                style={{ width: 80 }}
              />{' '}
              <input
                className="inline"
                type="number"
                placeholder="cap $"
                value={cap}
                onChange={e => setCap(e.target.value)}
                style={{ width: 90 }}
              />{' '}
              <button className="btn small" disabled={!id.trim()} onClick={add}>
                + fringe
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </details>
  );
}
