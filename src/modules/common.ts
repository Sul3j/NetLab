// ===== Wspólne narzędzia modułów treningowych (Etap 3) =====
import { create } from 'zustand';
import { rngFrom, type Rng } from '../tasks/sheets';
import { taskOfRun, TRAINERS_KEY as LS } from '../konto';
import { carriedModule, DRAFT, report, storage } from '../konto/storage';

export { rngFrom };
export type { Rng };

export const pick = <T,>(r: Rng, a: readonly T[]): T => a[Math.floor(r() * a.length)];
export const int = (r: Rng, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
export function shuffle<T>(r: Rng, a: readonly T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}
export const newSeed = () => (Math.random() * 2 ** 31) >>> 0;
export const pad2 = (n: number) => String(n).padStart(2, '0');

/** Normalizacja odpowiedzi tekstowej (wielkość liter, spacje, polskie znaki) */
export const norm = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/\s+/g, ' ');

/** Pozycja checklisty modułu (zgodna z kartą oceny zadań sieciowych) */
export interface ModuleCheck {
  label: string;
  ok: boolean;
  detail?: string;
  points: number;
}

export const scoreOf = (c: ModuleCheck[]) => {
  const max = c.reduce((s, x) => s + x.points, 0);
  const score = c.reduce((s, x) => s + (x.ok ? x.points : 0), 0);
  return { score, max, percent: max ? Math.round((score / max) * 100) : 0 };
};

// ---------------------------------------------------------------- statystyki (localStorage)
export interface StatRec {
  attempts: number;
  correct: number;
}
export interface ModuleRun {
  date: string;
  module: string;
  title: string;
  percent: number;
  seconds?: number;
  /** identyfikator konkretnego zadania — kolejne sprawdzenia tego samego zadania nie tworzą nowych wpisów */
  key?: string;
  /** stałe id zadania na koncie ucznia; potrzebne tylko bez `key` (zob. taskOfRun) */
  task?: string;
  /** liczba sprawdzeń tego samego zadania */
  tries?: number;
}

/** Próg zaliczenia — jak na egzaminie praktycznym */
export const PASS = 75;

export interface RunOptions {
  /** sprawdzenie ujawnia poprawne odpowiedzi, więc liczy się tylko pierwszy wynik */
  firstOnly?: boolean;
}

/** Dopisuje przebieg do historii; to samo zadanie (key) aktualizuje istniejący wpis */
export function mergeRun(runs: ModuleRun[], r: ModuleRun, o: RunOptions = {}): ModuleRun[] {
  const old = r.key ? runs.find((x) => x.key === r.key) : undefined;
  if (!old) return [{ ...r, tries: 1 }, ...runs].slice(0, 200);
  const percent = o.firstOnly ? old.percent : Math.max(old.percent, r.percent);
  return [{ ...r, percent, tries: (old.tries ?? 1) + 1 }, ...runs.filter((x) => x !== old)];
}

interface StatsState {
  /** klucz „moduł:kategoria” → licznik prób/poprawnych */
  stats: Record<string, StatRec>;
  runs: ModuleRun[];
  /** najlepsze czasy (s) w trybach na czas */
  best: Record<string, number>;
  record: (key: string, ok: boolean) => void;
  /** zwraca true przy pierwszym sprawdzeniu danego zadania */
  addRun: (r: Omit<ModuleRun, 'date' | 'tries'>, o?: RunOptions) => boolean;
  setBest: (key: string, sec: number) => boolean;
  reset: (prefix: string) => void;
  clearAll: () => void;
}

const load = (): Pick<StatsState, 'stats' | 'runs' | 'best'> => {
  try {
    const j = JSON.parse(storage.getItem(LS) ?? '');
    return { stats: j.stats ?? {}, runs: j.runs ?? [], best: j.best ?? {} };
  } catch {
    return { stats: {}, runs: [], best: {} };
  }
};

