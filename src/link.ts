/**
 * Odnośniki do konkretnych ćwiczeń (używają ich lekcje na szybkie-kursiki.pl, plik main_app/tool_links.py):
 *   #/lekcja/l1   #/zadanie/t1   #/arkusz/a1   #/modul/linux   #/moduly   #/zadania   #/lekcje
 * Nie zmieniaj identyfikatorów bez poprawienia tamtego pliku.
 */
import { LESSONS } from './learn/lessons';
import { useNav, type ModuleId } from './modules/common';
import { useStore } from './store/store';
import { presetSheet, randomSeed, SHEET_PRESETS } from './tasks/sheets';
import { TASKS } from './tasks/tasks';

const MODULE_IDS: ModuleId[] = ['cabling', 'addressing', 'winserver', 'linux', 'scripts', 'hardware', 'assembly', 'cost'];

export type Link =
  | { kind: 'lekcja'; id: string }
  | { kind: 'zadanie'; id: string }
  | { kind: 'arkusz'; id: string }
  | { kind: 'modul'; id: ModuleId }
  | { kind: 'moduly' }
  | { kind: 'zadania' }
  | { kind: 'lekcje' };

export function parseLink(hash: string): Link | null {
  const m = /^#\/([a-z]+)(?:\/([a-z0-9]+))?\/?$/.exec(hash);
  if (!m) return null;
  const [, kind, id] = m;
  if (id === undefined) return kind === 'moduly' || kind === 'zadania' || kind === 'lekcje' ? { kind } : null;
  if (kind === 'lekcja' && LESSONS.some((l) => l.id === id)) return { kind, id };
  if (kind === 'zadanie' && TASKS.some((t) => t.id === id)) return { kind, id };
  if (kind === 'arkusz' && SHEET_PRESETS.some((p) => p.id === id)) return { kind, id };
  if (kind === 'modul' && MODULE_IDS.some((x) => x === id)) return { kind, id: id as ModuleId };
  return null;
}

/** Otwiera ćwiczenie. Praca na planszy jest zastępowana dopiero po potwierdzeniu, a trwający egzamin ma pierwszeństwo. */
export function openLink(link: Link, ask: (text: string) => boolean): void {
  const s = useStore.getState();
  if (s.exam) return s.log('info', 'Trwa egzamin – odnośnik do innego ćwiczenia został pominięty.');
  useStore.setState({ welcomeOpen: false });
  const nav = useNav.getState();
  if (link.kind === 'modul') return nav.open(link.id);
  if (link.kind === 'moduly') return nav.showHub();
  nav.close();
  if (link.kind === 'zadania') return s.setTaskPanel(true);
  if (link.kind === 'lekcje') return s.setLearnPanel(true);

  const replace = () =>
    !s.project.devices.length || ask('Otworzyć ćwiczenie z odnośnika? Bieżąca topologia zostanie zastąpiona (wyeksportuj ją wcześniej, jeśli chcesz ją zachować).');
  if (link.kind === 'lekcja') {
    if (s.learn?.lessonId === link.id) return s.setLearnPanel(true);
    if (replace()) s.startLesson(link.id);
  } else if (link.kind === 'zadanie') {
    if (s.project.taskId !== link.id || s.project.sheet) {
      if (!replace()) return;
      s.exitLesson();
      s.loadTask(link.id);
    }
    s.setTaskPanel(true);
  } else {
    if (s.project.sheet?.preset !== link.id) {
      if (!replace()) return;
      s.loadSheet(presetSheet(link.id, randomSeed()));
    }
    s.setTaskPanel(true);
  }
}

/** Obsługuje bieżący adres i usuwa z niego odnośnik, żeby odświeżenie strony nie wczytało ćwiczenia od nowa. */
export function followHash(): void {
  const link = parseLink(location.hash);
  if (!link) return;
  history.replaceState(null, '', location.pathname + location.search);
  openLink(link, (t) => confirm(t));
}
