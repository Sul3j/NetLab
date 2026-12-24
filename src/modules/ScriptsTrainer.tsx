// ===== Moduł 18 — pisanie skryptów bash / .cmd =====
import { useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { ClipboardCheck, Dices, Eye, Play, RotateCcw } from 'lucide-react';
import { Badge, Button, cx, Hint, Section } from '../components/ui';
import { autosaveDraft, newSeed, PASS, restoreDraft, rngFrom, scoreOf, useStats, type ModuleCheck } from './common';
import { generateScriptTasks, gradeScript, runTask, scriptLinux, splitArgs, type ScriptTask, type WinMachine } from './scripts';
import { modeStr, type FNode, type LinuxMachine } from './linux/machine';
import type { OutLine } from './linux/shell';
import { CheckList } from './LinuxTrainer';

interface ScriptsState {
  seed: number;
  tasks: ScriptTask[];
  idx: number;
  code: Record<string, string>;
  /** zadania, w których podejrzano rozwiązanie — wynik nie trafia do historii */
  revealed: Record<string, boolean>;
  /** najlepszy samodzielny wynik w bieżącym zestawie */
  scores: Record<string, number>;
  set: (p: Partial<ScriptsState>) => void;
}

const freshSet = (seed = newSeed()) => ({ seed, tasks: generateScriptTasks(rngFrom(seed)), idx: 0, code: {}, revealed: {}, scores: {} });
type ScriptsDraft = Pick<ScriptsState, 'seed' | 'idx' | 'code' | 'revealed' | 'scores'>;
const useScripts = create<ScriptsState>((set) => ({
  ...restoreDraft(
    'scripts',
    (d: ScriptsDraft) => {
      const s = freshSet(d.seed);
      return { ...s, idx: s.tasks[d.idx] ? d.idx : 0, code: d.code ?? {}, revealed: d.revealed ?? {}, scores: d.scores ?? {} };
    },
    () => freshSet(),
  ),
  set: (p) => set(p),
}));
autosaveDraft('scripts', useScripts, ({ seed, idx, code, revealed, scores }): ScriptsDraft => ({ seed, idx, code, revealed, scores }));
const showArgs = (a: string[]) => a.map((x) => (/\s/.test(x) || !x ? `"${x}"` : x)).join(' ');

/** Lista ścieżek w drzewie katalogów (do porównania stanu przed/po) */
function walk(n: FNode, path: string, out: Map<string, FNode>) {
  out.set(path || '/', n);
  if (n.t === 'd') for (const [k, c] of Object.entries(n.kids ?? {})) walk(c, `${path}/${k}`, out);
}

function linuxDiff(after: LinuxMachine): string[] {
  const before = scriptLinux();
  const a = new Map<string, FNode>(), b = new Map<string, FNode>();
  walk(before.fs, '', b);
  walk(after.fs, '', a);
  const lines: string[] = [];
  const newUsers = after.users.filter((u) => !before.users.some((x) => x.name === u.name));
  if (newUsers.length) lines.push('# nowe konta (/etc/passwd):', ...newUsers.map((u) => `${u.name}:x:${u.uid}:${u.uid}:${u.comment}:${u.home}:${u.shell}`));
  const newGroups = after.groups.filter((g) => !before.groups.some((x) => x.name === g.name) || before.groups.find((x) => x.name === g.name)!.members.join() !== g.members.join());
  if (newGroups.length) lines.push('# grupy nowe lub zmienione (/etc/group):', ...newGroups.map((g) => `${g.name}:x:${g.gid}:${g.members.join(',')}`));
  const changed = [...a.entries()].filter(([p, n]) => !p.startsWith('/etc') && !p.startsWith('/var') && (!b.has(p) || (n.t === 'f' && b.get(p)!.content !== n.content) || b.get(p)!.mode !== n.mode));
  if (changed.length) lines.push('# nowe lub zmienione pliki i katalogi:', ...changed.slice(0, 60).map(([p, n]) => `${modeStr(n)} ${n.owner.padEnd(8)} ${p}${n.t === 'f' && n.content ? `   „${n.content.trim().slice(0, 40)}”` : ''}`));
  return lines.length ? lines : ['(skrypt niczego nie zmienił w systemie)'];
}

function winDiff(w: WinMachine): string[] {
  const lines: string[] = [];
  const dirs = w.dirs.filter((d) => !/^(C:\\|C:\\Users|C:\\Users\\Administrator|C:\\Windows|C:\\Windows\\System32|D:\\)$/i.test(d));
  if (dirs.length) lines.push('# katalogi:', ...dirs.map((d) => `  ${d}`));
  const users = w.users.filter((u) => !['administrator', 'gość'].includes(u.name.toLowerCase()));
  if (users.length) lines.push('# konta lokalne (net user):', ...users.map((u) => `  ${u.name.padEnd(16)} hasło: ${u.password || '(puste)'}${u.active ? '' : '  [wyłączone]'}`));
  const groups = w.groups.filter((g) => !['administratorzy', 'użytkownicy', 'goście'].includes(g.name.toLowerCase()) || g.members.length);
  if (groups.length) lines.push('# grupy lokalne (net localgroup):', ...groups.map((g) => `  ${g.name}: ${g.members.join(', ') || '(brak członków)'}`));
  const files = Object.keys(w.files);
  if (files.length) lines.push('# pliki:', ...files.map((f) => `  ${f}`));
  return lines.length ? lines : ['(skrypt niczego nie zmienił w systemie)'];
}

export function ScriptsTrainer() {
  const { seed, tasks, idx, code, revealed, scores, set } = useScripts();
  const addRun = useStats((s) => s.addRun);
  const t = tasks[idx];
  const src = code[t.id] ?? t.starter;
  const [args, setArgs] = useState<string>(showArgs(t.args));
  const [run, setRun] = useState<{ out: OutLine[]; error?: string; diff: string[] } | null>(null);
  const [checks, setChecks] = useState<ModuleCheck[] | null>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const lineCount = useMemo(() => src.split('\n').length, [src]);

  const choose = (i: number) => {
    set({ idx: i });
    setArgs(showArgs(tasks[i].args));
    setRun(null);
    setChecks(null);
  };

  const exec = () => {
    const r = runTask(t, src, splitArgs(args));
    setRun({ out: r.out, error: r.error, diff: t.lang === 'bash' ? linuxDiff(r.state as LinuxMachine) : winDiff(r.state as WinMachine) });
  };

  const grade = () => {
    const c = gradeScript(t, src);
    setChecks(c);
    if (revealed[t.id]) return;
    const percent = scoreOf(c).percent;
    set({ scores: { ...scores, [t.id]: Math.max(scores[t.id] ?? 0, percent) } });
    addRun({ module: 'script', key: `script:${seed}:${t.id}`, title: `Skrypt: ${t.title}`, percent });
  };

  const sc = checks ? scoreOf(checks) : null;
  const fileName = t.lang === 'bash' ? 'skrypt.sh' : 'skrypt.cmd';

  return (
    <div className="mod-grid grid grid-cols-[260px_1fr_340px] 2xl:grid-cols-[300px_1fr_380px] gap-4 h-full min-h-0 p-4">
      <div className="overflow-auto space-y-2 min-h-0">
        <div className="flex items-center justify-between">
          <span className="text-xs uppercase tracking-wide text-slate-500 font-semibold">Zadania</span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              if (Object.keys(code).length && !confirm('Wylosować nowe dane? Napisane skrypty zostaną usunięte.')) return;
              const s = freshSet();
              set(s);
              setArgs(showArgs(s.tasks[0].args));
              setRun(null);
              setChecks(null);
            }}
          >
            <Dices size={13} /> Nowe dane
          </Button>
        </div>
        {tasks.map((x, i) => (
          <button
            key={x.id}
            type="button"
            onClick={() => choose(i)}
            className={cx('w-full text-left rounded-lg border p-2.5 text-xs cursor-pointer', i === idx ? 'border-sky-700 bg-slate-900' : 'border-slate-800 bg-slate-900/40 hover:bg-slate-900')}
          >
            <div className="flex items-center gap-2">
              <Badge color={x.lang === 'bash' ? 'green' : 'sky'}>{x.lang === 'bash' ? 'bash' : '.cmd'}</Badge>
              <span className="text-slate-200 font-medium flex-1">{x.title}</span>
              {scores[x.id] !== undefined && <span className={cx('mono font-bold', scores[x.id] >= PASS ? 'text-emerald-400' : 'text-amber-400')}>{scores[x.id]}%</span>}
            </div>
          </button>
        ))}
        <Hint>
          {t.lang === 'bash' ? (
            <>
              Parametry: <b>$1 $2 …</b>, liczba parametrów <b>$#</b>, wszystkie <b>$@</b>. Pętle: <code>for i in $(seq 1 $3)</code>, <code>for ((i=1; i&lt;=$2; i++))</code>, <code>while</code>. Warunek: <code>if [ $# -ne 2 ]; then … fi</code>.
            </>
          ) : (
            <>
              Parametry: <b>%1 %2 …</b>. W pliku .cmd zmienna pętli ma dwa znaki procentu: <code>for /L %%i in (1,1,%2) do …</code>. Warunek: <code>if "%1"=="" ( … )</code>. Konta: <code>net user</code>, grupy: <code>net localgroup</code>, katalogi: <code>md</code>.
            </>
          )}
        </Hint>
      </div>

      <div className="mod-work flex flex-col gap-3 min-h-0">
        <Section title={t.title}>
          <p className="text-sm text-slate-300 leading-relaxed">{t.text}</p>
        </Section>
        <div className="flex-1 min-h-[220px] flex flex-col rounded-lg border border-slate-800 bg-black/70 overflow-hidden">
          <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-900 border-b border-slate-800 text-xs text-slate-400">
            <span className="mono text-slate-200">{fileName}</span>
            <span className="flex-1" />
            <Button size="sm" variant="ghost" onClick={() => confirm('Przywrócić szablon startowy?') && set({ code: { ...code, [t.id]: t.starter } })}>
              <RotateCcw size={12} /> Szablon
            </Button>
            <Button size="sm" variant="ghost" onClick={() => confirm('Wstawić rozwiązanie wzorcowe? Twój kod zostanie zastąpiony, a wynik tego zadania nie trafi już do historii.') && set({ code: { ...code, [t.id]: t.solution }, revealed: { ...revealed, [t.id]: true } })}>
              <Eye size={12} /> Rozwiązanie
            </Button>
          </div>
          <div className="flex-1 flex min-h-0 overflow-auto">
            <div className="mono text-[12.5px] leading-[1.5] text-slate-600 text-right select-none py-2 px-2 bg-slate-950/60">
              {Array.from({ length: lineCount }, (_, i) => (
                <div key={i}>{i + 1}</div>
              ))}
            </div>
            <textarea
              ref={ta}
              value={src}
              spellCheck={false}
              aria-label="Edytor skryptu"
              onChange={(e) => set({ code: { ...code, [t.id]: e.target.value } })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  exec();
                } else if (e.key === 'Tab') {
                  e.preventDefault();
                  const el = e.currentTarget;
                  const s = el.selectionStart;
                  const v = src.slice(0, s) + '  ' + src.slice(el.selectionEnd);
                  set({ code: { ...code, [t.id]: v } });
                  requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2));
                }
              }}
              className="flex-1 bg-transparent text-slate-100 py-2 px-2 outline-none resize-none mono text-[12.5px] leading-[1.5] whitespace-pre"
              style={{ minHeight: `${lineCount * 19 + 16}px` }}
            />
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="mono text-xs text-slate-400">{t.lang === 'bash' ? `./${fileName}` : fileName}</span>
          <input
            value={args}
            onChange={(e) => setArgs(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && exec()}
            spellCheck={false}
            aria-label="Parametry wywołania"
            className="mono text-xs w-64 rounded bg-slate-950 border border-slate-700 px-2 py-1 outline-none focus:border-sky-500"
          />
          <Button variant="primary" onClick={exec}>
            <Play size={14} /> Uruchom
          </Button>
          <Button variant="success" onClick={grade}>
            <ClipboardCheck size={14} /> Sprawdź
          </Button>
          <span className="text-[11px] text-slate-500">Ctrl+Enter w edytorze uruchamia skrypt. Każde uruchomienie startuje na czystym systemie.</span>
        </div>
      </div>

      <div className="overflow-auto space-y-3 min-h-0">
        {checks && sc && (
          <Section title={`Wynik: ${sc.score}/${sc.max} pkt (${sc.percent}%)`}>
            {revealed[t.id] && <Hint tone="warn">Podejrzano rozwiązanie — ten wynik nie trafia do historii. Nowe zadanie wylosujesz przyciskiem „Nowe dane”.</Hint>}
            <CheckList checks={checks} />
          </Section>
        )}
        <Section title="Wyjście skryptu">
          {!run ? (
            <div className="text-xs text-slate-500">Kliknij „Uruchom”, aby wykonać skrypt z podanymi parametrami.</div>
          ) : (
            <pre className="mono text-[11.5px] whitespace-pre-wrap text-slate-200 max-h-56 overflow-auto">
              {run.out.map((l, i) => (
                <div key={i} className={l.cls === 'err' ? 'text-rose-300' : l.cls === 'hint' ? 'text-amber-300' : ''}>
                  {l.text}
                </div>
              ))}
              {run.error && <div className="text-rose-400">{run.error}</div>}
              {!run.out.length && !run.error && <span className="text-slate-500">(brak komunikatów)</span>}
            </pre>
          )}
        </Section>
        {run && (
          <Section title="Stan systemu po uruchomieniu">
            <pre className="mono text-[11px] whitespace-pre-wrap text-slate-300 max-h-80 overflow-auto">{run.diff.join('\n')}</pre>
          </Section>
        )}
      </div>
    </div>
  );
}
