import { useEffect, useMemo, useState } from 'react';
import { Cable, CircleCheck, CircleX, Play, RotateCcw, Timer, Zap } from 'lucide-react';
import { Badge, Button, cx, Hint, Select, Tabs } from '../components/ui';
import {
  DIAG_LABEL,
  diagCase,
  diagOptions,
  emptyEnd,
  endErrors,
  JOB_LABEL,
  jobEnds,
  jobResult,
  STANDARD,
  TARGET_LABEL,
  testCable,
  WIRES,
  wireInfo,
  type CableFaults,
  type CableJob,
  type DiagCase,
  type Diagnosis,
  type End,
  type Std,
  type Target,
  type TestResult,
  type Wire,
} from './cabling';
import { fmtTime, newSeed, PASS, rngFrom, useStats } from './common';

// ---------------------------------------------------------------- elementy graficzne
function wireBg(w: Wire) {
  const i = wireInfo(w);
  return i.striped ? `repeating-linear-gradient(135deg, #f8fafc 0 5px, ${i.color} 5px 10px)` : i.color;
}

export function WireSwatch({ w, className }: { w: Wire; className?: string }) {
  return <span className={cx('inline-block rounded-sm border border-black/40', className ?? 'w-4 h-4')} style={{ background: wireBg(w) }} />;
}

function WireTray({ used, selected, onSelect }: { used: Set<Wire>; selected: Wire | null; onSelect: (w: Wire | null) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {WIRES.map((w) => {
        const isUsed = used.has(w.id);
        return (
          <button
            key={w.id}
            type="button"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('text/wire', w.id);
              onSelect(w.id);
            }}
            onClick={() => onSelect(selected === w.id ? null : w.id)}
            title={w.name}
            className={cx(
              'flex items-center gap-2 rounded-md border px-2 py-1.5 text-xs cursor-grab',
              selected === w.id ? 'border-sky-400 bg-sky-950/60 ring-1 ring-sky-400' : 'border-slate-700 bg-slate-900 hover:bg-slate-800',
              isUsed && 'opacity-40',
            )}
          >
            <span className="w-10 h-3 rounded-full border border-black/40" style={{ background: wireBg(w.id) }} />
            {w.name}
          </button>
        );
      })}
    </div>
  );
}

/** Złącze z 8 stykami; kliknięcie/upuszczenie żyły na styk */
export function Connector({
  end,
  target,
  onPlace,
  label,
  errorsPins,
  guide,
}: {
  end: End;
  target: Target;
  /** w: żyła upuszczona, null = wyjęcie, undefined = kliknięcie (wstaw wybraną) */
  onPlace?: (pin: number, w: Wire | null | undefined) => void;
  label?: string;
  errorsPins?: number[];
  guide?: Std | null;
}) {
  const slot = (i: number) => {
    const w = end[i];
    const bad = errorsPins?.includes(i + 1);
    return (
      <div
        key={i}
        onDragOver={(e) => onPlace && e.preventDefault()}
        onDrop={(e) => {
          const w2 = e.dataTransfer.getData('text/wire') as Wire;
          if (w2 && onPlace) onPlace(i + 1, w2);
        }}
        onClick={() => onPlace?.(i + 1, undefined)}
        onContextMenu={(e) => {
          e.preventDefault();
          onPlace?.(i + 1, null);
        }}
        title={w ? `Pin ${i + 1}: ${wireInfo(w).name} (prawy przycisk – wyjmij)` : `Pin ${i + 1}: pusty`}
        data-pin={i + 1}
        className={cx('flex flex-col items-center gap-1', onPlace && 'cursor-pointer')}
      >
        {guide && <span className="w-5 h-1.5 rounded-sm" style={{ background: wireBg(STANDARD[guide][i]) }} title={`Naklejka ${guide}: ${wireInfo(STANDARD[guide][i]).name}`} />}
        <div
          className={cx(
            'w-6 rounded-sm border-2 transition-colors',
            target === 'plug' ? 'h-24' : 'h-14',
            bad ? 'border-rose-500' : w ? 'border-slate-500' : 'border-dashed border-slate-600 bg-slate-900',
          )}
          style={w ? { background: wireBg(w) } : undefined}
        />
        <span className={cx('mono text-[11px]', bad ? 'text-rose-400 font-bold' : 'text-slate-400')}>{i + 1}</span>
      </div>
    );
  };
  return (
    <div className="inline-flex flex-col items-center gap-2">
      {label && <div className="text-xs text-slate-400">{label}</div>}
      {target === 'plug' ? (
        <div className="rounded-t-xl rounded-b-md border-2 border-slate-500 bg-slate-200/10 px-3 pt-4 pb-2">
          <div className="flex gap-1.5">{end.map((_, i) => slot(i))}</div>
          <div className="mx-auto mt-2 w-16 h-3 rounded-b bg-slate-600/60" title="zatrzask (od spodu)" />
        </div>
      ) : (
        <div className={cx('rounded-md border-2 px-3 py-3', target === 'panel' ? 'border-slate-400 bg-slate-800/80' : 'border-slate-500 bg-slate-100/10')}>
          {target === 'panel' && <div className="text-[10px] text-slate-400 mb-1 text-center">Port 1 — złącze IDC (LSA) od tyłu panelu</div>}
          <div className="grid grid-cols-4 gap-x-3 gap-y-3">{end.map((_, i) => slot(i))}</div>
        </div>
      )}
    </div>
  );
}

