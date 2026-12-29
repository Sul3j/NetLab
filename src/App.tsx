import { useEffect } from 'react';
import { Toolbar } from './components/Toolbar';
import { Palette } from './components/Palette';
import { Canvas } from './components/Canvas';
import { LogPanel } from './components/LogPanel';
import { SidePanel } from './components/panels/DevicePanel';
import { TaskPanel } from './components/TaskPanel';
import { SubnetCalculator } from './components/SubnetCalculator';
import { LearnPanel, LessonWatcher } from './components/LearnPanel';
import { Tour, Welcome } from './components/Tour';
import { LessonChip } from './components/LessonChip';
import { SheetModal } from './components/SheetView';
import { ExamResultModal } from './components/Exam';
import { useStore } from './store/store';
import { ModulesView } from './modules/ModulesHub';
import { useNav } from './modules/common';
import { followHash } from './link';

export default function App() {
  const taskPanel = useStore((s) => s.taskPanel);
  const learnPanel = useStore((s) => s.learnPanel);
  const inModules = useNav((s) => s.hub || s.module !== null);

  useEffect(() => {
    followHash();
    window.addEventListener('hashchange', followHash);
    return () => window.removeEventListener('hashchange', followHash);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (useStore.getState().tourOpen) return;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return;
      // skróty planszy nie działają w modułach treningowych
      if (useNav.getState().hub || useNav.getState().module) return;
      const s = useStore.getState();
      if (e.key === 'Escape') {
        if (s.sheetOpen) s.setSheetOpen(false);
        else if (s.calcOpen) s.setCalcOpen(false);
        else s.setTool({ kind: 'select' });
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (s.selection?.kind === 'device') s.removeDevice(s.selection.id);
        else if (s.selection?.kind === 'link') s.removeLink(s.selection.id);
      } else if (e.key === 'v' || e.key === 'V') s.setTool({ kind: 'select' });
      else if (e.key === 'p' || e.key === 'P') s.setTool({ kind: 'pdu' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="h-full flex flex-col bg-slate-950 text-slate-200">
      <Toolbar />
      {inModules ? (
        <ModulesView />
      ) : (
      <div className="flex-1 flex min-h-0">
        <Palette />
        <main className="flex-1 flex flex-col min-w-0" data-canvas-host>
          <div className="relative flex-1 flex min-h-0">
            <Canvas />
            <LessonChip />
          </div>
          <LogPanel />
        </main>
        <SidePanel />
        {taskPanel && <TaskPanel />}
        {learnPanel && <LearnPanel />}
      </div>
      )}
      <SubnetCalculator />
      <LessonWatcher />
      <SheetModal />
      <ExamResultModal />
      <Welcome />
      <Tour />
    </div>
  );
}
