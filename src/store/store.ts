import { create } from 'zustand';
import { produce } from 'immer';
import type { CableType, Device, DeviceType, LinkEnd, Project, SheetSpec } from '../engine/types';
import { CABLE_LABEL } from '../engine/types';
import { createDevice, emptyProject, nextName, normalizeProject, uid } from '../engine/factory';
import { NetworkModel, type Learn, type PathSeg } from '../engine/network';
import { runTask, TASKS, type TaskResult } from '../tasks/tasks';
import { buildSheetProject, groupScores, runSheet, type GroupScore } from '../tasks/sheets';
import { LESSONS } from '../learn/lessons';
import { ipToStr } from '../engine/ip';
import { useNav } from '../modules/common';
import { account, HISTORY_KEY, LESSONS_KEY, sheetId } from '../konto';
import { completedLessonsOf, LOGIN, PROJECT_KEY as STORAGE_KEY, report, storage } from '../konto/storage';

export type Tool = { kind: 'select' } | { kind: 'cable'; cable: CableType } | { kind: 'pdu' };
export type Selection = { kind: 'device'; id: string } | { kind: 'link'; id: string } | null;

export interface LogEntry {
  id: string;
  time: string;
  level: 'info' | 'ok' | 'error' | 'hint';
  text: string;
}

export interface Anim {
  id: number;
  segs: PathSeg[];
  ok: boolean;
  failAt?: string;
  failFrom?: string;
}

export interface ExamState {
  startedAt: number;
  durationMin: number;
  title: string;
}

export interface ExamRecord {
  id: string;
  date: string;
  title: string;
  score: number;
  max: number;
  percent: number;
  passed: boolean;
  minutes: number;
  groups: GroupScore[];
  faults?: number;
}

/** Próg zdania części praktycznej (jak w egzaminie zawodowym) */
export const EXAM_PASS = 75;
export const EXAM_MINUTES = 150;

interface State {
  project: Project;
  selection: Selection;
  tool: Tool;
  pending: LinkEnd | null;
  pduSrc: string | null;
  view: { x: number; y: number; zoom: number };
  logs: LogEntry[];
  anim: Anim | null;
  inspector: boolean;
  terminals: Record<string, string[]>;
  taskPanel: boolean;
  taskResult: TaskResult | null;
  calcOpen: boolean;
  /** Liczniki akcji użytkownika – używane przez tryb nauki do weryfikacji kroków */
  events: Record<string, number>;
  learnPanel: boolean;
  learn: { lessonId: string; done: number } | null;
  completedLessons: string[];
  tourOpen: boolean;
  welcomeOpen: boolean;
  /** Zwiększany, gdy plansza ma dopasować widok do topologii */
  fitRequest: number;
  /** Okno z treścią arkusza */
  sheetOpen: boolean;
  exam: ExamState | null;
  /** Wynik zakończonego egzaminu (karta oceny) */
  examResult: (ExamRecord & { result: TaskResult }) | null;
  examHistory: ExamRecord[];

  mutate: (fn: (p: Project) => void) => void;
  updateDevice: (id: string, fn: (d: Device) => void) => void;
  addDevice: (type: DeviceType, x: number, y: number) => void;
  removeDevice: (id: string) => void;
  addLink: (type: CableType, a: LinkEnd, b: LinkEnd) => string | null;
  removeLink: (id: string) => void;
  setTool: (t: Tool) => void;
  setPending: (e: LinkEnd | null) => void;
  setPduSrc: (id: string | null) => void;
  select: (s: Selection) => void;
  setView: (v: Partial<State['view']>) => void;
  log: (level: LogEntry['level'], text: string) => void;
  clearLogs: () => void;
  applyLearns: (l: Learn[]) => void;
  animate: (a: Omit<Anim, 'id'>) => void;
  sendPdu: (srcId: string, dstId: string) => void;
  toggleInspector: () => void;
  setAutoMdix: (v: boolean) => void;
  termAppend: (id: string, lines: string[], clear?: boolean) => void;
  loadProject: (p: unknown) => void;
  newProject: () => void;
  loadTask: (id: string) => void;
  checkTask: () => void;
  setTaskPanel: (v: boolean) => void;
  setCalcOpen: (v: boolean) => void;
  track: (ev: string) => void;
  setLearnPanel: (v: boolean) => void;
  startLesson: (id: string) => void;
  advanceLesson: (done: number) => void;
  exitLesson: () => void;
  setTour: (v: boolean) => void;
  setWelcome: (v: boolean) => void;
  loadSheet: (spec: SheetSpec) => void;
  setSheetOpen: (v: boolean) => void;
  startExam: (spec: SheetSpec) => void;
  finishExam: (auto?: boolean) => void;
  closeExamResult: () => void;
  clearExamHistory: () => void;
}