function Led({ on, color = 'emerald', n }: { on: boolean; color?: 'emerald' | 'rose' | 'amber'; n: string | number }) {
  const c = { emerald: 'bg-emerald-400 shadow-emerald-400/80', rose: 'bg-rose-500 shadow-rose-500/80', amber: 'bg-amber-400 shadow-amber-400/80' }[color];
  return (
    <div className="flex flex-col items-center gap-0.5">
      <span className={cx('w-3.5 h-3.5 rounded-full border border-black/50 transition-all', on ? `${c} shadow-[0_0_8px]` : 'bg-slate-700')} />
      <span className="mono text-[10px] text-slate-500">{n}</span>
    </div>
  );
}

/** Tester kabla: jednostka główna i zdalna, diody zapalane kolejno 1…8 */
export function CableTester({ result, running, onDone }: { result: TestResult; running: boolean; onDone?: () => void }) {
  const [step, setStep] = useState(-1);
  useEffect(() => {
    if (!running) return;
    setStep(0);
    let k = 0;
    const t = setInterval(() => {
      k++;
      if (k > 8) {
        clearInterval(t);
        setStep(-1);
        onDone?.();
      } else setStep(k);
    }, 380);
    return () => clearInterval(t);
  }, [running, result, onDone]);
  const active = step >= 1 && step <= 8 ? step : null;
  const remoteOn = (p: number) => (active ? result.map[active - 1].includes(p) : false);
  return (
    <div className="flex gap-4 items-stretch">
      {(['Jednostka główna', 'Jednostka zdalna'] as const).map((name, u) => (
        <div key={name} className="rounded-lg border border-slate-600 bg-gradient-to-b from-slate-700 to-slate-800 p-3 w-[220px]">
          <div className="text-[11px] text-slate-300 mb-2 flex items-center gap-1">
            <Zap size={12} className="text-amber-300" /> {name}
          </div>
          <div className="flex justify-between">
            {Array.from({ length: 8 }, (_, i) => (
              <Led key={i} n={i + 1} on={u === 0 ? active === i + 1 : remoteOn(i + 1)} color={u === 1 && active && result.map[active - 1].length > 1 ? 'rose' : 'emerald'} />
            ))}
            <Led n="G" on={!!active} color="amber" />
          </div>
        </div>
      ))}
    </div>
  );
}

