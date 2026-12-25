import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearGuestResults, guestResults, sheetId, taskOfExam, taskOfRun } from '../konto';
import { catalog } from '../konto/catalog';
import { MODULES, progressOf } from '../modules/ModulesHub';
import { generateFaultSheet, generateSheet, presetSheet, SHEET_PRESETS } from '../tasks/sheets';

const known = (id: string | null) => expect(Object.keys(catalog)).toContain(id);

describe('konto — id zadań', () => {
  it('mają format przyjmowany przez API', () => {
    for (const id of Object.keys(catalog)) expect(id).toMatch(/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/);
  });
  it('nie zawierają ziarna losowania i są na liście', () => {
    const ids = ['cabling:A:plug', 'linux:123', 'linux-tab:123', 'script:123:bash-users', 'win:5', 'hw:5', 'asm:5', 'cost:5'].map((key) => taskOfRun({ key, title: '' }));
    ids.forEach(known);
    expect(ids.join()).not.toMatch(/123|:5/);
    expect(taskOfRun({ title: 'stary wpis' })).toBeNull();
  });
  it('arkusze i egzaminy', () => {
    for (const s of [...SHEET_PRESETS.map((p) => presetSheet(p.id, 7)), generateSheet(7), generateFaultSheet(7)]) {
      known(`arkusz:${sheetId(s)}`);
      expect(taskOfExam(s.title)).toBe(`egzamin:${sheetId(s)}`);
    }
  });
  it('każdy moduł ma zadania na liście, a postęp z konta go zalicza', () => {
    for (const m of MODULES) {
      const id = Object.keys(catalog).find((x) => x.startsWith(m.stat))!;
      known(id);
      const tasks = { [id]: { status: 'completed' as const, attempts: 1, score: 80, maxScore: 100 } };
      expect(MODULES.filter((x) => progressOf(x.stat, [], tasks).passed)).toEqual([m]);
    }
  });
});

describe('konto — postępy bez konta', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('oddaje tylko ukończone, z najlepszym wynikiem; po dołączeniu reszta zostaje', () => {
    const run = (key: string, percent: number) => ({ module: 'x', title: '', key, percent });
    const m = new Map<string, string>([
      ['netlab-completed-lessons', '["l1"]'],
      ['netlab-trainers', JSON.stringify({ stats: { a: 1 }, runs: [run('win:1', 80), run('win:2', 95), run('cost:1', 40)] })],
      ['netlab-exam-history', JSON.stringify([{ title: 'A2. x', percent: 90, passed: true }, { title: 'A3. x', percent: 10, passed: false }])],
      ['netlab-inf02-project', '{}'],
    ]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) });
    expect(guestResults()).toEqual([
      { task: 'lekcja:l1', status: 'completed' },
      { task: 'win:serwer', status: 'completed', score: 95, maxScore: 100 },
      { task: 'egzamin:a2', status: 'completed', score: 90, maxScore: 100 },
    ]);
    clearGuestResults();
    expect(guestResults()).toEqual([]);
    expect(JSON.parse(m.get('netlab-trainers')!)).toMatchObject({ stats: { a: 1 }, runs: [{ key: 'cost:1' }] });
    expect(m.get('netlab-exam-history')).toContain('A3');
    expect(m.has('netlab-inf02-project')).toBe(true);
  });
  it('uszkodzony zapis nie przeszkadza', () => {
    vi.stubGlobal('localStorage', { getItem: () => '{' });
    expect(guestResults()).toEqual([]);
  });
});
