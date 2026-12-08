import { useState } from 'react';
import { StarterForm, type StarterSettings } from './StarterForm';
import { shootDays } from '../engine/board';
import type { LineItem, PremiumGroup, Project, Section } from '../engine/types';
import {
  addAccount,
  addCategory,
  addLine,
  lineSubtotal,
  removeAccount,
  removeCategory,
  renameAccount,
  renameCategory,
  rollupCashTotal,
  topSheet,
  updateLine,
  type CategoryRollup,
  foldMemoLines,
  memoLines,
} from '../engine/budget';
import { money } from './format';
import { weeklyWageLines, weeksToDays } from '../engine/sag';
import { BudgetReport, PrintPortal, TopSheetReport } from './print';
import { BudgetExport, BUDGET_EXPORT_HELP } from './BudgetExport';
import { ReleaseBudget } from './ReleaseBudget';
import { FringesPanel } from './FringesPanel';
import { LineTable } from './LineTable';

const SECTION_LABEL: Record<Section, string> = {
  ATL: 'above the line',
  PRODUCTION: 'production',
  POST: 'post production',
  OTHER: 'other',
};

type Setter = (f: (p: Project) => Project) => void;

export function TopSheetView({
  project,
  raw,
  controlled,
  setProject,
  starter,
  setStarter,
  onStarter,
  onDealPay,
}: {
  project: Project;
  raw?: Project;
  controlled?: Set<string>;
  setProject: Setter;
  starter?: StarterSettings;
  setStarter?: (s: StarterSettings) => void;
  onStarter?: () => void;
  onDealPay?: (g: PremiumGroup) => void;
}) {
  const rawP = raw ?? project;
  const locked = controlled ?? new Set<string>();
  const ts = topSheet(project);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [openAcct, setOpenAcct] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState(false);
  const [hideEmpty, setHideEmpty] = useState(false);
  const [printing, setPrinting] = useState<null | 'top' | 'full'>(null);
  const [exportNote, setExportNote] = useState('');
  const toggle = (k: string) => setOpen(o => ({ ...o, [k]: !o[k] }));
  const toggleAcct = (k: string) => setOpenAcct(o => ({ ...o, [k]: !o[k] }));
  const f = filter.trim().toLowerCase();
  const linesFor = (acct: string) =>
    project.lines.filter(
      l =>
        l.accountId === acct &&
        (!f || l.description.toLowerCase().includes(f) || (l.notes ?? '').toLowerCase().includes(f)) &&
        (!hideEmpty || lineSubtotal(l) !== 0),
    );
  const memoCount = memoLines(rawP).length;
  const total = rollupCashTotal(ts.subtotal) + ts.deferredTotal + ts.pointsValue || 1;
  const empty = project.lines.length === 0;

  // an amount typed on a line the deal shows in days but the budget keeps in weeks goes back as weeks
  const patch = (id: string, p: Partial<LineItem>) =>
    setProject(pr => {
      const rawLine = pr.lines.find(l => l.id === id);
      const shown = project.lines.find(l => l.id === id);
      if (p.amount !== undefined && rawLine?.unit === 'WEEK' && shown?.unit === 'DAY')
        p = { ...p, amount: Math.round((p.amount / 5) * 10) / 10 };
      return updateLine(pr, id, p);
    });
  const onAddLine = (acct: string) => {
    setProject(p => addLine(p, acct).project);
    setOpenAcct(o => ({ ...o, [acct]: true }));
  };

  // every category is listed, even empty ones, so a from-scratch budget has somewhere to put lines
  const catsOf = (section: Section): CategoryRollup[] => {
    const s = ts.sections.find(x => x.section === section)!;
    const have = new Set(s.categories.map(c => c.category.number));
    const extra = project.categories
      .filter(c => c.section === section && !have.has(c.number))
      .map(c => ({ category: c, accounts: [], cash: 0, cashFringes: 0, deferred: 0, deferredFringes: 0, points: 0 }));
    return [...s.categories, ...extra].sort((a, b) =>
      a.category.number.localeCompare(b.category.number, undefined, { numeric: true }),
    );
  };

  const renderCat = (c: CategoryRollup) => {
    const key = c.category.number;
    const anyMoney = c.cash + c.deferred + c.points > 0;
    if (!anyMoney && f) return null;
    if (!anyMoney && !editing && !empty && !open[key]) {
      // collapsed empty category: still show it, dimmed, so it can be opened
    }
    const accts = project.accounts.filter(
      a => a.categoryNumber === key || (!a.categoryNumber && a.number.slice(0, 2) + '00' === key),
    );
    const roll = new Map(c.accounts.map(a => [a.account.number, a]));
    return (
      <>
        <tr key={key} className="cat" style={anyMoney ? undefined : { opacity: 0.7 }}>
          <td onClick={() => toggle(key)}>
            <button
              type="button"
              className="rowopen"
              aria-expanded={!!open[key]}
              aria-label={`${c.category.number} ${c.category.name}`}
            >
              {open[key] ? '▾' : '▸'} {c.category.number}
            </button>{' '}
            {editing ? (
              <input
                className="l inline"
                value={c.category.name}
                onClick={e => e.stopPropagation()}
                onChange={e => setProject(p => renameCategory(p, key, e.target.value))}
              />
            ) : (
              c.category.name
            )}
            {editing && (
              <button
                className="btn small danger"
                title="Remove this category and everything in it"
                onClick={e => {
                  e.stopPropagation();
                  if (confirm(`Remove ${key} ${c.category.name} and its ${accts.length} accounts?`))
                    setProject(p => removeCategory(p, key));
                }}
              >
                ×
              </button>
            )}
          </td>
          <td>{money(c.cash + c.cashFringes)}</td>
          <td className="muted">{c.deferred ? money(c.deferred + c.deferredFringes) : ''}</td>
          <td className="muted">{c.points ? money(c.points) : ''}</td>
          <td className="muted">{c.cashFringes + c.deferredFringes ? money(c.cashFringes + c.deferredFringes) : ''}</td>
        </tr>
        {(open[key] || f) &&
          accts.map(acc => {
            const a = roll.get(acc.number) ?? {
              account: acc,
              cash: 0,
              cashFringes: 0,
              deferred: 0,
              deferredFringes: 0,
              points: 0,
            };
            const lines = linesFor(acc.number);
            const ak = acc.number;
            const show = openAcct[ak] || f;
            if (a.cash + a.deferred + a.points === 0 && !openAcct[ak] && !editing && !f && !empty) return null;
            if (f && lines.length === 0) return null;
            return (
              <>
                <tr key={ak} className="acct" style={a.cash + a.deferred + a.points ? undefined : { opacity: 0.7 }}>
                  <td style={{ paddingLeft: 22 }} onClick={() => toggleAcct(ak)}>
                    <button
                      type="button"
                      className="rowopen"
                      aria-expanded={!!show}
                      aria-label={`${acc.number} ${acc.name}`}
                    >
                      {show ? '▾' : '▸'} {acc.number}
                    </button>{' '}
                    {editing ? (
                      <input
                        className="l inline"
                        value={acc.name}
                        onClick={e => e.stopPropagation()}
                        onChange={e => setProject(p => renameAccount(p, ak, e.target.value))}
                      />
                    ) : (
                      acc.name
                    )}
                    {editing && (
                      <button
                        className="btn small danger"
                        title="Remove this account and its lines"
                        onClick={e => {
                          e.stopPropagation();
                          if (confirm(`Remove ${ak} ${acc.name} and its ${lines.length} lines?`))
                            setProject(p => removeAccount(p, ak));
                        }}
                      >
                        ×
                      </button>
                    )}
                  </td>
                  <td>{money(a.cash + a.cashFringes)}</td>
                  <td className="muted">{a.deferred ? money(a.deferred + a.deferredFringes) : ''}</td>
                  <td className="muted">{a.points ? money(a.points) : ''}</td>
                  <td className="muted">
                    {a.cashFringes + a.deferredFringes ? money(a.cashFringes + a.deferredFringes) : ''}
                  </td>
                </tr>
                {show && (
                  <tr key={ak + '_lines'}>
                    <td colSpan={5} style={{ padding: 0 }}>
                      <LineTable
                        lines={lines}
                        project={project}
                        locked={locked}
                        patch={patch}
                        setProject={setProject}
                        onAdd={() => onAddLine(ak)}
                        onDealPay={onDealPay}
                      />
                    </td>
                  </tr>
                )}
              </>
            );
          })}
        {(open[key] || f) && editing && <NewAccountRow category={key} project={project} setProject={setProject} />}
      </>
    );
  };

  return (
    <div>
      <div className="grid3" style={{ marginBottom: 16 }}>
        <div className="stat">
          <div className="label">Budget to raise</div>
          <div className="value">{money(ts.cashBudget)}</div>
          <div className="sub">
            incl. {money(ts.contingency)} contingency at {project.contingencyPct}%
          </div>
        </div>
        <div className="stat">
          <div className="label">Deferred (fixed IOUs)</div>
          <div className="value">{money(ts.deferredTotal)}</div>
          <div className="sub">counts toward SAG total production cost</div>
        </div>
        <div className="stat">
          <div className="label">Converted to points</div>
          <div className="value">{money(ts.pointsValue)}</div>
          <div className="sub">value people traded for the back end</div>
        </div>
      </div>
      <div className="panel">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>Top sheet</h2>
          <div className="row">
            <button
              className="btn small"
              title="The top sheet as a PDF (the browser's print dialog saves to PDF)"
              onClick={() => setPrinting('top')}
            >
              Print top sheet
            </button>
            <button
              className="btn small"
              title="Every account and line with money on it, as a PDF"
              onClick={() => setPrinting('full')}
            >
              Print full budget
            </button>
            {!empty && <BudgetExport project={project} onNote={setExportNote} />}
            <div className="bar" style={{ width: 220 }} title="up front / deferred / points">
              <i className="c" style={{ width: `${(100 * rollupCashTotal(ts.subtotal)) / total}%` }} />
              <i className="d" style={{ width: `${(100 * ts.deferredTotal) / total}%` }} />
              <i className="p" style={{ width: `${(100 * ts.pointsValue) / total}%` }} />
            </div>
            <input
              placeholder="filter lines…"
              value={filter}
              onChange={e => setFilter(e.target.value)}
              style={{ padding: '6px 9px', border: '1px solid var(--line)', borderRadius: 8 }}
            />
            {memoCount > 0 && (
              <button
                className="btn small"
                title="Blank rows, headers and list rows that carry no money become notes on the line they sit above (or the prop allowance they sit under). Nothing about the money changes."
                onClick={() => setProject(p => foldMemoLines(p))}
              >
                Fold memo lines ({memoCount})
              </button>
            )}
            <label
              className="small muted"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              title="Hide lines whose amount × rate is zero (held days, placeholders)"
            >
              <input type="checkbox" checked={hideEmpty} onChange={e => setHideEmpty(e.target.checked)} /> hide empty
            </label>
            {weeklyWageLines(rawP).length > 0 && (
              <button
                className="btn small"
                title="Rewrite weekly crew and staff wage lines as days (five to the week, rate ÷ 5, same money). SAG weekly deals and rentals are left alone."
                onClick={() => setProject(weeksToDays)}
              >
                Weeks → days ({weeklyWageLines(rawP).length})
              </button>
            )}
            <button
              className={`btn small ${editing ? 'primary' : ''}`}
              onClick={() => setEditing(e => !e)}
              title="Rename, add or remove categories and accounts"
            >
              {editing ? 'Done editing accounts' : 'Edit accounts'}
            </button>
          </div>
        </div>
        {empty && project.board.scenes.length > 0 && starter && setStarter && onStarter && (
          <div className="notice starter">
            <p>
              <b>
                Nothing in the budget yet, but the stripboard has {project.board.scenes.length} scenes
                {shootDays(project.board).length > 1 ? ` over ${shootDays(project.board).length} days` : ''}.
              </b>{' '}
              ProfitShare can draw a first budget around it: a generic indie crew with prep and wrap, the cast at SAG
              scale with their days from the board, what the tags imply, department allowances, post, insurance and
              legal. Every line says how it was sized; it's a starting place, not a quote.
            </p>
            <StarterForm
              starter={starter}
              setStarter={setStarter}
              pages={shootDays(project.board).length <= 1}
              dayLength={false}
            >
              <button className="btn primary" onClick={onStarter}>
                Draw a first budget from the board
              </button>
            </StarterForm>
          </div>
        )}
        <p className="help">
          {empty ? (
            <>
              Nothing in the budget yet. Open a category, then an account, and press <b>+ line</b>. Every line is amount
              × rate × multiplier, with fringes on top. <b>Edit accounts</b> lets you rename, add or remove categories
              and accounts.
            </>
          ) : (
            <>
              Click a category, then an account, to open its lines. Change <b>Pay</b> on a line to move it between up
              front, deferred and points; lines the Deal tab sets say so and take you there. Up front is what you have
              to raise; deferred still counts for SAG; points live only in the back end.
            </>
          )}
        </p>
        {!empty && (
          <p className="help budget-export-help">
            {BUDGET_EXPORT_HELP} <span role="status">{exportNote}</span>
          </p>
        )}
        <table>
          <thead>
            <tr>
              <th>Account</th>
              <th>Up front</th>
              <th>Deferred</th>
              <th>Points</th>
              <th>Fringes</th>
            </tr>
          </thead>
          <tbody>
            {ts.sections.map(s => (
              <>
                {catsOf(s.section).map(renderCat)}
                {editing && <NewCategoryRow section={s.section} project={project} setProject={setProject} />}
                <tr key={s.section} className="total">
                  <td>Total {SECTION_LABEL[s.section]}</td>
                  <td>{money(rollupCashTotal(s))}</td>
                  <td className="muted">{money(s.deferred + s.deferredFringes)}</td>
                  <td className="muted">{money(s.points)}</td>
                  <td className="muted">{money(s.cashFringes + s.deferredFringes)}</td>
                </tr>
              </>
            ))}
            <tr className="total">
              <td>Subtotal</td>
              <td>{money(rollupCashTotal(ts.subtotal))}</td>
              <td className="muted">{money(ts.deferredTotal)}</td>
              <td className="muted">{money(ts.pointsValue)}</td>
              <td className="muted">{money(ts.subtotal.cashFringes + ts.subtotal.deferredFringes)}</td>
            </tr>
            <tr>
              <td>
                Contingency {project.contingencyPct}%{' '}
                <input
                  type="number"
                  value={project.contingencyPct}
                  step={0.5}
                  style={{ width: 60, textAlign: 'right' }}
                  onChange={e => setProject(p => ({ ...p, contingencyPct: +e.target.value }))}
                />
              </td>
              <td>{money(ts.contingency)}</td>
              <td />
              <td />
              <td />
            </tr>
            <tr className="total hl">
              <td>Budget to raise</td>
              <td>{money(ts.cashBudget)}</td>
              <td className="muted">{money(ts.deferredTotal)}</td>
              <td className="muted">{money(ts.pointsValue)}</td>
              <td />
            </tr>
            <tr className="total">
              <td>Total production cost (SAG measures this)</td>
              <td colSpan={2}>{money(ts.totalProductionCost)}</td>
              <td />
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      <ReleaseBudget project={rawP} setProject={setProject} productionBudget={ts.cashBudget} />
      <FringesPanel project={rawP} setProject={setProject} />
      {printing === 'top' && (
        <PrintPortal title={`${project.name} · Top sheet`} onDone={() => setPrinting(null)}>
          <TopSheetReport p={project} />
        </PrintPortal>
      )}
      {printing === 'full' && (
        <PrintPortal title={`${project.name} · Budget`} onDone={() => setPrinting(null)}>
          <BudgetReport p={project} />
        </PrintPortal>
      )}
    </div>
  );
}

