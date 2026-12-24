import { Fragment, useEffect, useState, type ReactNode } from 'react';
import {
  BookOpen,
  Cable,
  CircleCheck,
  Circle,
  GraduationCap,
  Hash,
  Layers,
  Lightbulb,
  LogOut,
  MousePointer2,
  Play,
  PartyPopper,
  Route,
  Search,
  Server,
  Target,
  Wifi,
  X,
} from 'lucide-react';
import { getModel, useStore } from '../store/store';
import { LESSONS, type Lesson } from '../learn/lessons';
import { Button, cx } from './ui';

const ICONS: Record<Lesson['icon'], ReactNode> = {
  mouse: <MousePointer2 size={16} />,
  cable: <Cable size={16} />,
  hash: <Hash size={16} />,
  search: <Search size={16} />,
  server: <Server size={16} />,
  layers: <Layers size={16} />,
  route: <Route size={16} />,
  wifi: <Wifi size={16} />,
  grad: <GraduationCap size={16} />,
};

/** Prosty formatter: **pogrubienie** i `kod`. */
export function Rich({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <>
      {parts.map((p, k) =>
        p.startsWith('**') ? (
          <b key={k} className="text-slate-100 font-semibold">
            {p.slice(2, -2)}
          </b>
        ) : p.startsWith('`') ? (
          <code key={k} className="mono text-[11px] px-1 py-px rounded bg-slate-800 text-sky-300">
            {p.slice(1, -1)}
          </code>
        ) : (
          <Fragment key={k}>{p}</Fragment>
        ),
      )}
    </>
  );
}

/** Sprawdza w tle postęp aktywnej lekcji – działa także przy zamkniętym panelu. */
export function LessonWatcher() {
  const learn = useStore((s) => s.learn);
  const project = useStore((s) => s.project);
  const events = useStore((s) => s.events);
  useEffect(() => {
    if (!learn) return;
    const lesson = LESSONS.find((l) => l.id === learn.lessonId);
    if (!lesson) return;
    const ctx = { p: project, m: getModel(project), ev: events };
    let done = learn.done;
    while (done < lesson.steps.length) {
      let ok = false;
      try {
        ok = lesson.steps[done].check(ctx);
      } catch {
        ok = false;
      }
      if (!ok) break;
      done++;
    }
    if (done !== learn.done) {
      const st = useStore.getState();
      for (let k = learn.done; k < done; k++) st.log('ok', `Krok ukończony: ${lesson.steps[k].title}`);
      st.advanceLesson(done);
    }
  }, [learn, project, events]);
  return null;
}

