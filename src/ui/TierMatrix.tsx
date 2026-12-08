import type { Deal, Project, SagTierId } from '../engine/types';
import { SAG_TIERS, sagReport, sagTier } from '../engine/sag';
import { topSheet } from '../engine/budget';
import { applyDeal, withDeal } from '../engine/deal';
import { useMemo } from 'react';
import { money } from './format';
import { SagRatesNotice } from './RatesNotice';

type Set = (f: (p: Project) => Project) => void;

/** Every tier under both pay models, side by side, from the same raw budget. Clicking a cell applies that combination. */
export function TierMatrix({ raw, setProject, today }: { raw: Project; setProject: Set; today?: Date }) {
  const d = withDeal(raw).deal!;
  // the two bump columns: the budget's own rates plus a percent, so a hybrid (better than usual pay, plus the back end) sits beside the pure models
  const BUMPS = [10, 15];
  const rows = useMemo(
    () =>
      SAG_TIERS.map(t => {
        const at = (model: Deal['pay']['model'], bump = 0) => {
          const p: Project = {
            ...raw,
            sag: { ...raw.sag, targetTier: t.id },
            deal: { ...d, pay: { ...d.pay, model, rerateCast: true, crewBasis: t.id, crewBumpPct: bump } },
          };
          const e = applyDeal(p);
          const ts = topSheet(e);
          const r = sagReport(e);
          return { cash: ts.cashBudget, points: ts.pointsValue, fits: r.fits, headroom: r.headroom, cap: r.targetCap };
        };
        return {
          t,
          budgeted: at('as-budgeted'),
          bumps: BUMPS.map(b => at('as-budgeted', b)),
          scale: at('everyone-at-scale'),
        };
      }),
    [raw],
  );
  const pick = (tier: SagTierId, model: Deal['pay']['model'], bump = 0) =>
    setProject(p => {
      const q = withDeal(p);
      return {
        ...q,
        sag: { ...q.sag, targetTier: tier },
        deal: { ...q.deal!, pay: { ...q.deal!.pay, model, rerateCast: true, crewBasis: tier, crewBumpPct: bump } },
      };
    });
  const cur = (tier: SagTierId, model: Deal['pay']['model'], bump = 0) =>
    raw.sag.targetTier === tier &&
    d.pay.model === model &&
    (model === 'as-budgeted' ? (d.pay.crewBumpPct ?? 0) === bump : d.pay.crewBasis === tier);
  const cell = (
    tier: SagTierId,
    model: Deal['pay']['model'],
    x: { cash: number; points: number; fits: boolean; headroom: number; cap: number | null },
    bump = 0,
  ) => (
    <td
      key={`${model}-${bump}`}
      className={`cell ${cur(tier, model, bump) ? 'cur' : ''} ${x.fits ? 'ok' : 'over'}`}
      role="button"
      tabIndex={0}
      aria-pressed={cur(tier, model, bump)}
      aria-label={`${sagTier(tier).name}, ${model === 'as-budgeted' ? (bump ? `budget plus ${bump} percent` : 'as budgeted') : 'everyone at scale'}: ${money(x.cash)}, ${x.cap === null ? 'no cap' : x.fits ? 'fits' : 'over the cap'}`}
      onClick={() => pick(tier, model, bump)}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          pick(tier, model, bump);
        }
      }}
      title="Apply this tier and pay model (Enter or Space from the keyboard)"
    >
      <div className="big">
        {money(x.cash)}
        {cur(tier, model, bump) && (
          <span
            className="you"
            title="The cell your terms match. Every cell here re-rates the cast at its tier, so this figure can differ from the sentence above when Re-rate cast lines is off."
          >
            your film
          </span>
        )}
      </div>
      <div className="sub">
        {x.cap === null ? 'no cap' : x.fits ? `fits · ${money(x.headroom)} under` : `over by ${money(-x.headroom)}`} ·
        back end {money(x.points)}
      </div>
    </td>
  );
  return (
    <div className="panel">
      <h2>Where the film could sit</h2>
      <div className="scrollx">
        <table className="matrix" style={{ maxWidth: 1100 }}>
          <thead>
            <tr>
              <th className="l">SAG tier</th>
              <th className="l">
                As budgeted<span className="hint">crew at the rates on the lines, cast re-rated at the tier</span>
              </th>
              {BUMPS.map(b => (
                <th key={b} className="l">
                  Budget +{b}%
                  <span className="hint">every crew wage line {b}% over its budgeted rate, cast at the tier</span>
                </th>
              ))}
              <th className="l">
                Everyone at scale<span className="hint">crew and cast both at the tier's rate ÷ 8</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ t, budgeted, bumps, scale }) => (
              <tr key={t.id}>
                <td className="l">
                  <b>{t.name}</b>
                  <div className="sub">
                    ${t.dayRate}/day · cap {t.cap ? money(raw.sag.dic && t.dicCap ? t.dicCap : t.cap) : 'none'}
                    {raw.sag.dic && t.dicCap && t.cap !== t.dicCap ? ' with DIC' : ''}
                  </div>
                </td>
                {cell(t.id, 'as-budgeted', budgeted)}
                {bumps.map((x, i) => cell(t.id, 'as-budgeted', x, BUMPS[i]))}
                {cell(t.id, 'everyone-at-scale', scale)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <SagRatesNotice today={today} />
      <details className="why">
        <summary>why</summary>
        <p className="help small">
          Same budget, same premiums and non-shoot floor, only the tier and the pay model change. The +% columns are the
          hybrid: everyone paid a little better than the budget says, and everyone on the back end. The cell marked
          "your film" is where it sits now; click another to move it. "Fits" is total production cost against that
          tier's cap (with the Diversity in Casting cap when that box is on).
        </p>
      </details>
    </div>
  );
}
