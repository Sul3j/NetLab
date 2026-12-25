// Pamięć przeglądarki osobna dla każdego konta. Gość ma te same klucze co zawsze (SCOPE = '').
// Moduł wczytuje się razem z aplikacją, czyli już po ustaleniu, kto jest zalogowany. Zmiana konta przeładowuje stronę (main.tsx).
import { useSyncExternalStore } from 'react';
import { account } from './index';
import type { Result, TaskState } from './sk-konto.js';

export const LOGIN = account.state.login;
const SCOPE = account.scope;

/** Po wylogowaniu (także w innej karcie) nic nie może wrócić pod klucze tego konta */
const active = () => !LOGIN || (account.state.login === LOGIN && localStorage.getItem('sk:active') === LOGIN);

export const storage = {
  getItem: (key: string) => localStorage.getItem(SCOPE + key),
  setItem: (key: string, value: string) => {
    if (active()) localStorage.setItem(SCOPE + key, value);
  },
  removeItem: (key: string) => localStorage.removeItem(SCOPE + key),
};

/** Zapis na koncie; bez konta nic nie robi */
export function report(r: Result) {
  if (LOGIN && account.state.login === LOGIN) account.report(r);
}

export const PROJECT_KEY = 'netlab-inf02-project';
export const DRAFT = 'netlab-draft:';

/** To, co uczeń miał na ekranie, zanim kliknął „Zaloguj się” */
export interface Carry {
  project?: unknown;
  module?: string | null;
  draft?: string | null;
}
const carry = LOGIN ? (account.takeCarry() as Carry | null) : null;
if (carry?.project) storage.setItem(PROJECT_KEY, JSON.stringify(carry.project));
if (carry?.module && carry.draft) storage.setItem(DRAFT + carry.module, carry.draft);
export const carriedModule = carry?.module ?? null;

export type Tasks = Record<string, TaskState>;
export const completedLessonsOf = (tasks: Tasks) =>
  Object.keys(tasks)
    .filter((id) => id.startsWith('lekcja:') && tasks[id].status === 'completed')
    .map((id) => id.slice('lekcja:'.length));

const subscribe = (fn: () => void) => account.subscribe(fn);
const tasks = () => account.state.tasks;
/** Zadania na koncie (puste dla gościa) */
export const useAccountTasks = (): Tasks => useSyncExternalStore(subscribe, tasks, tasks);
