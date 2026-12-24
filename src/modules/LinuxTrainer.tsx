import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { ClipboardCheck, Dices, Save, Terminal as TermIcon, X } from 'lucide-react';
import { Badge, Button, cx, Hint, Section, Tabs } from '../components/ui';
import { autosaveDraft, newSeed, restoreDraft, rngFrom, scoreOf, useStats, type ModuleCheck } from './common';
import { complete } from './linux/complete';
import { readFile, writeFile, type LinuxMachine } from './linux/machine';
import { exec, promptOf, type NetHooks, type OutLine } from './linux/shell';
import { generateCmdTable, generateScenario, gradeCmdTable, type CmdTable, type LinuxScenario, type RowResult } from './linux/tasks';

// ---------------------------------------------------------------- terminal + edytor
export function LinuxTerminal({ machine, onChange, hooks, banner, className }: { machine: LinuxMachine; onChange?: () => void; hooks?: NetHooks; banner?: string[]; className?: string }) {
  const [lines, setLines] = useState<OutLine[]>(() => (banner ?? ['Symulowany terminal Linux (bash). Wpisz help, aby zobaczyć polecenia.']).map((text) => ({ text, cls: 'out' })));
  const [input, setInput] = useState('');
  const [secret, setSecret] = useState(!!machine.pending);
  const [hIdx, setHIdx] = useState(-1);
  const [edit, setEdit] = useState<{ path: string; text: string } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const inp = useRef<HTMLInputElement>(null);
  // klamry są konieczne: w nowszych przeglądarkach scrollIntoView zwraca Promise,
  // a React potraktowałby go jako funkcję sprzątającą efektu („destroy is not a function”)
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [lines]);

  const run = () => {
    const cmd = input;
    setInput('');
    setHIdx(-1);
    const shown = secret ? '' : `${promptOf(machine)} ${cmd}`;
    const r = exec(machine, cmd, hooks);
    if (r.clear) {
      setLines([]);
    } else setLines((l) => [...l, ...(secret ? [] : [{ text: shown, cls: 'cmd' as const }]), ...r.lines]);
    setSecret(!!r.secret);
    if (r.edit) setEdit({ path: r.edit, text: readFile(machine, r.edit) ?? '' });
    onChange?.();
  };

  const hist = machine.history;
  return (
    <div className={cx('relative flex flex-col rounded-lg border border-slate-800 bg-black/85 mono text-[12px] leading-snug', className)} onClick={() => inp.current?.focus()}>
      <div className="flex-1 overflow-auto p-2.5 whitespace-pre-wrap text-slate-200">
        {lines.map((l, i) => (
          <div key={i} className={l.cls === 'err' ? 'text-rose-300' : l.cls === 'hint' ? 'text-amber-300' : l.cls === 'cmd' ? 'text-emerald-300' : ''}>
            {l.text || ' '}
          </div>
        ))}
        <div className="flex">
          {!secret && <span className="text-emerald-300 shrink-0">{promptOf(machine)}&nbsp;</span>}
          <input
            ref={inp}
            autoFocus
            type={secret ? 'password' : 'text'}
            value={input}
            spellCheck={false}
            aria-label="wiersz poleceń"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') run();
              else if (e.key === 'ArrowUp' && hist.length && !secret) {
                e.preventDefault();
                const i = hIdx < 0 ? hist.length - 1 : Math.max(0, hIdx - 1);
                setHIdx(i);
                setInput(hist[i]);
              } else if (e.key === 'ArrowDown' && hIdx >= 0) {
                e.preventDefault();
                const i = hIdx + 1;
                setHIdx(i >= hist.length ? -1 : i);
                setInput(i >= hist.length ? '' : hist[i]);
              } else if (e.key === 'Tab') {
                e.preventDefault();
                if (secret) return;
                const c = complete(machine, input);
                setInput(c.line);
                if (c.options.length) setLines((l) => [...l, { text: `${promptOf(machine)} ${input}`, cls: 'cmd' }, { text: c.options.join('  '), cls: 'out' }]);
              } else if (e.key === 'c' && e.ctrlKey && !window.getSelection()?.toString() && e.currentTarget.selectionStart === e.currentTarget.selectionEnd) {
                // Ctrl+C przerywa wpisywanie (także pytanie o hasło); przy zaznaczonym tekście kopiuje
                e.preventDefault();
                setLines((l) => [...l, { text: `${secret ? '' : `${promptOf(machine)} ${input}`}^C`, cls: 'cmd' }]);
                machine.pending = undefined;
                setSecret(false);
                setInput('');
                setHIdx(-1);
              } else if (e.key === 'l' && e.ctrlKey) {
                e.preventDefault();
                setLines([]);
              }
            }}
            className="flex-1 bg-transparent outline-none text-slate-100"
          />
        </div>
        <div ref={end} />
      </div>
      {edit && (
        <div className="absolute inset-0 z-10 flex flex-col bg-slate-950 rounded-lg border border-sky-700" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-200 text-slate-900 text-xs font-semibold">
            <span>GNU nano 7.2</span>
            <span className="flex-1 text-center">{edit.path}</span>
          </div>
          <textarea
            autoFocus
            value={edit.text}
            spellCheck={false}
            onChange={(e) => setEdit({ ...edit, text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Tab') {
                // nano wstawia tabulator — w YAML to błąd; pokazujemy to świadomie
                e.preventDefault();
                const t = e.currentTarget;
                const s = t.selectionStart;
                const v = edit.text.slice(0, s) + '\t' + edit.text.slice(t.selectionEnd);
                setEdit({ ...edit, text: v });
                requestAnimationFrame(() => t.setSelectionRange(s + 1, s + 1));
              } else if (e.ctrlKey && (e.key === 'o' || e.key === 's')) {
                e.preventDefault();
                save(false);
              } else if (e.ctrlKey && e.key === 'x') {
                e.preventDefault();
                save(true);
              }
            }}
            className="flex-1 bg-slate-950 text-slate-100 p-3 outline-none resize-none mono text-[12.5px]"
          />
          <div className="flex items-center gap-3 px-3 py-1.5 border-t border-slate-800 text-[11px] text-slate-400">
            <span>
              <b className="text-slate-200">^O</b> Zapisz
            </span>
            <span>
              <b className="text-slate-200">^X</b> Zapisz i wyjdź
            </span>
            <span className="flex-1">Wcięcia w YAML tylko spacjami (Tab wstawia znak tabulacji).</span>
            <Button size="sm" variant="success" onClick={() => save(true)}>
              <Save size={12} /> Zapisz i zamknij
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEdit(null)}>
              <X size={12} /> Anuluj
            </Button>
          </div>
        </div>
      )}
    </div>
  );

  function save(close: boolean) {
    if (!edit) return;
    const err = writeFile(machine, edit.path, edit.text);
    setLines((l) => [...l, err ? { text: `[ Błąd zapisu: ${err} ]`, cls: 'err' } : { text: `[ Zapisano ${edit.text.split('\n').length} wierszy do ${edit.path} ]`, cls: 'hint' }]);
    if (close) setEdit(null);
    onChange?.();
    setTimeout(() => inp.current?.focus(), 0);
  }
}

