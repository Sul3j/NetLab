import { useState } from 'react';
import { Bug, CircleCheck, CircleX, ClipboardCheck, Dices, FileText, GraduationCap, History, Play, RotateCcw, Timer, Trash2, X } from 'lucide-react';
import { EXAM_MINUTES, EXAM_PASS, useStore } from '../store/store';
import { stationX, TASKS, type TaskResult } from '../tasks/tasks';
import { generateFaultSheet, generateSheet, presetSheet, randomSeed, SHEET_PRESETS, type DhcpPlace, type GenOptions } from '../tasks/sheets';
import type { SheetSpec } from '../engine/types';
import { Badge, Button, cx, Select } from './ui';

const levelColor = { Podstawowy: 'green', Średni: 'amber', Zaawansowany: 'red' } as const;

export function TaskPanel() {
  const project = useStore((s) => s.project);
  const result = useStore((s) => s.taskResult);
  const exam = useStore((s) => s.exam);
  const { loadTask, checkTask, setTaskPanel, loadSheet, startExam, setSheetOpen } = useStore.getState();
  const sheet = project.sheet;
  const current = sheet ? undefined : TASKS.find((t) => t.id === project.taskId);

  const confirmReplace = () =>
    !project.devices.length || confirm('Załadować nowe zadanie? Bieżąca topologia zostanie zastąpiona (wyeksportuj ją wcześniej, jeśli chcesz ją zachować).');
  const load = (id: string) => confirmReplace() && loadTask(id);
  const openSheet = (spec: SheetSpec) => confirmReplace() && loadSheet(spec);
  const exam150 = (spec: SheetSpec) =>
    confirm(`Rozpocząć egzamin „${spec.title}”?\n\n• czas: ${EXAM_MINUTES} minut\n• Inspektor, lekcje i kalkulator podsieci są wyłączone\n• ocena dopiero po zakończeniu (próg ${EXAM_PASS}%)\n\nBieżąca topologia zostanie zastąpiona.`) &&
    startExam(spec);

  return (
    <aside className="w-[400px] shrink-0 border-l border-slate-800 bg-slate-950 flex flex-col min-h-0">
      <div className="flex items-center gap-2 p-3 border-b border-slate-800">
        <ClipboardCheck size={18} className="text-sky-400" />
        <span className="font-semibold text-sm flex-1">Zadania INF.02</span>
        <button type="button" onClick={() => setTaskPanel(false)} className="text-slate-400 hover:text-slate-200 cursor-pointer">
          <X size={18} />
        </button>
      </div>
      <div key={`${sheet?.seed ?? ''}-${project.taskId ?? ''}`} className="flex-1 overflow-y-auto p-3 space-y-3">
        {exam ? (
          <div className="rounded-lg border border-rose-800 bg-rose-950/30 p-3 space-y-2 text-sm">
            <div className="font-semibold text-rose-200 flex items-center gap-1.5">
              <Timer size={15} /> Trwa egzamin: {exam.title}
            </div>
            <p className="text-xs text-slate-300">Ocena nastąpi po zakończeniu egzaminu (przycisk „Zakończ i oceń” w nagłówku) albo automatycznie po upływie czasu.</p>
            <Button size="sm" onClick={() => setSheetOpen(true)}>
              <FileText size={14} /> Pokaż arkusz
            </Button>
          </div>
        ) : (
          <>
            {sheet && (
              <div className="rounded-lg border border-sky-800 bg-sky-950/30 p-3 space-y-3">
                <div>
                  <div className="text-[11px] uppercase tracking-wide text-sky-400">{sheet.faults?.length ? 'Znajdź błąd' : 'Aktywny arkusz'}</div>
                  <div className="font-semibold text-slate-100">{sheet.title}</div>
                  <div className="text-xs text-slate-400 mt-1">
                    Numer stanowiska: <b className="text-slate-200">X = {sheet.x}</b>
                    {sheet.faults?.length ? ` · liczba błędów w sieci: ${sheet.faults.length}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => setSheetOpen(true)}>
                    <FileText size={14} /> Pokaż arkusz
                  </Button>
                  <Button size="sm" variant="success" onClick={checkTask}>
                    <ClipboardCheck size={14} /> Sprawdź
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => confirm('Zacząć arkusz od nowa (te same dane, stan początkowy)?') && loadSheet(sheet)}>
                    <RotateCcw size={13} /> Reset
                  </Button>
                </div>
                {result && result.taskId === 'sheet' && <ResultView result={result} />}
              </div>
            )}

            {current && (
              <div className="rounded-lg border border-sky-800 bg-sky-950/30 p-3 space-y-3">
                <div>
                  <div className="text-[11px] uppercase tracking-wide text-sky-400">Aktywne zadanie</div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold text-slate-100">{current.title}</div>
                    {stationX(project) > 0 && (
                      <span className="shrink-0 rounded bg-amber-500/15 border border-amber-600/50 px-2 py-0.5 text-[11px] font-mono text-amber-300" title="Numer stanowiska egzaminacyjnego — losowany przy każdym uruchomieniu i podstawiany w adresach oraz nazwach">
                        X = {stationX(project)}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-400 mt-1">{current.summary}</div>
                </div>
                <ol className="list-decimal list-outside pl-5 space-y-1 text-xs text-slate-300">
                  {current.steps(stationX(project)).map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
                <div className="flex gap-2">
                  <Button variant="success" onClick={checkTask}>
                    <ClipboardCheck size={15} /> Sprawdź zadanie
                  </Button>
                  <Button variant="ghost" onClick={() => confirm('Zresetować zadanie do stanu początkowego?') && loadTask(current.id)}>
                    <RotateCcw size={14} /> Reset
                  </Button>
                </div>
                {result && result.taskId === current.id && <ResultView result={result} />}
              </div>
            )}

            <Generator onSheet={openSheet} onExam={exam150} />

            <SectionTitle>Arkusze wzorowane na egzaminach CKE</SectionTitle>
            {SHEET_PRESETS.map((pr) => (
              <div key={pr.id} className={cx('rounded-lg border p-3 space-y-1.5', sheet?.preset === pr.id ? 'border-sky-700 bg-slate-900' : 'border-slate-800 bg-slate-900/50')}>
                <div className="flex items-start gap-2">
                  <div className="flex-1 font-medium text-sm text-slate-200">{pr.title}</div>
                  <Badge color={levelColor[pr.level]}>{pr.level}</Badge>
                </div>
                <div className="text-xs text-slate-400">{pr.summary}</div>
                <div className="flex gap-2">
                  <Button size="sm" variant="primary" onClick={() => openSheet(presetSheet(pr.id))}>
                    <Play size={13} /> Ćwicz
                  </Button>
                  <Button size="sm" onClick={() => exam150(presetSheet(pr.id))}>
                    <Timer size={13} /> Egzamin {EXAM_MINUTES} min
                  </Button>
                </div>
              </div>
            ))}

            <SectionTitle>Zadania z podpowiedziami</SectionTitle>
            {TASKS.map((t) => (
              <div key={t.id} className={cx('rounded-lg border p-3 space-y-1.5', t.id === project.taskId ? 'border-sky-700 bg-slate-900' : 'border-slate-800 bg-slate-900/50')}>
                <div className="flex items-start gap-2">
                  <div className="flex-1 font-medium text-sm text-slate-200">{t.title}</div>
                  <Badge color={levelColor[t.level]}>{t.level}</Badge>
                </div>
                <div className="text-xs text-slate-400">{t.summary}</div>
                <Button size="sm" variant={t.id === project.taskId ? 'default' : 'primary'} onClick={() => load(t.id)}>
                  <Play size={13} /> {t.id === project.taskId ? 'Załaduj ponownie' : 'Rozpocznij'}
                </Button>
              </div>
            ))}

            <ExamHistory />
          </>
        )}
      </div>
    </aside>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold pt-1">{children}</div>;
}

type Tri = 'rand' | 'yes' | 'no';
const tri = (v: Tri) => (v === 'rand' ? undefined : v === 'yes');

function Generator({ onSheet, onExam }: { onSheet: (s: SheetSpec) => void; onExam: (s: SheetSpec) => void }) {
  const [vlan, setVlan] = useState<Tri>('rand');
  const [dhcp, setDhcp] = useState<DhcpPlace | 'rand'>('rand');
  const [mdix, setMdix] = useState<Tri>('rand');
  const [wifi, setWifi] = useState<Tri>('rand');
  const opts = (): GenOptions => ({ vlan: tri(vlan), dhcp: dhcp === 'rand' ? undefined : dhcp, autoMdix: tri(mdix), wifi: tri(wifi) });
  const triOpts = [
    { value: 'rand' as Tri, label: 'losowo' },
    { value: 'yes' as Tri, label: 'tak' },
    { value: 'no' as Tri, label: 'nie' },
  ];
  return (
    <div className="rounded-lg border border-violet-800/70 bg-violet-950/20 p-3 space-y-2.5">
      <div className="flex items-center gap-2 text-sm font-semibold text-violet-200">
        <Dices size={16} /> Generator arkuszy w stylu CKE
      </div>
      <p className="text-xs text-slate-400">
        Losuje nowy arkusz: ruter → przełącznik → połączenie wg schematu → serwer → stacja → testy. Adresacja /24–/30, numer stanowiska X, VLAN-y, DHCP na ruterze lub serwerze.
      </p>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <label className="space-y-0.5">
          <span className="text-slate-400">VLAN-y</span>
          <Select value={vlan} onChange={setVlan} options={triOpts} className="text-xs py-1" />
        </label>
        <label className="space-y-0.5">
          <span className="text-slate-400">Serwer DHCP</span>
          <Select
            value={dhcp}
            onChange={setDhcp}
            className="text-xs py-1"
            options={[
              { value: 'rand', label: 'losowo' },
              { value: 'router', label: 'na ruterze' },
              { value: 'server', label: 'na serwerze' },
              { value: 'none', label: 'brak (statycznie)' },
            ]}
          />
        </label>
        <label className="space-y-0.5">
          <span className="text-slate-400">Wi-Fi i laptop</span>
          <Select value={wifi} onChange={setWifi} options={triOpts} className="text-xs py-1" />
        </label>
        <label className="space-y-0.5">
          <span className="text-slate-400">Auto-MDIX</span>
          <Select value={mdix} onChange={setMdix} options={triOpts} className="text-xs py-1" />
        </label>
      </div>
      {vlan === 'yes' && dhcp === 'server' && <div className="text-[11px] text-amber-300">Przy VLAN-ach DHCP działa na ruterze (serwer nie obsłuży drugiej sieci bez DHCP relay).</div>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" onClick={() => onSheet(generateSheet(randomSeed(), opts()))}>
          <Dices size={13} /> Losuj arkusz
        </Button>
        <Button size="sm" onClick={() => onExam(generateSheet(randomSeed(), opts()))}>
          <GraduationCap size={13} /> Egzamin {EXAM_MINUTES} min
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onSheet(generateFaultSheet(randomSeed()))} title="Gotowa sieć z 1–3 błędami do znalezienia">
          <Bug size={13} /> Znajdź błąd
        </Button>
      </div>
    </div>
  );
}

export function ResultView({ result }: { result: TaskResult }) {
  const grouped = result.checks.some((c) => c.group);
  const groups = grouped ? [...new Set(result.checks.map((c) => c.group ?? 'Inne'))] : [''];
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <span className="text-slate-300">
          Wynik: <b>{result.score}</b>/{result.max} pkt
        </span>
        <span className={cx('font-bold text-lg', result.percent === 100 ? 'text-emerald-400' : result.percent >= 50 ? 'text-amber-400' : 'text-rose-400')}>{result.percent}%</span>
      </div>
      <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
        <div className={cx('h-full transition-all', result.percent === 100 ? 'bg-emerald-500' : result.percent >= 50 ? 'bg-amber-500' : 'bg-rose-500')} style={{ width: `${result.percent}%` }} />
      </div>
      {result.percent === 100 && <div className="text-xs text-emerald-300">Zadanie zaliczone — wszystkie kryteria spełnione!</div>}
      {groups.map((g) => (
        <div key={g}>
          {g && <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold mt-1 mb-0.5">{g}</div>}
          <ul className="space-y-1">
            {result.checks
              .filter((c) => !grouped || (c.group ?? 'Inne') === g)
              .map((c, k) => (
                <li key={k} className="flex gap-2 text-xs">
                  {c.ok ? <CircleCheck size={15} className="text-emerald-400 shrink-0 mt-px" /> : <CircleX size={15} className="text-rose-400 shrink-0 mt-px" />}
                  <div className="flex-1">
                    <div className={c.ok ? 'text-slate-300' : 'text-slate-100'}>
                      {c.label} <span className="text-slate-500">({c.points} pkt)</span>
                    </div>
                    {!c.ok && c.detail && <div className="text-rose-300/80 mt-0.5">{c.detail}</div>}
                  </div>
                </li>
              ))}
          </ul>
        </div>
      ))}
      <div className="text-[10px] text-slate-600">Sprawdzono: {result.time}</div>
    </div>
  );
}

function ExamHistory() {
  const history = useStore((s) => s.examHistory);
  const { clearExamHistory } = useStore.getState();
  if (!history.length) return null;
  const passed = history.filter((h) => h.passed).length;
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3 space-y-2">
      <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
        <History size={15} /> Historia egzaminów
        <span className="text-xs font-normal text-slate-500 flex-1">
          zdane {passed}/{history.length}
        </span>
        <button type="button" title="Wyczyść historię" className="text-slate-500 hover:text-rose-400 cursor-pointer" onClick={() => confirm('Usunąć historię egzaminów?') && clearExamHistory()}>
          <Trash2 size={13} />
        </button>
      </div>
      <ul className="space-y-1 text-xs">
        {history.map((h) => (
          <li key={h.id} className="flex items-center gap-2">
            <span className={cx('w-11 text-right mono font-bold', h.passed ? 'text-emerald-400' : 'text-rose-400')}>{h.percent}%</span>
            <span className="flex-1 truncate text-slate-300" title={h.groups.map((g) => `${g.group}: ${g.score}/${g.max}`).join('\n')}>
              {h.title}
            </span>
            <span className="text-slate-500">{new Date(h.date).toLocaleDateString('pl-PL')}</span>
            <span className="text-slate-500 w-12 text-right">{h.minutes} min</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
