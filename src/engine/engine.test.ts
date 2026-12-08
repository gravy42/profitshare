import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const fx = (f: string) => resolve(process.cwd(), 'tools/fixtures', f);
import { sampleProject, PROFIT_SHARE_PRESET_MATCH } from '../data/seed';
import budgetJson from '../data/sample-budget.json';
import { lineFringes, lineSubtotal, topSheet, setPayType, rollupCashTotal } from './budget';
const rollupCash = (ts: ReturnType<typeof topSheet>) => rollupCashTotal(ts.subtotal);
import { sagReport, rerateCast, qualifyingTier, sagTier } from './sag';
import { poolAt, waterfallReport, syncDaysFromBudget, participantPoints, totalPoints } from './waterfall';
import {
  autoDayBreaks,
  moveStrips,
  moveDay,
  dayBlocks,
  dayOfIndex,
  boardElements,
  daysFollowing,
  daysWithElements,
  dood,
  insertDayBreak,
  moveStrip,
  shootDays,
  syncCastDaysFromBoard,
  totalEighths,
  splitStrip,
  unsplitScene,
  setPartEighths,
  stripPart,
  setSceneUnit,
  firstUnitEighths,
  parkedScenes,
  parkedStart,
} from './board';
import { parseSex } from './importers/sex';
import { fdxHasTags, fdxTitle, parseFdx } from './importers/fdx';
import { parseShamelXlsx } from './importers/shamelXlsx';

const seed = sampleProject();

describe('budget engine', () => {
  // The fringe model (rate + per-line wage cap) was fitted against a real 858-line Shamel Studio export and
  // reproduced every line to the cent; that budget is private, so the shipped tests use the invented sample.
  it('matches the totals the sample generator computed independently', () => {
    const ts = topSheet(seed);
    const t = (budgetJson as any).totals;
    expect(seed.lines.length).toBe(154);
    expect(ts.subtotal.cash + ts.subtotal.cashFringes).toBeCloseTo(t.subtotal, 2);
    expect(ts.contingency).toBeCloseTo(t.contingency, 2);
    expect(ts.cashBudget).toBeCloseTo(805_475.04, 2);
    expect(ts.deferredTotal).toBe(0);
  });
  it('caps FUI and SUI at the first $7,000 of wages per line', () => {
    const dp = seed.lines.find(l => l.accountId === '2601' && l.description === 'Shoot')!;
    const wages = lineSubtotal(dp); // 12 × 35.71 × 14 = 5,999.28 (under the cap)
    expect(wages).toBeCloseTo(5_999.28, 2);
    expect(lineFringes(dp, seed.fringes)).toBeCloseTo(wages * (0.062 + 0.0145 + 0.006 + 0.062 + 0.0448 + 0.0175), 1);
    const lp = seed.lines.find(l => l.accountId === '2101' && l.description === 'Prep')!; // 20 × 35.71 × 14 = 9,998.80 (over)
    const w2 = lineSubtotal(lp);
    expect(lineFringes(lp, seed.fringes)).toBeCloseTo(
      w2 * (0.062 + 0.0145 + 0.0448 + 0.0175) + 7000 * (0.006 + 0.062),
      1,
    );
  });
  it('moves money out of the cash budget when a line becomes points, and drops a SAG tier', () => {
    let p = seed;
    for (const l of p.lines) if (PROFIT_SHARE_PRESET_MATCH(l)) p = setPayType(p, l.id, 'points');
    const ts = topSheet(p);
    expect(ts.pointsValue).toBe(105_000); // two producer fees, the script, the star allowance
    expect(ts.cashBudget).toBeCloseTo(689_975.04, 2);
    expect(sagReport(seed).qualifying.id).toBe('LBA');
    expect(sagReport(p).qualifying.id).toBe('MLB');
  });
  it('keeps deferred pay inside total production cost', () => {
    const l = seed.lines.find(x => x.accountId === '1201' && /^Fee$/.test(x.description))!;
    const p = setPayType(seed, l.id, 'deferred');
    const ts = topSheet(p);
    expect(ts.deferredTotal).toBe(40_000);
    expect(ts.totalProductionCost).toBeCloseTo(ts.cashBudget + 40_000, 2);
  });
});

describe('SAG tiers', () => {
  it('picks the cheapest tier that fits', () => {
    expect(qualifyingTier(650_000, false).id).toBe('MLB');
    expect(qualifyingTier(1_000_000, false).id).toBe('LBA');
    expect(qualifyingTier(1_000_000, true).id).toBe('MLB');
    expect(qualifyingTier(2_500_000, false).id).toBe('BASIC');
    expect(qualifyingTier(2_500_000, true).id).toBe('LBA');
    // Low Budget stops at $3,000,000 with Diversity in Casting (agreement rev. 2/1/2020), not the older $3,750,000
    expect(qualifyingTier(3_000_000, true).id).toBe('LBA');
    expect(qualifyingTier(3_000_001, true).id).toBe('BASIC');
    expect(qualifyingTier(3_500_000, true).id).toBe('BASIC');
  });
  it('Low Budget is 65% of Theatrical Basic for the same year, to the dollar', () => {
    // SAG-AFTRA 2026 Theatrical Wage Table, 7/1/2026 to 6/30/2027: day performer $1,283, weekly $4,456
    expect(sagTier('BASIC').dayRate).toBe(1283);
    expect(sagTier('BASIC').weeklyRate).toBe(4456);
    expect(Math.round(sagTier('BASIC').dayRate * 0.65)).toBe(sagTier('LBA').dayRate);
    expect(Math.round(sagTier('BASIC').weeklyRate! * 0.65)).toBe(sagTier('LBA').weeklyRate);
  });
  it('counts 33 performer days in the sample and reprices them', () => {
    const r = sagReport(seed);
    expect(r.performerDays).toBe(33); // the days the stripboard gives the cast: 11 + 10 + 3 + 3 + 2 + 2 + 2
    expect(r.castScaleCostAtTier.MLB).toBe(33 * 449);
    const p = rerateCast(seed, 'LBA');
    expect(sagReport(p).castScaleCostAtTier.LBA).toBe(33 * 834);
    const lena = p.lines.find(l => l.accountId === '1401' && l.unit === 'DAY' && l.amount === 11)!;
    expect(lena.rate).toBe(834);
    const agent = p.lines.find(l => l.accountId === '1401' && /agent fee/i.test(l.description))!;
    expect(agent.rate).toBe(11 * 834);
  });
});

describe('waterfall', () => {
  it('recoup-first pays nothing until investors recoup', () => {
    const w = { model: 'recoup-first' as const, recoupPct: 110, poolPct: 50, grossSharePct: 40, scenarios: [] };
    expect(poolAt(w, 1_000_000, 1_000_000)).toBe(0);
    expect(poolAt(w, 1_000_000, 2_100_000)).toBe(500_000);
  });
  it('off-the-gross pays from dollar one', () => {
    const w = { model: 'off-the-gross' as const, recoupPct: 120, poolPct: 50, grossSharePct: 40, scenarios: [] };
    expect(poolAt(w, 1_000_000, 500_000)).toBe(200_000);
    const rStar = 1_200_000 / 0.6;
    expect(poolAt(w, 1_000_000, rStar + 100)).toBeCloseTo(0.4 * rStar + 50, 2);
  });
  it('shares the pool by points and links cash pay', () => {
    const r = waterfallReport(seed);
    const sum = r.rows.reduce((n, row) => n + row.share, 0);
    expect(sum).toBeCloseTo(1, 6);
    const lena = r.rows.find(x => x.participant.castId === 1)!;
    expect(lena.participant.name).toBe('LENA');
    expect(lena.participant.days).toBe(11);
    expect(lena.cashPay).toBeCloseTo(11 * 449 + 15_000, 2); // scale + star allowance
    expect(seed.participants.find(x => x.id === 'p_2601_1')!.name).toBe('Ines Calderón (Director of photography)');
    const synced = syncDaysFromBudget(seed);
    expect(synced.participants.find(x => x.castId === 1)!.days).toBe(11);
  });
});

describe('board', () => {
  it('sample has 26 scenes totalling 69 6/8 pages, strips in shooting order', () => {
    expect(seed.board.scenes.length).toBe(26);
    expect(totalEighths(seed.board)).toBe(558);
    expect(seed.board.strips[0]).toEqual({ type: 'scene', sceneId: 'sc3' }); // gas station first, not scene 1
    expect(shootDays(seed.board).length).toBe(12); // ships with its day breaks placed (Oct 9), so the board opens as a schedule
  });
  it('auto day breaks respect the target and DOOD counts days', () => {
    const b = autoDayBreaks(seed.board, 48);
    const days = shootDays(b);
    expect(days.every(d => d.eighths <= 48 || d.scenes.length === 1)).toBe(true);
    expect(days.length).toBeGreaterThanOrEqual(12);
    const rows = dood(b);
    const lena = rows.find(r => r.castId === 1)!;
    expect(lena.total).toBe(days.filter(d => d.castIds.includes(1)).length);
  });
  it('moves strips and syncs cast days into the budget', () => {
    let b = insertDayBreak(seed.board, 6);
    b = moveStrip(b, 0, 3);
    expect((b.strips[2] as any).sceneId).toBe('sc3');
    const p = syncCastDaysFromBoard({ ...seed, board: autoDayBreaks(seed.board, 48) });
    const lena = p.participants.find(x => x.castId === 1)!;
    const line = p.lines.find(l => l.participantId === lena.id && l.unit === 'DAY')!;
    expect(line.amount).toBe(lena.days);
    expect(lena.days).toBeGreaterThan(8);
  });
});

describe('a scene shot over two days', () => {
  const sc = (id: string, eighths: number, cast: number[]): Scene => ({
    id,
    number: id.slice(2),
    ie: 'EXT',
    set: 'STREET',
    tod: 'NIGHT',
    pages: '',
    eighths,
    synopsis: '',
    location: '',
    scriptDay: '',
    cast: cast.map(c => ({ id: c, name: `C${c}` })),
    elements: { Animals: ['Biscuit the cat'] },
  });
  const board: Board = {
    castList: [1, 2, 8].map(id => ({ id, name: `C${id}` })),
    targetEighthsPerDay: 44,
    scenes: [sc('sc74', 3, [1, 2]), sc('sc75', 64, [1, 2, 8]), sc('sc10', 1, [1])],
    strips: [
      { type: 'scene' as const, sceneId: 'sc74' },
      { type: 'scene' as const, sceneId: 'sc75' },
      { type: 'daybreak' as const, id: 'd1' },
      { type: 'scene' as const, sceneId: 'sc10' },
    ],
  };

  it('splits the pages in half and keeps the scene whole in the script', () => {
    const b = splitStrip(board, 1);
    expect(b.strips.length).toBe(5);
    expect(b.strips[1]).toEqual({ type: 'scene', sceneId: 'sc75', eighths: 32 });
    expect(b.strips[2]).toEqual({ type: 'scene', sceneId: 'sc75', eighths: 32 });
    expect(stripPart(b, 1)).toEqual({ part: 1, parts: 2 });
    expect(stripPart(b, 2)).toEqual({ part: 2, parts: 2 });
    expect(totalEighths(b)).toBe(68);
    expect(unsplitScene(b, 'sc75')).toEqual(board);
  });

  it('counts the pages, the cast and the tags on both days once the second part is moved down', () => {
    const b = moveStrip(splitStrip(board, 1), 2, 4); // part 2 below the day break
    const days = shootDays(b);
    expect(days.map(d => d.eighths)).toEqual([35, 33]);
    expect(days[1].castIds).toEqual([1, 2, 8]);
    expect(dood(b).find(r => r.castId === 8)!.workDays).toEqual([1, 2]);
    expect(daysWithElements(b, [{ category: 'Animals', item: 'Biscuit the cat' }])).toBe(2);
    const uneven = setPartEighths(b, 1, 40);
    expect(shootDays(uneven).map(d => d.eighths)).toEqual([43, 25]);
    expect(setPartEighths(b, 1, 99).strips[1]).toEqual({ type: 'scene', sceneId: 'sc75', eighths: 64 });
  });

  it('auto day breaks weigh a part by its own pages', () => {
    const b = autoDayBreaks(
      { ...splitStrip(board, 1), strips: splitStrip(board, 1).strips.filter(x => x.type !== 'daybreak') },
      36,
    );
    expect(shootDays(b).map(d => d.eighths)).toEqual([35, 33]);
  });
});

