// ===== Moduł 19 — identyfikacja podzespołów wirtualnego komputera =====
import { useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { ChevronDown, ChevronRight, ClipboardCheck, Dices, Monitor } from 'lucide-react';
import { Badge, Button, cx, Hint, Section, Tabs } from '../components/ui';
import { autosaveDraft, newSeed, restoreDraft, rngFrom, scoreOf, useStats, type ModuleCheck } from './common';
import { diskGiB, dualChannel, generateRequirements, generateSpec, HW_FIELDS, gradeHw, ramTotal, type Disk, type HwSpec, type Requirement } from './hardware';
import { createMachine, syncVirtual, type LinuxMachine } from './linux/machine';
import { CheckList, LinuxTerminal } from './LinuxTrainer';

interface HwState {
  seed: number;
  spec: HwSpec;
  reqs: Requirement[];
  machine: LinuxMachine;
  values: Record<string, string>;
  reqAnswers: Record<string, boolean | undefined>;
  verdict: boolean | undefined;
  result: ModuleCheck[] | null;
  set: (p: Partial<HwState>) => void;
  reroll: () => void;
}

function fresh(seed: number) {
  const spec = generateSpec(rngFrom(seed));
  const machine = createMachine({ seed, hostname: spec.hostname.toLowerCase(), dataDisk: false });
  // drugi dysk ze specyfikacji widoczny również w Linuksie
  for (const d of spec.disks.slice(1)) machine.disks.push({ dev: d.dev, model: d.model, sizeGB: d.sizeGB, parts: [{ dev: `${d.dev}${d.dev.startsWith('nvme') ? 'p' : ''}1`, sizeGB: d.sizeGB, fs: 'ext4' }] });
  syncVirtual(machine);
  return { seed, spec, machine, reqs: generateRequirements(rngFrom(seed + 7)), values: {}, reqAnswers: {}, verdict: undefined, result: null };
}

type HwDraft = Pick<HwState, 'seed' | 'values' | 'reqAnswers' | 'verdict'>;
const useHw = create<HwState>((set) => ({
  ...restoreDraft(
    'hardware',
    (d: HwDraft) => ({ ...fresh(d.seed), values: d.values ?? {}, reqAnswers: d.reqAnswers ?? {}, verdict: d.verdict }),
    () => fresh(newSeed()),
  ),
  set: (p) => set(p),
  reroll: () => set(fresh(newSeed())),
}));
autosaveDraft('hardware', useHw, ({ seed, values, reqAnswers, verdict }): HwDraft => ({ seed, values, reqAnswers, verdict }));

// ---------------------------------------------------------------- okienko „systemowe”
function Win({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <div className={cx('rounded-md border border-slate-600 bg-slate-100 text-slate-900 shadow-lg overflow-hidden', className)}>
      <div className="flex items-center gap-2 px-3 py-1.5 bg-white border-b border-slate-300 text-xs">
        <Monitor size={13} className="text-sky-700" />
        <span className="flex-1">{title}</span>
        <span className="text-slate-400">—  ☐  ✕</span>
      </div>
      <div className="text-[12.5px]">{children}</div>
    </div>
  );
}

const gb = (n: number) => `${n.toFixed(1).replace('.', ',')} GB`;
const cpuWin = (s: HwSpec) => (s.cpu.vendor === 'Intel' ? s.cpu.model.replace('Intel Core', 'Intel(R) Core(TM)') : s.cpu.model);

// ---------------------------------------------------------------- Menedżer urządzeń
function DeviceManager({ s }: { s: HwSpec }) {
  const groups: Array<[string, string[]]> = [
    ['Karty graficzne', [s.gpu.model, ...(s.gpu.integrated ? [] : s.cpu.igpu ? [s.cpu.igpu] : [])]],
    ['Karty sieciowe', [s.nic.model, 'WAN Miniport (IP)', 'WAN Miniport (IPv6)']],
    ['Kontrolery magazynu', [...(s.disks.some((d) => d.kind === 'NVMe') ? ['Standardowy kontroler magazynu NVM Express'] : []), 'Kontroler magazynu Microsoft']],
    ['Kontrolery IDE ATA/ATAPI', s.disks.some((d) => d.kind !== 'NVMe') ? ['Standardowy kontroler SATA AHCI'] : []],
    ['Procesory', Array.from({ length: s.cpu.threads }, () => cpuWin(s))],
    ['Stacje dysków', s.disks.map((d) => d.model)],
    ['Urządzenia systemowe', [`${s.board.chipset} Chipset LPC/eSPI Controller`, 'System CMOS/zegar czasu rzeczywistego', 'Magistrala PCI Express']],
  ].filter(([, items]) => (items as string[]).length) as Array<[string, string[]]>;
  const [open, setOpen] = useState<Record<string, boolean>>({ Procesory: true });
  return (
    <Win title="Menedżer urządzeń">
      <div className="p-2 bg-white min-h-[300px]">
        <div className="font-medium">🖥 {s.hostname}</div>
        {groups.map(([g, items]) => (
          <div key={g} className="pl-4">
            <button type="button" onClick={() => setOpen({ ...open, [g]: !open[g] })} className="flex items-center gap-1 cursor-pointer hover:bg-sky-100 rounded px-1">
              {open[g] ? <ChevronDown size={12} /> : <ChevronRight size={12} />} {g}
            </button>
            {open[g] && (
              <div className="pl-7">
                {items.map((it, i) => (
                  <div key={i}>{it}</div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </Win>
  );
}

// ---------------------------------------------------------------- msinfo32
function MsInfo({ s }: { s: HwSpec }) {
  const rows: Array<[string, string]> = [
    ['Nazwa systemu operacyjnego', 'Microsoft Windows 11 Pro'],
    ['Nazwa systemu', s.hostname],
    ['Producent systemu', s.board.vendor],
    ['Typ systemu', 'Komputer z procesorem x64'],
    ['Procesor', `${cpuWin(s)}, ${Math.round(s.cpu.baseGHz * 1000)} MHz, Rdzenie: ${s.cpu.cores}, Procesory logiczne: ${s.cpu.threads}`],
    ['Wersja/data systemu BIOS', `${s.bios.vendor} ${s.bios.version}, ${s.bios.date}`],
    ['Tryb systemu BIOS', 'UEFI'],
    ['Producent płyty głównej', s.board.vendor],
    ['Produkt płyty głównej', s.board.model],
    ['Zainstalowana pamięć fizyczna (RAM)', gb(ramTotal(s))],
    ['Całkowita pamięć fizyczna', gb(ramTotal(s) * 0.98)],
    ['Plik stronicowania', 'C:\\pagefile.sys'],
  ];
  return (
    <Win title="Informacje o systemie">
      <table className="w-full bg-white">
        <thead>
          <tr className="text-left bg-slate-200">
            <th className="px-2 py-1 font-medium w-72">Element</th>
            <th className="px-2 py-1 font-medium">Wartość</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k} className="border-t border-slate-200">
              <td className="px-2 py-0.5">{k}</td>
              <td className="px-2 py-0.5">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Win>
  );
}

// ---------------------------------------------------------------- dxdiag
function DxDiag({ s }: { s: HwSpec }) {
  const [tab, setTab] = useState<'sys' | 'disp'>('sys');
  const mem = ramTotal(s) * 1024;
  return (
    <Win title="Narzędzie diagnostyczne DirectX">
      <div className="flex gap-1 px-2 pt-2 bg-slate-100">
        {(['sys', 'disp'] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={cx('px-3 py-1 border border-b-0 rounded-t text-xs cursor-pointer', tab === t ? 'bg-white border-slate-300' : 'border-transparent text-slate-500')}>
            {t === 'sys' ? 'System' : 'Ekran 1'}
          </button>
        ))}
      </div>
      <div className="bg-white p-3 space-y-0.5 min-h-[220px]">
        {tab === 'sys' ? (
          <>
            <div>Nazwa komputera: {s.hostname}</div>
            <div>System operacyjny: Windows 11 Pro 64-bitowy (10.0, kompilacja 22631)</div>
            <div>Producent systemu: {s.board.vendor}</div>
            <div>Model systemu: {s.board.model}</div>
            <div>BIOS: {s.bios.version}</div>
            <div>Procesor: {cpuWin(s)} ({s.cpu.threads} CPUs), ~{s.cpu.baseGHz.toFixed(1)}GHz</div>
            <div>Pamięć: {mem}MB RAM</div>
            <div>Wersja DirectX: DirectX 12</div>
          </>
        ) : (
          <>
            <div>Nazwa: {s.gpu.model}</div>
            <div>Producent: {s.gpu.vendor === 'NVIDIA' ? 'NVIDIA' : s.gpu.vendor === 'AMD' ? 'Advanced Micro Devices, Inc.' : 'Intel Corporation'}</div>
            <div>Typ układu: {s.gpu.integrated ? 'zintegrowany z procesorem' : s.gpu.model.replace(/^(NVIDIA|AMD)\s+/, '')}</div>
            <div>Pamięć wyświetlania: {s.gpu.vramGB * 1024 + Math.round(ramTotal(s) * 512)} MB</div>
            <div>Pamięć dedykowana: {s.gpu.vramGB ? `${s.gpu.vramGB * 1024} MB` : '128 MB'}</div>
            <div>Pamięć udostępniona: {Math.round(ramTotal(s) * 512)} MB</div>
            <div className="text-[11px] text-slate-500 pt-2">Pamięć dedykowana zintegrowanego układu to niewielki bufor zarezerwowany z RAM — karta nie ma własnej pamięci.</div>
          </>
        )}
      </div>
    </Win>
  );
}

// ---------------------------------------------------------------- CPU-Z
function CpuZ({ s }: { s: HwSpec }) {
  const [tab, setTab] = useState<'cpu' | 'board' | 'mem' | 'spd'>('cpu');
  const [slot, setSlot] = useState(0);
  const F = ({ k, v, w }: { k: string; v: ReactNode; w?: string }) => (
    <div className="flex items-center gap-2">
      <span className={cx('text-slate-600 text-right shrink-0', w ?? 'w-28')}>{k}</span>
      <span className="flex-1 bg-white border border-slate-300 px-1.5 py-0.5 rounded-sm min-h-[22px]">{v}</span>
    </div>
  );
  const slots = ['DIMM_A1', 'DIMM_A2', 'DIMM_B1', 'DIMM_B2'];
  const mod = s.ram.find((m) => m.slot === slots[slot]);
  return (
    <Win title="CPU-Z" className="bg-slate-200">
      <div className="flex gap-1 px-2 pt-2">
        {(
          [
            ['cpu', 'CPU'],
            ['board', 'Mainboard'],
            ['mem', 'Memory'],
            ['spd', 'SPD'],
          ] as const
        ).map(([t, l]) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={cx('px-3 py-1 border border-b-0 rounded-t text-xs cursor-pointer', tab === t ? 'bg-slate-100 border-slate-400' : 'border-transparent text-slate-500')}>
            {l}
          </button>
        ))}
      </div>
      <div className="bg-slate-100 p-3 space-y-1.5 min-h-[240px]">
        {tab === 'cpu' && (
          <>
            <F k="Name" v={s.cpu.model.replace(/^(Intel|AMD)\s+/, '')} />
            <F k="Package" v={`Socket ${s.cpu.socket.replace('LGA', '')} ${s.cpu.socket.startsWith('LGA') ? 'LGA' : ''}`.trim()} />
            <F k="Core Speed" v={`${Math.round(s.cpu.boostGHz * 1000 * 0.9)} MHz`} />
            <F k="Max TDP" v={`${s.cpu.tdp}.0 W`} />
            <F k="Level 3" v={`${s.cpu.l3MB} MBytes`} />
            <div className="flex gap-4">
              <F k="Cores" v={s.cpu.cores} w="w-12" />
              <F k="Threads" v={s.cpu.threads} w="w-14" />
            </div>
          </>
        )}
        {tab === 'board' && (
          <>
            <F k="Manufacturer" v={s.board.vendor === 'ASUS' ? 'ASUSTeK COMPUTER INC.' : s.board.vendor === 'MSI' ? 'Micro-Star International Co., Ltd.' : s.board.vendor} />
            <F k="Model" v={s.board.model} />
            <F k="Chipset" v={s.board.chipset} />
            <F k="BIOS" v={`${s.bios.version} (${s.bios.date})`} />
          </>
        )}
        {tab === 'mem' && (
          <>
            <F k="Type" v={s.ram[0].type} />
            <F k="Size" v={`${ramTotal(s)} GBytes`} />
            <F k="Channel #" v={dualChannel(s) ? '2 x 64-bit' : 'Single'} />
            <F k="DRAM Frequency" v={`${(s.ram[0].speed / 2).toFixed(1)} MHz`} />
            <div className="text-[11px] text-slate-500 pt-1">CPU-Z podaje rzeczywistą częstotliwość zegara. Pamięć DDR przesyła dane dwa razy na takt: {s.ram[0].speed / 2} MHz × 2 = {s.ram[0].speed} MT/s (oznaczenie modułu).</div>
          </>
        )}
        {tab === 'spd' && (
          <>
            <div className="flex items-center gap-2">
              <span className="text-slate-600 w-28 text-right">Memory Slot</span>
              <select value={slot} onChange={(e) => setSlot(Number(e.target.value))} className="border border-slate-400 bg-white px-1 py-0.5 text-slate-900">
                {slots.map((x, i) => (
                  <option key={x} value={i}>
                    Slot #{i + 1} ({x})
                  </option>
                ))}
              </select>
            </div>
            {mod ? (
              <>
                <F k="Module Type" v={mod.type} />
                <F k="Module Size" v={`${mod.sizeGB * 1024} MBytes`} />
                <F k="Max Bandwidth" v={`${mod.type}-${mod.speed}`} />
                <F k="Manufacturer" v={mod.vendor} />
                <F k="Part Number" v={mod.part} />
              </>
            ) : (
              <div className="text-slate-500 pl-30">Gniazdo puste</div>
            )}
          </>
        )}
      </div>
    </Win>
  );
}

// ---------------------------------------------------------------- CrystalDiskInfo
function DiskInfo({ s }: { s: HwSpec }) {
  const [i, setI] = useState(0);
  const d: Disk = s.disks[Math.min(i, s.disks.length - 1)];
  const col = d.smart.health === 'Dobry' ? 'bg-sky-500' : d.smart.health === 'Ostrożnie' ? 'bg-amber-400' : 'bg-rose-500';
  const hx = (n: number) => n.toString(16).toUpperCase().padStart(12, '0');
  return (
    <Win title="CrystalDiskInfo">
      <div className="flex gap-1 p-2 bg-slate-100 border-b border-slate-300">
        {s.disks.map((x, k) => (
          <button key={x.dev} type="button" onClick={() => setI(k)} className={cx('px-2 py-1 rounded text-[11px] cursor-pointer border', k === i ? 'bg-white border-sky-500' : 'border-slate-300')}>
            {x.smart.health} · {x.smart.temp}°C · {k === 0 ? 'C:' : 'D:'}
          </button>
        ))}
      </div>
      <div className="bg-white p-3 space-y-2">
        <div className="font-semibold">
          {d.model} : {Math.round(d.sizeGB)} GB
        </div>
        <div className="flex gap-3">
          <div className={cx('w-32 rounded text-white text-center py-2', col)}>
            <div className="text-[11px]">Stan zdrowia</div>
            <div className="font-bold">{d.smart.health}</div>
            {d.smart.healthPct !== undefined && <div>{d.smart.healthPct} %</div>}
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs flex-1">
            <span className="text-slate-500">Interfejs</span>
            <span>{d.kind === 'NVMe' ? 'NVM Express' : 'Serial ATA'}</span>
            <span className="text-slate-500">Tryb transferu</span>
            <span>{d.kind === 'NVMe' ? 'PCIe 4.0 x4' : 'SATA/600'}</span>
            <span className="text-slate-500">Nr seryjny</span>
            <span className="mono">{d.serial}</span>
            <span className="text-slate-500">Czas pracy</span>
            <span>{d.smart.hours} godz.</span>
            <span className="text-slate-500">Liczba uruchomień</span>
            <span>{d.smart.powerCycles}</span>
            <span className="text-slate-500">Temperatura</span>
            <span>{d.smart.temp} °C</span>
          </div>
        </div>
        <table className="w-full text-[11px] mono">
          <thead>
            <tr className="text-left bg-slate-200">
              <th className="px-1">ID</th>
              <th className="px-1">Atrybut</th>
              <th className="px-1">Surowe dane</th>
            </tr>
          </thead>
          <tbody>
            {[
              ['05', 'Liczba realokowanych sektorów', d.smart.reallocated],
              ['09', 'Czas pracy (godziny)', d.smart.hours],
              ['0C', 'Liczba cykli zasilania', d.smart.powerCycles],
              ['C2', 'Temperatura', d.smart.temp],
              ['C5', 'Sektory oczekujące na realokację', d.smart.pending],
            ].map(([id, n, v]) => (
              <tr key={id as string} className={cx('border-t border-slate-200', (id === '05' || id === 'C5') && Number(v) > 0 && 'text-rose-600 font-semibold')}>
                <td className="px-1">{id}</td>
                <td className="px-1">{n}</td>
                <td className="px-1">{hx(Number(v))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="text-[11px] text-slate-500">Pojemność w systemie: {diskGiB(d).toFixed(1).replace('.', ',')} GiB (producent podaje GB = 10⁹ B, Windows liczy GiB = 2³⁰ B).</div>
      </div>
    </Win>
  );
}

// ---------------------------------------------------------------- karta odpowiedzi
function AnswerSheet() {
  const { spec, reqs, values, reqAnswers, verdict, result, set, seed } = useHw();
  const addRun = useStats((st) => st.addRun);
  const sc = result ? scoreOf(result) : null;
  const res = (id: string) => result?.find((c) => c.label === HW_FIELDS.find((f) => f.id === id)?.label);
  return (
    <div className="space-y-3">
      <Section title="Tabela podzespołów">
        <div className="space-y-1.5">
          {HW_FIELDS.map((f) => {
            const r = res(f.id);
            return (
              <label key={f.id} className="block text-xs">
                <span className="text-slate-400">{f.label}</span>
                <input
                  value={values[f.id] ?? ''}
                  placeholder={f.hint}
                  spellCheck={false}
                  onChange={(e) => set({ values: { ...values, [f.id]: e.target.value }, result: null })}
                  className={cx('w-full mt-0.5 rounded bg-slate-950 border px-2 py-1 text-[13px] outline-none placeholder:text-slate-600', r ? (r.ok ? 'border-emerald-600' : 'border-rose-600') : 'border-slate-700 focus:border-sky-500')}
                />
                {r && !r.ok && <span className="text-[11px] text-rose-300">{r.detail}</span>}
              </label>
            );
          })}
        </div>
      </Section>
      <Section title="Czy komputer spełnia wymagania?">
        <div className="space-y-1.5 text-xs">
          {reqs.map((q) => (
            <div key={q.id} className="flex items-center gap-2">
              <span className="flex-1 text-slate-300">{q.text}</span>
              {[true, false].map((v) => (
                <button
                  key={String(v)}
                  type="button"
                  onClick={() => set({ reqAnswers: { ...reqAnswers, [q.id]: v }, result: null })}
                  className={cx('px-2 py-0.5 rounded border cursor-pointer', reqAnswers[q.id] === v ? (v ? 'bg-emerald-700 border-emerald-500' : 'bg-rose-800 border-rose-600') : 'border-slate-700 text-slate-400')}
                >
                  {v ? 'TAK' : 'NIE'}
                </button>
              ))}
            </div>
          ))}
          <div className="flex items-center gap-2 pt-2 border-t border-slate-800">
            <span className="flex-1 font-medium text-slate-200">Wniosek: komputer spełnia wszystkie wymagania</span>
            {[true, false].map((v) => (
              <button
                key={String(v)}
                type="button"
                onClick={() => set({ verdict: v, result: null })}
                className={cx('px-2 py-0.5 rounded border cursor-pointer', verdict === v ? (v ? 'bg-emerald-700 border-emerald-500' : 'bg-rose-800 border-rose-600') : 'border-slate-700 text-slate-400')}
              >
                {v ? 'TAK' : 'NIE'}
              </button>
            ))}
          </div>
        </div>
      </Section>
      <Button
        variant="success"
        onClick={() => {
          const r = gradeHw(spec, values, reqs, reqAnswers, verdict);
          set({ result: r });
          // karta pokazuje poprawne wartości przy błędach, więc liczy się pierwsze sprawdzenie
          addRun({ module: 'hw', key: `hw:${seed}`, title: `Podzespoły: ${spec.hostname} (#${seed % 1000})`, percent: scoreOf(r).percent }, { firstOnly: true });
        }}
      >
        <ClipboardCheck size={15} /> Sprawdź
      </Button>
      {result && sc && (
        <Section title={`Wynik: ${sc.score}/${sc.max} pkt (${sc.percent}%)`}>
          <CheckList checks={result.filter((c) => !HW_FIELDS.some((f) => f.label === c.label))} />
          <div className="text-[11px] text-slate-500">Błędy w tabeli są zaznaczone przy polach. Do historii trafia wynik pierwszego sprawdzenia tego komputera.</div>
        </Section>
      )}
    </div>
  );
}

type Tool = 'devmgmt' | 'msinfo' | 'dxdiag' | 'cpuz' | 'disk' | 'linux';

export function HardwareTrainer() {
  const { spec, machine, reroll, seed } = useHw();
  const [tool, setTool] = useState<Tool>('msinfo');
  return (
    <div className="mod-grid grid grid-cols-[1fr_400px] gap-4 h-full min-h-0 p-4">
      <div className="mod-work flex flex-col min-h-0 gap-3">
        <div className="flex items-center gap-2">
          <Badge color="amber">Komputer {spec.hostname}</Badge>
          <span className="text-xs text-slate-400 flex-1">Odczytaj parametry narzędziami systemowymi i uzupełnij tabelę. Różne narzędzia pokazują dane w różnych jednostkach — to celowe.</span>
          <Button size="sm" variant="ghost" onClick={() => confirm('Wylosować inny komputer? Wpisane odpowiedzi zostaną usunięte.') && reroll()}>
            <Dices size={13} /> Inny komputer
          </Button>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-900/40 flex flex-col min-h-0 flex-1">
          <Tabs<Tool>
            value={tool}
            onChange={setTool}
            tabs={[
              { id: 'msinfo', label: 'msinfo32' },
              { id: 'devmgmt', label: 'Menedżer urządzeń' },
              { id: 'dxdiag', label: 'dxdiag' },
              { id: 'cpuz', label: 'CPU-Z' },
              { id: 'disk', label: 'CrystalDiskInfo (S.M.A.R.T.)' },
              { id: 'linux', label: 'Linux: lscpu / lshw / dmidecode' },
            ]}
          />
          <div className="flex-1 min-h-0 overflow-auto p-4">
            {tool === 'msinfo' && <MsInfo s={spec} />}
            {tool === 'devmgmt' && <DeviceManager s={spec} />}
            {tool === 'dxdiag' && <DxDiag s={spec} />}
            {tool === 'cpuz' && <CpuZ s={spec} />}
            {tool === 'disk' && <DiskInfo s={spec} />}
            {tool === 'linux' && (
              <div className="h-full flex flex-col gap-2">
                <Hint>
                  Ten sam komputer uruchomiony z Linuksa (live USB). Polecenia: <code>lscpu</code>, <code>lshw -short</code>, <code>dmidecode -t memory</code>, <code>free -h</code>, <code>lsblk</code>, <code>fdisk -l</code>.
                </Hint>
                <LinuxTerminal key={seed} machine={machine} className="flex-1 min-h-[300px]" banner={[`Ubuntu 24.04 LTS (live) — ${spec.hostname}`, 'Wpisz help, aby zobaczyć polecenia.', '']} />
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="overflow-auto min-h-0">
        <AnswerSheet />
      </div>
    </div>
  );
}
