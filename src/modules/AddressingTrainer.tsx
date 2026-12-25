import { useMemo, useRef, useState } from 'react';
import { BarChart3, CircleCheck, CircleX, Play, RotateCcw } from 'lucide-react';
import { Badge, Button, cx, Hint, Section, Select } from '../components/ui';
import { ALL_KINDS, checkAnswer, genQuestion, pickWeighted, QKIND_LABEL, weakest, type QKind, type Question } from './addressing';
import { newSeed, rngFrom, useStats } from './common';

type Mode = 'mix' | 'weak' | QKind;

function StatsView() {
  const stats = useStats((s) => s.stats);
  const reset = useStats((s) => s.reset);
  const rows = weakest(stats);
  const total = rows.reduce((a, r) => a + r.attempts, 0);
  return (
    <Section
      title={
        <span className="flex items-center gap-2">
          <BarChart3 size={15} /> Statystyka błędów
        </span>
      }
      right={
        total ? (
          <Button size="sm" variant="ghost" onClick={() => confirm('Wyzerować statystyki trenera adresacji?') && reset('addr:')}>
            <RotateCcw size={12} /> Zeruj
          </Button>
        ) : undefined
      }
    >
      {!total && <div className="text-xs text-slate-500">Brak odpowiedzi — rozwiąż kilka zadań.</div>}
      <div className="space-y-1.5">
        {rows
          .filter((r) => r.attempts)
          .map((r) => (
            <div key={r.kind} className="text-xs">
              <div className="flex justify-between">
                <span>{QKIND_LABEL[r.kind]}</span>
                <span className="mono text-slate-400">
                  {r.correct}/{r.attempts} ({Math.round(r.rate * 100)}%)
                </span>
              </div>
              <div className="h-1.5 rounded bg-slate-800 overflow-hidden">
                <div className={cx('h-full', r.rate >= 0.8 ? 'bg-emerald-500' : r.rate >= 0.5 ? 'bg-amber-500' : 'bg-rose-500')} style={{ width: `${r.rate * 100}%` }} />
              </div>
            </div>
          ))}
      </div>
    </Section>
  );
}

