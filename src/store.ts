import { useCallback, useEffect, useRef, useState } from 'react';
import type { Project, Board } from './engine/types';
import { blankProject } from './data/seed';
import { adoptBoardDays, syncCastDaysFromBoard } from './engine/board';
import { checkBoard, repairNote } from './engine/openProject';
import {
  COPIES_KEY,
  askToKeepStorage,
  markOf,
  markOfText,
  noteFileCopy,
  noteUntouched,
  quietReminder,
  readFileCopies,
  type FileCopies,
} from './fileCopies';
import { noteOpen, crashedIds, crashBefore, noteDrawn } from './storeCrash';
import {
  get,
  normalize,
  INDEX_KEY,
  ACTIVE_KEY,
  TAB_KEY,
  slotKey,
  type ProjectMeta,
  type KV,
  ls,
  ss,
  StoreFullError,
  newProjectId,
  readIndex,
  onAssetsChanged,
  assetsKeptInline,
  hydrateImages,
  mergeHydrated,
  saveSlot,
  readSlot,
  deleteSlot,
  adoptLegacy,
} from './storeSlots';
export { crashedIds, noteCrash, crashBefore, noteDrawn, resetCrashState } from './storeCrash';
export type { ProjectMeta, KV } from './storeSlots';
export {
  StoreFullError,
  readIndex,
  onAssetsChanged,
  assetsKeptInline,
  resetAssetState,
  IMAGE_IN_DB,
  stripImages,
  hydrateImages,
  mergeHydrated,
  assetKeys,
  saveSlot,
  readSlot,
  loadSlot,
  deleteSlot,
  adoptLegacy,
} from './storeSlots';

const HISTORY = 30;

/** Which project this tab should open: the one it had, else the browser's last active one, else the newest. Never one
 *  that took the page down the last time it was open, and none at all on the start that follows a crash. */
export function startingId(kv: KV | null = ls(), tabKv: KV | null = ss()): string | null {
  if (crashBefore(tabKv)) return null;
  if (readIndex(kv).length === 0) {
    const adopted = adoptLegacy(kv);
    if (adopted) return adopted;
  }
  const crashed = new Set(crashedIds(kv));
  const usable = (id: string | null | undefined): id is string => !!id && !crashed.has(id) && !!get(kv, slotKey(id));
  const tab = get(tabKv, TAB_KEY);
  if (usable(tab)) return tab;
  const active = get(kv, ACTIVE_KEY);
  if (usable(active)) return active;
  return readIndex(kv).find(m => usable(m.id))?.id ?? null;
}
function rememberActive(id: string | null) {
  try {
    if (id) {
      ls()?.setItem(ACTIVE_KEY, id);
      ss()?.setItem(TAB_KEY, id);
    } else {
      ss()?.removeItem(TAB_KEY);
    }
  } catch {
    /* ignore */
  }
}

/** True when this browser already holds a project (so the app opens on it rather than the start screen). */
export const hadSavedProject = () => startingId() !== null;