export function LearnPanel() {
  const learn = useStore((s) => s.learn);
  const completed = useStore((s) => s.completedLessons);
  const project = useStore((s) => s.project);
  const { startLesson, setLearnPanel, exitLesson } = useStore.getState();
  const [hint, setHint] = useState(false);
  const lesson = learn ? LESSONS.find((l) => l.id === learn.lessonId) : undefined;

  useEffect(() => {
    setHint(false);
  }, [learn?.done, learn?.lessonId]);

  const start = (id: string) => {
    if (project.devices.length && !learn && !confirm('Rozpocząć lekcję? Bieżąca topologia zostanie zastąpiona (wyeksportuj ją wcześniej, jeśli chcesz ją zachować).')) return;
    startLesson(id);
  };

  const total = LESSONS.length;
  const doneCount = LESSONS.filter((l) => completed.includes(l.id)).length;

  return (
    <aside className="w-[380px] shrink-0 border-l border-slate-800 bg-slate-950 flex flex-col min-h-0">
      <div className="flex items-center gap-2 p-3 border-b border-slate-800">
        <BookOpen size={18} className="text-emerald-400" />
        <span className="font-semibold text-sm flex-1">Tryb nauki</span>
        <button type="button" onClick={() => setLearnPanel(false)} className="text-slate-400 hover:text-slate-200 cursor-pointer">
          <X size={18} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {lesson && learn ? (
          <>
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-lg bg-emerald-950 border border-emerald-800 text-emerald-300 flex items-center justify-center">{ICONS[lesson.icon]}</span>
              <div className="flex-1 min-w-0">
                <div className="text-[11px] uppercase tracking-wide text-emerald-400">Lekcja {LESSONS.indexOf(lesson) + 1} z {total}</div>
                <div className="font-semibold text-slate-100 leading-tight">{lesson.title}</div>
              </div>
            </div>
            <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full bg-emerald-500 transition-all" style={{ width: `${(learn.done / lesson.steps.length) * 100}%` }} />
            </div>

            <ol className="space-y-2">
              {lesson.steps.map((s, k) => {
                const state = k < learn.done ? 'done' : k === learn.done ? 'current' : 'todo';
                return (
                  <li
                    key={k}
                    className={cx(
                      'rounded-lg border p-2.5',
                      state === 'current' ? 'border-emerald-700 bg-emerald-950/20' : 'border-slate-800',
                      state === 'todo' && 'opacity-50',
                    )}
                  >
                    <div className="flex items-center gap-2">
                      {state === 'done' ? <CircleCheck size={16} className="text-emerald-400 shrink-0" /> : <Circle size={16} className={cx('shrink-0', state === 'current' ? 'text-emerald-400' : 'text-slate-600')} />}
                      <span className={cx('text-sm font-medium', state === 'done' ? 'text-slate-400' : 'text-slate-100')}>
                        {k + 1}. {s.title}
                      </span>
                    </div>
                    {state === 'current' && (
                      <div className="mt-2 space-y-2 text-[13px] leading-relaxed text-slate-300">
                        {s.theory.map((t, i) => (
                          <p key={i}>
                            <Rich text={t} />
                          </p>
                        ))}
                        <div className="flex gap-2 rounded-md border border-sky-800 bg-sky-950/40 p-2 text-sky-100">
                          <Target size={15} className="shrink-0 mt-0.5 text-sky-400" />
                          <div>
                            <div className="text-[11px] uppercase tracking-wide text-sky-400 mb-0.5">Twoje zadanie</div>
                            <Rich text={s.goal} />
                          </div>
                        </div>
                        {hint ? (
                          <div className="flex gap-2 rounded-md border border-amber-800 bg-amber-950/30 p-2 text-amber-100 text-xs">
                            <Lightbulb size={14} className="shrink-0 mt-0.5 text-amber-400" />
                            <Rich text={s.hint} />
                          </div>
                        ) : (
                          <button type="button" onClick={() => setHint(true)} className="text-xs text-amber-300 hover:text-amber-200 flex items-center gap-1 cursor-pointer">
                            <Lightbulb size={13} /> Pokaż podpowiedź
                          </button>
                        )}
                        <div className="text-[11px] text-slate-500">Krok zaliczy się automatycznie, gdy wykonasz polecenie.</div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>

            {learn.done >= lesson.steps.length && (
              <div className="rounded-lg border border-emerald-700 bg-emerald-950/40 p-3 space-y-2 text-center">
                <PartyPopper size={28} className="mx-auto text-emerald-300" />
                <div className="font-semibold text-emerald-200">Lekcja ukończona!</div>
                {LESSONS[LESSONS.indexOf(lesson) + 1] ? (
                  <Button variant="success" className="mx-auto" onClick={() => startLesson(LESSONS[LESSONS.indexOf(lesson) + 1].id)}>
                    <Play size={14} /> Następna: {LESSONS[LESSONS.indexOf(lesson) + 1].title}
                  </Button>
                ) : (
                  <div className="text-xs text-slate-300">Ukończyłeś ostatnią lekcję. Sprawdź swoje umiejętności w panelu „Zadania INF.02”!</div>
                )}
              </div>
            )}

            <Button size="sm" variant="ghost" onClick={exitLesson}>
              <LogOut size={13} /> Wróć do listy lekcji
            </Button>
          </>
        ) : (
          <>
            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3 text-xs text-slate-400 leading-relaxed">
              Każda lekcja przygotowuje sieć startową, objaśnia teorię i prowadzi krok po kroku. Kroki <b className="text-slate-200">zaliczają się same</b>, gdy wykonasz
              polecenie na planszy. Postęp: <b className="text-emerald-300">{doneCount}</b> / {total}.
              <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden mt-2">
                <div className="h-full bg-emerald-500" style={{ width: `${(doneCount / total) * 100}%` }} />
              </div>
            </div>
            {LESSONS.map((l, k) => {
              const isDone = completed.includes(l.id);
              return (
                <div key={l.id} className="rounded-lg border border-slate-800 bg-slate-900/50 p-3 space-y-1.5">
                  <div className="flex items-start gap-2">
                    <span className={cx('w-7 h-7 rounded-md border flex items-center justify-center shrink-0', isDone ? 'bg-emerald-950 border-emerald-800 text-emerald-300' : 'bg-slate-800 border-slate-700 text-slate-300')}>
                      {isDone ? <CircleCheck size={15} /> : ICONS[l.icon]}
                    </span>
                    <div className="flex-1">
                      <div className="text-sm font-medium text-slate-200">
                        {k + 1}. {l.title}
                      </div>
                      <div className="text-xs text-slate-400">{l.summary}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant={isDone ? 'default' : 'success'} onClick={() => start(l.id)}>
                      <Play size={13} /> {isDone ? 'Powtórz' : 'Rozpocznij'}
                    </Button>
                    <span className="text-[11px] text-slate-500">
                      ~{l.minutes} min · {l.steps.length} kroków
                    </span>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>
    </aside>
  );
}
