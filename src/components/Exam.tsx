import { useEffect, useState } from 'react';
import { CircleCheck, CircleX, FileText, Flag, Timer, X } from 'lucide-react';
import { EXAM_PASS, useStore } from '../store/store';
import { Button, cx } from './ui';

const fmt = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/** Pasek egzaminu w nagłówku: pozostały czas, arkusz, zakończenie. */
export function ExamBar() {
  const exam = useStore((s) => s.exam);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!exam) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [exam]);
  const left = exam ? exam.startedAt + exam.durationMin * 60000 - Math.max(now, exam.startedAt) : 0;
  useEffect(() => {
    if (exam && left <= 0) useStore.getState().finishExam(true);
  }, [exam, left]);
  if (!exam) return null;
  const { setSheetOpen, finishExam } = useStore.getState();
  return (
    <div className="flex items-center gap-2 rounded-md border border-rose-800 bg-rose-950/40 px-2 py-0.5">
      <span className="text-[10px] uppercase tracking-wider text-rose-300 font-semibold">Egzamin</span>
      <span className={cx('flex items-center gap-1 mono text-sm font-bold', left < 10 * 60000 ? 'text-rose-300 animate-pulse' : 'text-slate-100')} title="Pozostały czas">
        <Timer size={14} /> {fmt(left)}
      </span>
      <Button size="sm" variant="ghost" onClick={() => setSheetOpen(true)}>
        <FileText size={14} /> Arkusz
      </Button>
      <Button size="sm" variant="danger" title="Zakończ egzamin i oceń" onClick={() => confirm('Zakończyć egzamin i przekazać pracę do oceny? Po zakończeniu nie można już wprowadzać zmian w ramach tego podejścia.') && finishExam()}>
        <Flag size={14} /> Zakończ
      </Button>
    </div>
  );
}

/** Karta oceny po zakończonym egzaminie – rezultaty jak u CKE. */
export function ExamResultModal() {
  const res = useStore((s) => s.examResult);
  const { closeExamResult } = useStore.getState();
  if (!res) return null;
  const groups = [...new Set(res.result.checks.map((c) => c.group ?? 'Inne'))];
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-[760px] max-h-full overflow-y-auto rounded-xl border border-slate-700 bg-slate-950 shadow-2xl">
        <div className="flex items-center gap-3 p-4 border-b border-slate-800">
          <div className="flex-1">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">Karta oceny · część praktyczna</div>
            <div className="font-semibold text-slate-100">{res.title}</div>
          </div>
          <button type="button" onClick={closeExamResult} className="text-slate-400 hover:text-slate-200 cursor-pointer">
            <X size={18} />
          </button>
        </div>
        <div className="p-4 space-y-4">
          <div className={cx('rounded-lg border p-4 flex items-center gap-4', res.passed ? 'border-emerald-700 bg-emerald-950/40' : 'border-rose-800 bg-rose-950/40')}>
            <div className={cx('text-4xl font-bold', res.passed ? 'text-emerald-300' : 'text-rose-300')}>{res.percent}%</div>
            <div className="flex-1 text-sm text-slate-300">
              <div className={cx('text-lg font-semibold', res.passed ? 'text-emerald-200' : 'text-rose-200')}>{res.passed ? 'Egzamin zdany' : 'Egzamin niezdany'}</div>
              {res.score}/{res.max} pkt · próg zaliczenia {EXAM_PASS}% · czas pracy {res.minutes} min
            </div>
          </div>
          <table className="w-full text-sm">
            <thead className="text-[11px] uppercase tracking-wide text-slate-500 text-left">
              <tr>
                <th className="font-medium py-1">Rezultat</th>
                <th className="font-medium text-right">Punkty</th>
                <th className="font-medium w-40" />
              </tr>
            </thead>
            <tbody>
              {res.groups.map((g) => {
                const pct = g.max ? Math.round((g.score / g.max) * 100) : 0;
                return (
                  <tr key={g.group} className="border-t border-slate-800">
                    <td className="py-1.5 text-slate-200">{g.group}</td>
                    <td className="text-right mono text-slate-300 pr-3">
                      {g.score}/{g.max}
                    </td>
                    <td>
                      <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                        <div className={cx('h-full', pct >= EXAM_PASS ? 'bg-emerald-500' : pct >= 50 ? 'bg-amber-500' : 'bg-rose-500')} style={{ width: `${pct}%` }} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="space-y-3">
            {groups.map((g) => (
              <div key={g}>
                <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-1">{g}</div>
                <ul className="space-y-1">
                  {res.result.checks
                    .filter((c) => (c.group ?? 'Inne') === g)
                    .map((c, k) => (
                      <li key={k} className="flex gap-2 text-xs">
                        {c.ok ? <CircleCheck size={15} className="text-emerald-400 shrink-0 mt-px" /> : <CircleX size={15} className="text-rose-400 shrink-0 mt-px" />}
                        <div className="flex-1">
                          <span className={c.ok ? 'text-slate-400' : 'text-slate-100'}>{c.label}</span> <span className="text-slate-600">({c.points} pkt)</span>
                          {!c.ok && c.detail && <div className="text-rose-300/80">{c.detail}</div>}
                        </div>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <Button variant="primary" onClick={closeExamResult}>
              Zamknij
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
