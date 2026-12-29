import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openLink, parseLink } from '../link';
import { LESSONS } from '../learn/lessons';
import { useNav } from '../modules/common';
import { MODULES } from '../modules/ModulesHub';
import { useStore } from '../store/store';
import { SHEET_PRESETS } from '../tasks/sheets';
import { TASKS } from '../tasks/tasks';

// magazyn (store) czyta localStorage już przy wczytaniu modułu
vi.hoisted(() => {
  const m = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
});

const yes = () => true;
const go = (hash: string, ask: (t: string) => boolean = yes) => openLink(parseLink(hash)!, ask);

beforeEach(() => {
  useStore.setState({ exam: null, learn: null, taskPanel: false, learnPanel: false, welcomeOpen: true });
  useStore.getState().newProject();
  useNav.getState().close();
});

describe('odnośniki do ćwiczeń', () => {
  it('rozpoznaje wszystkie lekcje, zadania, arkusze i moduły', () => {
    for (const l of LESSONS) expect(parseLink(`#/lekcja/${l.id}`)).toEqual({ kind: 'lekcja', id: l.id });
    for (const t of TASKS) expect(parseLink(`#/zadanie/${t.id}`)).toEqual({ kind: 'zadanie', id: t.id });
    for (const p of SHEET_PRESETS) expect(parseLink(`#/arkusz/${p.id}`)).toEqual({ kind: 'arkusz', id: p.id });
    for (const m of MODULES) expect(parseLink(`#/modul/${m.id}`)).toEqual({ kind: 'modul', id: m.id });
  });
  it('pomija nieznane adresy', () => {
    for (const h of ['', '#', '#/', '#/lekcja', '#/lekcja/l99', '#/modul/x', '#/zadania/t1', '#/inne', '#konto']) expect(parseLink(h)).toBeNull();
  });
  it('wczytuje zadanie, arkusz i lekcję', () => {
    go('#/zadanie/t4');
    expect(useStore.getState()).toMatchObject({ taskPanel: true, welcomeOpen: false, project: { taskId: 't4' } });
    go('#/arkusz/a6');
    expect(useStore.getState().project.sheet?.preset).toBe('a6');
    go('#/lekcja/l6');
    expect(useStore.getState()).toMatchObject({ learnPanel: true, taskPanel: false, learn: { lessonId: 'l6' } });
  });
  it('moduł nie rusza planszy', () => {
    go('#/zadanie/t1');
    const p = useStore.getState().project;
    go('#/modul/linux');
    expect(useNav.getState().module).toBe('linux');
    expect(useStore.getState().project).toBe(p);
  });
  it('bez zgody zostawia pracę ucznia, a ponowne wejście w to samo zadanie o nic nie pyta', () => {
    go('#/zadanie/t1');
    const p = useStore.getState().project;
    go('#/zadanie/t2', () => false);
    expect(useStore.getState().project).toBe(p);
    const ask = vi.fn(() => true);
    go('#/zadanie/t1', ask);
    expect(ask).not.toHaveBeenCalled();
    expect(useStore.getState().project).toBe(p);
  });
  it('nie przerywa egzaminu', () => {
    useStore.setState({ exam: { startedAt: Date.now(), durationMin: 150, title: 'x' } });
    const p = useStore.getState().project;
    go('#/zadanie/t1');
    go('#/modul/linux');
    expect(useStore.getState().project).toBe(p);
    expect(useNav.getState().module).toBeNull();
  });
});