// ---------------------------------------------------------------- kalkulator chmod
export function ChmodCalc() {
  const [bits, setBits] = useState(0o750);
  const who = [
    ['właściciel (u)', 6],
    ['grupa (g)', 3],
    ['inni (o)', 0],
  ] as const;
  const perms = [
    ['r', 4],
    ['w', 2],
    ['x', 1],
  ] as const;
  return (
    <Section title="Kalkulator uprawnień chmod">
      <table className="text-xs">
        <tbody>
          {who.map(([label, sh]) => (
            <tr key={label}>
              <td className="pr-3 text-slate-400">{label}</td>
              {perms.map(([p, v]) => (
                <td key={p} className="pr-2">
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={!!(bits & (v << sh))} onChange={() => setBits(bits ^ (v << sh))} />
                    {p}
                  </label>
                </td>
              ))}
              <td className="mono text-sky-300">= {(bits >> sh) & 7}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mono text-sm">
        chmod <span className="text-emerald-300">{bits.toString(8).padStart(3, '0')}</span> ⇔ chmod u={['r', 'w', 'x'].filter((_, i) => bits & (256 >> i)).join('')},g={['r', 'w', 'x'].filter((_, i) => bits & (32 >> i)).join('')},o={['r', 'w', 'x'].filter((_, i) => bits & (4 >> i)).join('')}
      </div>
      <div className="text-[11px] text-slate-500">r = 4 (odczyt), w = 2 (zapis), x = 1 (wykonanie / wejście do katalogu). Cyfry kolejno: właściciel, grupa, inni.</div>
    </Section>
  );
}

// ---------------------------------------------------------------- stan modułu (przetrwa przełączanie modułów)
interface LinuxState {
  seed: number;
  scenario: LinuxScenario;
  ver: number;
  result: ModuleCheck[] | null;
  tableSeed: number;
  table: CmdTable;
  answers: string[];
  graded: RowResult[] | null;
  set: (p: Partial<LinuxState>) => void;
}
const newScenario = (seed = newSeed()) => ({ seed, scenario: generateScenario(rngFrom(seed)), result: null });
const newTable = (tableSeed = newSeed()) => ({ tableSeed, table: generateCmdTable(rngFrom(tableSeed)), answers: [] as string[], graded: null });

interface LinuxDraft {
  seed: number;
  machine: LinuxMachine;
  tableSeed: number;
  answers: string[];
}
const useLinux = create<LinuxState>((set) => ({
  ...restoreDraft(
    'linux',
    (d: LinuxDraft) => {
      const s = newScenario(d.seed);
      if (!d.machine.fs || !d.machine.users) throw new Error('niepełny zapis');
      s.scenario.machine = d.machine;
      return { ...s, ...newTable(d.tableSeed), answers: d.answers };
    },
    () => ({ ...newScenario(), ...newTable() }),
  ),
  ver: 0,
  set: (p) => set(p),
}));
// niedokończone pytanie o hasło nie jest zapisywane
autosaveDraft('linux', useLinux, (s): LinuxDraft => ({ seed: s.seed, machine: { ...s.scenario.machine, pending: undefined }, tableSeed: s.tableSeed, answers: s.answers }));

let sandbox: LinuxMachine | null = null;

function ScenarioTab() {
  const { seed, scenario, result, set } = useLinux();
  const addRun = useStats((s) => s.addRun);
  const sc = scoreOf(result ?? []);
  return (
    <div className="mod-grid grid grid-cols-[1fr_380px] gap-4 h-full min-h-0 p-4">
      <LinuxTerminal
        key={seed}
        machine={scenario.machine}
        onChange={() => set({ ver: Date.now() })}
        className="mod-work min-h-0"
        banner={[`${scenario.distro === 'ubuntu' ? 'Ubuntu 24.04 LTS' : 'Debian GNU/Linux 12'} — zalogowano jako root.`, 'Wpisz help, aby zobaczyć polecenia; man <polecenie> wyświetla krótką pomoc, Tab dopełnia polecenia i ścieżki. Pliki edytujesz poleceniem nano.', '']}
      />
      <div className="overflow-auto space-y-3 min-h-0">
        <Section
          title={
            <span className="flex items-center gap-2">
              Zadanie <Badge color="amber">X = {scenario.x}</Badge> <Badge>{scenario.distro === 'ubuntu' ? 'Ubuntu' : 'Debian'}</Badge>
            </span>
          }
          right={
            <Button size="sm" variant="ghost" onClick={() => confirm('Wylosować nowe zadanie? Obecna maszyna zostanie utracona.') && set(newScenario())}>
              <Dices size={13} /> Nowe
            </Button>
          }
        >
          <ol className="list-decimal pl-5 space-y-1.5 text-xs text-slate-300">
            {scenario.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <Button
            variant="success"
            onClick={() => {
              const r = scenario.check(scenario.machine);
              set({ result: r });
              addRun({ module: 'linux', key: `linux:${seed}`, title: `Linux: konfiguracja serwera (X=${scenario.x})`, percent: scoreOf(r).percent });
            }}
          >
            <ClipboardCheck size={15} /> Sprawdź
          </Button>
        </Section>
        {result && (
          <Section title={`Wynik: ${sc.score}/${sc.max} pkt (${sc.percent}%)`}>
            <CheckList checks={result} />
          </Section>
        )}
        <ChmodCalc />
      </div>
    </div>
  );
}

export function CheckList({ checks }: { checks: ModuleCheck[] }) {
  return (
    <ul className="space-y-1">
      {checks.map((c, i) => (
        <li key={i} className="text-xs flex gap-2">
          <span className={c.ok ? 'text-emerald-400' : 'text-rose-400'}>{c.ok ? '✔' : '✘'}</span>
          <span>
            <span className={c.ok ? 'text-slate-300' : 'text-slate-100'}>{c.label}</span> <span className="text-slate-500">({c.points} pkt)</span>
            {!c.ok && c.detail && <div className="text-rose-300/90">{c.detail}</div>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function TableTab() {
  const { table, tableSeed, answers, graded, set } = useLinux();
  const addRun = useStats((s) => s.addRun);
  const record = useStats((s) => s.record);
  const good = graded?.filter((g) => g.ok).length ?? 0;
  return (
    <div className="p-4 overflow-auto h-full space-y-3 max-w-5xl">
      <Hint>
        Jak w arkuszu egzaminacyjnym: wpisz <b>pełne polecenie</b> (z opcjami i argumentami) realizujące opis. Polecenia zmieniające system są wykonywane po kolei na wirtualnej maszynie i oceniany jest ich skutek — wiersze mogą zależeć od poprzednich.
      </Hint>
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="text-left text-[11px] uppercase text-slate-400">
            <th className="w-8 p-2">Lp.</th>
            <th className="p-2">Opis czynności</th>
            <th className="p-2 w-[42%]">Polecenie</th>
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, i) => (
            <tr key={row.id} className="border-t border-slate-800 align-top">
              <td className="p-2 text-slate-500">{i + 1}.</td>
              <td className="p-2 text-slate-200">{row.text}</td>
              <td className="p-2">
                <input
                  value={answers[i] ?? ''}
                  spellCheck={false}
                  onChange={(e) => {
                    const a = [...answers];
                    a[i] = e.target.value;
                    set({ answers: a, graded: null });
                  }}
                  className={cx(
                    'w-full mono text-[13px] rounded bg-slate-950 border px-2 py-1 outline-none',
                    graded ? (graded[i].ok ? 'border-emerald-600' : 'border-rose-600') : 'border-slate-700 focus:border-sky-500',
                  )}
                />
                {graded && !graded[i].ok && <div className="text-[11px] text-rose-300 mt-1">{graded[i].detail}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex gap-2 items-center">
        <Button
          variant="success"
          onClick={() => {
            const g = gradeCmdTable(table, answers);
            set({ graded: g });
            // sprawdzenie pokazuje przykładowe odpowiedzi, więc do statystyk liczy się tylko pierwsze
            const first = addRun({ module: 'linux', key: `linux-tab:${tableSeed}`, title: 'Linux: tabela poleceń', percent: Math.round((g.filter((x) => x.ok).length / g.length) * 100) }, { firstOnly: true });
            if (first) g.forEach((r, i) => record(`linux-cmd:${table.rows[i].id}`, r.ok));
          }}
        >
          <ClipboardCheck size={15} /> Sprawdź tabelę
        </Button>
        <Button variant="ghost" onClick={() => (graded || !answers.some(Boolean) || confirm('Wylosować nowy zestaw? Wpisane polecenia zostaną usunięte.')) && set(newTable())}>
          <Dices size={14} /> Nowy zestaw
        </Button>
        {graded && (
          <Badge color={good === graded.length ? 'green' : 'amber'}>
            {good}/{graded.length} poprawnych
          </Badge>
        )}
        <span className="text-[11px] text-slate-500">Do historii trafia wynik pierwszego sprawdzenia.</span>
      </div>
    </div>
  );
}

function SandboxTab() {
  // jedna maszyna na sesję — przełączenie zakładki nie kasuje eksperymentów
  const [m] = useState(() => (sandbox ??= generateScenario(rngFrom(newSeed())).machine));
  return (
    <div className="mod-grid grid grid-cols-[1fr_360px] gap-4 p-4 h-full min-h-0">
      <LinuxTerminal machine={m} className="mod-work min-h-0" banner={['Piaskownica Linux — dowolne eksperymenty, bez oceniania.', '']} />
      <div className="overflow-auto space-y-3">
        <ChmodCalc />
        <Section title="Ściąga">
          <pre className="mono text-[11px] text-slate-300 whitespace-pre-wrap">{`# netplan (Ubuntu) — tylko spacje!
network:
  version: 2
  ethernets:
    enp0s3:
      dhcp4: false
      addresses: [192.168.1.10/24]
      routes:
        - to: default
          via: 192.168.1.1
      nameservers:
        addresses: [1.1.1.1]

# /etc/network/interfaces (Debian)
auto enp0s3
iface enp0s3 inet static
  address 192.168.1.10/24
  gateway 192.168.1.1
  dns-nameservers 1.1.1.1

# /etc/dhcp/dhcpd.conf
authoritative;
subnet 192.168.1.0 netmask 255.255.255.0 {
  range 192.168.1.100 192.168.1.150;
  option routers 192.168.1.1;
  option domain-name-servers 1.1.1.1;
}`}</pre>
        </Section>
      </div>
    </div>
  );
}

export function LinuxTrainer() {
  const [tab, setTab] = useState<'scenario' | 'table' | 'sandbox'>('scenario');
  return (
    <div className="flex flex-col h-full">
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'scenario', label: 'Konfiguracja serwera (zadanie)', icon: <TermIcon size={13} /> },
          { id: 'table', label: 'Tabela poleceń' },
          { id: 'sandbox', label: 'Piaskownica + ściąga' },
        ]}
      />
      <div className="flex-1 min-h-0">{tab === 'scenario' ? <ScenarioTab /> : tab === 'table' ? <TableTab /> : <SandboxTab />}</div>
    </div>
  );
}