const BOARD_KEY = 'profitshare.previous-board';
interface BoardBackup {
  when: string;
  reason: string;
  board: Board;
}
/** The board as it was before something replaced it, kept in the browser so a reload doesn't lose it. */
export function keepBoard(board: Board, reason: string): void {
  if (!board.scenes.length) return;
  try {
    localStorage.setItem(
      BOARD_KEY,
      JSON.stringify({ when: new Date().toISOString(), reason, board } satisfies BoardBackup),
    );
  } catch {
    /* ignore */
  }
}
/** The kept board, when what the browser holds can be read as one; anything else is passed over and left where it is. */
export function previousBoard(kv: KV | null = ls()): BoardBackup | null {
  try {
    const raw = kv?.getItem(BOARD_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<BoardBackup> | null;
    if (!v || typeof v !== 'object') return null;
    const board = checkBoard(v.board);
    return board
      ? { when: typeof v.when === 'string' ? v.when : '', reason: typeof v.reason === 'string' ? v.reason : '', board }
      : null;
  } catch {
    return null;
  }
}
export function forgetPreviousBoard(): void {
  try {
    localStorage.removeItem(BOARD_KEY);
  } catch {
    /* ignore */
  }
}

/** The open project in memory, autosaved to its own slot in the browser, with undo; plus the list of every project the browser holds. */
export function useProject() {
  // what this tab opens on, worked out once: the project it had, or the start screen with a line saying why not
  const [start] = useState(startUp);
  const [activeId, setActiveId] = useState<string | null>(start.id);
  const [project, setProjectState] = useState<Project>(start.project);
  const [startNote, setStartNote] = useState(start.note);
  noteOpen(activeId); // for the crash screen: which project was being drawn when drawing failed
  useEffect(() => {
    noteDrawn(activeId);
  }, [activeId]); // this render reached the page
  const [projects, setProjectList] = useState<ProjectMeta[]>(readIndex);
  // what is known about each project's copies in files, read whenever the list is
  const [copies, setCopies] = useState<FileCopies>(() => readFileCopies(ls()));
  const refreshCopies = useCallback(() => setCopies(readFileCopies(ls())), []);
  const setProjects = useCallback(
    (list: ProjectMeta[]) => {
      setProjectList(list);
      refreshCopies();
    },
    [refreshCopies],
  );
  const past = useRef<Project[]>([]);
  const [dirty, setDirty] = useState(false);
  const [assetTick, setAssetTick] = useState(0);
  const [storageNote, setStorageNote] = useState('');
  const idRef = useRef(activeId);
  idRef.current = activeId;
  const projectRef = useRef(project);
  projectRef.current = project;
  // An edit autosave has not written yet. Autosave waits 300ms, so anything that switches project writes it first.
  const pending = useRef(false);
  const writeOpen = () => {
    if (idRef.current && pending.current) {
      saveSlot(idRef.current, projectRef.current);
      pending.current = false;
    }
  };
  // pictures come back from IndexedDB after the slot loads; swapping them in is not an edit
  const hydrate = useCallback((p: Project) => {
    void hydrateImages(p).then(h => {
      if (h === p) return;
      // the steps Undo can go back to were taken before the data came back: they get it too, so undoing never brings
      // back a reference where a picture or a font should be
      past.current = past.current.map(old => mergeHydrated(old, h));
      setProjectState(cur => (cur === p ? h : mergeHydrated(cur, h)));
    });
  }, []);
  useEffect(() => {
    hydrate(project);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Give the in-memory project a slot of its own (the first edit on the start screen, or an Open / Start action). */
  const adopt = useCallback(
    (p: Project, origin?: ProjectOrigin): string => {
      const id = newProjectId();
      // No room left in the browser's store: say so, and write no record claiming a project that was never kept.
      if (!saveSlot(id, p)) throw new StoreFullError();
      if (origin === 'file') noteFileCopy(id, markOf(p), ls(), Date.now(), 'opened');
      else if (origin === 'untouched') noteUntouched(id, markOf(p), ls(), Date.now());
      if (origin !== 'untouched') void askToKeepStorage(ls()); // the person has a project of their own here now
      setProjects(readIndex());
      setActiveId(id);
      return id;
    },
    [setProjects],
  );

  // autosave, 300ms after the last change, into this project's own slot; nothing is written while no project is open
  useEffect(() => {
    if (!activeId) {
      if (dirty) {
        try {
          adopt(project);
        } catch {
          /* the store is full: the storage note below says so */
        }
      }
      return;
    } // the first edit on the start screen makes it a project of its own
    const t = setTimeout(() => {
      const ok = saveSlot(activeId, project);
      pending.current = false;
      setProjects(readIndex());
      setStorageNote(
        !ok
          ? "This browser's store is full, so the last changes are not saved here. Press Save to download the project as a .json file."
          : assetsKeptInline()
            ? 'This browser would not store a picture or font file on its own, so it is kept inside the project here. Press Save to keep a .json copy as well.'
            : '',
      );
    }, 300);
    return () => clearTimeout(t);
  }, [project, activeId, dirty, assetTick]); // eslint-disable-line react-hooks/exhaustive-deps
  // a picture or font file has landed in the big store (the slot can be written again, without it) or was refused
  useEffect(() => {
    onAssetsChanged(() => setAssetTick(n => n + 1));
    return () => onAssetsChanged(null);
  }, []);
  useEffect(() => {
    rememberActive(activeId);
  }, [activeId]);
  // another tab saved or deleted something: refresh the list
  useEffect(() => {
    const on = (e: StorageEvent) => {
      if (e.key === INDEX_KEY) setProjects(readIndex());
      else if (e.key === COPIES_KEY) refreshCopies();
    };
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }, []);

  const setProject = useCallback((next: Project | ((p: Project) => Project)) => {
    setProjectState(prev => {
      let n = typeof next === 'function' ? next(prev) : next;
      if (n.board !== prev.board || n.participants !== prev.participants) n = syncCastDaysFromBoard(adoptBoardDays(n)); // the board owns cast and follower days: every edit flows to the budget
      if (n !== prev) {
        past.current.push(prev);
        if (past.current.length > HISTORY) past.current.shift();
        setDirty(true);
        pending.current = true;
        if (idRef.current) void askToKeepStorage(ls());
      } // an edit makes it theirs
      return n;
    });
  }, []);

  const undo = useCallback(() => {
    const prev = past.current.pop();
    if (prev) {
      setProjectState(prev);
      hydrate(prev);
    } // a step from before the pictures came back is filled in again
  }, [hydrate]);

  /** A project from a file or a Start button: it becomes a new project in the browser; the one that was open stays in the list. */
  const replace = useCallback(
    (p: Project, origin?: ProjectOrigin) => {
      const n = normalize(p);
      // The project that is open is written to its slot first: autosave waits 300ms, and an edit made just before a
      // switch would otherwise be left behind.
      writeOpen();
      adopt(n, origin); // throws when the store is full, before anything on screen changes
      past.current = [];
      setProjectState(n);
      setDirty(false);
    },
    [adopt],
  );

  /** Save: download the open project as a file, and note that a file now holds it as it is. */
  const saveToFile = useCallback(() => {
    downloadJson(project);
    if (idRef.current) {
      noteFileCopy(idRef.current, markOf(project), ls(), Date.now());
      refreshCopies();
    }
  }, [project, refreshCopies]);
  const quietBackupReminder = useCallback(() => {
    if (idRef.current) {
      quietReminder(idRef.current, ls(), Date.now());
      refreshCopies();
    }
  }, [refreshCopies]);

  /** Close the open project (it stays saved) and show the start screen. */
  const newProject = useCallback(() => {
    writeOpen();
    past.current = [];
    setActiveId(null);
    setProjectState(normalize(blankProject({ chartOfAccounts: 'empty' })));
    setDirty(false);
  }, []);

  /** Switch to another project the browser holds. When what is saved for it cannot be read, nothing changes (the
   *  project that is open stays open, the saved copy stays as it is) and `note` says why. */
  const openProject = useCallback(
    (id: string): { ok: boolean; note: string } => {
      const r = readSlot(id);
      if (!r.ok) return { ok: false, note: r.reason };
      writeOpen();
      const p = r.project;
      past.current = [];
      setActiveId(id);
      setProjectState(p);
      setDirty(false);
      setStartNote('');
      hydrate(p);
      return { ok: true, note: repairNote(r.repaired) };
    },
    [hydrate],
  );

  const deleteProject = useCallback(
    (id: string) => {
      deleteSlot(id);
      setProjects(readIndex());
      if (idRef.current === id) newProject();
    },
    [newProject, setProjects],
  );

  return {
    project,
    setProject,
    undo,
    replace,
    dirty,
    setDirty,
    canUndo: past.current.length > 0,
    undoDepth: past.current.length,
    storageNote,
    startNote,
    dismissStartNote: () => setStartNote(''),
    projects,
    activeId,
    newProject,
    openProject,
    deleteProject,
    copies,
    refreshCopies,
    saveToFile,
    quietBackupReminder,
  };
}
/** Where a new project came from: a file it was opened from (so a file already holds it), or a sample or blank start
 *  that nobody has changed yet (so there is nothing to remind anyone to save). */
type ProjectOrigin = 'file' | 'untouched';

/** What a tab starts on. The project it would open is read through the check; if it cannot be read, or the last start
 *  ended in a crash, the tab starts on the start screen with no project open (so autosave has nothing to write over)
 *  and a note for the user. The saved copy is left as it is either way. */
export function startUp(
  kv: KV | null = ls(),
  tabKv: KV | null = ss(),
): { id: string | null; project: Project; note: string } {
  const blank = () => normalize(blankProject({ chartOfAccounts: 'empty' }));
  const crash = crashBefore(tabKv);
  if (crash) {
    const listed = !!crash.id && readIndex(kv).some(m => m.id === crash.id);
    return {
      id: null,
      project: blank(),
      note: listed
        ? `ProfitShare ran into a problem while ${crash.name ? `“${crash.name}”` : 'a project'} was open, so it has not been opened again. It is still saved here, under Projects, unchanged.`
        : 'ProfitShare ran into a problem and has started again. The projects saved in this browser are unchanged.',
    };
  }
  const id = startingId(kv, tabKv);
  if (!id) return { id: null, project: blank(), note: '' };
  const r = readSlot(id, kv);
  if (r.ok)
    return {
      id,
      project: r.project,
      note:
        repairNote(r.repaired) &&
        `Some of this project could not be read and was left out or set back to its default: ${r.repaired.join(', ')}. Everything else is as it was saved.`,
    };
  const name = readIndex(kv).find(m => m.id === id)?.name;
  return {
    id: null,
    project: blank(),
    note: `${name ? `“${name}”` : 'The project that was open last'} could not be opened. ${r.reason} It has been left as it is in this browser, under Projects.`,
  };
}

/** Every project this browser holds, as the text of a file each, for the crash screen's download buttons. Nothing here
 *  needs a project to be readable: one that is not is handed over exactly as it is saved. Pictures and font files are
 *  put back from the browser's big store where that works. */
export function savedProjectList(kv: KV | null = ls()): { id: string; name: string; fileName: string }[] {
  const used = new Set<string>(); // compared without regard to capitals: on most laptops "Salt_Flat" and "salt_flat" are one file
  return readIndex(kv)
    .filter(m => get(kv, slotKey(m.id)) !== null)
    .map(m => {
      const stem = `${m.name.replace(/[^\w-]+/g, '_').slice(0, 60) || 'project'}${m.version ? `_${m.version.replace(/[^\w-]+/g, '_').slice(0, 30)}` : ''}`;
      let fileName = `${stem}.profitshare.json`;
      for (let n = 2; used.has(fileName.toLowerCase()); n++) fileName = `${stem}_${n}.profitshare.json`;
      used.add(fileName.toLowerCase());
      return { id: m.id, name: m.name, fileName };
    });
}
export async function savedProjectText(id: string, kv: KV | null = ls()): Promise<string | null> {
  const raw = get(kv, slotKey(id));
  if (raw === null) return null;
  try {
    const p = JSON.parse(raw) as Project;
    if (!p || typeof p !== 'object' || Array.isArray(p)) return raw;
    return JSON.stringify(await hydrateImages(p), null, 1);
  } catch {
    return raw;
  } // not something this version can take apart: the file is what the browser holds, as it is
}
/** A saved project has just been downloaded as it is in its slot: note that a file holds it (see fileCopies.ts). */
export function noteDownloaded(id: string, kv: KV | null = ls(), now = Date.now()): void {
  const raw = get(kv, slotKey(id));
  if (raw !== null) noteFileCopy(id, markOfText(raw), kv, now);
}
export function downloadText(text: string | Uint8Array, fileName: string, type = 'application/json') {
  const blob = new Blob([text as BlobPart], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function downloadJson(p: Project) {
  const blob = new Blob([JSON.stringify(p, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${p.name.replace(/[^\w-]+/g, '_')}_${p.version.replace(/[^\w-]+/g, '_') || 'v1'}.profitshare.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Several files at once (every saved project from another laptop, say). */
export function pickFiles(accept: string): Promise<File[]> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = true;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.click();
  });
}

export function pickFile(accept: string): Promise<File | null> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}
