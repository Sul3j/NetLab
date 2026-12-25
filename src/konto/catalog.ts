// Wszystkie id zadań zapisywanych na koncie, z opisem dla nauczyciela. Używa tego tylko scripts/lista-zadan.mjs i testy.
import { LESSONS } from '../learn/lessons';
import { QKIND_LABEL } from '../modules/addressing';
import { JOB_LABEL, TARGET_LABEL } from '../modules/cabling';
import { rngFrom } from '../modules/common';
import { generateScriptTasks } from '../modules/scripts';
import { SHEET_PRESETS } from '../tasks/sheets';
import { TASKS } from '../tasks/tasks';

const sheets = (prefix: string, name: string) => [
  ...SHEET_PRESETS.map((s) => [`${prefix}:${s.id}`, `${name} ${s.title}`]),
  [`${prefix}:losowy`, `${name} losowy`],
  [`${prefix}:blad`, `${name}: znajdź błąd`],
];

export const catalog: Record<string, string> = Object.fromEntries([
  ...LESSONS.map((l, i) => [`lekcja:${l.id}`, `Lekcja ${i + 1}. ${l.title}`]),
  ...TASKS.map((t) => [`zadanie:${t.id}`, `Zadanie ${t.title}`]),
  ...sheets('arkusz', 'Arkusz'),
  ...sheets('egzamin', 'Egzamin 150 min: arkusz').filter(([id]) => id !== 'egzamin:blad'),
  ...(['B', 'A'] as const).flatMap((s) => Object.entries(TARGET_LABEL).map(([k, v]) => [`cabling:${s}:${k}`, `Zarabianie T568${s}: ${v}`])),
  ...Object.entries(JOB_LABEL).map(([k, v]) => [`cabling:czas:${k}`, `Na czas: ${v}`]),
  ['cabling:diagnoza', 'Diagnoza testerem okablowania'],
  ['addr:mix', 'Adresacja: mix'],
  ['addr:weak', 'Adresacja: słabe tematy'],
  ...Object.entries(QKIND_LABEL).map(([k, v]) => [`addr:${k}`, `Adresacja: ${v}`]),
  ['win:serwer', 'Windows Server: konfiguracja'],
  ['linux:serwer', 'Linux: konfiguracja serwera'],
  ['linux:polecenia', 'Linux: tabela poleceń'],
  ...generateScriptTasks(rngFrom(1)).map((t) => [`script:${t.id}`, `Skrypt: ${t.title}`]),
  ['hw:podzespoly', 'Identyfikacja podzespołów'],
  ['asm:montaz', 'Montaż komputera'],
  ['asm:czesci', 'Dobór części (quiz)'],
  ['cost:kosztorys', 'Kosztorys'],
]);
