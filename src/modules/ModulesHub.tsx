// ===== Ekran modułów treningowych (Etap 3) — poza symulatorem sieci =====
import { Component, lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, BarChart3, Cable, Calculator, CircleCheck, Cpu, FileCode2, HardDrive, LayoutGrid, Receipt, RotateCcw, Server, SquareTerminal } from 'lucide-react';
import { Button, cx } from '../components/ui';
import { LOGIN, useAccountTasks, type Tasks } from '../konto/storage';
import { clearDraft, PASS, useNav, useStats, type ModuleId, type ModuleRun } from './common';

const named = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) => lazy(() => load().then((m) => ({ default: m[name] })));

interface ModDef {
  id: ModuleId;
  title: string;
  desc: string;
  icon: ReactNode;
  /** klucz w statystykach / historii przebiegów */
  stat: string;
  Comp: ComponentType;
}

export const MODULES: ModDef[] = [
  {
    id: 'cabling',
    title: 'Okablowanie T568A/T568B',
    desc: 'Zarabianie wtyku 8P8C, modułu Keystone i panelu krosowego, tryb na czas, tester okablowania.',
    icon: <Cable size={20} />,
    stat: 'cabl',
    Comp: named(() => import('./CablingTrainer'), 'CablingTrainer'),
  },
  {
    id: 'addressing',
    title: 'Adresacja IPv4',
    desc: 'Adres sieci i rozgłoszeniowy, zakres hostów, maska ↔ prefiks, podział na podsieci, adresy z numerem X.',
    icon: <Calculator size={20} />,
    stat: 'addr',
    Comp: named(() => import('./AddressingTrainer'), 'AddressingTrainer'),
  },
  {
    id: 'winserver',
    title: 'Windows Server',
    desc: 'Role, kontroler domeny, OU, użytkownicy i grupy, profile mobilne, udziały i NTFS, GPO, przydziały, dołączanie stacji.',
    icon: <Server size={20} />,
    stat: 'win',
    Comp: named(() => import('./WinServerTrainer'), 'WinServerTrainer'),
  },
  {
    id: 'linux',
    title: 'Terminal Linux',
    desc: 'Konfiguracja sieci (netplan / interfaces), użytkownicy, uprawnienia, isc-dhcp-server, tabela poleceń.',
    icon: <SquareTerminal size={20} />,
    stat: 'linux',
    Comp: named(() => import('./LinuxTrainer'), 'LinuxTrainer'),
  },
  {
    id: 'scripts',
    title: 'Skrypty bash i .cmd',
    desc: 'Pętle, parametry $1/%1, warunki. Wynik sprawdzany na wirtualnym systemie plików (także z ukrytymi parametrami).',
    icon: <FileCode2 size={20} />,
    stat: 'script',
    Comp: named(() => import('./ScriptsTrainer'), 'ScriptsTrainer'),
  },
  {
    id: 'hardware',
    title: 'Identyfikacja podzespołów',
    desc: 'Menedżer urządzeń, msinfo32, dxdiag, CPU-Z, S.M.A.R.T., lscpu/dmidecode. Tabela parametrów i ocena wymagań.',
    icon: <Cpu size={20} />,
    stat: 'hw',
    Comp: named(() => import('./HardwareTrainer'), 'HardwareTrainer'),
  },
  {
    id: 'assembly',
    title: 'Montaż komputera',
    desc: 'Procesor, RAM w trybie dwukanałowym, M.2/SATA, PCIe, zasilanie. Dobór kompatybilnych części.',
    icon: <HardDrive size={20} />,
    stat: 'asm',
    Comp: named(() => import('./AssemblyTrainer'), 'AssemblyTrainer'),
  },
  {
    id: 'cost',
    title: 'Kosztorys',
    desc: 'Arkusz z cennikiem: formuły netto × ilość, VAT 23%, brutto, suma, rabat, format walutowy.',
    icon: <Receipt size={20} />,
    stat: 'cost',
    Comp: named(() => import('./CostTrainer'), 'CostTrainer'),
  },
];

export interface Progress {
  count: number;
  best: number | null;
  passed: boolean;
}