export function AddressingTrainer() {
  const [mode, setMode] = useState<Mode>('mix');
  const [count, setCount] = useState(10);
  const [session, setSession] = useState<{ qs: Question[]; i: number; answers: Array<{ input: string; ok: boolean }>; total: number; review?: boolean } | null>(null);
  const [input, setInput] = useState('');
  const { record, addRun } = useStats.getState();
  const inp = useRef<HTMLInputElement>(null);

  const makeQ = useMemo(
    () => (seed: number) => {
      const r = rngFrom(seed);
      const kind = mode === 'mix' ? undefined : mode === 'weak' ? pickWeighted(r, useStats.getState().stats) : mode;
      return genQuestion(r, kind);
    },
    [mode],
  );

  /** nowa seria albo powtórka podanych pytań */
  const start = (again?: Question[]) => {
    setSession({ qs: again ?? [makeQ(newSeed())], i: 0, answers: [], total: again?.length ?? count, review: !!again });
    setInput('');
    setTimeout(() => inp.current?.focus(), 0);
  };

  const q = session?.qs[session.i];
  const answered = session && session.answers.length > session.i ? session.answers[session.i] : null;
  const finished = session && session.answers.length >= session.total && answered;

  const submit = (val = input) => {
    if (!session || !q || answered) return;
    const ok = checkAnswer(q, val);
    record(`addr:${q.kind}`, ok);
    const answers = [...session.answers, { input: val, ok }];
    setSession({ ...session, answers });
    // powtórka błędów nie trafia do historii — odpowiedzi były już pokazane
    if (answers.length >= count && !session.review) {
      const pct = Math.round((answers.filter((a) => a.ok).length / count) * 100);
      addRun({ module: 'addr', task: `addr:${mode}`, title: `Adresacja: ${mode === 'mix' ? 'mix' : mode === 'weak' ? 'słabe tematy' : QKIND_LABEL[mode]} (${count} zadań)`, percent: pct });
    }
  };

  const next = () => {
    if (!session) return;
    const qs = session.qs.length > session.i + 1 ? session.qs : [...session.qs, makeQ(newSeed())];
    setSession({ ...session, qs, i: session.i + 1 });
    setInput('');
    setTimeout(() => inp.current?.focus(), 0);
  };

  const good = session?.answers.filter((a) => a.ok).length ?? 0;
  const total = session?.total ?? count;
  const wrong = session ? session.qs.filter((_, k) => session.answers[k] && !session.answers[k].ok) : [];

  return (
    <div className="h-full overflow-auto p-5">
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-5 max-w-6xl">
        <div className="space-y-4">
          <div className="flex items-end gap-3 flex-wrap">
            <label className="text-xs text-slate-400">
              Rodzaj zadań
              <Select<Mode>
                value={mode}
                onChange={(v) => (setMode(v), setSession(null))}
                options={[{ value: 'mix', label: 'Mieszane (wszystkie typy)' }, { value: 'weak', label: 'Ćwicz najsłabsze tematy' }, ...ALL_KINDS.map((k) => ({ value: k as Mode, label: QKIND_LABEL[k] }))]}
                className="w-80 mt-1"
              />
            </label>
            <label className="text-xs text-slate-400">
              Liczba zadań
              <Select value={count} onChange={(v) => (setCount(v), setSession(null))} options={[5, 10, 20, 30].map((n) => ({ value: n, label: String(n) }))} className="w-24 mt-1" />
            </label>
            <Button variant="primary" onClick={() => start()}>
              <Play size={14} /> {session ? 'Nowa seria' : 'Start'}
            </Button>
            {session && (
              <Badge color="sky">
                {session.review && 'powtórka · '}zadanie {session.i + 1}/{total} · poprawne {good}
              </Badge>
            )}
          </div>

          {!session && <Hint>Zakres /24–/30: adres sieci i rozgłoszeniowy, pierwszy/ostatni host, liczba hostów, maska ↔ prefiks, podział na podsieci i adresy z numerem stanowiska X. Odpowiedź zatwierdzasz klawiszem Enter.</Hint>}

          {q && (
            <div className="rounded-xl border border-slate-700 bg-slate-900/60 p-5 space-y-4">
              <div className="text-[11px] uppercase tracking-wide text-sky-400">{QKIND_LABEL[q.kind]}</div>
              <div className="text-lg text-slate-100">{q.text}</div>
              {q.choices ? (
                <div className="flex gap-2">
                  {q.choices.map((c) => (
                    <Button key={c} variant={answered?.input === c ? (answered.ok ? 'success' : 'danger') : 'default'} disabled={!!answered} onClick={() => (setInput(c), submit(c))}>
                      {c.toUpperCase()}
                    </Button>
                  ))}
                </div>
              ) : (
                <div className="flex gap-2">
                  <input
                    ref={inp}
                    value={input}
                    readOnly={!!answered}
                    placeholder={q.placeholder}
                    spellCheck={false}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      // readOnly zamiast disabled: zablokowane pole gubi fokus i Enter nie przechodził dalej
                      if (e.key === 'Enter' && !e.repeat) answered ? !finished && next() : submit();
                    }}
                    className={cx(
                      'mono text-lg w-72 rounded-md bg-slate-950 border px-3 py-2 outline-none',
                      answered ? (answered.ok ? 'border-emerald-500' : 'border-rose-500') : 'border-slate-600 focus:border-sky-500',
                    )}
                  />
                  {!answered && (
                    <Button variant="success" onClick={() => submit()}>
                      Sprawdź
                    </Button>
                  )}
                </div>
              )}
              {answered && (
                <div className="space-y-3">
                  <div className={cx('flex items-center gap-2 text-sm', answered.ok ? 'text-emerald-300' : 'text-rose-300')}>
                    {answered.ok ? <CircleCheck size={16} /> : <CircleX size={16} />}
                    {answered.ok ? 'Dobrze!' : <>Źle — poprawna odpowiedź: <b className="mono">{q.answer}</b></>}
                  </div>
                  <div className="mono text-xs bg-black/40 rounded-md p-3 space-y-0.5 text-slate-300 whitespace-pre">
                    {q.explain.map((l, k) => (
                      <div key={k}>{l}</div>
                    ))}
                  </div>
                  {!finished && (
                    <span ref={(el) => { if (q.choices) el?.querySelector('button')?.focus(); }}>
                      <Button variant="primary" onClick={next}>
                        Następne (Enter)
                      </Button>
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {finished && (
            <Hint tone={good / total >= 0.75 ? 'ok' : 'warn'}>
              Koniec {session.review ? 'powtórki' : 'serii'}: {good}/{total} ({Math.round((good / total) * 100)}%).{' '}
              {good / total < 0.75 ? 'Spróbuj trybu „Ćwicz najsłabsze tematy” — losuje częściej zadania, w których się mylisz.' : 'Świetnie!'}
            </Hint>
          )}

          {finished && wrong.length > 0 && (
            <Section
              title={`Błędne odpowiedzi (${wrong.length})`}
              right={
                <Button size="sm" variant="primary" onClick={() => start(wrong)}>
                  <RotateCcw size={12} /> Powtórz błędne
                </Button>
              }
            >
              <ul className="space-y-2 text-xs">
                {session.qs.map((x, k) => {
                  const a = session.answers[k];
                  return a && !a.ok ? (
                    <li key={k}>
                      <div className="text-slate-300">{x.text}</div>
                      <span className="mono text-rose-300">{a.input || '—'}</span> → <span className="mono text-emerald-300">{x.answer}</span>
                    </li>
                  ) : null;
                })}
              </ul>
            </Section>
          )}

          {session && session.answers.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {session.answers.map((a, k) => (
                <span key={k} title={session.qs[k].text} className={cx('w-6 h-6 rounded text-[11px] flex items-center justify-center', a.ok ? 'bg-emerald-900 text-emerald-200' : 'bg-rose-900 text-rose-200')}>
                  {k + 1}
                </span>
              ))}
            </div>
          )}
        </div>
        <StatsView />
      </div>
    </div>
  );
}
