// What the store remembers about a project that took the page down. store.ts passes these on.
import { get, TAB_KEY, type KV, ls, ss, readIndex } from './storeSlots';

// ---- a project that took the page down is not opened again by itself ----
// When drawing fails with a project open, the crash screen (ui/CrashScreen.tsx) calls noteCrash(). Two things are
// remembered: in the browser, that this project crashed, so no tab opens it on its own again (the user still can, from
// Projects; once it draws, the mark comes off); and in this tab, that the next start is the start screen with a line
// saying why. So a reload after a crash always lands on a page that works, and the project is still there.
const CRASHED_KEY = 'profitshare.crashed'; // ids that crashed while open (localStorage)
const AFTER_CRASH_KEY = 'profitshare.afterCrash'; // this tab's next start is the start screen (sessionStorage)
let openNow: string | null = null; // the project being drawn, as of the latest render
let afterCrash: { id: string | null; name: string } | null = null; // the same note, for a restart without a reload
export function crashedIds(kv: KV | null = ls()): string[] {
  try {
    const v: unknown = JSON.parse(get(kv, CRASHED_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function setCrashed(ids: string[], kv: KV | null) {
  try {
    if (ids.length) kv?.setItem(CRASHED_KEY, JSON.stringify(ids.slice(-50)));
    else kv?.removeItem(CRASHED_KEY);
  } catch {
    /* ignore */
  }
}
/** The page could not be drawn. Remembers which project was open so it is not opened again without being asked, and
 *  that this tab starts on the start screen next. Nothing saved is changed. Returns what was open, for the screen to say. */
export function noteCrash(kv: KV | null = ls(), tabKv: KV | null = ss()): { id: string | null; name: string } {
  const id = openNow;
  const name = id ? (readIndex(kv).find(m => m.id === id)?.name ?? '') : '';
  afterCrash = { id, name };
  if (id) setCrashed([...crashedIds(kv).filter(x => x !== id), id], kv);
  try {
    tabKv?.setItem(AFTER_CRASH_KEY, JSON.stringify(afterCrash));
    tabKv?.removeItem(TAB_KEY);
  } catch {
    /* ignore */
  }
  return afterCrash;
}
/** Set when this start follows a crash: the project that was open then (its name may be empty), or null. */
export function crashBefore(tabKv: KV | null = ss()): { id: string | null; name: string } | null {
  if (afterCrash) return afterCrash;
  try {
    const v = JSON.parse(get(tabKv, AFTER_CRASH_KEY) ?? 'null') as { id?: unknown; name?: unknown } | null;
    return v && typeof v === 'object'
      ? { id: typeof v.id === 'string' ? v.id : null, name: typeof v.name === 'string' ? v.name : '' }
      : null;
  } catch {
    return null;
  }
}
/** The page has drawn: the start-screen-next note is used up, and a project that is open and drawing is no longer marked. */
export function noteDrawn(id: string | null, kv: KV | null = ls(), tabKv: KV | null = ss()): void {
  afterCrash = null;
  try {
    if (get(tabKv, AFTER_CRASH_KEY) !== null) tabKv?.removeItem(AFTER_CRASH_KEY);
  } catch {
    /* ignore */
  }
  if (id) {
    const ids = crashedIds(kv);
    if (ids.includes(id))
      setCrashed(
        ids.filter(x => x !== id),
        kv,
      );
  }
}

/** For tests: forget what this page knows about a crash (a real reload does the same). */
export function resetCrashState(): void {
  openNow = null;
  afterCrash = null;
}

/** The project being drawn, told by the store on every render. */
export function noteOpen(id: string | null) {
  openNow = id;
}