/** account: zadania na koncie, także zrobione na innym komputerze */
export function progressOf(stat: string, runs: ModuleRun[], account: Tasks = {}): Progress {
  const mine = runs.filter((r) => r.module.startsWith(stat)).map((r) => r.percent);
  const saved = Object.entries(account)
    .filter(([id]) => id.startsWith(stat))
    .map(([, t]) => Math.round(((t.score ?? 0) / (t.maxScore || 100)) * 100));
  const best = mine.length + saved.length ? Math.max(...mine, ...saved) : null;
  return { count: Math.max(mine.length, saved.length), best, passed: best !== null && best >= PASS };
}

/** Co ćwiczyć dalej: najpierw moduły rozpoczęte bez zaliczenia (od najsłabszego), potem nietknięte */
export function suggestNext(runs: ModuleRun[], account: Tasks = {}): ModDef | null {
  const todo = MODULES.map((m) => ({ m, p: progressOf(m.stat, runs, account) })).filter((x) => !x.p.passed);
  const started = todo.filter((x) => x.p.best !== null).sort((a, b) => a.p.best! - b.p.best!);
  return (started[0] ?? todo[0])?.m ?? null;
}

const scoreColor = (p: number) => (p >= PASS ? 'text-emerald-400' : p >= 50 ? 'text-amber-400' : 'text-rose-400');

function Hub() {
  const open = useNav((s) => s.open);
  const runs = useStats((s) => s.runs);
  const saved = useAccountTasks();
  const passed = MODULES.filter((m) => progressOf(m.stat, runs, saved).passed).length;
  const next = suggestNext(runs, saved);
  return (
    <div className="h-full overflow-auto p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Moduły INF.02 poza symulatorem sieci</h1>
          <p className="text-sm text-slate-400 mt-1">Ćwiczenia na części egzaminu, które nie dotyczą samej konfiguracji sieci: okablowanie, serwery, skrypty, sprzęt i kosztorys.</p>
          {LOGIN && <p className="text-xs text-slate-500 mt-1">Na koncie zapisują się wyniki. Projekt sieci, prace w toku i historia są tylko w tej przeglądarce i znikną po wylogowaniu.</p>}
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 flex items-center gap-4 flex-wrap">
          <div className="flex-1 min-w-52 space-y-1.5">
            <div className="text-sm text-slate-200">
              Zaliczone moduły: <b>{passed}/{MODULES.length}</b> <span className="text-xs text-slate-500">(próg {PASS}%, jak na egzaminie)</span>
            </div>
            <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full bg-emerald-500 transition-all" style={{ width: `${(passed / MODULES.length) * 100}%` }} />
            </div>
          </div>
          {next ? (
            <Button variant="primary" onClick={() => open(next.id)}>
              Ćwicz dalej: {next.title} <ArrowRight size={14} />
            </Button>
          ) : (
            <span className="text-sm text-emerald-300">Wszystkie moduły zaliczone.</span>
          )}
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
          {MODULES.map((m) => {
            const { count, best, passed: ok } = progressOf(m.stat, runs, saved);
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => open(m.id)}
                className={cx('text-left rounded-xl border bg-slate-900/60 hover:border-sky-700 hover:bg-slate-900 p-4 space-y-2 cursor-pointer transition-colors', ok ? 'border-emerald-900' : 'border-slate-800')}
              >
                <div className="flex items-center gap-2 text-sky-300">
                  {m.icon}
                  <span className="font-semibold text-slate-100 flex-1">{m.title}</span>
                  {ok && <CircleCheck size={16} className="text-emerald-400 shrink-0" aria-label="zaliczony" />}
                </div>
                <div className="text-xs text-slate-400 leading-relaxed">{m.desc}</div>
                <div className="text-[11px] text-slate-500">{best === null ? 'jeszcze nie ćwiczono' : <>ukończone zadania: {count} · najlepszy wynik: <b className={scoreColor(best)}>{best}%</b></>}</div>
              </button>
            );
          })}
        </div>
        <RecentRuns />
      </div>
    </div>
  );
}

