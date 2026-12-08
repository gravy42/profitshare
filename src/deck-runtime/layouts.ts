// The slide layouts, one function per kind of slide. Each returns the slide's content and may set `part.update`
// for what changes after mounting. They draw with the tools the mount hands them (LayoutKit).
import type { PathInputs, PathSource } from '../engine/pathMath';
import { allSwitches, pathFor } from '../engine/pathMath';
import type { PathResult } from '../engine/pathMath';
import type { DeckRecipient, PaperStyle } from './data';
import { money, multiple, shares100 } from './format';
import { type Obj, str, num, obj, list, has, texts, paragraphs, initialSwitches, fillAsk } from './read';
import { GRANTS_KEY } from './read';
import type { Kid, Part } from './parts';

export const DEFAULT_LEGAL =
  'The figures in this deck are illustrative projections, not a promise of returns. Investing in a film is speculative and investors can lose all of the money they put in. This deck is not an offer to sell securities.';

/** What makeLayouts borrows from the mount. */
export interface LayoutKit {
  el: (tag: string, cls?: string, ...kids: Kid[]) => HTMLElement;
  d: Obj;
  setText: (e: Element, text: string) => void;
  film: string;
  rise: <T extends HTMLElement | null>(e: T, cls?: string) => T;
  dress: <T extends HTMLElement>(card: T, style: PaperStyle, at?: number) => T;
  cell: <T extends HTMLElement | null>(e: T) => T;
  txt: (tag: string, cls: string, text: unknown) => HTMLElement | null;
  bit: (cls: string, ...kids: Kid[]) => HTMLElement;
  head: (s: Obj, headline?: unknown, lone?: boolean) => HTMLElement | null;
  paras: (text: unknown, cls: string) => HTMLElement[];
  doc: Document;
  cardRow: (cards: unknown) => HTMLElement | null;
  val: (tag: string, cls: string, text: unknown) => HTMLElement | null;
  cardBodies: (bodies: (HTMLElement | null)[]) => (HTMLElement | null)[];
  icon: (name: string) => HTMLElement;
  sources: PathSource[];
  isStatic: boolean;
  moneyKids: (n: number) => Kid[];
  listen: (target: EventTarget, type: string, fn: (e: Event) => void, options?: AddEventListenerOptions) => void;
  setSwitch: (key: string, on: boolean) => void;
  numBox: (e: HTMLElement, ...kids: Kid[]) => HTMLElement;
  paths: PathInputs;
  hidden: (text: string) => HTMLElement;
  cur: string;
  putMoney: (e: Element, n: number) => void;
  grantsSource: PathSource | undefined;
  symKids: (text: string) => Kid[];
  theme: Obj;
  readonly recipient: DeckRecipient | null;
  readonly slidePapers: (n: number) => PaperStyle[];
  readonly images: Map<string, Obj>;
  readonly marker: HTMLElement | null;
  readonly switches: Record<string, boolean>;
  readonly result: PathResult;
}

