// ===== Wspólne narzędzia modułów treningowych (Etap 3) =====
import { create } from 'zustand';
import { rngFrom, type Rng } from '../tasks/sheets';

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
}

interface StatsState {
  /** klucz „moduł:kategoria” → licznik prób/poprawnych */
  stats: Record<string, StatRec>;
  runs: ModuleRun[];
  /** najlepsze czasy (s) w trybach na czas */
  best: Record<string, number>;
  record: (key: string, ok: boolean) => void;
  addRun: (r: Omit<ModuleRun, 'date'>) => void;
  setBest: (key: string, sec: number) => boolean;
  reset: (prefix: string) => void;
}

const LS = 'netlab-trainers';
const load = (): Pick<StatsState, 'stats' | 'runs' | 'best'> => {
  try {
    const j = JSON.parse(localStorage.getItem(LS) ?? '');
    return { stats: j.stats ?? {}, runs: j.runs ?? [], best: j.best ?? {} };
  } catch {
    return { stats: {}, runs: [], best: {} };
  }
};

export const useStats = create<StatsState>((set, get) => {
  const save = () => {
    const { stats, runs, best } = get();
    try {
      localStorage.setItem(LS, JSON.stringify({ stats, runs, best }));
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
    addRun: (r) => {
      set({ runs: [{ ...r, date: new Date().toLocaleString('pl-PL') }, ...get().runs].slice(0, 200) });
      save();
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
  };
});

export const fmtTime = (sec: number) => `${Math.floor(sec / 60)}:${pad2(Math.floor(sec % 60))}`;
