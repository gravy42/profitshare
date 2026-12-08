// @vitest-environment jsdom
// The release budget (P&A) sits under the top sheet and outside it: what it costs to put the finished film in front
// of people. Typing into it must not move the budget to raise or what SAG measures, and it must travel in the file.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, describe, expect, it } from 'vitest';
import { sampleDemo } from '../data/seed';
import { applyDeal, dealControlledIds, withDeal } from '../engine/deal';
import {
  addReleaseLine,
  releaseTotal,
  removeReleaseLine,
  startReleaseBudget,
  RELEASE_STARTER,
  topSheet,
  updateReleaseLine,
} from '../engine/budget';
import { sagReport } from '../engine/sag';
import { checkProject } from '../engine/openProject';
import type { Project } from '../engine/types';
import { TopSheetView } from './TopSheetView';

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const film = (): Project => withDeal(sampleDemo());

function draw(start: Project) {
  let raw = start;
  const box = document.createElement('div');
  document.body.appendChild(box);
  const root = createRoot(box);
  const render = () => {
    const eff = applyDeal(raw);
    act(() => {
      root.render(
        <TopSheetView
          project={eff}
          raw={raw}
          controlled={dealControlledIds(raw, eff)}
          setProject={f => {
            raw = f(raw);
            render();
          }}
        />,
      );
    });
  };
  render();
  return { box, project: () => raw };
}
const button = (box: HTMLElement, name: string) =>
  [...box.querySelectorAll('button')].find(b => b.textContent?.trim() === name)!;
function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('release budget, the sums', () => {
  it('adds, changes and removes lines, and totals them', () => {
    let p = addReleaseLine(film(), 'Paid advertising', 250_000);
    p = addReleaseLine(p, 'Theatrical booker', 12_500.5);
    expect(releaseTotal(p)).toBe(262_500.5);
    p = updateReleaseLine(p, p.release![0].id, { amount: 300_000 });
    expect(releaseTotal(p)).toBe(312_500.5);
    p = removeReleaseLine(p, p.release![1].id);
    expect(releaseTotal(p)).toBe(300_000);
  });
  it('a project with no release budget totals nothing', () => {
    expect(releaseTotal(film())).toBe(0);
  });
  it('leaves the budget to raise and what SAG measures exactly where they were', () => {
    const before = film();
    const after = addReleaseLine(before, 'Everything', 150_000);
    expect(topSheet(applyDeal(after))).toEqual(topSheet(applyDeal(before)));
    expect(sagReport(applyDeal(after)).totalProductionCost).toBe(sagReport(applyDeal(before)).totalProductionCost);
    expect(sagReport(applyDeal(after)).qualifying.id).toBe(sagReport(applyDeal(before)).qualifying.id);
  });
  it('travels in the saved file and comes back the same', () => {
    const p = addReleaseLine(film(), 'Żółć Ελλάδα', 4_000);
    const r = checkProject(JSON.parse(JSON.stringify(p)));
    expect(r.ok && r.project.release).toEqual(p.release);
    expect(r.ok && r.repaired).toEqual([]);
  });
  it('a line with a negative or absurd amount is left out and the person is told', () => {
    const p = JSON.parse(JSON.stringify(addReleaseLine(addReleaseLine(film(), 'Fine', 10), 'Bad', 5)));
    p.release[1].amount = -5;
    const r = checkProject(p);
    expect(r.ok && r.project.release!.map((l: { label: string }) => l.label)).toEqual(['Fine']);
    expect(r.ok && r.repaired).toContain('the release budget');
  });
});

describe('release budget, on the Top sheet', () => {
  it('starts with the usual lines, takes an amount, and shows both totals', () => {
    const { box, project } = draw(film());
    expect(box.textContent).toContain('Release budget');
    act(() => button(box, 'Start with the usual lines').click());
    expect(project().release!.map(l => l.label)).toEqual(RELEASE_STARTER);
    const amount = box.querySelector<HTMLInputElement>('input[aria-label^="Release line 1, amount"]')!;
    type(amount, '150000');
    expect(releaseTotal(project())).toBe(150_000);
    const raise = topSheet(applyDeal(project())).cashBudget;
    const rows = [...box.querySelectorAll('tr.total')].map(r => r.textContent);
    expect(rows.some(t => t?.startsWith('Release budget') && t.includes('150,000'))).toBe(true);
    expect(
      rows.some(
        t =>
          t?.startsWith('Budget to raise plus release') &&
          t.includes(
            Math.round(raise + 150_000)
              .toLocaleString('en-US')
              .slice(0, 5),
          ),
      ),
    ).toBe(true);
  });
  it('every field and button in it has a name', () => {
    const { box } = draw(startReleaseBudget(film()));
    const panel = [...box.querySelectorAll('details')].find(d => d.textContent?.includes('Release budget'))!;
    for (const el of panel.querySelectorAll('input, button'))
      expect((el.getAttribute('aria-label') || el.textContent || '').trim().length).toBeGreaterThan(1);
  });
  it('removing the last line folds it back to the invitation', () => {
    const { box, project } = draw(addReleaseLine(film(), 'Only', 5));
    act(() => box.querySelector<HTMLButtonElement>('button[aria-label^="Remove release line 1"]')!.click());
    expect(project().release).toEqual([]);
    expect(button(box, 'Start with the usual lines')).toBeTruthy();
  });
});
