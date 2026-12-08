import { Fragment, useState } from 'react';
import type { LineItem, PayType, PremiumGroup, Project } from '../engine/types';
import { premiumGroupOf } from '../engine/deal';
import { lineFringes, lineSubtotal, removeLine, toggleLineFringe } from '../engine/budget';
import { money, PAY_LABEL } from './format';
import { FringePicker } from './FringesPanel';

const PAY: PayType[] = ['cash', 'deferred', 'points'];
const UNITS = ['-', 'DAY', 'WEEK', 'HOUR', 'ALLOW', 'ITEM', 'MONTH', 'FLAT', 'FEET', 'MILE'];

type Setter = (f: (p: Project) => Project) => void;

/** What the Deal tab calls each group of lines whose pay it sets, for the note beside a fixed pay. */
const DEAL_PAY_WHAT: Record<PremiumGroup, string> = {
  producers: 'producer fees are',
  script: 'the script purchase is',
  allowances: 'star and cast allowances are',
};

export function LineTable({
  lines,
  project,
  locked,
  patch,
  setProject,
  onAdd,
  onDealPay,
}: {
  lines: LineItem[];
  project: Project;
  locked: Set<string>;
  patch: (id: string, p: Partial<LineItem>) => void;
  setProject: Setter;
  onAdd: () => void;
  onDealPay?: (g: PremiumGroup) => void;
}) {
  const [noting, setNoting] = useState<string | null>(null);
  return (
    <table>
      {lines.length > 0 && (
        <thead>
          <tr>
            <th className="l">Description</th>
            <th>Amt</th>
            <th>Unit</th>
            <th>×</th>
            <th>Rate</th>
            <th>Subtotal</th>
            <th>Fringes</th>
            <th>Total</th>
            <th>Fringes</th>
            <th>Pay</th>
            <th />
          </tr>
        </thead>
      )}
      <tbody>
        {lines.map(l => {
          const sub = lineSubtotal(l),
            fr = lineFringes(l, project.fringes);
          const dim = l.amount === 0 || l.rate === 0;
          const byDeal = locked.has(l.id);
          const derived = /^(SPLIT:|L_scale_)/.test(l.id); // a line the deal created; it has no raw line to edit
          const note = l.notes || noting === l.id;
          // producer fees, the script purchase and star allowances are paid the way the Deal tab says, whatever the
          // line itself holds: a menu here would flip back the moment it was changed, so the pay is shown as fixed
          const dealPay = premiumGroupOf(l);
          return (
            <Fragment key={l.id}>
              <tr
                className={`line${dim ? ' dim' : ''}${note ? ' noted' : ''}`}
                title={byDeal ? 'Set by the deal (Deal tab)' : undefined}
              >
                <td>
                  {derived ? (
                    <span style={{ paddingLeft: 4 }}>
                      {l.description} <span className="tag points">deal</span>
                    </span>
                  ) : (
                    <>
                      <input
                        className="l"
                        value={l.description}
                        placeholder="description"
                        onChange={e => patch(l.id, { description: e.target.value })}
                      />
                      {byDeal && (
                        <span className="tag points" style={{ marginLeft: 4 }}>
                          deal
                        </span>
                      )}
                    </>
                  )}
                </td>
                <td className="num">
                  {derived ? (
                    l.amount
                  ) : l.daysFrom === 'board' ? (
                    <span title="Days from the stripboard: this line follows the day-out-of-days. Put rehearsal or fitting days on their own line.">
                      {l.amount} <span className="muted small">board</span>
                    </span>
                  ) : (
                    <input
                      type="number"
                      step="any"
                      value={l.amount}
                      onChange={e => patch(l.id, { amount: +e.target.value })}
                    />
                  )}
                </td>
                <td>
                  {byDeal ? (
                    l.unit
                  ) : (
                    <select value={l.unit} onChange={e => patch(l.id, { unit: e.target.value })}>
                      {(UNITS.includes(l.unit) ? UNITS : [...UNITS, l.unit]).map(u => (
                        <option key={u}>{u}</option>
                      ))}
                    </select>
                  )}
                </td>
                <td className="num">
                  {byDeal ? (
                    l.multiplier
                  ) : (
                    <input
                      type="number"
                      step="any"
                      value={l.multiplier}
                      onChange={e => patch(l.id, { multiplier: +e.target.value })}
                    />
                  )}
                </td>
                <td className="num">
                  {byDeal ? (
                    l.rate
                  ) : (
                    <input
                      type="number"
                      step="any"
                      value={l.rate}
                      onChange={e => patch(l.id, { rate: +e.target.value })}
                    />
                  )}
                </td>
                <td>{money(sub, 2)}</td>
                <td className="muted">{fr ? money(fr, 2) : ''}</td>
                <td>
                  <b>{money(sub + fr, 2)}</b>
                </td>
                <td>
                  {derived ? (
                    <span className="muted small">{l.fringes.length ? `${l.fringes.length} fr.` : 'none'}</span>
                  ) : (
                    <FringePicker
                      line={l}
                      fringes={project.fringes}
                      onToggle={id => setProject(p => toggleLineFringe(p, l.id, id))}
                    />
                  )}
                </td>
                <td>
                  {dealPay ? (
                    <span className="dealpay">
                      <span className={`tag ${l.payType}`}>{PAY_LABEL[l.payType]}</span>{' '}
                      {onDealPay ? (
                        <button
                          type="button"
                          className="btn small"
                          title={`The Deal tab sets how ${DEAL_PAY_WHAT[dealPay]} paid. Change it there.`}
                          onClick={() => onDealPay(dealPay)}
                        >
                          Set on the Deal tab
                        </button>
                      ) : (
                        <span className="muted small">Set on the Deal tab</span>
                      )}
                    </span>
                  ) : byDeal ? (
                    <span className={`tag ${l.payType}`}>{PAY_LABEL[l.payType]}</span>
                  ) : (
                    <select
                      value={l.payType}
                      onChange={e => patch(l.id, { payType: e.target.value as PayType })}
                      className={`tag ${l.payType}`}
                    >
                      {PAY.map(p => (
                        <option key={p} value={p}>
                          {PAY_LABEL[p]}
                        </option>
                      ))}
                    </select>
                  )}
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {!derived && !note && (
                    <button className="btn small" title="Add a note to this line" onClick={() => setNoting(l.id)}>
                      ✎
                    </button>
                  )}
                  {!derived && (
                    <button
                      className="btn small danger"
                      title="Remove line"
                      onClick={() => setProject(p => removeLine(p, l.id))}
                    >
                      ×
                    </button>
                  )}
                </td>
              </tr>
              {note && (
                <tr className="linenote">
                  <td colSpan={11}>
                    <textarea
                      className="note"
                      rows={Math.min(6, Math.ceil((l.notes?.length ?? 0) / 110) || 1)}
                      value={l.notes ?? ''}
                      placeholder="note: what this line covers, a list, a reminder"
                      autoFocus={noting === l.id}
                      onChange={e => patch(l.id, { notes: e.target.value || undefined })}
                      onBlur={() => setNoting(null)}
                    />
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
        <tr className="new">
          <td colSpan={11} style={{ paddingLeft: 34 }}>
            <button className="btn small" onClick={onAdd}>
              + line
            </button>
            {!lines.length && <span className="muted small"> No lines in this account.</span>}
          </td>
        </tr>
      </tbody>
    </table>
  );
}
