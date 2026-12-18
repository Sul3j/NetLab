import { BookOpen, Target } from 'lucide-react';
import { useStore } from '../store/store';
import { LESSONS } from '../learn/lessons';
import { Rich } from './LearnPanel';

/** Mała karta z bieżącym celem lekcji – widoczna, gdy panel nauki jest zamknięty. */
export function LessonChip() {
  const learn = useStore((s) => s.learn);
  const learnPanel = useStore((s) => s.learnPanel);
  const { setLearnPanel } = useStore.getState();
  if (!learn || learnPanel) return null;
  const lesson = LESSONS.find((l) => l.id === learn.lessonId);
  if (!lesson) return null;
  const step = lesson.steps[learn.done];
  return (
    <div className="absolute left-3 top-3 z-10 max-w-sm rounded-lg border border-emerald-800 bg-slate-900/95 shadow-xl p-2.5 text-xs" onPointerDown={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-1.5 text-emerald-300 font-medium">
        <BookOpen size={13} /> {lesson.title} · {Math.min(learn.done + 1, lesson.steps.length)}/{lesson.steps.length}
      </div>
      {step ? (
        <div className="flex gap-1.5 mt-1 text-slate-200">
          <Target size={13} className="shrink-0 mt-0.5 text-sky-400" />
          <span>
            <Rich text={step.goal} />
          </span>
        </div>
      ) : (
        <div className="mt-1 text-slate-300">Lekcja ukończona! 🎉</div>
      )}
      <button type="button" onClick={() => setLearnPanel(true)} className="mt-1.5 text-sky-300 hover:text-sky-200 cursor-pointer">
        Pokaż lekcję →
      </button>
    </div>
  );
}
