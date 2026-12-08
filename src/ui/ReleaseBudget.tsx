import type { Project } from '../engine/types';
import {
  addReleaseLine,
  releaseLines,
  releaseTotal,
  removeReleaseLine,
  startReleaseBudget,
  updateReleaseLine,
} from '../engine/budget';
import { money } from './format';

type Setter = (fn: (p: Project) => Project) => void;

/** The release budget: what it costs to put the finished film in front of people. It sits under the top sheet and
 *  outside it. Nothing here moves the budget to raise, the SAG tier check or the incentives. */
export function ReleaseBudget({
  project,
  setProject,
  productionBudget,
}: {
  project: Project;
  setProject: Setter;
  productionBudget: number;
}) {
  const lines = releaseLines(project);
  const total = releaseTotal(project);
  const share = productionBudget > 0 && total > 0 ? Math.round((total / productionBudget) * 100) : null;
  return (
    <details className="panel" open={lines.length > 0}>
      <summary style={{ cursor: 'pointer' }}>
        <h2 style={{ display: 'inline' }}>Release budget</h2>{' '}
        <span className="muted small">
          {lines.length === 0
            ? 'marketing and distribution after the film is finished · click to add'
            : `${money(total)}${share === null ? '' : ` · ${share}% of the budget to raise`} · kept apart from the production budget`}
        </span>
      </summary>
      <p className="help">
        What it costs to release the finished film: a theatrical booker, theater costs, a trailer and poster, ads,
        travel for screenings, delivery to on-demand platforms. People call it P&amp;A. It is its own budget, usually
        raised later or paid by a distributor, so ProfitShare keeps it out of the budget to raise, the SAG tier check
        and the incentives. Publicity and festival costs you want inside the production budget stay as lines up above.
        Release money is normally paid back from revenue before investors recoup; the Points &amp; waterfall tab does
        not take it off for you yet. Ask your SAG rep and the film office how they treat it for your film.
      </p>
      <table>
        <thead>
          <tr>
            <th className="l">Line</th>
            <th>Amount</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={l.id} className="line">
              <td>
                <input
                  className="l"
                  value={l.label}
                  placeholder="what it pays for"
                  aria-label={`Release line ${i + 1}, what it pays for`}
                  onChange={e => setProject(p => updateReleaseLine(p, l.id, { label: e.target.value }))}
                />
              </td>
              <td className="num">
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={l.amount || ''}
                  placeholder="0"
                  aria-label={`Release line ${i + 1}, amount${l.label ? `, ${l.label}` : ''}`}
                  onChange={e =>
                    setProject(p => updateReleaseLine(p, l.id, { amount: Math.max(0, +e.target.value || 0) }))
                  }
                />
              </td>
              <td>
                <button
                  className="btn small danger"
                  title="Remove this release line"
                  aria-label={`Remove release line ${i + 1}${l.label ? `, ${l.label}` : ''}`}
                  onClick={() => setProject(p => removeReleaseLine(p, l.id))}
                >
                  ×
                </button>
              </td>
            </tr>
          ))}
          <tr className="new">
            <td colSpan={3}>
              <button className="btn small" onClick={() => setProject(p => addReleaseLine(p))}>
                + release line
              </button>{' '}
              {lines.length === 0 && (
                <button className="btn small" onClick={() => setProject(startReleaseBudget)}>
                  Start with the usual lines
                </button>
              )}
            </td>
          </tr>
          {lines.length > 0 && (
            <>
              <tr className="total">
                <td>Release budget</td>
                <td>{money(total)}</td>
                <td />
              </tr>
              <tr className="total hl">
                <td>Budget to raise plus release</td>
                <td>{money(productionBudget + total)}</td>
                <td />
              </tr>
            </>
          )}
        </tbody>
      </table>
    </details>
  );
}