function RecentRuns() {
  const runs = useStats((s) => s.runs);
  const clearAll = useStats((s) => s.clearAll);
  if (!runs.length) return null;
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-slate-200 mb-2">
        <BarChart3 size={15} /> <span className="flex-1">Ostatnie wyniki</span>
        <Button size="sm" variant="ghost" onClick={() => confirm(LOGIN ? 'Usunąć historię, statystyki i rekordy z tej przeglądarki? Wyniki zapisane na koncie zostaną.' : 'Usunąć historię, statystyki i rekordy wszystkich modułów?') && clearAll()}>
          <RotateCcw size={12} /> Wyczyść
        </Button>
      </div>
      <ul className="space-y-1 text-xs">
        {runs.slice(0, 12).map((r, i) => (
          <li key={i} className="flex gap-3">
            <span className={cx('w-10 text-right mono font-bold', scoreColor(r.percent))}>{r.percent}%</span>
            <span className="flex-1 text-slate-300 truncate">{r.title}</span>
            {(r.tries ?? 1) > 1 && <span className="text-slate-500">sprawdzeń: {r.tries}</span>}
            <span className="text-slate-500">{r.date}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Błąd w jednym module nie wygasza całej aplikacji */
class ModuleBoundary extends Component<{ children: ReactNode; module: ModuleId | null }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="p-6 max-w-2xl space-y-3">
        <div className="text-rose-300 font-semibold">Moduł napotkał błąd i został zatrzymany.</div>
        <pre className="mono text-xs text-slate-400 whitespace-pre-wrap rounded bg-black/40 p-3">{this.state.error.message}</pre>
        <div className="flex gap-2">
          <Button variant="primary" onClick={() => this.setState({ error: null })}>
            Spróbuj ponownie
          </Button>
          {this.props.module && (
            <Button
              onClick={() => {
                // przeładowanie bez zapisu: wyczyść dopiero po zapisie wykonywanym przy zamykaniu strony
                const id = this.props.module!;
                window.addEventListener('pagehide', () => clearDraft(id));
                location.reload();
              }}
              title="Usuwa tylko zapisaną pracę w tym module; historia wyników zostaje"
            >
              Zacznij moduł od nowa
            </Button>
          )}
        </div>
      </div>
    );
  }
}

/** Pełnoekranowy widok modułów (zastępuje planszę symulatora) */
export function ModulesView() {
  const { module, hub, showHub, close, open } = useNav();
  const runs = useStats((s) => s.runs);
  const saved = useAccountTasks();
  if (!module && !hub) return null;
  const def = MODULES.find((m) => m.id === module);
  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="h-10 shrink-0 flex items-center gap-1 px-2 border-b border-slate-800 bg-slate-950 overflow-x-auto">
        <Button size="sm" variant="ghost" onClick={close} title="Powrót do symulatora sieci">
          <ArrowLeft size={14} /> Symulator sieci
        </Button>
        <div className="h-5 w-px bg-slate-800 mx-1" />
        <button
          type="button"
          onClick={showHub}
          className={cx('flex items-center gap-1.5 px-2 py-1 rounded text-xs cursor-pointer whitespace-nowrap', hub ? 'bg-sky-900/60 text-sky-200' : 'text-slate-400 hover:bg-slate-800')}
        >
          <LayoutGrid size={13} /> Wszystkie
        </button>
        {MODULES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => open(m.id)}
            className={cx('flex items-center gap-1.5 px-2 py-1 rounded text-xs cursor-pointer whitespace-nowrap', module === m.id ? 'bg-sky-900/60 text-sky-200' : 'text-slate-400 hover:bg-slate-800')}
          >
            {m.title}
            {progressOf(m.stat, runs, saved).passed && <CircleCheck size={12} className="text-emerald-400" aria-label="zaliczony" />}
          </button>
        ))}
      </div>
      <div className="flex-1 min-h-0">
        <ModuleBoundary key={module ?? 'hub'} module={module}>
          <Suspense fallback={<div className="p-6 text-sm text-slate-500">Wczytywanie modułu…</div>}>{def ? <def.Comp /> : <Hub />}</Suspense>
        </ModuleBoundary>
      </div>
    </div>
  );
}