function NewCategoryRow({ section, project, setProject }: { section: Section; project: Project; setProject: Setter }) {
  const [num, setNum] = useState('');
  const [name, setName] = useState('');
  const taken = project.categories.some(c => c.number === num.trim());
  const add = () => {
    if (!num.trim() || taken) return;
    setProject(p => addCategory(p, num, name, section));
    setNum('');
    setName('');
  };
  return (
    <tr className="new">
      <td colSpan={5}>
        <span className="muted small">New category in {SECTION_LABEL[section]}:</span>{' '}
        <input
          className="inline"
          placeholder="e.g. 3800"
          value={num}
          onChange={e => setNum(e.target.value)}
          style={{ width: 70 }}
        />{' '}
        <input
          className="inline l"
          placeholder="name"
          value={name}
          onChange={e => setName(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && add()}
          style={{ width: 220 }}
        />{' '}
        <button className="btn small" disabled={!num.trim() || taken} onClick={add}>
          + category
        </button>
        {taken && <span className="small muted"> that number exists</span>}
      </td>
    </tr>
  );
}

function NewAccountRow({ category, project, setProject }: { category: string; project: Project; setProject: Setter }) {
  const [num, setNum] = useState('');
  const [name, setName] = useState('');
  const taken = project.accounts.some(a => a.number === num.trim());
  const add = () => {
    if (!num.trim() || taken) return;
    setProject(p => addAccount(p, category, num, name));
    setNum('');
    setName('');
  };
  return (
    <tr className="new">
      <td colSpan={5} style={{ paddingLeft: 22 }}>
        <span className="muted small">New account in {category}:</span>{' '}
        <input
          className="inline"
          placeholder={category.slice(0, 2) + '99'}
          value={num}
          onChange={e => setNum(e.target.value)}
          style={{ width: 70 }}
        />{' '}
        <input
          className="inline l"
          placeholder="name"
          value={name}
          onChange={e => setName(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && add()}
          style={{ width: 220 }}
        />{' '}
        <button className="btn small" disabled={!num.trim() || taken} onClick={add}>
          + account
        </button>
        {taken && <span className="small muted"> that number exists</span>}
      </td>
    </tr>
  );
}
