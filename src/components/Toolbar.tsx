import { useRef } from 'react';
import { BookOpen, Calculator, CircleHelp, Download, FilePlus, GraduationCap, LayoutGrid, Lightbulb, Network, Upload } from 'lucide-react';
import { useStore } from '../store/store';
import { Button, Toggle, cx } from './ui';
import { AccountButton } from './AccountButton';
import { LOGIN } from '../konto/storage';
import { ExamBar } from './Exam';
import { useNav } from '../modules/common';

export function Toolbar() {
  const project = useStore((s) => s.project);
  const inspector = useStore((s) => s.inspector);
  const taskPanel = useStore((s) => s.taskPanel);
  const learnPanel = useStore((s) => s.learnPanel);
  const exam = useStore((s) => !!s.exam);
  const { mutate, newProject, loadProject, toggleInspector, setAutoMdix, setTaskPanel, setCalcOpen, setLearnPanel, setTour, log } = useStore.getState();
  const fileRef = useRef<HTMLInputElement>(null);
  const inModules = useNav((s) => s.hub || s.module !== null);
  const { showHub, close: closeModules } = useNav.getState();

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${project.name.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'projekt'}.netlab.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    log('info', 'Wyeksportowano projekt do pliku JSON');
    useStore.getState().track('export');
  };

  const importJson = async (f: File) => {
    try {
      loadProject(JSON.parse(await f.text()));
    } catch (e) {
      log('error', `Import nieudany: ${(e as Error).message}`);
    }
  };

  return (
    // Pasek narzędzi wypełnia ekran 1366 px, więc na węższych ekranach konto trafia do osobnego wiersza nad nim
    <div className="shrink-0 flex flex-wrap-reverse items-center border-b border-slate-800 bg-slate-950">
    <header className="h-12 grow basis-[min(1410px,100%)] min-w-0 flex items-center gap-3 px-3">
      <div className="flex items-center gap-2 pr-2">
        <div className="w-7 h-7 rounded-md bg-gradient-to-br from-sky-500 to-emerald-500 flex items-center justify-center">
          <Network size={16} className="text-white" />
        </div>
        <div className="leading-tight">
          <div className="text-sm font-bold text-slate-100">NetLab</div>
          <div className="text-[10px] text-slate-500">Symulator sieci komputerowych</div>
        </div>
      </div>
      <div data-tour="project" className="flex items-center gap-1">
      <input
        value={project.name}
        onChange={(e) =>
          mutate((p) => {
            p.name = e.target.value;
          })
        }
        className="w-64 bg-transparent border border-transparent hover:border-slate-700 focus:border-sky-600 rounded px-2 py-1 text-sm text-slate-200 outline-none"
      />
      <div className="h-6 w-px bg-slate-800" />
      <Button size="sm" variant="ghost" disabled={exam} onClick={() => confirm('Utworzyć nowy, pusty projekt? Niezapisane zmiany zostaną utracone.') && newProject()} title="Nowy projekt (Sandbox)">
        <FilePlus size={15} /> Sandbox
      </Button>
      <Button size="sm" variant="ghost" disabled={exam} onClick={() => fileRef.current?.click()} title="Importuj projekt z JSON">
        <Upload size={15} /> Import
      </Button>
      <Button size="sm" variant="ghost" onClick={exportJson} title="Eksportuj projekt do JSON">
        <Download size={15} /> Eksport
      </Button>
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) importJson(f);
          e.target.value = '';
        }}
      />
      </div>
      <div className="h-6 w-px bg-slate-800" />
      <span data-tour="automdix" className="inline-flex">
      <Toggle checked={project.settings.autoMdix} onChange={setAutoMdix} label={<span className="text-xs text-slate-300">Auto-MDIX</span>} />
      </span>
      <button
        data-tour="inspector"
        type="button"
        onClick={toggleInspector}
        disabled={exam}
        title={exam ? 'W trybie egzaminu Inspektor jest wyłączony' : 'Inspektor wyjaśnia przyczyny błędów zamiast samego „Upłynął limit czasu żądania”'}
        className={cx(
          'flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs cursor-pointer',
          exam && 'opacity-50 cursor-not-allowed',
          inspector ? 'border-amber-600 bg-amber-950/50 text-amber-200' : 'border-slate-700 text-slate-400 hover:bg-slate-800',
        )}
      >
        <Lightbulb size={14} /> Inspektor {inspector ? 'wł.' : 'wył.'}
      </button>
      <div className="flex-1" />
      <ExamBar />
      {!exam && (
        <>
          <Button size="sm" variant={inModules ? 'primary' : 'default'} onClick={() => (inModules ? closeModules() : showHub())} title="Okablowanie, adresacja, Windows Server, Linux, skrypty, sprzęt, kosztorys">
            <LayoutGrid size={15} /> {inModules ? 'Wróć do sieci' : 'Moduły'}
          </Button>
          <span data-tour="calc">
            <Button size="sm" variant="ghost" onClick={() => setCalcOpen(true)}>
              <Calculator size={15} /> Kalkulator podsieci
            </Button>
          </span>
          <span data-tour="learn">
            <Button size="sm" variant={learnPanel ? 'success' : 'default'} onClick={() => setLearnPanel(!learnPanel)}>
              <BookOpen size={15} /> Nauka
            </Button>
          </span>
        </>
      )}
      <span data-tour="tasks">
        <Button size="sm" variant={taskPanel ? 'primary' : 'default'} onClick={() => setTaskPanel(!taskPanel)}>
          <GraduationCap size={15} /> Zadania INF.02
        </Button>
      </span>
      <span data-tour="help">
        <Button size="sm" variant="ghost" onClick={() => setTour(true)} title="Samouczek interfejsu">
          <CircleHelp size={16} /> Samouczek
        </Button>
      </span>
    </header>
    {/* w trakcie egzaminu gość nie może się przez pomyłkę przelogować; zalogowany zawsze może się wylogować */}
    {(LOGIN || !exam) && <span className="ml-auto px-3 py-0.5"><AccountButton /></span>}
    </div>
  );
}
