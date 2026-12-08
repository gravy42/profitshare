// The font files a deck carries: cleaned, named, and shared between decks in one document.
import {
  cleanFamily,
  cleanStyle,
  cleanWeight,
  faceName,
  familyFaceName,
  fontSrcOk,
  MAX_FONT_FACES,
  weightText,
  type FaceWeight,
} from './fonts';
import { obj, list } from './read';

// Font files are registered on the document (an @font-face rule does nothing inside a shadow tree), once per file,
// counted, and taken off again when the last deck that uses one has gone.
interface FaceLike {
  load?: () => Promise<unknown>;
  status?: string;
}
interface FaceSet {
  add(f: FaceLike): unknown;
  delete(f: FaceLike): unknown;
}
const facePool = new WeakMap<Document, Map<string, { face: FaceLike; n: number }>>();

interface CleanFace {
  family: string;
  src: string;
  role: 'title' | 'body';
  weight?: FaceWeight;
  style?: 'normal' | 'italic';
}
/** The font files a theme carries that are safe to use: a clean family name, a base64 font data URL, a known role;
 *  a weight (1 to 1000, or a range of them) and a style when the face says which of its family it is. */
export function cleanFontFaces(raw: unknown): CleanFace[] {
  const out: CleanFace[] = [];
  for (const f of list(raw)) {
    const family = cleanFamily(f.family);
    if (!family || !fontSrcOk(f.src) || (f.role !== 'title' && f.role !== 'body')) continue;
    const weight = cleanWeight(f.weight),
      style = cleanStyle(f.style);
    out.push({
      family,
      src: f.src,
      role: f.role,
      ...(weight !== undefined ? { weight } : {}),
      ...(style ? { style } : {}),
    });
    if (out.length >= MAX_FONT_FACES) break;
  }
  return out;
}
/** The same faces with the name each is registered under. A face that says nothing of weight or style is a whole
 *  face on its own, under a name of its own; the weights of one family for one role share a name, so the browser
 *  can choose among them. */
export function namedFontFaces(raw: unknown): (CleanFace & { name: string })[] {
  const faces = cleanFontFaces(raw);
  const one = (f: CleanFace) => f.weight !== undefined || f.style !== undefined;
  const key = (f: CleanFace) => `${f.role}\n${f.family}`;
  const groups = new Map<string, string[]>();
  for (const f of faces) if (one(f)) groups.set(key(f), [...(groups.get(key(f)) ?? []), f.src]);
  return faces.map(f => ({
    ...f,
    name: one(f) ? familyFaceName(f.role, f.family, groups.get(key(f))!) : faceName(f.role, f.family, f.src),
  }));
}

export interface TakenFaces {
  faces: (CleanFace & { name: string })[];
  loads: Promise<unknown>[];
  release: () => void;
}
/** Registers a theme's font files with the document and says what each was registered as. `release` lets go of them
 *  (once: a second call does nothing); a face another deck still holds stays. */
export function takeFaces(doc: Document, win: (Window & typeof globalThis) | null, theme: unknown): TakenFaces {
  const faces = namedFontFaces(obj(theme).fontFaces);
  const releases: (() => void)[] = [];
  const loads: Promise<unknown>[] = [];
  const Face =
    win &&
    (
      win as unknown as {
        FontFace?: new (family: string, src: string, descriptors?: { weight?: string; style?: string }) => FaceLike;
      }
    ).FontFace;
  const set = (doc as unknown as { fonts?: FaceSet }).fonts;
  if (Face && set && typeof set.add === 'function') {
    let pool = facePool.get(doc);
    if (!pool) {
      pool = new Map();
      facePool.set(doc, pool);
    }
    const mine = pool;
    for (const f of faces) {
      const sized = f.weight !== undefined || f.style !== undefined; // one weight of a family: registered as that weight and style
      const key = `${f.name}\n${f.src}${sized ? `\n${f.weight !== undefined ? weightText(f.weight) : ''}\n${f.style ?? ''}` : ''}`; // the name carries a hash of the file; the file itself settles the one-in-a-billion clash
      let entry = mine.get(key);
      if (!entry) {
        try {
          // the address was checked: base64 only, so nothing in it can close the quotes
          const face = sized
            ? new Face(f.name, `url("${f.src}")`, {
                ...(f.weight !== undefined ? { weight: weightText(f.weight) } : {}),
                ...(f.style ? { style: f.style } : {}),
              })
            : new Face(f.name, `url("${f.src}")`);
          set.add(face);
          entry = { face, n: 0 };
          mine.set(key, entry);
        } catch {
          continue;
        } // a file the browser will not take: the stack falls through to the next family
      }
      entry.n++;
      const held = entry;
      const p = held.face.status === 'loaded' ? null : held.face.load?.();
      if (p && typeof p.then === 'function')
        loads.push(
          p.then(
            () => undefined,
            () => undefined,
          ),
        );
      releases.push(() => {
        if (--held.n <= 0) {
          try {
            set.delete(held.face);
          } catch {
            /* already gone */
          }
          if (mine.get(key) === held) mine.delete(key);
        }
      });
    }
  }
  return {
    faces,
    loads,
    release: () => {
      for (const fn of releases.splice(0)) fn();
    },
  };
}