const EXAM_KEY = 'netlab-exam';

function loadSaved(): Project {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw) return normalizeProject(JSON.parse(raw));
  } catch {
    /* uszkodzony zapis – start od zera */
  }
  return emptyProject();
}

let animId = 0;
const WELCOME_KEY = 'netlab-welcome-seen';
const readJson = <T,>(k: string, def: T): T => {
  try {
    const r = storage.getItem(k);
    return r ? (JSON.parse(r) as T) : def;
  } catch {
    return def;
  }
};

export const useStore = create<State>((set, get) => ({
  project: loadSaved(),
  selection: null,
  tool: { kind: 'select' },
  pending: null,
  pduSrc: null,
  view: { x: 40, y: 40, zoom: 1 },
  logs: [],
  anim: null,
  inspector: !storage.getItem(EXAM_KEY),
  terminals: {},
  taskPanel: false,
  taskResult: null,
  calcOpen: false,
  events: {},
  learnPanel: false,
  learn: null,
  completedLessons: LOGIN ? completedLessonsOf(account.state.tasks) : readJson<string[]>(LESSONS_KEY, []),
  tourOpen: false,
  welcomeOpen: !localStorage.getItem(WELCOME_KEY),
  fitRequest: 0,
  sheetOpen: false,
  exam: readJson<ExamState | null>(EXAM_KEY, null),
  examResult: null,
  examHistory: readJson<ExamRecord[]>(HISTORY_KEY, []),

  mutate: (fn) => set((s) => ({ project: produce(s.project, fn) })),
  updateDevice: (id, fn) =>
    get().mutate((p) => {
      const d = p.devices.find((x) => x.id === id);
      if (d) fn(d);
    }),
  addDevice: (type, x, y) => {
    const p = get().project;
    const d = createDevice(type, nextName(p, type), Math.round(x), Math.round(y));
    get().mutate((pp) => {
      pp.devices.push(d);
    });
    set({ selection: { kind: 'device', id: d.id } });
    get().log('info', `Dodano urządzenie ${d.name}`);
  },
  removeDevice: (id) => {
    const name = get().project.devices.find((d) => d.id === id)?.name;
    get().mutate((p) => {
      p.devices = p.devices.filter((d) => d.id !== id);
      p.links = p.links.filter((l) => l.a.deviceId !== id && l.b.deviceId !== id);
    });
    set((s) => ({ selection: s.selection?.id === id ? null : s.selection }));
    if (name) get().log('info', `Usunięto ${name}`);
  },
  addLink: (type, a, b) => {
    const p = get().project;
    if (a.deviceId === b.deviceId) return 'Nie można połączyć urządzenia z samym sobą.';
    const used = (e: LinkEnd) => p.links.some((l) => (l.a.deviceId === e.deviceId && l.a.portId === e.portId) || (l.b.deviceId === e.deviceId && l.b.portId === e.portId));
    if (used(a) || used(b)) return 'Port jest już zajęty innym kablem.';
    const pa = p.devices.find((d) => d.id === a.deviceId)?.ports.find((x) => x.id === a.portId);
    const pb = p.devices.find((d) => d.id === b.deviceId)?.ports.find((x) => x.id === b.portId);
    if (!pa || !pb) return 'Nieznany port.';
    if (pa.medium === 'wireless' || pb.medium === 'wireless') return 'Interfejsu Wi-Fi nie łączy się kablem — skonfiguruj SSID/hasło w zakładce Wi-Fi.';
    const id = uid('l');
    get().mutate((pp) => {
      pp.links.push({ id, type, a, b });
    });
    const m = getModel(get().project);
    const st = m.linkState.get(id);
    const label = `${m.endLabel(a)} ↔ ${m.endLabel(b)} (${CABLE_LABEL[type]})`;
    if (st?.up) get().log('ok', `Połączono ${label} — łącze aktywne`);
    else {
      get().log('error', `Połączono ${label} — łącze NIEAKTYWNE`);
      if (get().inspector && st?.reason) get().log('hint', st.reason);
    }
    return null;
  },
  removeLink: (id) => {
    get().mutate((p) => {
      p.links = p.links.filter((l) => l.id !== id);
    });
    set((s) => ({ selection: s.selection?.id === id ? null : s.selection }));
  },
  setTool: (t) => set({ tool: t, pending: null, pduSrc: null }),
  setPending: (e) => set({ pending: e }),
  setPduSrc: (id) => set({ pduSrc: id }),
  select: (s) => {
    set({ selection: s });
    if (s?.kind === 'device') get().track('select-device');
    if (s?.kind === 'link') get().track('select-link');
  },
  setView: (v) => {
    if (v.zoom !== undefined && v.zoom !== get().view.zoom) get().track('zoom');
    if ((v.x !== undefined || v.y !== undefined) && v.zoom === undefined) get().track('pan');
    set((s) => ({ view: { ...s.view, ...v } }));
  },
  log: (level, text) =>
    set((s) => ({ logs: [...s.logs.slice(-300), { id: uid('log'), time: new Date().toLocaleTimeString('pl-PL'), level, text }] })),
  clearLogs: () => set({ logs: [] }),
  applyLearns: (learns) => {
    if (!learns.length) return;
    get().mutate((p) => {
      for (const l of learns) {
        const sw = p.devices.find((d) => d.id === l.switchId)?.sw;
        if (!sw) continue;
        const e = sw.macTable.find((x) => x.mac === l.mac && x.vlan === l.vlan);
        if (e) e.port = l.port;
        else sw.macTable.push({ mac: l.mac, port: l.port, vlan: l.vlan });
      }
    });
  },
  animate: (a) => set({ anim: { ...a, id: ++animId } }),
  sendPdu: (srcId, dstId) => {
    const m = getModel(get().project);
    const src = m.dev(srcId)!, dst = m.dev(dstId)!;
    const ip = m.primaryIp(dstId);
    if (ip === null) {
      get().log('error', `PDU: ${dst.name} nie ma adresu IP.`);
      return;
    }
    const r = m.ping(srcId, ip);
    get().applyLearns(r.learns);
    get().animate({ segs: r.segs, ok: r.ok, failAt: r.failure?.atDevice });
    get().track(r.ok ? 'pdu-ok' : 'pdu-fail');
    if (r.ok) get().log('ok', `PDU ICMP ${src.name} → ${dst.name} (${ipToStr(ip)}): sukces${r.natUsed ? ' (przez NAT)' : ''}`);
    else {
      get().log('error', `PDU ICMP ${src.name} → ${dst.name} (${ipToStr(ip)}): ${r.failure?.message}`);
      if (get().inspector) r.failure?.hints.filter(Boolean).forEach((h) => get().log('hint', h));
    }
  },
  toggleInspector: () => {
    if (get().exam) return get().log('info', 'Tryb egzaminu: Inspektor jest niedostępny.');
    set((s) => ({ inspector: !s.inspector }));
    get().track('inspector-toggle');
  },
  setAutoMdix: (v) => {
    get().mutate((p) => {
      p.settings.autoMdix = v;
    });
    get().log('info', `Auto-MDIX ${v ? 'włączony — typ skrętki nie ma znaczenia' : 'wyłączony — obowiązują klasyczne zasady doboru kabla'}`);
  },
  termAppend: (id, lines, clear) =>
    set((s) => ({ terminals: { ...s.terminals, [id]: [...(clear ? [] : s.terminals[id] ?? []), ...lines].slice(-800) } })),
  loadProject: (raw) => {
    if (get().exam) return get().log('error', 'Trwa egzamin – zakończ go, zanim wczytasz inny projekt.');
    const p = normalizeProject(raw);
    set({ project: p, selection: null, terminals: {}, taskResult: null, anim: null, pending: null });
    get().log('info', `Wczytano projekt „${p.name}”`);
  },
  newProject: () => {
    if (get().exam) return get().log('error', 'Trwa egzamin – zakończ go, zanim utworzysz nowy projekt.');
    set({ project: emptyProject(), selection: null, terminals: {}, taskResult: null, anim: null, view: { x: 40, y: 40, zoom: 1 } });
    get().log('info', 'Utworzono nowy projekt (tryb swobodny / Sandbox)');
  },
  loadTask: (id) => {
    if (get().exam) return get().log('error', 'Trwa egzamin – zakończ go, zanim załadujesz inne zadanie.');
    const t = TASKS.find((x) => x.id === id);
    if (!t) return;
    set({ project: t.build(), selection: null, terminals: {}, taskResult: null, anim: null, view: { x: 40, y: 40, zoom: 1 }, tool: { kind: 'select' }, fitRequest: get().fitRequest + 1 });
    get().log('info', `Załadowano zadanie: ${t.title}`);
  },
  checkTask: () => {
    if (get().exam) return;
    const p = get().project;
    const t = TASKS.find((x) => x.id === p.taskId);
    if (!t && !p.sheet) return;
    const r = p.sheet ? runSheet(p) : runTask(t!, p);
    set({ taskResult: r });
    report({ task: p.sheet ? `arkusz:${sheetId(p.sheet)}` : `zadanie:${t!.id}`, status: r.percent === 100 ? 'completed' : 'attempted', score: r.score, maxScore: r.max });
    get().track('task-check');
    get().log(r.percent === 100 ? 'ok' : 'info', `Sprawdzenie zadania: ${r.score}/${r.max} pkt (${r.percent}%)`);
  },
  setTaskPanel: (v) => {
    set(v ? { taskPanel: true, learnPanel: false } : { taskPanel: false });
    if (v) get().track('tasks-open');
  },
  setCalcOpen: (v) => {
    if (v && get().exam) return get().log('info', 'Tryb egzaminu: kalkulator podsieci jest niedostępny – licz samodzielnie.');
    set({ calcOpen: v });
    if (v) get().track('calc-open');
  },
  track: (ev) => set((s) => ({ events: { ...s.events, [ev]: (s.events[ev] ?? 0) + 1 } })),
  setLearnPanel: (v) => {
    if (v && get().exam) return get().log('info', 'Tryb egzaminu: lekcje są niedostępne.');
    set(v ? { learnPanel: true, taskPanel: false } : { learnPanel: false });
  },
  startLesson: (id) => {
    if (get().exam) return;
    const l = LESSONS.find((x) => x.id === id);
    if (!l) return;
    set({
      project: l.setup(),
      learn: { lessonId: id, done: 0 },
      events: {},
      selection: null,
      terminals: {},
      taskResult: null,
      anim: null,
      tool: { kind: 'select' },
      pending: null,
      pduSrc: null,
      view: { x: 40, y: 40, zoom: 1 },
      learnPanel: true,
      taskPanel: false,
      fitRequest: get().fitRequest + 1,
    });
    get().log('info', `Rozpoczęto lekcję: ${l.title}`);
  },
  advanceLesson: (done) => {
    const st = get().learn;
    if (!st) return;
    const l = LESSONS.find((x) => x.id === st.lessonId)!;
    set({ learn: { ...st, done } });
    if (done >= l.steps.length && !get().completedLessons.includes(l.id)) {
      const completed = [...get().completedLessons, l.id];
      set({ completedLessons: completed });
      if (LOGIN) report({ task: `lekcja:${l.id}`, status: 'completed' });
      else storage.setItem(LESSONS_KEY, JSON.stringify(completed));
      get().log('ok', `Lekcja ukończona: ${l.title}`);
    }
  },
  exitLesson: () => set({ learn: null }),
  setTour: (v) => set({ tourOpen: v, ...(v ? { welcomeOpen: false } : {}) }),
  setWelcome: (v) => {
    set({ welcomeOpen: v });
    if (!v) localStorage.setItem(WELCOME_KEY, '1');
  },
  loadSheet: (spec) => {
    if (get().exam) return get().log('error', 'Trwa egzamin – zakończ go, zanim załadujesz inny arkusz.');
    loadSheetProject(spec);
    get().log('info', `Załadowano arkusz: ${spec.title} (stanowisko X = ${spec.x})`);
  },
  setSheetOpen: (v) => set({ sheetOpen: v }),
  startExam: (spec) => {
    if (get().exam) return;
    useNav.getState().close();
    loadSheetProject(spec);
    const exam: ExamState = { startedAt: Date.now(), durationMin: EXAM_MINUTES, title: spec.title };
    storage.setItem(EXAM_KEY, JSON.stringify(exam));
    set({ exam, inspector: false, learnPanel: false, learn: null, calcOpen: false, taskPanel: false, examResult: null, logs: [] });
    get().log('info', `Rozpoczęto egzamin (${EXAM_MINUTES} min): ${spec.title}. Inspektor wyłączony, ocena po zakończeniu.`);
  },
  finishExam: (auto) => {
    const ex = get().exam;
    if (!ex) return;
    const p = get().project;
    const r = p.sheet ? runSheet(p) : null;
    storage.removeItem(EXAM_KEY);
    set({ exam: null, inspector: true });
    if (!r) return;
    const rec: ExamRecord = {
      id: uid('ex'),
      date: new Date().toISOString(),
      title: ex.title,
      score: r.score,
      max: r.max,
      percent: r.percent,
      passed: r.percent >= EXAM_PASS,
      minutes: Math.min(ex.durationMin, Math.round((Date.now() - ex.startedAt) / 60000)),
      groups: groupScores(r.checks),
      faults: p.sheet?.faults?.length,
    };
    report({ task: `egzamin:${sheetId(p.sheet!)}`, status: rec.passed ? 'completed' : 'attempted', score: r.score, maxScore: r.max });
    const history = [rec, ...get().examHistory].slice(0, 50);
    storage.setItem(HISTORY_KEY, JSON.stringify(history));
    set({ examHistory: history, examResult: { ...rec, result: r }, taskResult: r });
    get().log(rec.passed ? 'ok' : 'error', `${auto ? 'Koniec czasu! ' : ''}Egzamin zakończony: ${r.score}/${r.max} pkt (${r.percent}%) – ${rec.passed ? 'ZDANY' : 'NIEZDANY'} (próg ${EXAM_PASS}%)`);
  },
  closeExamResult: () => set({ examResult: null }),
  clearExamHistory: () => {
    storage.removeItem(HISTORY_KEY);
    set({ examHistory: [] });
  },
}));