function PinMap({ result }: { result: TestResult }) {
  return (
    <div className="mono text-xs grid grid-cols-4 gap-x-4 gap-y-0.5">
      {result.map.map((m, i) => (
        <div key={i} className={cx(m.length === 1 && m[0] === i + 1 ? 'text-emerald-300' : 'text-rose-300')}>
          {i + 1} → {m.length ? m.join(' i ') : '✕ brak'}
        </div>
      ))}
    </div>
  );
}

function TestReport({ result, intended }: { result: TestResult; intended?: 'straight' | 'crossover' }) {
  const mismatch = intended && result.kind !== 'faulty' && result.kind !== intended;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        {result.kind === 'faulty' || mismatch ? <CircleX size={16} className="text-rose-400" /> : <CircleCheck size={16} className="text-emerald-400" />}
        <span className="text-sm font-medium">{result.label}</span>
      </div>
      <PinMap result={result} />
      {mismatch && <Hint tone="warn">Zlecenie dotyczyło kabla {intended === 'straight' ? 'prostego' : 'skrosowanego'} — tester wykazał skrzyżowanie par 1-2 ↔ 3-6.</Hint>}
      {result.issues.map((x, k) => (
        <Hint key={k} tone="error">
          {x.text}
        </Hint>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- edycja zakończenia
function useEnd(init: End = emptyEnd()) {
  const [end, setEnd] = useState<End>(init);
  const [sel, setSel] = useState<Wire | null>(null);
  const place = (pin: number, w: Wire | null | undefined) => {
    setEnd((e) => {
      const n = [...e];
      if (w === undefined) {
        // kliknięcie stykiem: wstaw wybraną żyłę lub wyjmij obecną
        if (sel) {
          const old = n.indexOf(sel);
          if (old >= 0) n[old] = null;
          n[pin - 1] = sel;
        } else n[pin - 1] = null;
        return n;
      }
      if (w) {
        const old = n.indexOf(w);
        if (old >= 0) n[old] = null;
      }
      n[pin - 1] = w;
      return n;
    });
    if (w === undefined && sel) {
      // przejdź do następnej wolnej żyły
      setSel(null);
    }
  };
  return { end, setEnd, sel, setSel, place, used: new Set(end.filter(Boolean) as Wire[]) };
}

// ---------------------------------------------------------------- tryb: zarabianie
function PracticeMode() {
  const [std, setStd] = useState<Std>('B');
  const [target, setTarget] = useState<Target>('plug');
  const [guide, setGuide] = useState(false);
  const e = useEnd();
  const [checked, setChecked] = useState(false);
  const record = useStats((s) => s.record);
  const addRun = useStats((s) => s.addRun);
  const errs = endErrors(e.end, std);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3 items-end">
        <label className="text-xs text-slate-400">
          Norma
          <Select value={std} onChange={(v) => (setStd(v), setChecked(false))} options={[{ value: 'B', label: 'T568B' }, { value: 'A', label: 'T568A' }]} className="w-32 mt-1" />
        </label>
        <label className="text-xs text-slate-400">
          Zakończenie
          <Select value={target} onChange={(v) => setTarget(v)} options={(Object.keys(TARGET_LABEL) as Target[]).map((t) => ({ value: t, label: TARGET_LABEL[t] }))} className="w-56 mt-1" />
        </label>
        {target !== 'plug' && (
          <label className="flex items-center gap-2 text-xs text-slate-300 pb-2">
            <input type="checkbox" checked={guide} onChange={(x) => setGuide(x.target.checked)} /> pokaż naklejkę kolorów {std} (jak na module)
          </label>
        )}
        <div className="flex-1" />
        <Button variant="ghost" onClick={() => (e.setEnd(emptyEnd()), setChecked(false))}>
          <RotateCcw size={14} /> Wyczyść
        </Button>
        <Button
          variant="success"
          disabled={e.used.size < 8 || checked}
          onClick={() => {
            setChecked(true);
            record(`cabling:${std}:${target}`, errs.length === 0);
            // z włączoną naklejką kolorów to przepisywanie, a nie sprawdzian
            if (!guide || target === 'plug') addRun({ module: 'cabling', key: `cabling:${std}:${target}`, title: `Zarabianie T568${std}: ${TARGET_LABEL[target]}`, percent: Math.round(((8 - errs.length) / 8) * 100) });
          }}
        >
          <CircleCheck size={15} /> Sprawdź
        </Button>
      </div>
      <Hint>
        {target === 'plug'
          ? 'Wtyk trzymaj zatrzaskiem do dołu, stykami do góry — pin 1 jest po lewej stronie. Przeciągnij żyły (lub kliknij żyłę, a potem styk). Prawy przycisk wyjmuje żyłę.'
          : 'Żyły zarabia się narzędziem uderzeniowym (LSA) w złącza IDC. Na module numer stanowi pin gniazda — dobierz kolory zgodnie z normą.'}
      </Hint>
      <WireTray used={e.used} selected={e.sel} onSelect={e.setSel} />
      <div className="flex items-start gap-8">
        <Connector end={e.end} target={target} onPlace={(p, w) => (e.place(p, w), setChecked(false))} errorsPins={checked ? errs.map((x) => x.pin) : undefined} guide={target !== 'plug' && guide ? std : null} label={TARGET_LABEL[target]} />
        {checked && (
          <div className="space-y-2 flex-1">
            {errs.length === 0 ? (
              <Hint tone="ok">Zakończenie zgodne z normą T568{std}.</Hint>
            ) : (
              errs.map((x) => (
                <div key={x.pin} className="text-xs flex items-center gap-2 text-rose-200">
                  <CircleX size={13} className="text-rose-400" /> Pin {x.pin}: jest {x.got ? wireInfo(x.got).name : 'pusty'}, powinien być
                  <WireSwatch w={x.want} className="w-3 h-3" /> {wireInfo(x.want).name}
                </div>
              ))
            )}
          </div>
        )}
      </div>
      <details className="rounded-lg border border-slate-800 bg-slate-900/50 p-3 [&>*+*]:mt-3">
        <summary className="text-sm font-semibold text-slate-200 cursor-pointer">Ściąga: kolejność żył (pin 1 → 8)</summary>
        {(['B', 'A'] as Std[]).map((s) => (
          <div key={s} className="flex items-center gap-2 text-xs">
            <span className="w-14 font-semibold">T568{s}</span>
            {STANDARD[s].map((w, i) => (
              <span key={i} className="flex items-center gap-1" title={wireInfo(w).name}>
                <WireSwatch w={w} />
              </span>
            ))}
          </div>
        ))}
        <div className="text-[11px] text-slate-500">T568A różni się od T568B zamianą par: pomarańczowej (1-2 w B) i zielonej (3-6 w B). Kabel prosty: oba końce tą samą normą, skrosowany: jeden koniec A, drugi B.</div>
      </details>
    </div>
  );
}

// ---------------------------------------------------------------- tryb: na czas (kabel z dwoma końcami + tester)
function TimedMode() {
  const [job, setJob] = useState<CableJob>('straight-B');
  const [started, setStarted] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [side, setSide] = useState<0 | 1>(0);
  const a = useEnd(), b = useEnd();
  const [done, setDone] = useState<{ ok: boolean; test: TestResult; sec: number; best: boolean } | null>(null);
  const [testing, setTesting] = useState(false);
  const { setBest, best, addRun } = useStats();
  useEffect(() => {
    if (started === null || done) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [started, done]);
  const start = () => {
    a.setEnd(emptyEnd());
    b.setEnd(emptyEnd());
    setSide(0);
    setDone(null);
    setStarted(Date.now());
    setNow(Date.now());
  };
  const finish = () => {
    const r = jobResult(job, a.end, b.end);
    const sec = Math.round((Date.now() - started!) / 1000);
    const isBest = r.ok && setBest(`cabling-time:${job}`, sec);
    setDone({ ...r, sec, best: isBest });
    setTesting(true);
    addRun({ module: 'cabling', task: `cabling:czas:${job}`, title: `Na czas: ${JOB_LABEL[job]}`, percent: r.ok ? 100 : 0, seconds: sec });
  };
  const cur = side === 0 ? a : b;
  const [sa, sb] = jobEnds(job);
  const onDone = useMemo(() => () => setTesting(false), []);
  return (
    <div className="space-y-4">
      <div className="flex items-end gap-3 flex-wrap">
        <label className="text-xs text-slate-400">
          Zlecenie
          <Select value={job} onChange={(v) => (setJob(v), setStarted(null), setDone(null))} options={(Object.keys(JOB_LABEL) as CableJob[]).map((j) => ({ value: j, label: JOB_LABEL[j] }))} className="w-96 mt-1" />
        </label>
        <Button variant="primary" onClick={start}>
          <Play size={14} /> {started ? 'Od nowa' : 'Start'}
        </Button>
        {started !== null && (
          <span className="mono text-lg text-amber-300 flex items-center gap-1">
            <Timer size={16} /> {fmtTime(((done ? started + done.sec * 1000 : now) - started) / 1000)}
          </span>
        )}
        {best[`cabling-time:${job}`] !== undefined && <Badge color="violet">rekord: {fmtTime(best[`cabling-time:${job}`])}</Badge>}
      </div>
      {started === null ? (
        <Hint>Zarób oba końce kabla bez podpowiedzi, a potem podłącz go do testera. Czas liczy się od „Start” do „Podłącz do testera”.</Hint>
      ) : (
        <>
          <div className="flex gap-2">
            <Button size="sm" variant={side === 0 ? 'primary' : 'default'} onClick={() => setSide(0)} disabled={!!done}>
              Koniec A {a.used.size === 8 && '✓'}
            </Button>
            <Button size="sm" variant={side === 1 ? 'primary' : 'default'} onClick={() => setSide(1)} disabled={!!done}>
              Koniec B {b.used.size === 8 && '✓'}
            </Button>
            <div className="flex-1" />
            <Button variant="success" disabled={a.used.size < 8 || b.used.size < 8 || !!done} onClick={finish}>
              <Cable size={14} /> Podłącz do testera
            </Button>
          </div>
          {!done && <WireTray used={cur.used} selected={cur.sel} onSelect={cur.setSel} />}
          <div className="flex gap-10 items-start">
            <Connector end={a.end} target="plug" label={`Koniec A${done ? ` (${sa === 'A' ? 'T568A' : 'T568B'} wymagane)` : ''}`} onPlace={!done && side === 0 ? a.place : undefined} />
            <Connector end={b.end} target="plug" label={`Koniec B${done ? ` (${sb === 'A' ? 'T568A' : 'T568B'} wymagane)` : ''}`} onPlace={!done && side === 1 ? b.place : undefined} />
          </div>
          {done && (
            <div className="space-y-3">
              <CableTester result={done.test} running={testing} onDone={onDone} />
              {!testing && (
                <>
                  <TestReport result={done.test} intended={job === 'crossover' ? 'crossover' : 'straight'} />
                  <Hint tone={done.ok ? 'ok' : 'error'}>
                    {done.ok ? `Zlecenie wykonane w ${fmtTime(done.sec)}${done.best ? ' — nowy rekord!' : ''}.` : `Kabel nie spełnia zlecenia: ${JOB_LABEL[job]}.`}
                  </Hint>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- tryb: diagnoza testerem
const DIAG_SERIES = 10;
function DiagnoseMode() {
  const [seed, setSeed] = useState(newSeed);
  const c: DiagCase = useMemo(() => diagCase(rngFrom(seed)), [seed]);
  const opts = useMemo(() => diagOptions(rngFrom(seed + 1), c), [seed, c]);
  const result = useMemo(() => testCable(c.a, c.b, c.faults as CableFaults), [c]);
  const [running, setRunning] = useState(true);
  const [answer, setAnswer] = useState<Diagnosis | null>(null);
  const [score, setScore] = useState({ ok: 0, all: 0 });
  const record = useStats((s) => s.record);
  const addRun = useStats((s) => s.addRun);
  const onDone = useMemo(() => () => setRunning(false), []);
  const next = () => {
    if (score.all >= DIAG_SERIES) setScore({ ok: 0, all: 0 });
    setSeed(newSeed());
    setAnswer(null);
    setRunning(true);
  };
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="text-sm">
          Zlecenie: <b>{c.intended === 'straight' ? 'kabel prosty' : 'kabel skrosowany'}</b>. Obserwuj diody testera i wskaż diagnozę.
        </div>
        <div className="flex-1" />
        <Badge color="sky">
          seria: {score.all}/{DIAG_SERIES} · poprawne {score.ok}
        </Badge>
        <Button size="sm" variant="ghost" onClick={() => setRunning(true)} disabled={running}>
          <Play size={13} /> Test ponownie
        </Button>
      </div>
      <CableTester result={result} running={running} onDone={onDone} />
      <div className="grid grid-cols-2 gap-2 max-w-2xl">
        {opts.map((o) => (
          <button
            key={o}
            type="button"
            disabled={!!answer}
            onClick={() => {
              setAnswer(o);
              const ok = o === c.answer;
              const s = { ok: score.ok + (ok ? 1 : 0), all: score.all + 1 };
              setScore(s);
              if (s.all === DIAG_SERIES) addRun({ module: 'cabling', task: 'cabling:diagnoza', title: `Diagnoza testerem (${DIAG_SERIES} kabli)`, percent: Math.round((s.ok / s.all) * 100) });
              record(`cabling-diag:${c.answer}`, ok);
            }}
            className={cx(
              'rounded-md border px-3 py-2 text-left text-sm cursor-pointer disabled:cursor-default',
              answer && o === c.answer ? 'border-emerald-500 bg-emerald-950/50' : answer === o ? 'border-rose-500 bg-rose-950/50' : 'border-slate-700 bg-slate-900 hover:bg-slate-800',
            )}
          >
            {DIAG_LABEL[o]}
          </button>
        ))}
      </div>
      {answer && (
        <div className="space-y-3">
          <TestReport result={result} intended={c.intended} />
          <div className="flex gap-10">
            <Connector end={c.a} target="plug" label="Koniec A (podgląd po rozcięciu)" />
            <Connector end={c.b} target="plug" label="Koniec B" />
          </div>
          {score.all >= DIAG_SERIES && (
            <Hint tone={score.ok / score.all >= PASS / 100 ? 'ok' : 'warn'}>
              Koniec serii: {score.ok}/{score.all} poprawnych diagnoz. Wynik zapisano w historii.
            </Hint>
          )}
          <Button variant="primary" onClick={next}>
            {score.all >= DIAG_SERIES ? 'Nowa seria' : 'Następny kabel'}
          </Button>
        </div>
      )}
    </div>
  );
}

export function CablingTrainer() {
  const [tab, setTab] = useState<'practice' | 'timed' | 'diag'>('practice');
  return (
    <div className="flex flex-col h-full">
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'practice', label: 'Zarabianie złączy' },
          { id: 'timed', label: 'Kabel na czas + tester' },
          { id: 'diag', label: 'Diagnoza testerem' },
        ]}
      />
      <div className="flex-1 overflow-auto p-5">{tab === 'practice' ? <PracticeMode /> : tab === 'timed' ? <TimedMode /> : <DiagnoseMode />}</div>
    </div>
  );
}