export const useStats = create<StatsState>((set, get) => {
  const save = () => {
    const { stats, runs, best } = get();
    try {
      storage.setItem(LS, JSON.stringify({ stats, runs, best }));
    } catch {
      /* brak localStorage (testy) */
    }
  };
  return {
    ...(typeof localStorage !== 'undefined' ? load() : { stats: {}, runs: [], best: {} }),
    record: (key, ok) => {
      const s = { ...get().stats };
      const r = s[key] ?? { attempts: 0, correct: 0 };
      s[key] = { attempts: r.attempts + 1, correct: r.correct + (ok ? 1 : 0) };
      set({ stats: s });
      save();
    },
    addRun: (r, o) => {
      const first = !r.key || !get().runs.some((x) => x.key === r.key);
      set({ runs: mergeRun(get().runs, { ...r, date: new Date().toLocaleString('pl-PL') }, o) });
      save();
      const task = taskOfRun(r);
      if (task && (first || !o?.firstOnly)) report({ task, status: r.percent >= PASS ? 'completed' : 'attempted', score: r.percent, maxScore: 100 });
      return first;
    },
    setBest: (key, sec) => {
      const b = get().best[key];
      if (b !== undefined && b <= sec) return false;
      set({ best: { ...get().best, [key]: sec } });
      save();
      return true;
    },
    reset: (prefix) => {
      const s = Object.fromEntries(Object.entries(get().stats).filter(([k]) => !k.startsWith(prefix)));
      set({ stats: s, runs: get().runs.filter((r) => !r.module.startsWith(prefix)) });
      save();
    },
    clearAll: () => {
      set({ stats: {}, runs: [], best: {} });
      save();
    },
  };
});

export const fmtTime = (sec: number) => `${Math.floor(sec / 60)}:${pad2(Math.floor(sec % 60))}`;

// ---------------------------------------------------------------- wersje robocze (praca w toku przetrwa odświeżenie strony)
/** Zwiększ po zmianie generatorów zadań — stare wersje robocze przestaną pasować do ziarna */
const DRAFT_VERSION = 1;

/** Odtwarza stan modułu; uszkodzony zapis jest pomijany i moduł startuje od nowa */
export function restoreDraft<D, S>(name: string, restore: (d: D) => S, fresh: () => S): S {
  try {
    const j = JSON.parse(storage.getItem(DRAFT + name) ?? 'null');
    if (j?.v === DRAFT_VERSION) return restore(j.data as D);
  } catch {
    /* brak localStorage albo uszkodzony zapis */
  }
  return fresh();
}

/** Zapisuje wybraną część stanu po każdej zmianie (z opóźnieniem, aby nie zapisywać przy każdym znaku) */
export function autosaveDraft<S>(name: string, store: { getState: () => S; subscribe: (f: () => void) => unknown }, select: (s: S) => unknown) {
  if (typeof window === 'undefined') return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    try {
      storage.setItem(DRAFT + name, JSON.stringify({ v: DRAFT_VERSION, data: select(store.getState()) }));
    } catch {
      /* brak miejsca — praca pozostaje w pamięci */
    }
  };
  store.subscribe(() => {
    clearTimeout(timer);
    timer = setTimeout(flush, 400);
  });
  window.addEventListener('pagehide', flush);
}

export function clearDraft(name: string) {
  try {
    storage.removeItem(DRAFT + name);
  } catch {
    /* brak localStorage */
  }
}

// ---------------------------------------------------------------- nawigacja między symulatorem a modułami
export type ModuleId = 'cabling' | 'addressing' | 'winserver' | 'linux' | 'scripts' | 'hardware' | 'assembly' | 'cost';

interface NavState {
  /** null = symulator sieci */
  module: ModuleId | null;
  /** ekran wyboru modułów */
  hub: boolean;
  open: (m: ModuleId) => void;
  showHub: () => void;
  close: () => void;
}

export const useNav = create<NavState>((set) => ({
  module: carriedModule as ModuleId | null,
  hub: false,
  open: (module) => set({ module, hub: false }),
  showHub: () => set({ hub: true, module: null }),
  close: () => set({ hub: false, module: null }),
}));