export function makeLayouts(kit: LayoutKit) {
  const {
    el,
    d,
    setText,
    film,
    rise,
    dress,
    cell,
    txt,
    bit,
    head,
    paras,
    doc,
    cardRow,
    val,
    cardBodies,
    icon,
    sources,
    isStatic,
    moneyKids,
    listen,
    setSwitch,
    numBox,
    paths,
    hidden,
    cur,
    putMoney,
    grantsSource,
    symKids,
    theme,
  } = kit;
  // --- the layouts: each returns the slide's content, and may set `part.update` for what changes after mounting ---
  const layouts: Record<string, (s: Obj, part: Part) => Kid[]> = {
    cover(s, part) {
      const line = el('p', 'psd-coverline');
      line.dataset.part = 'cover-line';
      part.update = () => {
        const t = (has(kit.recipient?.coverLine) ? kit.recipient!.coverLine : str(d.coverLine)).trim();
        setText(line, t);
        line.hidden = !t;
      };
      const title = (has(s.title) ? str(s.title) : film).trim();
      return [
        el(
          'div',
          'psd-cover',
          el(
            'div',
            'psd-cover-main',
            rise(
              dress(
                cell(
                  el(
                    'div',
                    'psd-card psd-cover-card',
                    line,
                    txt(
                      'h1',
                      `psd-title${title.length > 40 ? ' psd-title-xlong' : title.length > 20 ? ' psd-title-long' : ''}`,
                      title,
                    ),
                    bit('psd-card-rules'),
                  ),
                ),
                kit.slidePapers(1)[0],
              ),
              'psd-drop',
            ),
            rise(txt('p', 'psd-byline', s.byline)),
          ),
          rise(txt('p', 'psd-tagline', s.tagline)),
        ),
      ];
    },
    photo(s) {
      return [el('div', 'psd-photo', head(s), ...paras(s.body, 'psd-lede'))];
    },
    look(s) {
      // a page of look book pictures: one to six, laid out by how many there are, each with its caption under it
      const shown = list(s.pictures)
        .map(x => ({ x, img: has(x.imageId) ? kit.images.get(str(x.imageId)) : undefined }))
        .filter(v => !!v.img)
        .slice(0, 6);
      if (!shown.length) return [head(s)];
      const grid = el(
        'div',
        'psd-look',
        ...shown.map(({ x, img }) => {
          const pic = doc.createElement('img');
          pic.className = 'psd-look-pic';
          pic.alt = str(img!.alt);
          pic.decoding = 'async';
          pic.src = img!.src as string;
          const words = [x.caption, x.credit].filter(has).map(t => str(t).trim());
          const cap = words.length
            ? el(
                'figcaption',
                'psd-look-cap',
                words[0],
                words[1] ? el('span', 'psd-look-credit', ` · ${words[1]}`) : null,
              )
            : null;
          return rise(el('figure', 'psd-look-fig', pic, cap));
        }),
      );
      grid.dataset.n = String(shown.length);
      return [head(s), grid];
    },
    text(s) {
      const cols = list(s.aside).filter(a => has(a.label) || texts(a.lines).length);
      const aside = cols.length
        ? el(
            'div',
            'psd-aside',
            ...cols.map(a =>
              rise(
                el(
                  'div',
                  'psd-aside-col',
                  txt('p', 'psd-lab', a.label),
                  ...texts(a.lines).map(l => el('p', 'psd-aside-line', l)),
                ),
              ),
            ),
          )
        : null;
      if (aside) aside.style.setProperty('--n', String(cols.length));
      const body = paras(s.body, 'psd-p');
      return [
        head(s),
        body.length ? el('div', 'psd-prose', ...body) : null,
        aside,
        rise(txt('p', 'psd-closing', s.closing)),
      ];
    },
    cards(s, part) {
      return layouts.ways(s, part);
    }, // a row of cards either way: a recipient can have one of them picked out
    ways(s, part) {
      const top = head(s); // built first, so the headline arrives before the cards under it
      const row = cardRow(s.cards);
      part.update = () => {
        row?.querySelectorAll<HTMLElement>('.psd-card').forEach(e => {
          const on = !!kit.recipient?.highlightCardId && e.dataset.cardId === kit.recipient.highlightCardId;
          e.classList.toggle('psd-highlight', on);
          if (on) e.setAttribute('aria-current', 'true');
          else e.removeAttribute('aria-current');
        });
      };
      return [top, row];
    },
    stats(s) {
      const ld = obj(s.lead);
      const lead =
        has(ld.value) || has(ld.text)
          ? rise(
              el(
                'div',
                'psd-lead',
                val('p', 'psd-big', ld.value),
                el('div', 'psd-lead-say', txt('p', 'psd-lead-text', ld.text), txt('p', 'psd-src', ld.source)),
              ),
            )
          : null;
      const body = paras(s.body, 'psd-p');
      const q = obj(s.quote);
      const quote = has(q.text)
        ? rise(
            dress(
              el(
                'figure',
                'psd-card psd-quote',
                el('blockquote', 'psd-quote-text', str(q.text).trim()),
                txt('figcaption', 'psd-quote-by', q.by),
              ),
              kit.slidePapers(1)[0],
            ),
            'psd-drop',
          )
        : null;
      const stats = list(s.stats).filter(x => has(x.value) || has(x.label));
      const row = stats.length
        ? el(
            'div',
            'psd-stats',
            ...stats.map(x =>
              rise(
                cell(
                  el(
                    'div',
                    'psd-stat',
                    val('p', 'psd-stat-val', x.value),
                    txt('p', 'psd-stat-lab', x.label),
                    txt('p', 'psd-src', x.source),
                  ),
                ),
              ),
            ),
          )
        : null;
      if (row) row.style.setProperty('--n', String(stats.length));
      const left = lead || body.length ? cell(el('div', 'psd-stats-main', lead, ...body)) : null;
      const top = left || quote ? el('div', `psd-stats-top${quote && left ? ' psd-two' : ''}`, left, quote) : null;
      return [head(s), top, row, rise(txt('p', 'psd-note', s.note))];
    },
    timeline(s) {
      const facts = list(s.facts).filter(f => has(f.value));
      const factRow = facts.length
        ? el(
            'div',
            'psd-facts',
            ...facts.map(f =>
              rise(cell(el('div', 'psd-fact', val('p', 'psd-fact-val', f.value), txt('p', 'psd-lab', f.label)))),
            ),
          )
        : null;
      if (factRow) {
        factRow.style.setProperty('--n', String(facts.length));
        factRow.dataset.n = String(facts.length);
        factRow.classList.toggle('psd-facts-many', facts.length > 4);
      }
      const miles = list(s.milestones).filter(m => has(m.when) || has(m.what));
      const track = miles.length
        ? el(
            'div',
            'psd-track',
            el('div', 'psd-axis'),
            kit.marker,
            el(
              'ol',
              'psd-miles',
              ...miles.map(m =>
                rise(
                  el(
                    'li',
                    'psd-mile',
                    el('span', 'psd-tick'),
                    txt('span', 'psd-when', m.when),
                    txt('span', 'psd-what', m.what),
                  ),
                ),
              ),
            ),
          )
        : null;
      if (track) track.style.setProperty('--n', String(miles.length));
      if (track && kit.marker) {
        track.classList.add('psd-track-mark');
        const size = kit.marker.style.getPropertyValue('--psd-mark');
        if (size) track.style.setProperty('--psd-mark', size);
      } // room for the picture between the facts and the rail
      return [
        head(s),
        factRow,
        track,
        rise(txt('p', 'psd-note', s.note)),
        rise(txt('p', 'psd-note psd-agreement', s.agreement)),
      ];
    },
    comps(s) {
      const bars = list(s.bars).filter(b => num(b.value) > 0);
      const max = Math.max(0, ...bars.map(b => num(b.value)));
      const small = (t: unknown) => (has(t) ? el('small', '', ` ${str(t).trim()}`) : null);
      const barBox = bars.length
        ? cell(
            el(
              'div',
              'psd-bars',
              txt('p', 'psd-lab', s.barsLabel),
              ...bars.map(b => {
                const fill = el('i', 'psd-bar-fill');
                fill.style.setProperty('--w', `${max > 0 ? Math.max(1, (num(b.value) / max) * 100) : 0}%`);
                return rise(
                  el(
                    'div',
                    'psd-bar-row',
                    el('span', 'psd-bar-label', str(b.label), small(b.note)),
                    el('span', 'psd-bar', fill),
                    el('span', 'psd-bar-val', multiple(num(b.value))),
                  ),
                );
              }),
            ),
          )
        : null;
      const groups = list(s.groups).filter(g => list(g.rows).length);
      const rows = groups.length
        ? cell(
            el(
              'div',
              'psd-groups',
              ...groups.map(g =>
                rise(
                  el(
                    'div',
                    'psd-group',
                    txt('p', 'psd-lab', g.group),
                    el(
                      'ul',
                      'psd-plain',
                      ...list(g.rows).map(r =>
                        el(
                          'li',
                          '',
                          el('span', 'psd-row-title', str(r.title), small(r.year)),
                          el(
                            'span',
                            'psd-row-val',
                            typeof r.multiple === 'number' && Number.isFinite(r.multiple)
                              ? multiple(r.multiple)
                              : 'n/a',
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          )
        : null;
      const grid = barBox || rows ? el('div', `psd-comps${barBox && rows ? ' psd-two' : ''}`, barBox, rows) : null;
      return [head(s), grid, rise(txt('p', 'psd-callout', s.callout))];
    },
    team(s) {
      const members = list(s.members).filter(m => has(m.name));
      const people = members.length
        ? el(
            'ul',
            `psd-team${members.length > 4 ? ' psd-team-cols' : ''}`,
            ...members.map(m =>
              rise(
                el(
                  'li',
                  'psd-member',
                  el(
                    'p',
                    'psd-member-name',
                    el('b', '', str(m.name).trim()),
                    has(m.role) ? el('span', 'psd-role', ` · ${str(m.role).trim()}`) : null,
                  ),
                  txt('p', 'psd-member-bio', m.bio),
                ),
              ),
            ),
          )
        : null;
      const a = obj(s.aside);
      const aside =
        has(a.title) || texts(a.lines).length
          ? rise(
              dress(
                cell(
                  el(
                    'aside',
                    'psd-card psd-team-aside',
                    txt('h3', 'psd-card-title', a.title),
                    ...cardBodies(texts(a.lines).map(l => el('p', 'psd-card-body', l))),
                    txt('p', 'psd-card-foot', a.footnote),
                  ),
                ),
                kit.slidePapers(1)[0],
              ),
              'psd-drop',
            )
          : null;
      const grid =
        people || aside ? el('div', `psd-team-grid${people && aside ? ' psd-two' : ''}`, people, aside) : null;
      return [head(s), grid];
    },
    model(s) {
      const steps = list(s.steps)
        .filter(x => has(x.title) || has(x.body))
        .slice(0, 3);
      const kids: Kid[] = [];
      steps.forEach((x, i) => {
        if (i > 0) {
          const arrow = el('li', 'psd-arrow', icon('arrow'));
          arrow.setAttribute('aria-hidden', 'true');
          kids.push(rise(arrow));
        }
        kids.push(
          rise(
            cell(
              el(
                'li',
                'psd-step',
                txt('p', 'psd-lab', x.label),
                val('h3', 'psd-step-title', x.title),
                txt('p', 'psd-step-body', x.body),
              ),
            ),
          ),
        );
      });
      const row = steps.length ? el('ol', 'psd-steps', ...kids) : null;
      if (row) row.style.setProperty('--n', String(steps.length));
      return [head(s), ...paras(s.body, 'psd-p'), row, rise(txt('p', 'psd-closing', s.closing))];
    },
    numbers(s, part) {
      const n = sources.length;
      // toggles (or, in a static deck, plain chips)
      const toggles = sources.map(src => {
        const state = el('span', 'psd-toggle-state');
        const t = el(
          isStatic ? 'div' : 'button',
          isStatic ? 'psd-chip' : 'psd-toggle',
          isStatic ? null : el('span', 'psd-knob'),
          el(
            'span',
            'psd-toggle-text',
            el('b', 'psd-toggle-label', src.label),
            el('span', 'psd-toggle-amt', ...moneyKids(src.amount)),
            state,
            txt('small', 'psd-toggle-note', src.note),
          ),
        );
        t.dataset.key = src.key;
        if (!isStatic) {
          (t as HTMLButtonElement).type = 'button';
          listen(t, 'click', () => setSwitch(src.key, !kit.switches[src.key]));
        }
        return { key: src.key, t, state };
      });
      // the control says what it is, whatever the author wrote (or did not write) above it
      const togglesLabel = isStatic
        ? el('p', 'psd-lab psd-toggles-lab', 'Funding sources')
        : el(
            'p',
            'psd-lab psd-toggles-lab',
            el('span', 'psd-screen', 'Switch a source on or off'),
            el('span', 'psd-paper', 'Funding sources'),
          );
      const budgetBox = el('span', 'psd-fig-val');
      budgetBox.dataset.part = 'budget';
      const investorsBox = el('span', 'psd-fig-val');
      investorsBox.dataset.part = 'investors';
      const budget = numBox(budgetBox),
        investors = numBox(investorsBox); // a count runs over the figure; what is counted to is always the figure itself
      const figs = el(
        'div',
        'psd-figs',
        el('div', 'psd-fig', el('span', 'psd-lab', 'Budget to raise'), budgetBox),
        el('div', 'psd-fig psd-fig-big', el('span', 'psd-lab', 'Investors fund'), investorsBox),
      );
      const stack = el('div', 'psd-stack');
      stack.setAttribute('role', 'img');
      const legend = el('ul', 'psd-legend psd-plain');
      const segs = [
        ...sources.map((src, i) => ({ label: src.label, cls: `psd-seg-src psd-seg-${i % 3}` })),
        { label: 'Investors', cls: 'psd-seg-inv' },
      ].map(x => {
        const e = el('div', `psd-seg ${x.cls}`),
          pct = el('b'),
          item = el('li', 'psd-legend-item', el('i', `psd-sw ${x.cls}`), el('span', '', x.label), pct);
        stack.appendChild(e);
        legend.appendChild(item);
        return { label: x.label, e, pct, item };
      });

      // returns: only when the deck has revenue cases
      const colHead = (t: string, cls = '') => {
        const th = el('th', cls, t);
        th.setAttribute('scope', 'col');
        return th;
      };
      const caseRows = paths.cases.map(cs => {
        const cells = { gross: el('td'), net: el('td'), toInvestors: el('td'), multiple: el('td', 'psd-strong') };
        for (const k of Object.keys(cells) as (keyof typeof cells)[]) cells[k].dataset.col = k;
        const th = el('th', '', cs.label);
        th.setAttribute('scope', 'row');
        const tr = el('tr', '', th, cells.gross, cells.net, cells.toInvestors, cells.multiple);
        tr.dataset.case = cs.label;
        return { tr, cells };
      });
      const cases = caseRows.length
        ? el(
            'table',
            'psd-table psd-cases',
            el('caption', 'psd-vh', 'What comes back in each case'),
            el(
              'thead',
              '',
              el('tr', '', ...['Case', 'Receipts', 'Net', 'To investors', 'Multiple'].map(t => colHead(t))),
            ),
            el('tbody', '', ...caseRows.map(r => r.tr)),
          )
        : null;

      // what investors fund under each combination. Up to three sources: every combination (a tick matrix for
      // three). More: only this selection, everything on and investors alone, so the table never grows as 2^n.
      const matrix = n === 3,
        few = n > 0 && n <= 3;
      const comboOf = (sw: Record<string, boolean>) => sources.map(src => (sw[src.key] ? '1' : '0')).join('');
      const comboRow = (sw: Record<string, boolean> | null, name: string) => {
        const nameEl = matrix ? hidden(name) : el('span', '', name);
        const th = el('th', 'psd-cur', icon('tri'), nameEl);
        th.setAttribute('scope', 'row');
        const marks =
          matrix && sw
            ? sources.map(src =>
                el('td', 'psd-mark', icon(sw[src.key] ? 'check' : 'dash'), hidden(sw[src.key] ? 'on' : 'off')),
              )
            : [];
        const amt = el('td', 'psd-combo-amt', sw ? money(pathFor(paths, sw).investors, cur) : '');
        const tr = el('tr', '', th, ...marks, amt);
        if (sw) tr.dataset.combo = comboOf(sw);
        return { combo: sw ? comboOf(sw) : '', tr, amt };
      };
      const nameOf = (sw: Record<string, boolean>) => {
        const on = sources.filter(src => sw[src.key]).map(src => src.label);
        return on.length ? `With ${on.join(' + ')}` : 'Investors alone';
      };
      const allOn = initialSwitches(
        sources.map(src => ({ key: src.key, on: true })),
        'with-grants',
      );
      const allOff = initialSwitches(
        sources.map(src => ({ key: src.key, on: false })),
        'with-grants',
      );
      const selection = few || !n ? null : comboRow(null, 'This selection');
      const combos = few
        ? allSwitches(sources).map(sw => comboRow(sw, nameOf(sw)))
        : n
          ? [comboRow(allOn, 'Everything on'), comboRow(allOff, 'Investors alone')]
          : [];
      const comboTable = n
        ? el(
            'table',
            `psd-table psd-combos${matrix ? ' psd-matrix' : ''}`,
            el('caption', 'psd-lab', few ? 'Investors fund, every combination' : 'Investors fund'),
            matrix
              ? el(
                  'thead',
                  '',
                  el(
                    'tr',
                    '',
                    colHead('', 'psd-cur'),
                    ...sources.map(src => colHead(src.label)),
                    colHead('Investors fund'),
                  ),
                )
              : null,
            el('tbody', '', selection?.tr, ...combos.map(x => x.tr)),
          )
        : null;

      const right =
        cases || comboTable
          ? cell(
              el(
                'div',
                'psd-num-right',
                cases,
                cases ? txt('p', 'psd-src psd-casenote', s.caseNote) : null,
                comboTable,
              ),
            )
          : null;
      part.update = () => {
        for (const tg of toggles) {
          const on = !!kit.result.switches[tg.key];
          if (isStatic) {
            tg.t.dataset.on = String(on);
            setText(tg.state, on ? 'Included' : 'Not included');
          } else {
            tg.t.setAttribute('aria-pressed', String(on));
            setText(tg.state, on ? 'On' : 'Off');
          }
        }
        putMoney(budget, paths.cashBudget);
        putMoney(investors, kit.result.investors);
        // the big figure is sized by its length, and the pair stacks when it would not fit side by side
        const big = money(kit.result.investors, cur).length,
          size = big <= 8 ? 3.3 : big <= 11 ? 2.6 : 2;
        figs.dataset.size = size === 3.3 ? 'l' : size === 2.6 ? 'm' : 's';
        figs.classList.toggle(
          'psd-figs-stack',
          (big * size + money(paths.cashBudget, cur).length * 1.7) * 0.56 + 2.6 > 26,
        );
        const amounts = [...sources.map(src => (kit.result.switches[src.key] ? src.amount : 0)), kit.result.investors];
        const total = amounts.reduce((a, b) => a + b, 0);
        const pcts = shares100(amounts);
        const said: string[] = [];
        segs.forEach((sg, i) => {
          const share = total > 0 ? Math.max(0, amounts[i]) / total : 0;
          sg.e.style.flexBasis = `${share * 100}%`;
          sg.e.classList.toggle('psd-seg-off', share <= 0);
          sg.item.hidden = share <= 0;
          setText(sg.pct, `${pcts[i]}%`);
          if (share > 0) said.push(`${sg.label} ${pcts[i]}%`);
        });
        stack.setAttribute('aria-label', `Share of the budget: ${said.join(', ') || 'nothing to fund'}`);
        kit.result.cases.forEach((cs, i) => {
          const r = caseRows[i];
          if (!r) return;
          setText(r.cells.gross, money(cs.gross, cur));
          setText(r.cells.net, money(cs.net, cur));
          setText(r.cells.toInvestors, money(cs.toInvestors, cur));
          setText(r.cells.multiple, multiple(cs.multiple));
        });
        const now = comboOf(kit.result.switches);
        const named = combos.some(x => x.combo === now);
        if (selection) {
          selection.tr.hidden = named;
          selection.tr.dataset.combo = now;
          setText(selection.amt, money(kit.result.investors, cur));
        }
        for (const x of selection ? [selection, ...combos] : combos) {
          if (x === selection ? !named : x.combo === now) x.tr.setAttribute('aria-current', 'true');
          else x.tr.removeAttribute('aria-current');
        }
      };
      const legal = el('p', 'psd-legal', has(d.legal) ? str(d.legal).trim() : DEFAULT_LEGAL);
      legal.dataset.part = 'legal';
      return [
        head(s),
        el(
          'div',
          `psd-numbers${n > 2 ? ' psd-many' : ''}${right ? '' : ' psd-one'}`,
          rise(
            cell(
              el(
                'div',
                'psd-num-left',
                ...paragraphs(s.body).map(p => el('p', 'psd-p psd-num-body', p)),
                toggles.length ? togglesLabel : null,
                toggles.length ? el('div', 'psd-toggles', ...toggles.map(x => x.t)) : null,
                figs,
                stack,
                legend,
              ),
            ),
          ),
          rise(right),
        ),
        rise(legal),
      ];
    },
    ask(s, part) {
      const body = el('p', 'psd-ask-body');
      body.dataset.part = 'ask-body';
      let note: HTMLElement | null = null;
      part.update = () => {
        const grantsOn = grantsSource ? !!kit.result.switches[GRANTS_KEY] : true;
        // grants can only cover what there is to raise: never "another $50,000,000" of a smaller budget
        const pieces = fillAsk(
          str(grantsOn ? s.withGrants : s.withoutGrants),
          money(kit.result.investors, cur),
          grantsSource ? money(Math.min(grantsSource.amount, paths.cashBudget), cur) : null,
        );
        // the first sentence reads large; whatever follows it reads as a second, quieter line
        const full = pieces.map(p => p.text).join('');
        const m = /[.!?]["'”’)]?(\s+|$)/.exec(full.replace(/\d[.,]\d/g, 'x_x'));
        const cut = m ? m.index + m[0].length : full.length;
        const first = el('span', 'psd-ask-first'),
          rest = el('span', 'psd-ask-rest');
        let at = 0;
        for (const p of pieces) {
          const a = Math.max(0, Math.min(p.text.length, cut - at));
          const put = (into: HTMLElement, t: string) => {
            if (t) into.appendChild(p.amount ? el('strong', 'psd-amt', ...symKids(t)) : doc.createTextNode(t));
          };
          if (p.amount) put(at < cut ? first : rest, p.text);
          else {
            put(first, p.text.slice(0, a));
            put(rest, p.text.slice(a));
          }
          at += p.text.length;
        }
        body.replaceChildren(first, ...(rest.childNodes.length ? [rest] : []));
        body.hidden = !full.trim();
        // a recipient's note is taken out of the document, not hidden, when the deck is no longer theirs
        note?.remove();
        note = null;
        const text = str(kit.recipient?.note).trim();
        if (text) {
          note = el('p', 'psd-ask-note', text);
          note.dataset.part = 'ask-note';
          body.after(note);
        }
      };
      // a headline that only repeats the eyebrow says nothing twice
      const repeats = str(s.headline).trim().toLowerCase() === str(s.eyebrow).trim().toLowerCase();
      return [
        head(s, repeats ? '' : s.headline),
        rise(body),
        rise(txt('p', 'psd-next', s.nextStep)),
        rise(txt('p', 'psd-contact', s.contact)),
      ];
    },
    closing(s) {
      // the title is the slide's heading, unless the slide has a headline of its own above it
      return [
        el(
          'div',
          'psd-closing-slide',
          head(s, s.headline, false),
          rise(
            txt(has(s.headline) || has(s.punch) ? 'p' : 'h2', 'psd-title psd-title-end', has(s.title) ? s.title : film),
          ),
          rise(txt('p', 'psd-signoff', theme.signoff)),
        ),
      ];
    },
  };
  return { layouts };
}
