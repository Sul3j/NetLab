// Konto ucznia (szybkie-kursiki.pl). Ten plik ładuje się przed aplikacją, więc nie importuje jej modułów.
import { Account, type Result } from './sk-konto.js';

/** Próg zaliczenia modułów i egzaminów (%) */
const PASS = 75;
export const LESSONS_KEY = 'netlab-completed-lessons';
export const HISTORY_KEY = 'netlab-exam-history';
export const TRAINERS_KEY = 'netlab-trainers';

interface Run {
  module: string;
  title: string;
  percent: number;
  key?: string;
  task?: string;
}
interface Exam {
  title: string;
  percent: number;
  passed: boolean;
}

/** Stałe id zadania na koncie. W kluczu przebiegu jest ziarno losowania, którego id nie zawiera. */
export function taskOfRun(r: Pick<Run, 'key' | 'task' | 'title'>): string | null {
  if (r.task) return r.task;
  const [kind, ...rest] = (r.key ?? '').split(':');
  switch (kind) {
    case 'cabling':
      return r.key!;
    case 'linux':
      return 'linux:serwer';
    case 'linux-tab':
      return 'linux:polecenia';
    case 'script':
      return `script:${rest[1]}`;
    case 'win':
      return 'win:serwer';
    case 'hw':
      return 'hw:podzespoly';
    case 'asm':
      return 'asm:montaz';
    case 'cost':
      return 'cost:kosztorys';
    default:
      return null; // stare wpisy bez klucza
  }
}

/** Część id wspólna dla ćwiczenia („arkusz:…”) i egzaminu („egzamin:…”) */
export const sheetId = (s: { preset?: string; faults?: unknown[] }) => (s.faults?.length ? 'blad' : (s.preset ?? 'losowy'));

/** Historia egzaminów zna tylko tytuł arkusza */
export function taskOfExam(title: string): string | null {
  const preset = /^A(\d+)\. /.exec(title);
  if (preset) return `egzamin:a${preset[1]}`;
  return title.startsWith('Arkusz losowy') ? 'egzamin:losowy' : title.startsWith('Znajdź błąd') ? 'egzamin:blad' : null;
}

const read = <T,>(key: string, def: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? def;
  } catch {
    return def;
  }
};
const runDone = (r: Run) => r.percent >= PASS && taskOfRun(r) !== null;
const examDone = (e: Exam) => e.passed && taskOfExam(e.title) !== null;

/** Zadania ukończone bez konta, każde raz, z najlepszym wynikiem */
export function guestResults(): Result[] {
  const best = new Map<string, number>();
  const add = (task: string, percent: number) => best.set(task, Math.max(percent, best.get(task) ?? 0));
  read<{ runs?: Run[] }>(TRAINERS_KEY, {}).runs?.filter(runDone).forEach((r) => add(taskOfRun(r)!, r.percent));
  read<Exam[]>(HISTORY_KEY, []).filter(examDone).forEach((e) => add(taskOfExam(e.title)!, e.percent));
  return [
    ...read<string[]>(LESSONS_KEY, []).map((id): Result => ({ task: `lekcja:${id}`, status: 'completed' })),
    ...[...best].map(([task, score]): Result => ({ task, status: 'completed', score, maxScore: 100 })),
  ];
}

/** Znika to, co trafiło na konto; projekt, prace w toku i niezaliczone wyniki zostają */
export function clearGuestResults() {
  const trainers = read<{ runs?: Run[] }>(TRAINERS_KEY, {});
  localStorage.removeItem(LESSONS_KEY);
  localStorage.setItem(TRAINERS_KEY, JSON.stringify({ ...trainers, runs: trainers.runs?.filter((r) => !runDone(r)) ?? [] }));
  localStorage.setItem(HISTORY_KEY, JSON.stringify(read<Exam[]>(HISTORY_KEY, []).filter((e) => !examDone(e))));
}

export const account = new Account({
  tool: 'net-lab',
  portal: import.meta.env.VITE_SK_PORTAL || undefined,
  guest: { read: guestResults, clear: clearGuestResults },
});
