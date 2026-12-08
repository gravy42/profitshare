// What a deck's file says, read without trusting it: every text, list and number goes through these, and the
// funding inputs and recipients are rebuilt here before anything uses them.
import type { PathInputs } from '../engine/pathMath';
import type { DeckRecipient } from './data';

export type Lead = 'with-grants' | 'without-grants';

// ---------- reading untrusted data ----------

export type Obj = Record<string, unknown>;
/** Text from anything: a string as it is, a finite number as its digits, everything else empty. */
export const str = (v: unknown): string =>
  typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '';
export const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
export const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
export const list = (v: unknown): Obj[] =>
  Array.isArray(v) ? (v.filter(x => x && typeof x === 'object' && !Array.isArray(x)) as Obj[]) : [];
export const has = (v: unknown): boolean => str(v).trim() !== '';
export const texts = (v: unknown): string[] => (Array.isArray(v) ? v.map(x => str(x).trim()).filter(Boolean) : []);
export const paragraphs = (text: unknown): string[] =>
  str(text)
    .split(/\n\s*\n/)
    .map(s => s.trim())
    .filter(Boolean);
export const imageOk = (src: string) => /^(data:image\/|blob:)/i.test(src); // nothing that would go to the network
const BAD_KEYS = ['__proto__', 'constructor', 'prototype'];

/** The funding inputs with everything a hand-edited file can get wrong taken out: sources without a key, with a
 *  key that names something on every object, or with a key already used are dropped; at most MAX_SOURCES are read. */
export function cleanPaths(raw: unknown): PathInputs {
  const p = obj(raw),
    w = obj(p.waterfall),
    seen = new Set<string>();
  const sources: PathInputs['sources'] = [];
  for (const s of list(p.sources)) {
    const key = str(s.key);
    if (!key || BAD_KEYS.includes(key) || seen.has(key)) continue;
    seen.add(key);
    sources.push({
      key,
      label: str(s.label).trim() || key,
      amount: Math.max(0, num(s.amount)),
      on: !!s.on,
      note: str(s.note),
    });
    if (sources.length >= MAX_SOURCES) break;
  }
  return {
    cashBudget: Math.max(0, num(p.cashBudget)),
    deferred: Math.max(0, num(p.deferred)),
    sources,
    waterfall: {
      model: w.model === 'recoup-first' ? 'recoup-first' : 'off-the-gross',
      recoupPct: num(w.recoupPct),
      poolPct: num(w.poolPct),
      grossSharePct: num(w.grossSharePct),
    },
    cases: list(p.cases)
      .slice(0, MAX_CASES)
      .map(c => ({ label: str(c.label), gross: Math.max(0, num(c.gross)) })),
    feePct: num(p.feePct),
  };
}

/** A link ending the deck reads as a switch, so nobody can have it: the same rule the engine applies. */
export const reservedSlug = (slug: string): boolean =>
  /^(with|without)(-grants)?$/.test(slug) || /-(with|without)$/.test(slug);

/** The recipients a deck can be shown for: each needs a link ending of its own that is not a reserved one. */
export function cleanRecipients(raw: unknown): DeckRecipient[] {
  const out: DeckRecipient[] = [],
    seen = new Set<string>();
  for (const r of list(raw)) {
    const slug = str(r.slug).trim();
    if (!slug || seen.has(slug) || reservedSlug(slug.toLowerCase())) continue;
    seen.add(slug);
    out.push({
      slug,
      name: str(r.name),
      coverLine: str(r.coverLine),
      note: str(r.note),
      lead: r.lead === 'without-grants' ? 'without-grants' : 'with-grants',
      highlightCardId: str(r.highlightCardId),
    });
  }
  return out;
}

// ---------- pure helpers (exported for tests) ----------

/** What a link ending asks for. `slug` is null for the general deck; `lead` is set only when the hash names one. */
export function parseHash(hash: string, slugs: string[]): { slug: string | null; lead?: Lead } {
  let s = (hash || '').replace(/^#/, '');
  try {
    s = decodeURIComponent(s);
  } catch {
    /* keep it as typed */
  }
  s = s.trim().toLowerCase();
  if (!s) return { slug: null };
  const leadOf = (t: string): Lead | undefined =>
    t === 'without' ? 'without-grants' : t === 'with' ? 'with-grants' : undefined;
  const known = [...new Set(slugs.filter(Boolean))].sort((a, b) => b.length - a.length); // longest first
  for (const slug of known) if (s === slug) return { slug };
  for (const slug of known) {
    if (!s.startsWith(`${slug}-`)) continue;
    const lead = leadOf(s.slice(slug.length + 1));
    if (lead) return { slug, lead };
  }
  const alone = leadOf(s);
  return alone ? { slug: null, lead: alone } : { slug: null };
}

/** The switches a deck opens with: each source as saved, and the grants source off when the lead is without grants.
 *  The object has no prototype, so no source key can collide with anything inherited. */
export function initialSwitches(sources: { key: string; on: boolean }[], lead: Lead): Record<string, boolean> {
  const out: Record<string, boolean> = Object.create(null);
  for (const s of sources) out[s.key] = s.key === GRANTS_KEY && lead === 'without-grants' ? false : !!s.on;
  return out;
}

interface AskPiece {
  text: string;
  amount?: boolean;
}
/** An ask body with its tokens filled. `grants` null means the deck has no grants source: the token is taken out. */
export function fillAsk(template: string, investors: string, grants: string | null): AskPiece[] {
  let t = template || '';
  if (grants == null)
    t = t
      .replace(/\s*\{grants\}/g, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\s+([.,;:!?])/g, '$1');
  const out: AskPiece[] = [];
  for (const part of t.split(/(\{investors\}|\{grants\})/)) {
    if (!part) continue;
    if (part === '{investors}') out.push({ text: investors, amount: true });
    else if (part === '{grants}') out.push({ text: grants as string, amount: true });
    else out.push({ text: part });
  }
  return out;
}

/** Whether content of the given size spills out of its box. Sizes are injected so this can be tested without a browser. */
export function overflows(
  box: { width: number; height: number },
  content: { width: number; height: number },
  tolerance = 2,
): boolean {
  if (!(box.width > 0) || !(box.height > 0)) return false; // not laid out: nothing can be said
  return content.height > box.height + tolerance || content.width > box.width + tolerance;
}

/** Whether a slide's content is short enough to sit in the middle of the slide and not at the top of it: it fills
 *  less than `share` of the room it has. Sizes are injected, so this is tested without a browser. */
export const CENTRE_UNDER = 0.7;
export function shouldCentre(room: number, content: number, share = CENTRE_UNDER): boolean {
  return room > 0 && content > 0 && content < room * share;
}
/** The layouts whose content is centred when it is short. The others place themselves: a cover and a closing slide
 *  are centred already, a picture slide keeps its words at the foot, and the numbers slide keeps its legal line there. */
export const CENTRED: ReadonlySet<string> = new Set([
  'text',
  'cards',
  'ways',
  'stats',
  'timeline',
  'comps',
  'team',
  'model',
  'ask',
]);

export const GRANTS_KEY = 'grants';
export const MAX_SOURCES = 8;
export const MAX_CASES = 12;