function loadSheetProject(spec: SheetSpec) {
  const st = useStore.getState();
  useStore.setState({
    project: buildSheetProject(spec),
    selection: null,
    terminals: {},
    taskResult: null,
    anim: null,
    pending: null,
    pduSrc: null,
    tool: { kind: 'select' },
    view: { x: 40, y: 40, zoom: 1 },
    fitRequest: st.fitRequest + 1,
    sheetOpen: true,
    learn: null,
  });
}

// Lekcje ukończone na koncie (np. po dołączeniu postępów z przeglądarki)
if (LOGIN)
  account.subscribe((s) => {
    const done = completedLessonsOf(s.tasks);
    if (s.login === LOGIN && done.length !== useStore.getState().completedLessons.length) useStore.setState({ completedLessons: done });
  });

// Autozapis projektu
let saveTimer: ReturnType<typeof setTimeout> | undefined;
useStore.subscribe((s, prev) => {
  if (s.project === prev.project) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => storage.setItem(STORAGE_KEY, JSON.stringify(s.project)), 400);
});

let modelCache: { p: Project; m: NetworkModel } | null = null;
export function getModel(p: Project): NetworkModel {
  if (modelCache?.p !== p) modelCache = { p, m: new NetworkModel(p) };
  return modelCache.m;
}

/** Model sieci wyliczany z aktualnego projektu (współdzielony cache). */
export function useNetwork(): NetworkModel {
  const project = useStore((s) => s.project);
  return getModel(project);
}