describe('importers', () => {
  it('parses a Movie Magic .sex board (fixture written by tools/make-sample.mjs in the layout Shamel exports)', () => {
    const buf = readFileSync(fx('SaltFlat_Board.sex'));
    const b = parseSex(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    expect(b.scenes.length).toBe(26);
    expect(b.scenes.find(s => s.number === '4')!.eighths).toBe(36);
    expect(b.scenes.find(s => s.number === '4')!.cast.map(c => c.name)).toEqual(['LENA', 'JUNE', 'WAITRESS']);
    expect(b.scenes.find(s => s.number === '3')!.elements.Vehicles).toEqual(['station wagon', 'tow truck']);
    expect(b.strips.map(s => (s as any).sceneId).slice(0, 3)).toEqual(['sc3', 'sc5', 'sc20']); // board order, not script order
    expect(b.castList.find(c => c.name === 'LENA')!.id).toBe(1);
  });
  it('parses a Shamel-layout .xlsx budget and reconciles it', () => {
    const buf = readFileSync(fx('Budget_SaltFlat_Draft3.xlsx'));
    const imp = parseShamelXlsx(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    expect(imp.lines.length).toBe(154);
    expect(imp.accounts.length).toBe(seed.accounts.length);
    expect(imp.shootDays).toBe(12);
    expect(imp.reported.grandTotal).toBeCloseTo(805_475.04, 2);
    const p = { ...seed, categories: imp.categories, accounts: imp.accounts, fringes: imp.fringes, lines: imp.lines };
    expect(topSheet(p).cashBudget).toBeCloseTo(imp.reported.grandTotal!, 2);
  });
  it('parses a Final Draft file', () => {
    const xml = readFileSync(fx('sample.fdx'), 'utf8');
    const b = parseFdx(xml);
    expect(b.scenes.length).toBe(3);
    expect(b.scenes[0].ie).toBe('EXT');
    expect(b.scenes[0].eighths).toBe(2);
    expect(b.scenes[2].eighths).toBe(27);
    expect(b.scenes[2].cast.map(c => c.name).sort()).toEqual(['JUNE', 'LENA', 'WAITRESS', 'WALT']);
    expect(b.castList.map(c => c.name)).toContain('LENA');
  });
  it('reads the tags the writer made in Final Draft', () => {
    const xml = readFileSync(fx('sample.fdx'), 'utf8');
    expect(fdxHasTags(xml)).toBe(true);
    expect(fdxTitle(xml)).toBe('SALT FLAT');
    const [s1, s2, s3] = parseFdx(xml).scenes;
    expect(s1.scriptDay).toBe('1'); // D1 → 1, from the heading's tag
    expect(s1.location).toBe('Wendover, UT');
    expect(s1.elements.Vehicles).toEqual(['DEAD STATION WAGON']);
    expect(s2.elements.Props).toEqual(['THE LETTER']);
    expect(s2.elements.Animals).toEqual(['BISCUIT']);
    expect(s3.scriptDay).toBe('2');
    expect(s3.elements.Props).toEqual(['PIE & COFFEE']);
    expect(s3.elements['Background Actors']).toEqual(['6 DINER PATRONS']);
    expect(s3.cast.map(c => c.name)).toContain('WALT'); // "WALT (O.S.)" tagged in the action, never speaks
    expect(s1.cast.map(c => c.name)).toEqual(expect.arrayContaining(['LENA', 'JUNE']));
  });
});

import { parseBudgetFile } from './importers/budget';
import { blankProject, standardChartOfAccounts } from '../data/seed';
import { addAccount, addCategory, addLine, removeLine, toggleLineFringe, upsertFringe } from './budget';

const toBuf = (f: string) => {
  const b = readFileSync(fx(f));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

describe('generic budget import (Movie Magic Budgeting / Excel / CSV exports)', () => {
  it('reads an MMB-style CSV with account header rows, hourly multipliers and fringe dollars', () => {
    const imp = parseBudgetFile(toBuf('mmb-export.csv'), 'mmb-export.csv', standardChartOfAccounts());
    expect(imp.source).toBe('generic');
    expect(imp.lines).toHaveLength(7);
    expect(imp.accounts.map(a => a.number)).toEqual(['1102', '1201', '2101', '2102', '4001']);
    expect(imp.accounts.find(a => a.number === '2102')!.name).toBe('1ST ASSISTANT DIRECTOR');
    expect(imp.categories.map(c => c.number)).toEqual(['1100', '1200', '2100', '4000']);
    const ad = imp.lines.find(l => l.description === '1st AD')!;
    expect(ad.accountId).toBe('2102');
    expect(ad.amount).toBe(25);
    expect(ad.multiplier).toBe(14);
    expect(ad.rate).toBe(35.29);
    expect(ad.unit).toBe('DAY');
    // fringe dollars with no names → synthetic fringe that reproduces the amount
    const p = {
      ...blankProject({ chartOfAccounts: 'empty' }),
      categories: imp.categories,
      accounts: imp.accounts,
      fringes: imp.fringes,
      lines: imp.lines,
    };
    expect(lineFringes(ad, p.fringes)).toBeCloseTo(1259.85, 0);
    const ts = topSheet(p);
    expect(rollupCash(ts)).toBeCloseTo(224_534.26, 0);
    expect(imp.reportedTotal).toBeCloseTo(220_180.82, 2); // subtotal column, before fringes
    // the "Total" row at the bottom was not imported as a line
    expect(imp.lines.some(l => /^total$/i.test(l.description))).toBe(false);
  });
  it('reads an Excel sheet with a category column, repeated account numbers, named fringes, and skips a cover sheet', () => {
    const imp = parseBudgetFile(toBuf('generic-budget.xlsx'), 'generic-budget.xlsx', standardChartOfAccounts());
    expect(imp.lines).toHaveLength(6);
    expect(imp.accounts.find(a => a.number === '1401')!.name).toBe('PRINCIPAL CAST'); // name from the standard chart
    expect(imp.categories.find(c => c.number === '3400')!.name).toBe('LOCATIONS');
    const dp = imp.lines.find(l => l.description === 'DP')!;
    expect(dp.fringes).toEqual(['FICA1', 'FICA2', 'FUI', 'SUI (CA)', 'WC (CA)', 'PAYROLL FEE']);
    expect(dp.multiplier).toBe(1);
    expect(imp.warnings).toEqual([]);
  });
  it('still routes a Shamel workbook to the Shamel importer', () => {
    const imp = parseBudgetFile(toBuf('Budget_SaltFlat_Draft3.xlsx'), 'Budget_SaltFlat_Draft3.xlsx');
    expect(imp.source).toBe('shamel');
    expect(imp.lines).toHaveLength(154);
  });
});

describe('building a budget from scratch', () => {
  it('starts with the standard chart of accounts and no money', () => {
    const p = blankProject({ name: 'Test', shootDays: 12 });
    expect(p.categories.length).toBe(32);
    expect(p.accounts.length).toBe(274);
    expect(p.lines).toEqual([]);
    expect(topSheet(p).cashBudget).toBe(0);
  });
  it('adds categories, accounts, lines and fringes and rolls them up', () => {
    let p = blankProject({ chartOfAccounts: 'empty' });
    p = addCategory(p, '2600', 'CAMERA');
    p = addAccount(p, '2600', '2601', 'DP');
    const r = addLine(p, '2601', { description: 'DP', amount: 20, unit: 'DAY', rate: 494 });
    p = r.project;
    p = upsertFringe(p, { id: 'FLAT10', name: 'Flat 10', rate: 0.1, cap: null });
    p = toggleLineFringe(p, r.line.id, 'FLAT10');
    const ts = topSheet(p);
    expect(ts.subtotal.cash).toBe(9880);
    expect(ts.subtotal.cashFringes).toBe(988);
    expect(ts.sections[1].categories[0].category.name).toBe('CAMERA');
    p = removeLine(p, r.line.id);
    expect(topSheet(p).cashBudget).toBe(0);
  });
});

import { fitDayBreaks, clearDayBreaks } from './board';
describe('fit day breaks', () => {
  it('splits into exactly the shoot days with the lightest possible heaviest day', () => {
    const bare = clearDayBreaks(seed.board);
    const b = fitDayBreaks(bare, 12);
    const days = shootDays(b);
    expect(days.length).toBe(12);
    const heaviest = Math.max(...days.map(d => d.eighths));
    expect(heaviest).toBeLessThanOrEqual(60); // 7 4/8 pages; greedy-at-6 needed 16 days
    expect(b.strips.filter(s => s.type === 'scene').map(s => (s as any).sceneId)).toEqual(
      bare.strips.map(s => (s as any).sceneId),
    );
    expect(b.strips.filter(s => s.type === 'scene').map(s => (s as any).sceneId)).toEqual(
      seed.board.strips.filter(s => s.type === 'scene').map(s => (s as any).sceneId),
    );
  });
});

import { everyoneAtScale, isPayrollLine, isSagPerformerLine } from './sag';
describe('everyone at scale (the Sing Sing model)', () => {
  it('prices every wage line hourly off the 8-hour scale with overtime, gives producers wage lines, moves premiums to points', () => {
    const p = everyoneAtScale(seed, 'MLB', { premiums: 'points' }); // 12-hour days: crew 14 paid hours, cast 15
    const hourly = 56.13; // 449 / 8
    for (const l of p.lines.filter(l => isPayrollLine(l) && l.unit === 'DAY')) {
      expect(l.rate).toBe(hourly);
      expect([14, 15, 18]).toContain(l.multiplier);
    }
    const dp = p.lines.find(l => l.accountId === '2601' && l.description === 'Shoot')!;
    expect(lineSubtotal(dp) / dp.amount).toBeCloseTo(785.82, 1); // a 12-hour crew day
    const lena = p.lines.find(l => l.accountId === '1401' && l.unit === 'DAY' && l.amount === 11)!;
    expect(lena.multiplier).toBe(15);
    expect(lineSubtotal(lena) / 11).toBeCloseTo(841.95, 1); // a 12-hour SAG day
    const agent = p.lines.find(l => l.accountId === '1401' && /agent fee/i.test(l.description))!;
    expect(agent.rate).toBeCloseTo(lineSubtotal(lena), 2);
    const prod = p.lines.filter(l => l.accountId === '1201' && isPayrollLine(l));
    expect(prod).toHaveLength(2);
    expect(prod[0].amount).toBe(52);
    expect(prod[0].rate).toBe(hourly);
    expect(prod[0].multiplier).toBe(14);
    expect(p.participants.find(x => x.id === 'p_producer_1')!.days).toBe(52);
    expect(p.lines.filter(l => /^Fee$/.test(l.description)).every(l => l.payType === 'points')).toBe(true);
    expect(topSheet(p).pointsValue).toBe(105_000);
  });
  it('can delete the premiums instead', () => {
    const p = everyoneAtScale(seed, 'MLB', { premiums: 'delete' });
    expect(p.lines.some(l => /ALLOWANCE$/.test(l.description))).toBe(false);
    expect(topSheet(p).pointsValue).toBe(0);
  });
});

import { setDayHours, PAID_HOURS } from './budget';
describe('10- and 12-hour days', () => {
  it('swaps paid-hours multipliers for crew and cast and round-trips', () => {
    const scale = everyoneAtScale(seed, 'MLB', { premiums: 'points' });
    const ten = setDayHours(scale, 10);
    const dp = ten.lines.find(l => l.accountId === '2601' && l.description === 'Shoot')!;
    expect(dp.multiplier).toBe(PAID_HOURS[10].day);
    expect(lineSubtotal(dp) / dp.amount).toBeCloseTo(617.43, 1); // 449 + 2 hours at 1.5x
    const lena = ten.lines.find(l => l.accountId === '1401' && l.unit === 'DAY' && l.amount === 11)!;
    expect(lena.multiplier).toBe(11);
    expect(topSheet(ten).cashBudget).toBeLessThan(topSheet(scale).cashBudget);
    // a raw hourly budget gets cheaper with fewer hours and comes back exactly
    const raw = setDayHours(seed, 10);
    expect(raw.lines.find(l => l.accountId === '2601' && l.description === 'Shoot')!.multiplier).toBe(11);
    expect(topSheet(raw).cashBudget).toBeLessThan(topSheet(seed).cashBudget);
    expect(topSheet(setDayHours(raw, 12)).cashBudget).toBeCloseTo(topSheet(seed).cashBudget, 2);
  });
});

describe('crew on a different scale than cast', () => {
  it('prices crew and producers at the chosen 8-hour rate while cast stay at the tier', () => {
    const p = everyoneAtScale(seed, 'LBA', { premiums: 'points', crewDayRate: 449 });
    const dp = p.lines.find(l => l.accountId === '2601' && l.description === 'Shoot')!;
    expect(dp.rate).toBe(56.13);
    const lena = p.lines.find(l => l.accountId === '1401' && l.unit === 'DAY' && l.amount === 11)!;
    expect(lena.rate).toBe(104.25); // 834 / 8
    const prod = p.lines.find(l => l.accountId === '1201' && isPayrollLine(l))!;
    expect(prod.rate).toBe(56.13);
  });
});

import { floorNonShootDays } from './sag';
describe('prep / wrap / post days at a cash floor', () => {
  it('splits non-shoot days into a floor line and a back-end balance, keeps days and points, lowers cash', () => {
    const scale = everyoneAtScale(seed, 'LBA', { premiums: 'points' });
    const p = floorNonShootDays(scale, { cashHourly: 16.9, rest: 'points' });
    const prep = p.lines.find(l => l.accountId === '2601' && /^Prep \(cash floor\)/.test(l.description))!;
    expect(prep.rate).toBe(16.9);
    expect(prep.amount).toBe(8);
    expect(prep.participantId).toBeTruthy();
    const bal = p.lines.find(l => l.accountId === '2601' && /Prep balance/.test(l.description))!;
    expect(bal.rate).toBeCloseTo(104.25 - 16.9, 2);
    expect(bal.payType).toBe('points');
    expect(bal.participantId).toBeUndefined();
    const shoot = p.lines.find(l => l.accountId === '2601' && l.description === 'Shoot')!;
    expect(shoot.rate).toBe(104.25); // shoot days untouched
    const prod = p.lines.filter(l => l.accountId === '1201' && isPayrollLine(l) && l.payType === 'cash');
    expect(prod.map(l => l.amount)).toEqual([12, 40, 12, 40]); // shoot at scale, 40 prep/post at the floor
    expect(topSheet(p).cashBudget).toBeLessThan(topSheet(scale).cashBudget);
    expect(syncDaysFromBudget(p).participants.find(x => x.id === 'p_producer_1')!.days).toBe(52); // days unchanged
    expect(floorNonShootDays(p, { cashHourly: 16.9, rest: 'points' }).lines.length).toBe(p.lines.length); // idempotent
  });
});

import { recoupableBudget } from './waterfall';
describe('non-recoupable financing', () => {
  it('shrinks what investors recoup, so the pool flips sooner', () => {
    const half = { ...seed, waterfall: { ...seed.waterfall, nonRecoupable: 400_000 } };
    expect(recoupableBudget(half)).toBeCloseTo(topSheet(seed).cashBudget - 400_000, 2);
    const a = waterfallReport(seed),
      b = waterfallReport(half);
    expect(b.pools[1]).toBeGreaterThan(a.pools[1]); // at $3M, more reaches the crew when less has to be recouped
  });
});

import { applyDeal, withDeal, dealControlledIds } from './deal';
describe('the deal layer', () => {
  it('is the identity for a project with default terms', () => {
    const p = withDeal(seed);
    const e = applyDeal(p);
    expect(topSheet(e).cashBudget).toBeCloseTo(topSheet(seed).cashBudget, 2);
    expect(dealControlledIds(p, e).size).toBe(0);
  });
  it('reproduces everyone-at-scale + premiums + floor from terms, and never touches the raw lines', () => {
    const p = withDeal(seed);
    // the Deal tab's "producer days" writes the figure onto every producer; a single producer can then be changed on the points schedule
    const terms = {
      ...p,
      dayHours: 10 as const,
      participants: p.participants.map(x => (x.id.startsWith('p_producer') ? { ...x, days: 30 } : x)),
      deal: {
        ...p.deal!,
        pay: {
          ...p.deal!.pay,
          model: 'everyone-at-scale' as const,
          crewBasis: 'MLB' as const,
          premiums: { producers: 'points' as const, script: 'points' as const, allowances: 'delete' as const },
        },
        producers: { count: 1, days: 30 },
        nonShoot: { enabled: true, cashHourly: 16.9, rest: 'points' as const },
      },
    };
    const e = applyDeal(terms);
    // by hand, in the same order
    let h = setDayHours({ ...p, dayHours: 12 }, 10);
    const prods = h.participants.filter(x => x.id.startsWith('p_producer'));
    h = {
      ...h,
      participants: [...h.participants.filter(x => !x.id.startsWith('p_producer')), { ...prods[0], days: 30 }],
    };
    h = everyoneAtScale(h, 'MLB', { premiums: 'keep', producerDays: 30, crewDayRate: 449 });
    h = {
      ...h,
      lines: h.lines.flatMap(l =>
        /ALLOWANCE$/.test(l.description)
          ? []
          : (l.accountId === '1201' && /^Fee$/.test(l.description)) ||
              (l.accountId === '1102' && /script purchase/i.test(l.description))
            ? [{ ...l, payType: 'points' as const }]
            : [l],
      ),
    };
    h = floorNonShootDays(h, { cashHourly: 16.9, rest: 'points' });
    expect(topSheet(e).cashBudget).toBeCloseTo(topSheet(h).cashBudget, 2);
    expect(
      e.lines.filter(l => l.accountId === '1201' && isPayrollLine(l) && l.payType === 'cash').map(l => l.amount),
    ).toEqual([12, 18]); // one producer: 12 shoot + 18 floored
    expect(terms.lines).toEqual(seed.lines); // raw untouched
    expect(dealControlledIds(terms, e).size).toBeGreaterThan(20);
  });
  it('fills missing terms on an old project file', () => {
    const { deal, ...old } = withDeal(seed);
    const p = withDeal(old as any);
    expect(p.deal!.pay.model).toBe('as-budgeted');
    expect(p.deal!.producers.days).toBe(seed.shootDays + 40);
  });
});

import { parseScreenplayText, parseScreenplayLines, linesFromText } from './importers/screenplay';
import { linesFromPdfItems } from './importers/pdfScript';

describe('screenplay importers', () => {
  const fountain = readFileSync(resolve(__dirname, '../../tools/fixtures/SaltFlat_Script.fountain'), 'utf8');

  it('reads a Fountain script: title, scenes, time of day, eighths, speaking and named cast', () => {
    const r = parseScreenplayText(fountain);
    expect(r.title).toBe('SALT FLAT');
    expect(r.pages).toBe(3);
    expect(r.board.scenes).toHaveLength(9);
    const [s1, , s3, s4, , , s7, s8] = r.board.scenes;
    expect(s1).toMatchObject({ ie: 'EXT', set: 'DESERT HIGHWAY', tod: 'DAWN', pages: '1' });
    expect(s1.cast.map(c => c.name).sort()).toEqual(['JUNE', 'LENA']);
    expect(s3.cast.map(c => c.name)).toContain('THE MECHANIC');
    expect(s4.set).toBe('GAS STATION DINER');
    expect(s7.cast.map(c => c.name)).toEqual(['LENA']); // silent: named in action in Title Case
    expect(s8.cast.map(c => c.name).sort()).toEqual(['JUNE', 'WALT']); // WALT (CONT'D) folds into WALT
    expect(r.board.castList.map(c => c.name)).toEqual(['JUNE', 'LENA', 'WALT', 'THE MECHANIC', 'WAITRESS', 'KID']); // most scenes first
    const eighths = r.board.scenes.reduce((t, s) => t + s.eighths, 0);
    expect(eighths).toBeGreaterThanOrEqual(20);
    expect(eighths).toBeLessThanOrEqual(28); // about 3 pages
    expect(s1.synopsis).toMatch(/^Two sisters push/);
    expect(r.board.strips).toHaveLength(9);
  });

  it('handles Fountain forcing, scene numbers, INT./EXT., dual dialogue and shouted action', () => {
    const r = parseScreenplayText(`
.FLASHBACK - THE KITCHEN #4A#

Mother stirs a pot.

12 INT./EXT. CAR - MOVING - NIGHT 12

THE CAR SWERVES OFF THE ROAD AND ROLLS TWICE.

@McCLANE
Yippee.

DEL ^
Same.

RAY/EVE
Together.

CUT TO:

ext. salt flat - day

Nothing.
`);
    const [a, b, c] = r.board.scenes;
    expect(a).toMatchObject({ ie: 'INT', set: 'FLASHBACK - THE KITCHEN', number: '4A' });
    expect(b).toMatchObject({ ie: 'I/E', set: 'CAR - MOVING', tod: 'NIGHT', number: '12' });
    expect(b.cast.map(x => x.name).sort()).toEqual(['DEL', 'EVE', 'MCCLANE', 'RAY']);
    expect(b.synopsis).toMatch(/^THE CAR SWERVES/);
    expect(c).toMatchObject({ ie: 'EXT', set: 'SALT FLAT', tod: 'DAY' });
  });

  it('reads pdftotext-style indented text and form-feed page breaks', () => {
    const text = [
      '                                                            1.',
      '',
      'INT. ROOM - DAY',
      '',
      'A man, BOB, waits.',
      '',
      '                       BOB',
      '           Well.',
      '',
      '                       ANN (V.O.)',
      '           Hi.',
      '\f                                                            2.',
      '',
      'EXT. YARD - LATER',
      '',
      'Bob leaves. NOT A CUE.',
      '',
    ].join('\n');
    const r = parseScreenplayText(text);
    expect(r.board.scenes).toHaveLength(2);
    expect(r.board.scenes[0].cast.map(c => c.name)).toEqual(['BOB', 'ANN']);
    expect(r.board.scenes[1].cast.map(c => c.name)).toEqual(['BOB']);
    expect(r.board.scenes[1]).toMatchObject({ tod: 'LATER', pages: '2' });
    const m = parseScreenplayText(
      ['INT. A - DAY', '', 'Go.', '', '                       McCLANE', '           Yippee.', ''].join('\n') +
        '\n'.repeat(60),
    );
    expect(m.board.scenes[0].cast.map(c => c.name)).toEqual(['MCCLANE']);
    expect(linesFromText(text).lines.filter(l => l.text).length).toBeGreaterThan(8);
  });

  it('reads text copied out of a PDF: no indents, no blank lines, page numbers top and bottom', () => {
    const page = (n: number, body: string[]) => [`${n}.`, ...body, `${n}.`];
    const text = [
      'SALT FLAT',
      'Written by',
      'Somebody',
      'FADE IN:',
      'EXT. DESERT HIGHWAY - DAWN',
      'LENA (34) steers. JUNE (26) pushes the wagon from the back, sweating.',
      'JUNE',
      "That's it. That's the whole plan.",
      'LENA',
      'The plan was Reno.',
      'Lena looks at the horizon like it owes her money, then kicks the tire.',
      'ON CARD: SHE WAITED AT THE WINDOW.',
      'KNOCK, KNOCK, KNOCK!',
      'Nobody answers the door of the wagon.',
      ...page(2, [
        'INT. STATION WAGON - CONTINUOUS',
        'June finds a letter. A photo of Walt falls out of it onto the seat.',
        'JUNE',
        'Lena.',
        'LENA (O.S.)',
        'Not now.',
        '(MORE)',
      ]),
      ...page(3, [
        "LENA (CONT'D)",
        'Really not now.',
        'TEN MINUTES LATER',
        'June puts it back exactly where it was in the glovebox.',
        'EXT. GAS STATION - DAY',
        'The wagon on a flatbed. WALT wipes his hands on a rag.',
        'WALT',
        'Transmission.',
        'EVERYONE',
        'No!',
      ]),
    ].join('\n');
    const r = parseScreenplayText(text);
    expect(r.title).toBe('SALT FLAT');
    expect(r.pages).toBe(3);
    expect(r.board.scenes.map(s => s.pages)).toEqual(['1', '2-3', '3']);
    expect(r.board.scenes[0].cast.map(c => c.name)).toEqual(['JUNE', 'LENA']); // KNOCK, KNOCK, KNOCK! is not a cue
    expect(r.board.scenes[1].cast.map(c => c.name)).toEqual(['JUNE', 'LENA']); // "a photo of Walt" is a mention, not Walt
    expect(r.board.scenes[2].cast.map(c => c.name)).toEqual(['WALT']); // EVERYONE is not a part
    expect(r.board.scenes[2].synopsis).toMatch(/^The wagon on a flatbed/);
    expect(r.board.scenes[1].synopsis).toMatch(/^June finds a letter/);
  });

  it('turns positioned PDF text into lines with page labels, indents and blank-line gaps', () => {
    const P = (items: [number, number, string][]) => ({
      items: items.map(([x, y, s]) => ({ x, y, w: s.length * 7.2, s })),
      height: 792,
    });
    const pages = [
      P([
        [540, 740, '1.'],
        [108, 700, 'INT. ROOM - DAY'],
        [108, 676, 'A room. '],
        [160, 676, 'BOB waits.'],
        [266, 640, 'BOB'],
        [180, 628, 'Well.'],
        [108, 100, 'The end of the page.'],
      ]),
      P([
        [540, 740, '2.'],
        [108, 700, 'EXT. YARD - DAY'],
        [108, 676, 'Bob leaves.'],
      ]),
    ];
    const lines = linesFromPdfItems(pages);
    expect(lines.map(l => l.text)).toEqual([
      '1.',
      '',
      'INT. ROOM - DAY',
      '',
      'A room. BOB waits.',
      '',
      'BOB',
      'Well.',
      '',
      'The end of the page.',
      '2.',
      '',
      'EXT. YARD - DAY',
      '',
      'Bob leaves.',
    ]);
    expect(lines[6]).toMatchObject({ indent: 266, page: '1' });
    expect(lines[12].page).toBe('2');
    const r = parseScreenplayLines(lines, { cueIndent: 90 });
    expect(r.board.scenes.map(s => s.set)).toEqual(['ROOM', 'YARD']);
    expect(r.board.scenes[0].cast.map(c => c.name)).toEqual(['BOB']);
    expect(r.board.scenes[0].eighths).toBe(8);
    expect(r.board.scenes[1].cast.map(c => c.name)).toEqual(['BOB']);
  });
});

import { autoTag, addElement, removeElement, addCast, autoTagBoard, namedAnimals, renameElement } from './breakdown';

describe('breakdown tagger', () => {
  it('reads a first pass of tags off the scene text, from action only', () => {
    const scene: any = {
      id: 'sc1',
      set: "MARA'S CAR (DRIVING)",
      synopsis: '',
      cast: [{ id: 1, name: 'MARA' }],
      elements: {},
      text: [
        'MARA QUILL (41) rides her long board past her beat-up little green car. BISCUIT, an orange tabby cat, watches.',
        "Mara's cell phone RINGS. A TEXT MESSAGE from COLIN stares back at her. No purse.",
        'She trips on nothing and almost face-plants on the floor.',
        '                    MARA',
        '          I miss my truck and my dog.',
        'ON CARD: NOBODY ASKED THE SURVEYOR.',
        'CLASSIC JAZZ blasts.',
      ].join('\n'),
    };
    const e = autoTag(scene, ['MARA', 'COLIN']);
    expect(e.Vehicles).toEqual(['Little green car']); // "mara's car" from the heading folds into it
    expect(e.Vehicles.join()).not.toMatch(/truck/); // dialogue is not on set
    expect(e.Animals).toEqual(['Orange tabby cat']);
    expect(e.Props).toEqual(['Long board', 'Cell phone']); // not the CARD in the insert
    expect(e.Props.join()).not.toMatch(/purse/); // "No purse" is a negation
    expect(e.Sound).toEqual(['Rings']);
    expect(e['Visual Effects']).toEqual(expect.arrayContaining(['On card insert', 'phone screen: text message']));
    expect(e.Stunts).toEqual(['She trips on nothing and almost face-plants on the floor']);
    expect(e.Music).toEqual(['Classic jazz']);
    expect(e['Special Equipment']).toEqual(['car mount / process trailer']);
    expect(e['Background Actors'] ?? []).not.toContain('nobody asked the surveyor');
  });
  it('learns a named animal from its introduction and tags every scene whose action has it', () => {
    const sc = (id: string, text: string): any => ({
      id,
      number: id,
      ie: 'INT',
      set: 'ROOM',
      tod: 'DAY',
      pages: '1',
      eighths: 8,
      synopsis: '',
      location: '',
      scriptDay: '',
      cast: [{ id: 1, name: 'MARA' }],
      elements: {},
      text,
    });
    const board: any = {
      castList: [{ id: 1, name: 'MARA' }],
      strips: [],
      targetEighthsPerDay: 44,
      scenes: [
        sc('1', 'BISCUIT, a handsome orange tabby cat stares out one of the front windows. Mara waves.'),
        sc('2', 'Biscuit sits on the dryer and watches Mara fold.'),
        sc('3', "Mara fills Biscuit's bowl. She is alone.\n                    MARA\n          How's Biscuit?"),
        sc('4', 'Mara and Biscuit come into the kitchen. The cat hops onto the counter.'),
        sc('5', 'PETE (40s) walks in with a DOG on a leash.'),
      ],
    };
    expect([...namedAnimals(board)]).toEqual([['BISCUIT', 'cat']]);
    const b = autoTagBoard(board);
    expect(b.scenes[0].elements.Animals).toEqual(['Biscuit the cat']); // the introduction, not "Orange tabby cat" as well
    expect(b.scenes[1].elements.Animals).toEqual(['Biscuit the cat']); // no animal word in the line at all
    expect(b.scenes[2].elements.Animals).toBeUndefined(); // his bowl and a line of dialogue: the cat is not on set
    expect(b.scenes[3].elements.Animals).toEqual(['Biscuit the cat']); // "the cat" folds into him
    expect(b.scenes[4].elements.Animals).toEqual(['Dog']); // an unnamed animal still tags on its own
  });
  it('keeps hand-made tags across auto-tag, and edits chips and cast', () => {
    const board: any = {
      castList: [{ id: 1, name: 'MARA' }],
      scenes: [
        {
          id: 'sc1',
          number: '1',
          ie: 'INT',
          set: 'ROOM',
          tod: 'DAY',
          pages: '1',
          eighths: 8,
          synopsis: '',
          location: '',
          scriptDay: '',
          cast: [{ id: 1, name: 'MARA' }],
          elements: { Props: ['hero mug'] },
          text: 'Mara drinks coffee from a mug.',
        },
      ],
      strips: [{ type: 'scene', sceneId: 'sc1' }],
      targetEighthsPerDay: 44,
    };
    const b1 = autoTagBoard(board);
    expect(b1.scenes[0].elements.Props).toContain('hero mug');
    const b2 = addElement(b1, 'sc1', 'Wardrobe', ' robe ');
    expect(b2.scenes[0].elements.Wardrobe).toEqual(['robe']);
    const b3 = removeElement(b2, 'sc1', 'Wardrobe', 'robe');
    expect(b3.scenes[0].elements.Wardrobe).toBeUndefined();
    const b4 = addCast(b3, 'sc1', 'biscuit');
    expect(b4.castList.map(c => c.name)).toEqual(['MARA', 'BISCUIT']);
    expect(b4.scenes[0].cast.map(c => c.id)).toEqual([1, 2]);
  });
});

import {
  renumberCast,
  castOrderByScenes,
  castOrderByAppearance,
  dropCastMember,
  unusedCast,
  adoptBoardDays,
} from './board';

describe('cast numbering', () => {
  const mk = () => {
    const r = parseScreenplayText(
      readFileSync(resolve(__dirname, '../../tools/fixtures/SaltFlat_Script.fountain'), 'utf8'),
    );
    const p: any = {
      ...sampleProject(),
      board: r.board,
      participants: [
        {
          id: 'p_cast_3',
          name: 'WALT',
          role: 'x',
          group: 'cast',
          tierId: 'cast',
          days: 0,
          bonusMultiplier: 1,
          castId: 3,
        },
      ],
    };
    return p;
  };
  it('orders by scene count or by first appearance, and renumbers scenes and participants together', () => {
    const p = mk();
    expect(castOrderByScenes(p.board).slice(0, 3)).toEqual([1, 2, 3]);
    const byAppear = castOrderByAppearance(p.board);
    const names = (q: any) => q.board.castList.map((c: any) => `${c.id} ${c.name}`);
    const q = renumberCast(p, byAppear);
    expect(names(q)).toEqual(['1 JUNE', '2 LENA', '3 THE MECHANIC', '4 WAITRESS', '5 KID', '6 WALT']);
    expect(q.participants[0].castId).toBe(6); // Walt's participant follows him
    const walt = q.board.scenes[7].cast.find((c: any) => c.name === 'WALT');
    expect(walt?.id).toBe(6);
    const r = renumberCast(q, [6]); // Walt to #1, everyone else shifts
    expect(names(r).slice(0, 2)).toEqual(['1 WALT', '2 JUNE']);
    expect(r.participants[0].castId).toBe(1);
  });
});

import { setParticipantDays } from './sag';

describe('editing days under the deal', () => {
  it('a days edit on the points schedule survives everyone-at-scale by moving the wage lines', () => {
    const base = withDeal(sampleProject());
    const p0 = { ...base, deal: { ...base.deal!, pay: { ...base.deal!.pay, model: 'everyone-at-scale' as const } } };
    const eff0 = applyDeal(p0);
    const director = eff0.participants.find(x => x.id.startsWith('p_1301'))!;
    expect(director.days).toBeGreaterThan(0);
    const p1 = setParticipantDays(p0, director.id, director.days + 20);
    const eff1 = applyDeal(p1);
    expect(eff1.participants.find(x => x.id === director.id)!.days).toBe(director.days + 20);
    const linked = p1.lines.filter(l => l.participantId === director.id && (l.unit === 'DAY' || l.unit === 'WEEK'));
    expect(linked.reduce((n, l) => n + (l.unit === 'WEEK' ? l.amount * 5 : l.amount), 0)).toBe(director.days + 20);
    // a participant with no wage lines just takes the number
    const p2 = setParticipantDays(p0, 'p_producer_1', 33);
    expect(p2.participants.find(x => x.id === 'p_producer_1')!.days).toBe(33);
    expect(applyDeal(p2).participants.find(x => x.id === 'p_producer_1')!.days).toBe(33);
  });
});

describe('days and wage lines agree under every deal', () => {
  it('as budgeted: a days edit on the schedule reprices the wage line, and a line edit shows on the schedule', () => {
    const p0 = withDeal(sampleProject());
    const upm = applyDeal(p0).participants.find(x => /Line producer/i.test(x.name))!;
    const before = topSheet(applyDeal(p0)).cashBudget;
    const p1 = setParticipantDays(p0, upm.id, upm.days + 10);
    expect(applyDeal(p1).participants.find(x => x.id === upm.id)!.days).toBe(upm.days + 10);
    expect(topSheet(applyDeal(p1)).cashBudget).toBeGreaterThan(before);
    // edit the line instead: the schedule follows
    const line = p0.lines.find(l => l.participantId === upm.id && (l.unit === 'DAY' || l.unit === 'WEEK'))!;
    const p2 = { ...p0, lines: p0.lines.map(l => (l.id === line.id ? { ...l, amount: l.amount + 2 } : l)) };
    expect(applyDeal(p2).participants.find(x => x.id === upm.id)!.days).toBe(
      upm.days + (line.unit === 'WEEK' ? 10 : 2),
    );
  });
});

import { weeksToDays, weeklyWageLines } from './sag';

describe('weeks to days', () => {
  it('rewrites weekly crew wage lines as five days at rate ÷ 5, same money, and leaves SAG weeklies and rentals alone', () => {
    const p = withDeal(sampleProject());
    const before = topSheet(p).cashBudget;
    const n = weeklyWageLines(p).length;
    expect(n).toBeGreaterThan(0);
    const q = weeksToDays(p);
    expect(weeklyWageLines(q)).toHaveLength(0);
    expect(topSheet(q).cashBudget).toBeCloseTo(before, 0);
    expect(
      q.lines
        .filter(l => l.unit === 'WEEK')
        .every(
          l =>
            !l.fringes.some(f => /FICA/i.test(f)) || /allowance/i.test(l.description) || l.accountId.startsWith('14'),
        ),
    ).toBe(true);
    const memo = weeksToDays({
      ...p,
      lines: [
        ...p.lines,
        {
          ...p.lines[0],
          id: 'memo',
          description: '2nd AD Weekly Rate: $1,558.90',
          amount: 0,
          rate: 0,
          unit: '-',
          fringes: [],
        },
      ],
    }).lines.find(l => l.id === 'memo')!;
    expect(memo.description).toBe('2nd AD Day Rate: $311.78');
    expect(applyDeal(q).participants.map(x => x.days)).toEqual(applyDeal(p).participants.map(x => x.days)); // days unchanged
  });
});

import { addPosition, suggestAccount } from './positions';

describe('positions', () => {
  it('suggests an account from the title and hires a person into a wage line plus the schedule', () => {
    const p = withDeal(sampleProject());
    expect(suggestAccount(p, 'Intimacy Coordinator')).toMatchObject({ number: '1503', exists: false });
    expect(suggestAccount(p, 'Stunt Coordinator')).toMatchObject({ number: '1501' });
    expect(suggestAccount(p, 'Studio Teacher')).toMatchObject({ number: '2112' });
    const before = topSheet(applyDeal(p)).cashBudget;
    const { project: q, participant } = addPosition(p, {
      title: 'Stunt Coordinator',
      accountId: '1501',
      days: 3,
      note: '(skateboarding)',
    });
    const line = q.lines.find(l => l.participantId === participant.id)!;
    expect(line).toMatchObject({
      accountId: '1501',
      unit: 'DAY',
      amount: 3,
      description: 'Stunt Coordinator (skateboarding)',
    });
    expect(line.fringes.length).toBeGreaterThan(0);
    expect(q.accounts.some(a => a.number === '1501')).toBe(true);
    expect(q.categories.some(c => c.number === '1500')).toBe(true);
    expect(applyDeal(q).participants.find(x => x.id === participant.id)!.days).toBe(3);
    expect(topSheet(applyDeal(q)).cashBudget).toBeGreaterThan(before);
  });
  it('a position that follows cast takes its days from the board and keeps them on a push', () => {
    const p = withDeal(sampleProject());
    const b = fitDayBreaks(p.board, 12);
    const p1 = { ...p, board: b };
    const kid = b.castList.find(c => c.name === 'KID')!,
      waitress = b.castList.find(c => c.name === 'WAITRESS')!;
    const { project: q, participant } = addPosition(p1, {
      title: 'Studio Teacher',
      accountId: '2112',
      days: 0,
      followsCastIds: [kid.id, waitress.id],
    });
    const expected = shootDays(b).filter(d => d.castIds.includes(kid.id) || d.castIds.includes(waitress.id)).length;
    expect(participant.days).toBe(expected);
    expect(q.lines.find(l => l.participantId === participant.id)!.description).toMatch(/days with KID, WAITRESS/);
    // move the board and push: the teacher's days follow
    const moved = { ...q, board: fitDayBreaks(q.board, 4) };
    const synced = syncCastDaysFromBoard(moved);
    const now = shootDays(moved.board).filter(
      d => d.castIds.includes(kid.id) || d.castIds.includes(waitress.id),
    ).length;
    expect(synced.participants.find(x => x.id === participant.id)!.days).toBe(now);
    expect(synced.lines.find(l => l.participantId === participant.id)!.amount).toBe(now);
  });
  it('a position can follow a tag on the board: a picture-car wrangler on every day with the station wagon', () => {
    const p = withDeal(sampleProject());
    const b = fitDayBreaks(p.board, 12);
    const tags = boardElements(b);
    expect(tags.find(t => t.category === 'Vehicles' && t.item === 'station wagon')!.scenes).toBe(5);
    const wagon = { category: 'Vehicles', item: 'Station Wagon' }; // case doesn't matter
    const expected = shootDays(b).filter(d =>
      d.scenes.some(s => (s.elements.Vehicles ?? []).includes('station wagon')),
    ).length;
    expect(expected).toBeGreaterThan(0);
    expect(daysWithElements(b, [wagon])).toBe(expected);
    const { project: q, participant } = addPosition(
      { ...p, board: b },
      { title: 'Picture Car Wrangler', accountId: '2107', days: 0, followsElements: [wagon] },
    );
    expect(participant.days).toBe(expected);
    expect(participant.followsElements).toEqual([wagon]);
    expect(q.lines.find(l => l.participantId === participant.id)!.description).toMatch(/days with Station Wagon/);
    const moved = { ...q, board: fitDayBreaks(q.board, 5) };
    const synced = syncCastDaysFromBoard(moved);
    expect(synced.participants.find(x => x.id === participant.id)!.days).toBe(daysWithElements(moved.board, [wagon]));
    // cast and tags together: any day either brings them in
    const kid = b.castList.find(c => c.name === 'KID')!;
    expect(daysFollowing(b, { followsCastIds: [kid.id], followsElements: [wagon] })).toBe(
      shootDays(b).filter(
        d => d.castIds.includes(kid.id) || d.scenes.some(s => (s.elements.Vehicles ?? []).includes('station wagon')),
      ).length,
    );
  });
});

import { unbakeDerived } from './deal';

describe('projects saved before the deal layer', () => {
  it('drops baked scale lines and floor splits, restoring the split line with the days it shows', () => {
    const p = withDeal(sampleProject());
    const l0 = p.lines.find(l => l.unit === 'DAY' && /prep/i.test(l.description) && l.fringes.length)!;
    const baked = {
      ...p,
      lines: [
        ...p.lines.filter(l => l.id !== l0.id),
        { ...l0, id: `SPLIT:${l0.id}:cash`, description: `${l0.description} (cash floor)`, amount: 7, rate: 16.9 },
        {
          ...l0,
          id: `SPLIT:${l0.id}:rest`,
          description: `${l0.description} balance to back end`,
          payType: 'points' as const,
          participantId: undefined,
        },
        {
          ...l0,
          id: 'L_scale_prod_1',
          accountId: '1201',
          description: 'Producer #1: scale, shoot',
          participantId: 'p_producer_1',
        },
        {
          ...l0,
          id: 'SPLIT:L_scale_prod_1:cash',
          accountId: '1201',
          description: 'Producer #1: scale, prep / post (cash floor)',
          participantId: 'p_producer_1',
        },
        {
          ...l0,
          id: 'SPLIT:L_scale_prod_1:rest',
          accountId: '1201',
          description: 'Producer #1: scale balance to back end',
          payType: 'points' as const,
          participantId: undefined,
        },
      ],
    };
    const q = unbakeDerived(baked);
    expect(q.lines.some(l => /^(SPLIT:|L_scale_)/.test(l.id))).toBe(false);
    const back = q.lines.find(l => l.id === l0.id)!;
    expect(back).toMatchObject({ amount: 7, description: l0.description });
    expect(withDeal(baked).lines.some(l => /^(SPLIT:|L_scale_)/.test(l.id))).toBe(false); // withDeal does it on load
    expect(unbakeDerived(p)).toBe(p); // a clean project is untouched
  });
});

import { foldMemoLines, isMemoLine, memoLines } from './budget';
import type { Board, LineItem, Project, Scene, Strip } from './types';
describe('memo lines', () => {
  const line = (
    id: string,
    accountId: string,
    description: string,
    amount = 0,
    rate = 0,
    extra: Partial<LineItem> = {},
  ): LineItem => ({
    id,
    accountId,
    description,
    amount,
    unit: rate ? 'DAY' : '-',
    rate,
    multiplier: 1,
    fringes: [],
    tags: [],
    payType: 'cash',
    ...extra,
  });
  const p = {
    ...blankProject(),
    lines: [
      line('h', '1403', 'CAST #7: FRANK'),
      line('b', '1403', ''),
      line('s', '1403', 'Shoot', 2, 1283),
      line('hold', '1403', 'Hold', 0, 1283),
      line('a', '2411', 'ALLOWANCE', 4, 1250),
      line('l', '2411', 'LIST'),
      line('p1', '2411', 'phone', 10),
      line('p2', '2411', 'typewriter', 4),
      line('ot', '2111', 'OT', 0, 0, { fringes: ['FICA1'] }),
      line('m1', '1101', 'Right Fees'),
      line('m2', '1101', 'Copyright Fees'),
    ],
  } as Project;
  it('tells memo rows from zero-day placeholders', () => {
    expect(memoLines(p).map(l => l.id)).toEqual(['h', 'b', 'l', 'p1', 'p2', 'm1', 'm2']);
    expect(isMemoLine(p.lines.find(l => l.id === 'hold')!)).toBe(false); // has a rate: days can be typed in
    expect(isMemoLine(p.lines.find(l => l.id === 'ot')!)).toBe(false); // carries fringes
  });
  it('folds them into notes on the lines they belong to, same money', () => {
    const f = foldMemoLines(p);
    const by = Object.fromEntries(f.lines.map(l => [l.id, l]));
    expect(f.lines.map(l => l.id)).toEqual(['s', 'hold', 'a', 'ot', 'm1']);
    expect(by.s.notes).toBe('CAST #7: FRANK'); // a header goes on the line below it
    expect(by.a.notes).toBe('phone ×10, typewriter ×4'); // a list under its allowance, LIST and the blank dropped
    expect(by.m1.notes).toBe('Copyright Fees'); // an account of pure memo keeps one line
    expect(topSheet(f).cashBudget).toBe(topSheet(p).cashBudget);
    expect(foldMemoLines(p, '2411').lines.map(l => l.id)).toEqual(['h', 'b', 's', 'hold', 'a', 'ot', 'm1', 'm2']);
  });
});

import { mergeScriptIntoBoard } from './importers/merge';
import { syncFollowersFromBoard } from './board';
describe('script into an existing board', () => {
  it('keeps the schedule and the tags, adds text, cast and a first pass of tags, matched by scene number', () => {
    const script = autoTagBoard(
      parseScreenplayText(readFileSync(resolve(__dirname, '../../tools/fixtures/SaltFlat_Script.fountain'), 'utf8'))
        .board,
    );
    // a board someone scheduled by hand (a .sex export): no text, its own tags, cast numbered its own way, day breaks in place
    const plain = parseScreenplayText(
      readFileSync(resolve(__dirname, '../../tools/fixtures/SaltFlat_Script.fountain'), 'utf8'),
    ).board;
    const board = fitDayBreaks(
      {
        ...plain,
        castList: [
          { id: 1, name: 'LENA' },
          { id: 2, name: 'WALT' },
        ],
        scenes: plain.scenes.map(s => ({
          ...s,
          text: undefined,
          cast: s.cast
            .filter(c => /LENA|WALT/.test(c.name))
            .map(c => ({ name: c.name, id: c.name === 'LENA' ? 1 : 2 })),
          elements: { Props: ['hero mug'] },
          location: 'Wendover, UT',
        })),
        strips: [...plain.strips].reverse(),
      },
      3,
    );
    const before = shootDays(board).length;
    const { board: m, report } = mergeScriptIntoBoard(board, script);
    expect(report.matched).toBe(plain.scenes.length);
    expect(report.unmatched).toEqual([]);
    expect(report.headingMismatch).toEqual([]);
    expect(shootDays(m).length).toBe(before); // day breaks untouched
    expect(m.strips.map(s => (s.type === 'scene' ? s.sceneId : 'db'))).toEqual(
      board.strips.map(s => (s.type === 'scene' ? s.sceneId : 'db')),
    );
    expect(m.scenes.every(s => s.text && s.location === 'Wendover, UT')).toBe(true);
    expect(m.scenes.every(s => s.elements.Props?.includes('hero mug'))).toBe(true); // hand-made tags stay
    expect(report.tagsAdded).toBeGreaterThan(20);
    expect(m.castList.find(c => c.name === 'LENA')!.id).toBe(1); // cast numbers stay
    expect(m.castList.find(c => c.name === 'WALT')!.id).toBe(2);
    expect(report.newCast).toContain('JUNE'); // the script's other people join the list after the existing ones
    expect(m.castList.find(c => c.name === 'JUNE')!.id).toBeGreaterThan(2);
    const sc1 = m.scenes.find(s => s.number === '1')!;
    expect(sc1.cast.map(c => c.name)).toEqual(expect.arrayContaining(['LENA', 'JUNE']));
    expect(sc1.elements.Vehicles).toBeDefined();
  });
  it('recounts only the positions that follow tags after the board changes', () => {
    const base = withDeal(sampleProject());
    const { project: p, participant: wr } = addPosition(base, {
      title: 'Picture Car Wrangler',
      accountId: '2107',
      days: 0,
      followsElements: [{ category: 'Vehicles', item: 'station wagon' }],
    });
    expect(wr.days).toBeGreaterThan(0);
    const stripped = { ...p, board: { ...p.board, scenes: p.board.scenes.map(s => ({ ...s, elements: {} })) } };
    const { project: q, changed } = syncFollowersFromBoard(stripped);
    expect(changed).toEqual([`Picture Car Wrangler ${wr.days} → 0`]);
    expect(q.participants.find(x => x.name === 'Picture Car Wrangler')!.days).toBe(0);
    expect(q.participants.filter(x => x.castId != null).map(x => x.days)).toEqual(
      p.participants.filter(x => x.castId != null).map(x => x.days),
    ); // cast-linked people untouched
    expect(syncFollowersFromBoard(p).changed).toEqual([]);
  });
  it("reports scenes only one side has, and appends the script's extras at the end", () => {
    const script = parseScreenplayText(
      readFileSync(resolve(__dirname, '../../tools/fixtures/SaltFlat_Script.fountain'), 'utf8'),
    ).board;
    const board = {
      ...script,
      scenes: script.scenes.slice(0, 5).map(s => ({ ...s, text: undefined })),
      strips: script.strips.slice(0, 5),
    };
    const { board: m, report } = mergeScriptIntoBoard(board, script);
    expect(report.matched).toBe(5);
    expect(report.added.length).toBe(script.scenes.length - 5);
    expect(m.scenes.length).toBe(script.scenes.length);
    expect(m.strips.slice(-report.added.length).every(s => s.type === 'scene')).toBe(true);
  });
});

import { californiaCredit, defaultIncentives, federalCredit, incentiveReport, withIncentives } from './incentives';
describe('incentives', () => {
  // the sample film is under the programs' $1M floor; triple its rates so it qualifies
  const base = (() => {
    const s = withDeal(sampleProject());
    return { ...s, lines: s.lines.map(l => ({ ...l, rate: l.rate * 3 })) };
  })();
  const on = (p: Project, ca = true, fed = false): Project => {
    const d = defaultIncentives(p);
    return { ...p, incentives: { ...d, ca: { ...d.ca, enabled: ca }, federal: { ...d.federal, enabled: fed } } };
  };
  it('the California credit is 35% of below-the-line cash spend, less the cost of getting it, and comes off what investors put in', () => {
    const p = on(applyDeal(base));
    const inc = withIncentives(p);
    const r = californiaCredit(p, inc);
    expect(inc.ca.excludedCategories).toEqual(expect.arrayContaining(['1100', '1200', '1300', '1400']));
    expect(inc.ca.excludedCategories).not.toContain('1500'); // stunts qualify
    expect(r.eligible).toBe(true);
    expect(californiaCredit(applyDeal(withDeal(sampleProject())), inc).net).toBe(0); // under $1M: nothing, and a note says why
    expect(r.qualifiedNonWage).toBeGreaterThan(0);
    expect(r.parts[0].amount).toBeCloseTo(r.qualified * 0.35, 2);
    expect(r.gross).toBeCloseTo(r.qualified * 0.35, 2); // no uplifts by default
    const costs = r.costs.reduce((n, x) => n + x.amount, 0);
    expect(r.net).toBeCloseTo(r.gross - costs, 2);
    expect(r.costs.map(c => c.label)).toEqual(
      expect.arrayContaining([expect.stringMatching(/90¢/), expect.stringMatching(/bridge/), 'CPA audit']),
    );
    expect(recoupableBudget(p)).toBeCloseTo(recoupableBudget(base) - r.net, 0);
    expect(recoupableBudget({ ...p, incentives: { ...inc, ca: { ...inc.ca, enabled: false } } })).toBeCloseTo(
      recoupableBudget(base),
      0,
    );
    // no ATL wages in the base: turning the writer's category back on adds it
    const more = californiaCredit(p, {
      ...inc,
      ca: { ...inc.ca, excludedCategories: inc.ca.excludedCategories.filter(c => c !== '1300') },
    });
    expect(more.qualified).toBeGreaterThan(r.qualified);
  });
  it('uplifts and the refund election', () => {
    const p = on(applyDeal(base));
    const inc = withIncentives(p);
    const zone = californiaCredit(p, {
      ...inc,
      ca: { ...inc.ca, outOfZonePct: 100, localHirePct: 50, trainees: 2, monetize: 'refund', bridge: false },
    });
    expect(zone.parts.map(x => x.label)).toEqual([
      expect.stringMatching(/35%/),
      expect.stringMatching(/outside the LA zone/),
      expect.stringMatching(/local hire/),
      expect.stringMatching(/2 Career Pathways trainees/),
    ]);
    expect(zone.parts[1].amount).toBeCloseTo(zone.qualified * 0.05, 2);
    expect(zone.parts[2].amount).toBeCloseTo((zone.qualifiedWages + zone.qualifiedFringes) * 0.5 * 0.1, 2);
    expect(zone.parts[3].amount).toBeCloseTo(zone.qualified * 0.01, 2);
    expect(zone.costs.find(c => /refund/.test(c.label))!.amount).toBeCloseTo(zone.gross * 0.05, 2);
    expect(zone.costs.some(c => /bridge/.test(c.label))).toBe(false);
  });
  it('the federal bill: 20% of labor plus 5% independent, above the line in or out', () => {
    const p = on(applyDeal(base), false, true);
    const inc = withIncentives(p);
    const all = federalCredit(p, inc);
    expect(all.gross).toBeCloseTo(all.qualified * 0.25, 2);
    const btl = federalCredit(p, { ...inc, federal: { ...inc.federal, includeAtl: false } });
    expect(btl.qualified).toBeLessThan(all.qualified);
    const r = incentiveReport(p);
    expect(r.total).toBeCloseTo(all.net, 2);
    expect(r.duringProduction).toBe(0); // not bridged by default
    expect(r.afterDelivery).toBeCloseTo(all.net, 2);
  });
  it('picks the application window for the start date: a March 2027 shoot applies in January', () => {
    const p = on(applyDeal(base));
    const r = incentiveReport({ ...p, incentives: { ...withIncentives(p), startDate: '2027-03-01' } });
    expect(r.window?.apply).toBe('Jan 11–13, 2027');
    expect(r.window?.startBy).toBe('2027-08-21');
    expect(r.federalDateOk).toBe(true);
    const late = incentiveReport({ ...p, incentives: { ...withIncentives(p), startDate: '2027-02-01' } });
    expect(late.window).toBeNull(); // the Jan letter comes after Feb 1; the Aug 2026 window is closed
    expect(incentiveReport({ ...p, incentives: { ...withIncentives(p), startDate: '2026-12-01' } }).federalDateOk).toBe(
      false,
    );
  });
  it('perks come off too, and an untouched project has none of this', () => {
    const p = on(applyDeal(base), false, false);
    const r = incentiveReport({
      ...p,
      incentives: { ...withIncentives(p), perks: { 'state-locations': 12_000, 'hotel-tax': 0 } },
    });
    expect(r.perks.length).toBe(2);
    expect(r.total).toBe(12_000);
    expect(r.duringProduction).toBe(12_000);
    expect(incentiveReport(applyDeal(base)).total).toBe(0);
    expect(recoupableBudget(applyDeal(base))).toBe(recoupableBudget(base));
  });
});

describe('removing a character from the cast list', () => {
  const base = (): Project => {
    const p = sampleProject();
    const b = p.board;
    const cast = [
      { id: 1, name: 'A' },
      { id: 2, name: 'B' },
      { id: 3, name: 'GHOST' },
    ];
    const scenes: Scene[] = [
      {
        id: 's1',
        number: '1',
        ie: 'INT',
        set: 'X',
        tod: 'DAY',
        pages: '1',
        eighths: 8,
        synopsis: '',
        location: '',
        scriptDay: '',
        cast: [cast[0], cast[1]],
        elements: {},
      },
      {
        id: 's2',
        number: '2',
        ie: 'INT',
        set: 'Y',
        tod: 'DAY',
        pages: '2',
        eighths: 8,
        synopsis: '',
        location: '',
        scriptDay: '',
        cast: [cast[1]],
        elements: {},
      },
    ];
    return {
      ...p,
      board: {
        ...b,
        castList: cast,
        scenes,
        strips: [
          { type: 'scene', sceneId: 's1' },
          { type: 'scene', sceneId: 's2' },
        ],
      },
      participants: [
        { id: 'pa', name: 'A', role: 'cast', group: 'cast', tierId: 'cast', days: 1, bonusMultiplier: 1, castId: 1 },
        { id: 'pb', name: 'B', role: 'cast', group: 'cast', tierId: 'cast', days: 2, bonusMultiplier: 1, castId: 2 },
        {
          id: 'pt',
          name: 'Teacher',
          role: 'crew',
          group: 'crew',
          tierId: 'crew',
          days: 0,
          bonusMultiplier: 1,
          followsCastIds: [2, 3],
        },
      ],
    };
  };
  it('lists the cast nobody tagged', () => {
    expect(unusedCast(base().board)).toEqual([3]);
  });
  it('drops an unused name without touching anyone else', () => {
    const p = dropCastMember(base(), 3);
    expect(p.board.castList.map(c => c.id)).toEqual([1, 2]);
    expect(p.participants.find(x => x.id === 'pt')!.followsCastIds).toEqual([2]);
    expect(p.participants.find(x => x.id === 'pb')!.castId).toBe(2);
  });
  it('untags scenes and unlinks the participant when a tagged character goes', () => {
    const p = dropCastMember(base(), 2);
    expect(p.board.scenes.map(s => s.cast.map(c => c.id))).toEqual([[1], []]);
    expect(p.participants.find(x => x.id === 'pb')!.castId).toBeUndefined();
    expect(p.participants.find(x => x.id === 'pt')!.followsCastIds).toEqual([3]);
    expect(dropCastMember(p, 99)).toBe(p);
  });
  it('renumbering carries followers along', () => {
    const p = renumberCast(base(), [3, 2, 1]);
    expect(p.participants.find(x => x.id === 'pt')!.followsCastIds).toEqual([2, 1]);
  });
});

describe('the board owns shoot days; rehearsal and fitting days live on their own line', () => {
  const fx = (): Project => {
    const p = sampleProject();
    const cast = [
      { id: 1, name: 'A' },
      { id: 2, name: 'B' },
    ];
    const sc = (id: string, who: typeof cast): Scene => ({
      id,
      number: id,
      ie: 'INT',
      set: 'X',
      tod: 'DAY',
      pages: '1',
      eighths: 8,
      synopsis: '',
      location: '',
      scriptDay: '',
      cast: who,
      elements: {},
    });
    const board: Board = {
      ...p.board,
      castList: cast,
      scenes: [sc('s1', cast), sc('s2', [cast[1]]), sc('s3', [cast[1]])],
      strips: [
        { type: 'scene', sceneId: 's1' },
        { type: 'daybreak', id: 'd1' },
        { type: 'scene', sceneId: 's2' },
        { type: 'daybreak', id: 'd2' },
        { type: 'scene', sceneId: 's3' },
      ],
    };
    const wage = { unit: 'DAY', rate: 100, multiplier: 10, fringes: ['FICA1'], tags: [], payType: 'cash' as const };
    return {
      ...p,
      board,
      participants: [
        { id: 'pa', name: 'A', role: 'cast', group: 'cast', tierId: 'cast', days: 3, bonusMultiplier: 1, castId: 1 },
        { id: 'pb', name: 'B', role: 'cast', group: 'cast', tierId: 'cast', days: 5, bonusMultiplier: 1, castId: 2 },
        {
          id: 'pt',
          name: 'Teacher',
          role: 'crew',
          group: 'crew',
          tierId: 'crew',
          days: 9,
          bonusMultiplier: 1,
          followsCastIds: [1],
        },
        { id: 'pc', name: 'Gaffer', role: 'crew', group: 'crew', tierId: 'crew', days: 20, bonusMultiplier: 1 },
      ],
      lines: [
        {
          id: 'a1',
          accountId: '1402',
          description: 'Shoot | Rehearsal | Fitting',
          amount: 3,
          participantId: 'pa',
          ...wage,
        },
        {
          id: 'b1',
          accountId: '1402',
          description: 'Shoot | Rehearsal | Fitting',
          amount: 5,
          participantId: 'pb',
          ...wage,
        },
        {
          id: 'b2',
          accountId: '1402',
          description: 'Agent fee',
          amount: 1,
          unit: 'ALLOW',
          rate: 500,
          multiplier: 0.1,
          fringes: [],
          tags: [],
          payType: 'cash',
          participantId: 'pb',
        },
        { id: 't1', accountId: '2005', description: 'Studio teacher', amount: 9, participantId: 'pt', ...wage },
        { id: 'g1', accountId: '2701', description: 'Shoot', amount: 20, participantId: 'pc', ...wage },
      ],
    };
  };
  it('splits the combined line so the budget total is unchanged, then the board drives the shoot line', () => {
    const p = syncCastDaysFromBoard(adoptBoardDays(fx()));
    const L = (id: string) => p.lines.find(l => l.id === id)!;
    expect(L('a1')).toMatchObject({ description: 'Shoot', amount: 1, daysFrom: 'board' }); // A works day 1 only
    expect(L('a1_rf')).toMatchObject({ description: 'Rehearsal | Fitting', amount: 2 }); // 3 budgeted - 1 on the board
    expect(L('b1')).toMatchObject({ description: 'Shoot', amount: 3, daysFrom: 'board' });
    expect(L('b1_rf').amount).toBe(2);
    expect(p.lines.map(l => l.id)).toEqual(['a1', 'a1_rf', 'b1', 'b1_rf', 'b2', 't1', 'g1']);
    expect(L('b2').amount).toBe(1);
    // points days = shoot + rehearsal, so nobody loses points at migration
    expect(p.participants.find(x => x.id === 'pa')!.days).toBe(3);
    expect(p.participants.find(x => x.id === 'pb')!.days).toBe(5);
    // the follower's single line is board-owned and recounted; the gaffer is nobody's business
    expect(L('t1')).toMatchObject({ amount: 1, daysFrom: 'board' });
    expect(p.participants.find(x => x.id === 'pt')!.days).toBe(1);
    expect(L('g1').amount).toBe(20);
    expect(p.participants.find(x => x.id === 'pc')!.days).toBe(20);
  });
  it('is idempotent and follows later board edits without touching the rehearsal line', () => {
    const p1 = syncCastDaysFromBoard(adoptBoardDays(fx()));
    expect(adoptBoardDays(p1)).toBe(p1);
    expect(syncCastDaysFromBoard(p1)).toBe(p1);
    // tag A into scene 3 (day 3): shoot 1 -> 2, rehearsal stays 2, points days 3 -> 4
    const b = p1.board;
    const scenes = b.scenes.map(s => (s.id === 's3' ? { ...s, cast: [...s.cast, { id: 1, name: 'A' }] } : s));
    const p2 = syncCastDaysFromBoard({ ...p1, board: { ...b, scenes } });
    expect(p2.lines.find(l => l.id === 'a1')!.amount).toBe(2);
    expect(p2.lines.find(l => l.id === 'a1_rf')!.amount).toBe(2);
    expect(p2.participants.find(x => x.id === 'pa')!.days).toBe(4);
    expect(p2.participants.find(x => x.id === 'pt')!.days).toBe(2);
    // editing the rehearsal line by hand is respected on the next sync
    const p3 = syncCastDaysFromBoard({ ...p2, lines: p2.lines.map(l => (l.id === 'a1_rf' ? { ...l, amount: 0 } : l)) });
    expect(p3.participants.find(x => x.id === 'pa')!.days).toBe(2);
  });
  it('a plain Shoot line is adopted without a split', () => {
    const f = fx();
    f.lines = f.lines.map(l => (l.id === 'a1' ? { ...l, description: 'Shoot' } : l));
    const p = syncCastDaysFromBoard(adoptBoardDays(f));
    expect(p.lines.filter(l => l.participantId === 'pa').map(l => l.id)).toEqual(['a1']);
    expect(p.lines.find(l => l.id === 'a1')).toMatchObject({ amount: 1, daysFrom: 'board' });
    expect(p.participants.find(x => x.id === 'pa')!.days).toBe(1);
  });
});

describe('moving several strips, and whole days', () => {
  const S = (id: string): Strip => ({ type: 'scene', sceneId: id });
  const D = (id: string): Strip => ({ type: 'daybreak', id });
  const ids = (b: Board) => b.strips.map(s => (s.type === 'scene' ? s.sceneId : `|${s.id}`)).join(' ');
  const base = (): Board => ({
    ...sampleProject().board,
    scenes: [],
    castList: [],
    strips: [S('a'), S('b'), D('d1'), S('c'), S('d'), D('d2'), S('e'), S('f')],
  }); // 3 days: ab | cd | ef
  it('carries a block in order to the drop point', () => {
    expect(ids(moveStrips(base(), [0, 3], 7))).toBe('b |d1 d |d2 e a c f'); // a and c land before f
    expect(ids(moveStrips(base(), [6, 7], 0))).toBe('e f a b |d1 c d |d2'); // to the top
    expect(ids(moveStrips(base(), [1, 3], 8))).toBe('a |d1 d |d2 e f b c'); // append
    const same = base();
    expect(moveStrips(same, [3, 4], 4)).toBe(same); // dropped on itself: no-op
    expect(ids(moveStrips(base(), [1], 4))).toBe(ids(moveStrip(base(), 1, 4))); // one strip = moveStrip
  });
  it('splits the board into day blocks', () => {
    expect(dayBlocks(base()).map(b => b.length)).toEqual([3, 3, 2]);
    expect(dayBlocks({ ...base(), strips: [S('a'), D('d1')] }).map(b => b.length)).toEqual([2]);
    expect(dayOfIndex(base(), 0)).toBe(1);
    expect(dayOfIndex(base(), 3)).toBe(2);
    expect(dayOfIndex(base(), 7)).toBe(3);
  });
  it('lifts a day and drops it as another day number, keeping one break between days', () => {
    expect(ids(moveDay(base(), 3, 1))).toBe('e f |d2 a b |d1 c d'); // last day to the top takes the break day 2 no longer needs
    expect(ids(moveDay(base(), 1, 3))).toBe('c d |d2 e f |d1 a b'); // first day to the end: carries d1 along as the new middle break
    expect(ids(moveDay(base(), 1, 2))).toBe('c d |d2 a b |d1 e f'); // each day keeps its own break
    expect(dayBlocks(moveDay(base(), 3, 1)).length).toBe(3);
    const b = base();
    expect(moveDay(b, 2, 2)).toBe(b);
    expect(moveDay(b, 0, 2)).toBe(b);
    expect(moveDay(b, 1, 4)).toBe(b);
  });
  it('leaves the scenes parked off the first unit in the tail when the last day moves', () => {
    const parked: Board = {
      ...base(),
      scenes: [{ ...sampleProject().board.scenes[0], id: 'p', unit: 'vfx' }],
      strips: [...base().strips, S('p')],
    };
    expect(ids(moveDay(parked, 3, 1))).toBe('e f |d2 a b |d1 c d p');
    expect(ids(moveDay(parked, 1, 3))).toBe('c d |d2 e f |d1 a b p');
  });
});

import { usHolidays, shootDates, newEvent, stampBoardDates, toIcs, monthRange } from './calendar';
import type { Calendar } from './types';
describe('calendar', () => {
  const board: Board = {
    castList: [],
    scenes: [
      {
        id: 's1',
        number: '1',
        ie: 'INT',
        set: 'A',
        tod: 'DAY',
        pages: '1',
        eighths: 8,
        synopsis: '',
        location: 'LA',
        cast: [],
        elements: {},
      },
    ],
    strips: [
      { type: 'scene', sceneId: 's1' },
      { type: 'daybreak', id: 'd1' },
      { type: 'scene', sceneId: 's1' },
      { type: 'daybreak', id: 'd2' },
      { type: 'scene', sceneId: 's1' },
      { type: 'daybreak', id: 'd3' },
      { type: 'scene', sceneId: 's1' },
    ],
    targetEighthsPerDay: 40,
  } as any;
  const cal = (over: Partial<Calendar> = {}): Calendar => ({
    from: '2026-11',
    to: '2027-07',
    dayOne: '2026-11-25',
    workDays: [1, 2, 3, 4, 5],
    skipHolidays: true,
    events: [],
    ...over,
  });
  it('knows the 2026 holidays a crew takes off', () => {
    const h = new Map(usHolidays(2026).map(x => [x.label, x.date]));
    expect(h.get('Thanksgiving')).toBe('2026-11-26');
    expect(h.get('Christmas Day')).toBe('2026-12-25');
    expect(h.get("New Year's Day")).toBe('2026-01-01');
    expect(new Map(usHolidays(2027).map(x => [x.label, x.date])).get('Independence Day')).toBe('2027-07-05'); // the 4th is a Sunday
  });
  it('lands shoot days on work dates, skipping weekends and holidays', () => {
    // Wed Nov 25 2026 → Day 1; Thu 26 and Fri 27 are Thanksgiving; weekend; Mon Nov 30 → Day 2; Tue Dec 1 → Day 3; Wed Dec 2 → Day 4
    const d = shootDates(board, cal());
    expect([...d.values()]).toEqual(['2026-11-25', '2026-11-30', '2026-12-01', '2026-12-02']);
  });
  it('a company day off pushes the schedule, a pinned day break wins', () => {
    const d = shootDates(board, cal({ events: [newEvent('2026-11-30', 'dark day', 'off')] }));
    expect(d.get(2)).toBe('2026-12-01');
    const pinned = {
      ...board,
      strips: board.strips.map(s => (s.type === 'daybreak' && s.id === 'd2' ? { ...s, date: '2026-12-10' } : s)),
    };
    const d2 = shootDates(pinned, cal());
    expect(d2.get(2)).toBe('2026-12-10');
    expect(d2.get(3)).toBe('2026-12-11');
  });
  it('places days by hand: a pinned shoot event wins, and without a Day 1 the rest stay unplaced', () => {
    const byHand = cal({ dayOne: undefined, events: [newEvent('2027-03-29', 'Shoot Day 2', 'shoot', undefined, 2)] });
    const d = shootDates(board, byHand);
    expect([...d.entries()]).toEqual([[2, '2027-03-29']]);
    // with a Day 1 too, the walk skips the hand-placed date
    const mixed = cal({ dayOne: '2027-03-26', events: [newEvent('2027-03-29', 'Shoot Day 3', 'shoot', undefined, 3)] });
    const d2 = shootDates(board, mixed);
    expect(d2.get(1)).toBe('2027-03-26');
    expect(d2.get(2)).toBe('2027-03-30');
    expect(d2.get(3)).toBe('2027-03-29');
    expect(d2.get(4)).toBe('2027-03-31');
    expect(monthRange('', '')).toEqual([]);
  });
  it('stamps the computed dates onto the day breaks and writes an .ics', () => {
    const p = stampBoardDates({ ...sampleProject(), board, calendar: cal() } as any);
    expect(p.board.strips.filter(s => s.type === 'daybreak').map((s: any) => s.date)).toEqual([
      '2026-11-25',
      '2026-11-30',
      '2026-12-01',
    ]);
    const ics = toIcs(p);
    expect(ics).toContain('DTSTART;VALUE=DATE:20261125');
    expect((ics.match(/BEGIN:VEVENT/g) || []).length).toBe(4);
  });
});

import {
  storyDayBreakdown,
  characterBreakdown,
  departmentBreakdown,
  sceneItems,
  trackElement,
  itemsIn,
  elementCategories,
} from './breakdowns';
describe('breakdowns', () => {
  const sc = (id: string, day: string, cast: number[], els: Record<string, string[]> = {}): Scene => ({
    id,
    number: id.slice(2),
    ie: 'INT',
    set: 'X',
    tod: 'DAY',
    pages: '1',
    eighths: 8,
    synopsis: '',
    location: 'LA',
    scriptDay: day,
    cast: cast.map(c => ({ id: c, name: `C${c}` })),
    elements: els,
  });
  const board: Board = {
    castList: [
      { id: 1, name: 'MARA' },
      { id: 2, name: 'PETE' },
    ],
    scenes: [
      sc('sc1', '1', [1], { Animals: ['Biscuit the cat'], Wardrobe: ['hoodie'] }),
      sc('sc2', '12', [1, 2], { Animals: ['biscuit the cat'] }),
      sc('sc3', '12', [2]),
    ],
    strips: [
      { type: 'scene', sceneId: 'sc1' },
      { type: 'scene', sceneId: 'sc2' },
      { type: 'daybreak', id: 'd1' },
      { type: 'scene', sceneId: 'sc3' },
    ],
    targetEighthsPerDay: 40,
  } as any;
  it('shows the story days a shoot day touches and flags the jump', () => {
    const s = storyDayBreakdown(board);
    expect(s[0].storyDays).toEqual(['1', '12']);
    expect(s[1].storyDays).toEqual(['12']);
    const c = characterBreakdown(board);
    expect(c.find(x => x.name === 'MARA')!.jumps).toBe(1);
    expect(c.find(x => x.name === 'PETE')!.days.length).toBe(2);
  });
  it('lays a department out by day and tracks one element across the schedule', () => {
    expect(departmentBreakdown(board, 'Wardrobe')[0].items.map(x => x.item)).toEqual(['hoodie']);
    const t = trackElement(board, 'Animals', 'Biscuit the cat');
    expect(t.length).toBe(1);
    expect(t[0].scenes.map(s => s.number)).toEqual(['1', '2']);
    expect(t[0].eighths).toBe(16);
    expect(t[0].cast).toEqual(['MARA', 'PETE']);
    expect(itemsIn(board, 'Animals')).toEqual([{ item: 'Biscuit the cat', scenes: 2 }]);
    expect(elementCategories(board)[0]).toBe('Animals');
  });
});

import { projections, compStats, newComp, adoptProjectionsAsScenarios, withPitch } from './pitch';
describe('pitch', () => {
  it('runs three cases through the deal waterfall and can hand them to the Points tab', () => {
    const base = withPitch(sampleProject());
    const p: Project = {
      ...base,
      pitch: {
        ...base.pitch!,
        feePct: 20,
        revenue: [
          { id: 'a', source: 'dom', low: 100000, mid: 1000000, high: 5000000 },
          { id: 'b', source: 'intl', low: 0, mid: 250000, high: 1000000 },
        ],
      },
    };
    const pr = projections(p);
    expect(pr.mid.gross).toBe(1250000);
    expect(pr.mid.fees).toBe(250000);
    expect(pr.mid.net).toBe(1000000);
    expect(pr.mid.investors + pr.mid.pool).toBeCloseTo(1000000, 2);
    expect(pr.high.multiple).toBeGreaterThan(pr.low.multiple);
    expect(adoptProjectionsAsScenarios(p).waterfall.scenarios).toEqual([80000, 1000000, 4800000]);
  });
  it('comp stats take medians and skip unknowns', () => {
    const s = compStats([
      newComp({ budget: 1000000, worldwide: 3000000 }),
      newComp({ budget: null, worldwide: 14000000 }),
      newComp({ budget: 2000000, worldwide: 14000000 }),
    ]);
    expect(s.n).toBe(3);
    expect(s.medianMultiple).toBe(5);
    expect(s.medianWorldwide).toBe(14000000);
    expect(s.medianBudget).toBe(1500000);
  });
});

describe('track: what column', () => {
  it('lists every item of the category on a scene, the tracked one first', () => {
    const b = sampleProject().board;
    const s = {
      ...b.scenes[0],
      elements: { ...b.scenes[0].elements, Vehicles: ["PETE'S SUV", "Mara's green car", "pete's suv"] },
    };
    expect(sceneItems(s, 'Vehicles', "MARA'S GREEN CAR")).toEqual(["Mara's green car", "PETE'S SUV"]);
    const b2 = { ...b, scenes: [s, ...b.scenes.slice(1)] };
    const t = trackElement(b2, 'Vehicles', "mara's green car");
    expect(t[0].items[0].toLowerCase()).toBe("mara's green car");
    expect(t[0].items.length).toBe(2);
  });
});

describe('renameElement', () => {
  it('renames a tag everywhere and folds it into an existing item without duplicates', () => {
    const b = sampleProject().board;
    const [a, c] = b.scenes;
    const b2 = {
      ...b,
      scenes: b.scenes.map(s =>
        s.id === a.id
          ? { ...s, elements: { ...s.elements, Vehicles: ["Mara's little green car", "PETE'S SUV"] } }
          : s.id === c.id
            ? { ...s, elements: { ...s.elements, Vehicles: ["MARA'S GREEN CAR", "mara's little green car"] } }
            : s,
      ),
    };
    const r = renameElement(b2, 'Vehicles', "Mara's little green car", "MARA'S GREEN CAR");
    expect(r.scenes).toBe(2);
    expect(r.board.scenes.find(s => s.id === a.id)!.elements.Vehicles).toEqual(["MARA'S GREEN CAR", "PETE'S SUV"]);
    expect(r.board.scenes.find(s => s.id === c.id)!.elements.Vehicles).toEqual(["MARA'S GREEN CAR"]);
    expect(itemsIn(r.board, 'Vehicles').map(x => x.item)).not.toContain("Mara's little green car");
  });
});

describe('crew bump', () => {
  it('raises crew wage lines by the percent, leaves cast and premiums alone, keeps the ladder', () => {
    const p = withDeal(sampleProject());
    const atl = (l: { accountId: string }) => /^1[123]\d\d$/.test(l.accountId);
    const crew = p.lines.filter(
      l => isPayrollLine(l) && !isSagPerformerLine(l) && !PROFIT_SHARE_PRESET_MATCH(l) && !atl(l),
    );
    const cast = p.lines.filter(isSagPerformerLine);
    const director = p.lines.filter(l => isPayrollLine(l) && atl(l));
    expect(crew.length).toBeGreaterThan(1);
    const e = applyDeal({ ...p, deal: { ...p.deal!, pay: { ...p.deal!.pay, model: 'as-budgeted', crewBumpPct: 10 } } });
    const by = new Map(e.lines.map(l => [l.id, l]));
    for (const l of crew) expect(by.get(l.id)!.rate).toBeCloseTo(l.rate * 1.1, 1);
    for (const l of cast) expect(by.get(l.id)!.rate).toBe(l.rate);
    for (const l of director) expect(by.get(l.id)!.rate).toBe(l.rate); // the director's fee is a deal, not a crew rate
    const [a, b] = crew;
    expect(by.get(a.id)!.rate / by.get(b.id)!.rate).toBeCloseTo(a.rate / b.rate, 3);
    expect(topSheet(e).cashBudget).toBeGreaterThan(topSheet(applyDeal(p)).cashBudget);
    expect(
      topSheet(applyDeal({ ...p, deal: { ...p.deal!, pay: { ...p.deal!.pay, crewBumpPct: 0 } } })).cashBudget,
    ).toBe(topSheet(applyDeal(p)).cashBudget);
  });
});

describe('fixed points', () => {
  it('a fixed block replaces days × tier × bonus and shares the pool with everyone else', () => {
    const p = sampleProject();
    const first = p.participants[0];
    const before = participantPoints(first, p.tiers);
    const fixed = { ...first, fixedPoints: 500 };
    expect(participantPoints(fixed, p.tiers)).toBe(500);
    expect(participantPoints({ ...fixed, fixedPoints: undefined }, p.tiers)).toBe(before);
    expect(participantPoints({ ...fixed, fixedPoints: 0 }, p.tiers)).toBe(before); // 0 means "not fixed"
    const q = { ...p, participants: p.participants.map(x => (x.id === first.id ? fixed : x)) };
    expect(totalPoints(q)).toBeCloseTo(totalPoints(p) - before + 500, 6);
  });
});

describe('scenes off the first unit', () => {
  it('a parked scene leaves the day count, the DOOD and the pages; comes back at the end of the last day', () => {
    const p = sampleProject();
    const b0 = p.board;
    const days0 = shootDays(b0).length;
    const sc = b0.scenes[3];
    const b1 = setSceneUnit(b0, sc.id, 'vfx');
    expect(b1.scenes.find(s => s.id === sc.id)!.unit).toBe('vfx');
    expect(b1.strips[b1.strips.length - 1]).toMatchObject({ type: 'scene', sceneId: sc.id });
    expect(shootDays(b1).length).toBe(days0); // the tail is not a day
    expect(
      shootDays(b1)
        .flatMap(d => d.scenes)
        .some(s => s.id === sc.id),
    ).toBe(false);
    expect(firstUnitEighths(b1)).toBe(totalEighths(b1) - sc.eighths);
    expect(parkedScenes(b1).map(s => s.id)).toEqual([sc.id]);
    expect(parkedStart(b1)).toBe(b1.strips.length - 1);
    for (const c of sc.cast)
      if (c.id != null) {
        const before = dood(b0).find(r => r.castId === c.id)!.total,
          after = dood(b1).find(r => r.castId === c.id)!.total;
        expect(after).toBeLessThanOrEqual(before);
      }
    // day-break passes leave the tail where it is
    const fit = fitDayBreaks(b1, 10);
    expect(fit.strips[fit.strips.length - 1]).toMatchObject({ type: 'scene', sceneId: sc.id });
    expect(shootDays(fit).length).toBe(10);
    // back on the first unit: lands at the end of the last day, before its day bar
    const b2 = setSceneUnit(b1, sc.id, undefined);
    expect(b2.scenes.find(s => s.id === sc.id)!.unit).toBeUndefined();
    expect(parkedStart(b2)).toBe(b2.strips.length);
    const ds = shootDays(b2);
    const lastDay = ds[ds.length - 1];
    expect(lastDay.scenes[lastDay.scenes.length - 1].id).toBe(sc.id);
  });
});
