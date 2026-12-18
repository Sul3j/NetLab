// ===== Wirtualny komputer: katalog podzespołów, losowa specyfikacja, wyniki narzędzi (moduły 17, 19, 20) =====
import { int, norm, pick, shuffle, type Rng, type ModuleCheck } from './common';

export type Socket = 'LGA1700' | 'LGA1200' | 'AM4' | 'AM5';
export type MemType = 'DDR4' | 'DDR5';

export interface Cpu {
  vendor: 'Intel' | 'AMD';
  model: string;
  cores: number;
  threads: number;
  baseGHz: number;
  boostGHz: number;
  socket: Socket;
  l3MB: number;
  tdp: number;
  /** obsługiwane typy pamięci */
  mem: MemType[];
  /** zintegrowany układ graficzny (null = brak) */
  igpu: string | null;
}

export interface Board {
  vendor: string;
  model: string;
  chipset: string;
  socket: Socket;
  mem: MemType;
  formFactor: 'ATX' | 'mATX';
  m2: number;
  sata: number;
}

export interface RamModule {
  slot: string;
  sizeGB: number;
  type: MemType;
  speed: number;
  vendor: string;
  part: string;
}

export interface Gpu {
  vendor: string;
  model: string;
  vramGB: number;
  integrated: boolean;
}

export interface Smart {
  health: 'Dobry' | 'Ostrożnie' | 'Zły';
  healthPct?: number;
  hours: number;
  powerCycles: number;
  temp: number;
  reallocated: number;
  pending: number;
}

export interface Disk {
  dev: string;
  model: string;
  kind: 'NVMe' | 'SATA SSD' | 'HDD';
  sizeGB: number;
  serial: string;
  smart: Smart;
}

export interface Nic {
  model: string;
  speedMbps: number;
  mac: string;
}

export interface HwSpec {
  hostname: string;
  cpu: Cpu;
  board: Board;
  ram: RamModule[];
  gpu: Gpu;
  disks: Disk[];
  nic: Nic;
  os: string;
  bios: { vendor: string; version: string; date: string };
}

// ---------------------------------------------------------------- katalog
export const CPUS: Cpu[] = [
  { vendor: 'Intel', model: 'Intel Core i3-12100', cores: 4, threads: 8, baseGHz: 3.3, boostGHz: 4.3, socket: 'LGA1700', l3MB: 12, tdp: 60, mem: ['DDR4', 'DDR5'], igpu: 'Intel UHD Graphics 730' },
  { vendor: 'Intel', model: 'Intel Core i5-12400', cores: 6, threads: 12, baseGHz: 2.5, boostGHz: 4.4, socket: 'LGA1700', l3MB: 18, tdp: 65, mem: ['DDR4', 'DDR5'], igpu: 'Intel UHD Graphics 730' },
  { vendor: 'Intel', model: 'Intel Core i5-13400', cores: 10, threads: 16, baseGHz: 2.5, boostGHz: 4.6, socket: 'LGA1700', l3MB: 20, tdp: 65, mem: ['DDR4', 'DDR5'], igpu: 'Intel UHD Graphics 730' },
  { vendor: 'Intel', model: 'Intel Core i7-12700', cores: 12, threads: 20, baseGHz: 2.1, boostGHz: 4.9, socket: 'LGA1700', l3MB: 25, tdp: 65, mem: ['DDR4', 'DDR5'], igpu: 'Intel UHD Graphics 770' },
  { vendor: 'Intel', model: 'Intel Core i5-10400', cores: 6, threads: 12, baseGHz: 2.9, boostGHz: 4.3, socket: 'LGA1200', l3MB: 12, tdp: 65, mem: ['DDR4'], igpu: 'Intel UHD Graphics 630' },
  { vendor: 'Intel', model: 'Intel Core i3-10105', cores: 4, threads: 8, baseGHz: 3.7, boostGHz: 4.4, socket: 'LGA1200', l3MB: 6, tdp: 65, mem: ['DDR4'], igpu: 'Intel UHD Graphics 630' },
  { vendor: 'AMD', model: 'AMD Ryzen 5 5600', cores: 6, threads: 12, baseGHz: 3.5, boostGHz: 4.4, socket: 'AM4', l3MB: 32, tdp: 65, mem: ['DDR4'], igpu: null },
  { vendor: 'AMD', model: 'AMD Ryzen 5 5600G', cores: 6, threads: 12, baseGHz: 3.9, boostGHz: 4.4, socket: 'AM4', l3MB: 16, tdp: 65, mem: ['DDR4'], igpu: 'AMD Radeon Graphics' },
  { vendor: 'AMD', model: 'AMD Ryzen 7 5700X', cores: 8, threads: 16, baseGHz: 3.4, boostGHz: 4.6, socket: 'AM4', l3MB: 32, tdp: 65, mem: ['DDR4'], igpu: null },
  { vendor: 'AMD', model: 'AMD Ryzen 5 7600', cores: 6, threads: 12, baseGHz: 3.8, boostGHz: 5.1, socket: 'AM5', l3MB: 32, tdp: 65, mem: ['DDR5'], igpu: 'AMD Radeon Graphics' },
  { vendor: 'AMD', model: 'AMD Ryzen 7 7700', cores: 8, threads: 16, baseGHz: 3.8, boostGHz: 5.3, socket: 'AM5', l3MB: 32, tdp: 65, mem: ['DDR5'], igpu: 'AMD Radeon Graphics' },
];

export const BOARDS: Board[] = [
  { vendor: 'ASUS', model: 'PRIME B660M-A D4', chipset: 'Intel B660', socket: 'LGA1700', mem: 'DDR4', formFactor: 'mATX', m2: 2, sata: 4 },
  { vendor: 'MSI', model: 'PRO B760-P DDR4', chipset: 'Intel B760', socket: 'LGA1700', mem: 'DDR4', formFactor: 'ATX', m2: 2, sata: 4 },
  { vendor: 'Gigabyte', model: 'B760M DS3H', chipset: 'Intel B760', socket: 'LGA1700', mem: 'DDR5', formFactor: 'mATX', m2: 2, sata: 4 },
  { vendor: 'ASRock', model: 'H610M-HDV', chipset: 'Intel H610', socket: 'LGA1700', mem: 'DDR4', formFactor: 'mATX', m2: 1, sata: 4 },
  { vendor: 'MSI', model: 'B560M PRO', chipset: 'Intel B560', socket: 'LGA1200', mem: 'DDR4', formFactor: 'mATX', m2: 2, sata: 6 },
  { vendor: 'ASUS', model: 'TUF GAMING B550-PLUS', chipset: 'AMD B550', socket: 'AM4', mem: 'DDR4', formFactor: 'ATX', m2: 2, sata: 6 },
  { vendor: 'Gigabyte', model: 'A520M S2H', chipset: 'AMD A520', socket: 'AM4', mem: 'DDR4', formFactor: 'mATX', m2: 1, sata: 4 },
  { vendor: 'ASRock', model: 'B650M Pro RS', chipset: 'AMD B650', socket: 'AM5', mem: 'DDR5', formFactor: 'mATX', m2: 3, sata: 4 },
  { vendor: 'MSI', model: 'PRO A620M-E', chipset: 'AMD A620', socket: 'AM5', mem: 'DDR5', formFactor: 'mATX', m2: 1, sata: 4 },
];

export const GPUS: Gpu[] = [
  { vendor: 'NVIDIA', model: 'NVIDIA GeForce GTX 1650', vramGB: 4, integrated: false },
  { vendor: 'NVIDIA', model: 'NVIDIA GeForce RTX 3050', vramGB: 8, integrated: false },
  { vendor: 'NVIDIA', model: 'NVIDIA GeForce RTX 4060', vramGB: 8, integrated: false },
  { vendor: 'AMD', model: 'AMD Radeon RX 6600', vramGB: 8, integrated: false },
  { vendor: 'AMD', model: 'AMD Radeon RX 6500 XT', vramGB: 4, integrated: false },
];

const DISKS: Array<Omit<Disk, 'dev' | 'serial' | 'smart'>> = [
  { model: 'Samsung SSD 980 500GB', kind: 'NVMe', sizeGB: 500 },
  { model: 'Kingston NV2 1000GB', kind: 'NVMe', sizeGB: 1000 },
  { model: 'WD Blue SN570 250GB', kind: 'NVMe', sizeGB: 250 },
  { model: 'Crucial MX500 500GB', kind: 'SATA SSD', sizeGB: 500 },
  { model: 'GOODRAM CX400 256GB', kind: 'SATA SSD', sizeGB: 256 },
  { model: 'Seagate BarraCuda ST1000DM010', kind: 'HDD', sizeGB: 1000 },
  { model: 'WD Blue WD20EZBX', kind: 'HDD', sizeGB: 2000 },
];

const NICS: Array<Omit<Nic, 'mac'>> = [
  { model: 'Realtek RTL8111H PCIe Gigabit Ethernet', speedMbps: 1000 },
  { model: 'Intel Ethernet Controller I225-V', speedMbps: 2500 },
  { model: 'Realtek RTL8125 2.5GbE', speedMbps: 2500 },
  { model: 'Intel Ethernet Connection I219-V', speedMbps: 1000 },
];

const RAM_VENDORS = ['Kingston', 'GOODRAM', 'Crucial', 'Corsair', 'G.Skill'];

const hex = (r: Rng, n: number) => Array.from({ length: n }, () => '0123456789ABCDEF'[int(r, 0, 15)]).join('');

export function generateSpec(r: Rng): HwSpec {
  const cpu = pick(r, CPUS);
  const board = pick(
    r,
    BOARDS.filter((b) => b.socket === cpu.socket && cpu.mem.includes(b.mem)),
  );
  const nMods = pick(r, [1, 2, 2, 2, 4]);
  const size = pick(r, board.mem === 'DDR5' ? [8, 16, 32] : [4, 8, 8, 16]);
  const speed = board.mem === 'DDR5' ? pick(r, [4800, 5200, 5600]) : pick(r, [2666, 3200, 3600]);
  const vendor = pick(r, RAM_VENDORS);
  const slots = nMods === 1 ? ['DIMM_A2'] : nMods === 2 ? ['DIMM_A2', 'DIMM_B2'] : ['DIMM_A1', 'DIMM_A2', 'DIMM_B1', 'DIMM_B2'];
  const ram = slots.map((slot) => ({ slot, sizeGB: size, type: board.mem, speed, vendor, part: `${vendor.slice(0, 3).toUpperCase()}${board.mem === 'DDR5' ? '5' : '4'}-${size}G${speed}` }));
  const discrete = !cpu.igpu || r() < 0.6;
  const gpu: Gpu = discrete ? pick(r, GPUS) : { vendor: cpu.vendor, model: cpu.igpu!, vramGB: 0, integrated: true };
  const nDisks = r() < 0.5 ? 1 : 2;
  const chosen = shuffle(r, DISKS).slice(0, nDisks);
  let nvme = 0, sata = 0;
  const disks: Disk[] = chosen.map((d) => {
    const bad = r() < 0.2;
    const warn = !bad && r() < 0.2;
    const hours = int(r, 300, bad ? 42000 : 18000);
    return {
      ...d,
      dev: d.kind === 'NVMe' ? `nvme${nvme++}n1` : `sd${'abcd'[sata++]}`,
      serial: hex(r, 12),
      smart: {
        health: bad ? 'Zły' : warn ? 'Ostrożnie' : 'Dobry',
        healthPct: d.kind === 'HDD' ? undefined : bad ? int(r, 3, 15) : warn ? int(r, 40, 70) : int(r, 85, 100),
        hours,
        powerCycles: int(r, 100, 4000),
        temp: int(r, 28, bad ? 58 : 45),
        reallocated: bad ? int(r, 50, 900) : warn ? int(r, 1, 20) : 0,
        pending: bad ? int(r, 5, 80) : 0,
      },
    };
  });
  const mac = ['00', hex(r, 2), hex(r, 2), hex(r, 2), hex(r, 2), hex(r, 2)].join(':');
  return {
    hostname: `PC-${hex(r, 4)}`,
    cpu,
    board,
    ram,
    gpu,
    disks,
    nic: { ...pick(r, NICS), mac },
    os: 'Windows 11 Pro 64-bit',
    bios: { vendor: board.vendor === 'ASUS' ? 'American Megatrends Inc.' : 'American Megatrends International, LLC.', version: `${int(r, 1, 3)}.${int(r, 0, 9)}${int(r, 0, 9)}`, date: `${pad(int(r, 1, 28))}.${pad(int(r, 1, 12))}.202${int(r, 2, 4)}` },
  };
}
const pad = (n: number) => String(n).padStart(2, '0');

export const ramTotal = (s: HwSpec) => s.ram.reduce((a, m) => a + m.sizeGB, 0);
export const dualChannel = (s: HwSpec) => s.ram.length >= 2;

// ---------------------------------------------------------------- wymagania (czy komputer spełnia?)
export interface Requirement {
  id: string;
  text: string;
  test: (s: HwSpec) => boolean;
}

export function generateRequirements(r: Rng): Requirement[] {
  const pool: Requirement[] = [
    { id: 'ram16', text: 'Pamięć RAM co najmniej 16 GB', test: (s) => ramTotal(s) >= 16 },
    { id: 'ram8', text: 'Pamięć RAM co najmniej 8 GB', test: (s) => ramTotal(s) >= 8 },
    { id: 'dual', text: 'Pamięć RAM pracuje w trybie dwukanałowym', test: dualChannel },
    { id: 'cores6', text: 'Procesor co najmniej 6-rdzeniowy', test: (s) => s.cpu.cores >= 6 },
    { id: 'thr12', text: 'Procesor obsługuje co najmniej 12 wątków', test: (s) => s.cpu.threads >= 12 },
    { id: 'ssd', text: 'Dysk systemowy SSD (NVMe lub SATA)', test: (s) => s.disks[0].kind !== 'HDD' },
    { id: 'nvme', text: 'Dysk NVMe M.2', test: (s) => s.disks.some((d) => d.kind === 'NVMe') },
    { id: 'disk500', text: 'Łączna pojemność dysków co najmniej 500 GB', test: (s) => s.disks.reduce((a, d) => a + d.sizeGB, 0) >= 500 },
    { id: 'gpu4', text: 'Dedykowana karta graficzna z co najmniej 4 GB pamięci', test: (s) => !s.gpu.integrated && s.gpu.vramGB >= 4 },
    { id: 'gpu8', text: 'Karta graficzna z co najmniej 8 GB pamięci', test: (s) => s.gpu.vramGB >= 8 },
    { id: 'ddr5', text: 'Pamięć RAM w standardzie DDR5', test: (s) => s.board.mem === 'DDR5' },
    { id: 'lan25', text: 'Karta sieciowa co najmniej 2,5 Gb/s', test: (s) => s.nic.speedMbps >= 2500 },
    { id: 'smart', text: 'Wszystkie dyski w dobrym stanie (S.M.A.R.T.)', test: (s) => s.disks.every((d) => d.smart.health === 'Dobry') },
  ];
  const picked = shuffle(r, pool);
  const out: Requirement[] = [];
  for (const q of picked) {
    if (out.length >= 5) break;
    if ((q.id === 'ram8' && out.some((x) => x.id === 'ram16')) || (q.id === 'ram16' && out.some((x) => x.id === 'ram8'))) continue;
    if ((q.id === 'gpu8' && out.some((x) => x.id === 'gpu4')) || (q.id === 'gpu4' && out.some((x) => x.id === 'gpu8'))) continue;
    out.push(q);
  }
  return out;
}

// ---------------------------------------------------------------- tabela do wypełnienia przez ucznia
export interface HwField {
  id: string;
  label: string;
  hint: string;
  check: (s: HwSpec, v: string) => boolean;
  answer: (s: HwSpec) => string;
}

const num = (v: string) => Number(v.replace(',', '.').replace(/[^\d.]/g, ''));
const contains = (v: string, ref: string) => {
  const a = norm(v).replace(/[^a-z0-9]/g, ''), b = norm(ref).replace(/[^a-z0-9]/g, '');
  return a.length >= 4 && (b.includes(a) || a.includes(b));
};
/** pojemność dysku: GB z etykiety lub GiB z systemu (różnica ~7%) */
const capOk = (v: string, gb: number) => {
  const n = num(v) * (/tb/i.test(v) ? 1000 : 1);
  return n > 0 && Math.abs(n - gb) / gb <= 0.1;
};

export const HW_FIELDS: HwField[] = [
  { id: 'cpu', label: 'Procesor — model', hint: 'np. Intel Core i5-12400', check: (s, v) => contains(v, s.cpu.model.replace(/^(Intel|AMD)\s+/, '')), answer: (s) => s.cpu.model },
  { id: 'cores', label: 'Liczba rdzeni / wątków', hint: 'np. 6/12', check: (s, v) => { const m = v.match(/\d+/g) ?? []; return Number(m[0]) === s.cpu.cores && Number(m[1]) === s.cpu.threads; }, answer: (s) => `${s.cpu.cores}/${s.cpu.threads}` },
  { id: 'socket', label: 'Gniazdo procesora', hint: 'np. LGA1700', check: (s, v) => norm(v).replace(/\s/g, '') === s.cpu.socket.toLowerCase(), answer: (s) => s.cpu.socket },
  { id: 'board', label: 'Płyta główna — model', hint: 'producent i model', check: (s, v) => contains(v, s.board.model), answer: (s) => `${s.board.vendor} ${s.board.model}` },
  { id: 'chipset', label: 'Chipset', hint: 'np. B660', check: (s, v) => contains(v, s.board.chipset.replace(/^(Intel|AMD)\s+/, '')), answer: (s) => s.board.chipset },
  { id: 'ram', label: 'RAM — łączna pojemność [GB]', hint: 'np. 16', check: (s, v) => num(v) === ramTotal(s), answer: (s) => String(ramTotal(s)) },
  { id: 'ramtype', label: 'RAM — typ i częstotliwość', hint: 'np. DDR4 3200', check: (s, v) => norm(v).replace(/\s/g, '').includes(s.ram[0].type.toLowerCase()) && v.includes(String(s.ram[0].speed)), answer: (s) => `${s.ram[0].type} ${s.ram[0].speed} MT/s` },
  { id: 'ramslots', label: 'RAM — liczba modułów', hint: 'np. 2', check: (s, v) => num(v) === s.ram.length, answer: (s) => String(s.ram.length) },
  { id: 'gpu', label: 'Karta graficzna — model', hint: 'np. GeForce RTX 3050', check: (s, v) => contains(v, s.gpu.model.replace(/^(NVIDIA|AMD|Intel)\s+/, '')), answer: (s) => s.gpu.model },
  { id: 'vram', label: 'Pamięć karty graficznej [GB]', hint: '0 dla zintegrowanej (pamięć współdzielona)', check: (s, v) => num(v) === s.gpu.vramGB, answer: (s) => String(s.gpu.vramGB) },
  { id: 'disk', label: 'Dysk systemowy — model', hint: 'z Menedżera urządzeń / S.M.A.R.T.', check: (s, v) => contains(v, s.disks[0].model), answer: (s) => s.disks[0].model },
  { id: 'disksize', label: 'Dysk systemowy — pojemność [GB]', hint: 'np. 500', check: (s, v) => capOk(v, s.disks[0].sizeGB), answer: (s) => String(s.disks[0].sizeGB) },
  { id: 'disktype', label: 'Dysk systemowy — rodzaj', hint: 'HDD / SATA SSD / NVMe', check: (s, v) => norm(v).replace(/[\s-]/g, '').includes(s.disks[0].kind.toLowerCase().replace(/[\s-]/g, '')) || (s.disks[0].kind === 'NVMe' && /m\.?2/i.test(v)), answer: (s) => s.disks[0].kind },
  { id: 'smart', label: 'Stan dysku systemowego (S.M.A.R.T.)', hint: 'Dobry / Ostrożnie / Zły', check: (s, v) => norm(v) === norm(s.disks[0].smart.health), answer: (s) => s.disks[0].smart.health },
  { id: 'nic', label: 'Karta sieciowa — model', hint: 'np. Realtek RTL8111H', check: (s, v) => contains(v, s.nic.model.replace(/(PCIe|Ethernet|Controller|Connection|Gigabit|2\.5GbE)/g, '').trim()), answer: (s) => s.nic.model },
];

export function gradeHw(s: HwSpec, values: Record<string, string>, reqs: Requirement[], reqAnswers: Record<string, boolean | undefined>, verdict: boolean | undefined): ModuleCheck[] {
  const fit = reqs.every((q) => q.test(s));
  return [
    ...HW_FIELDS.map((f) => ({ label: f.label, ok: f.check(s, values[f.id] ?? ''), detail: f.check(s, values[f.id] ?? '') ? undefined : `Poprawnie: ${f.answer(s)}`, points: 1 })),
    ...reqs.map((q) => ({ label: `Wymaganie: ${q.text}`, ok: reqAnswers[q.id] === q.test(s), detail: reqAnswers[q.id] === q.test(s) ? undefined : `Komputer ${q.test(s) ? 'SPEŁNIA' : 'NIE spełnia'} tego wymagania`, points: 1 })),
    { label: 'Wniosek: czy komputer spełnia wszystkie wymagania', ok: verdict === fit, detail: verdict === fit ? undefined : `Poprawnie: ${fit ? 'spełnia' : 'nie spełnia'}`, points: 2 },
  ];
}

// ---------------------------------------------------------------- wyniki narzędzi linuksowych
const gib = (gb: number) => (gb * 1e9) / 2 ** 30;

export function lscpu(s: HwSpec): string[] {
  const c = s.cpu;
  return [
    'Architecture:            x86_64',
    '  CPU op-mode(s):        32-bit, 64-bit',
    '  Byte Order:            Little Endian',
    `CPU(s):                  ${c.threads}`,
    `  On-line CPU(s) list:   0-${c.threads - 1}`,
    `Vendor ID:               ${c.vendor === 'Intel' ? 'GenuineIntel' : 'AuthenticAMD'}`,
    `  Model name:            ${c.model}${c.vendor === 'AMD' ? ` ${c.cores}-Core Processor` : ''}`,
    `    Thread(s) per core:  ${c.threads / c.cores}`,
    `    Core(s) per socket:  ${c.cores}`,
    '    Socket(s):           1',
    `    CPU max MHz:         ${Math.round(c.boostGHz * 1000)}.0000`,
    `    CPU min MHz:         800.0000`,
    'Virtualization features:',
    `  Virtualization:        ${c.vendor === 'Intel' ? 'VT-x' : 'AMD-V'}`,
    'Caches (sum of all):',
    `  L3:                    ${c.l3MB} MiB (1 instance)`,
  ];
}

export function lshwShort(s: HwSpec): string[] {
  const rows: Array<[string, string, string, string]> = [
    ['', '', 'system', `${s.board.vendor} ${s.board.model}`],
    ['/0', '', 'bus', s.board.model],
    ['/0/0', '', 'memory', '64KiB BIOS'],
    ['/0/4', '', 'processor', s.cpu.model],
    ['/0/a', '', 'memory', `${ramTotal(s)}GiB System Memory`],
    ...s.ram.map((m, i) => [`/0/a/${i}`, '', 'memory', `${m.sizeGB}GiB DIMM ${m.type} Synchronous ${m.speed} MHz`] as [string, string, string, string]),
    ['/0/100/1/0', '', 'display', s.gpu.model],
    ...s.disks.map((d) => [d.kind === 'NVMe' ? '/0/100/1d/0' : '/0/100/17/0.0.0', `/dev/${d.dev}`, 'disk', `${d.sizeGB}GB ${d.model}`] as [string, string, string, string]),
    ['/0/100/1c/0', 'enp3s0', 'network', s.nic.model],
  ];
  return ['H/W path          Device        Class       Description', '=========================================================', ...rows.map(([a, b, c, d]) => `${a.padEnd(18)}${b.padEnd(14)}${c.padEnd(12)}${d}`)];
}

export function dmidecode(s: HwSpec, type: string): string[] {
  const t = type.toLowerCase();
  if (t === 'memory' || t === '17')
    return s.ram.flatMap((m) => ['Handle 0x0040, DMI type 17, 92 bytes', 'Memory Device', `\tSize: ${m.sizeGB} GB`, '\tForm Factor: DIMM', `\tLocator: ${m.slot}`, `\tType: ${m.type}`, `\tSpeed: ${m.speed} MT/s`, `\tManufacturer: ${m.vendor}`, `\tPart Number: ${m.part}`, '']);
  if (t === 'processor' || t === '4')
    return ['Handle 0x0004, DMI type 4, 48 bytes', 'Processor Information', `\tSocket Designation: ${s.cpu.socket}`, `\tManufacturer: ${s.cpu.vendor}`, `\tVersion: ${s.cpu.model}`, `\tMax Speed: ${Math.round(s.cpu.boostGHz * 1000)} MHz`, `\tCore Count: ${s.cpu.cores}`, `\tThread Count: ${s.cpu.threads}`];
  if (t === 'baseboard' || t === '2') return ['Handle 0x0002, DMI type 2, 15 bytes', 'Base Board Information', `\tManufacturer: ${s.board.vendor}`, `\tProduct Name: ${s.board.model}`];
  if (t === 'bios' || t === '0') return ['BIOS Information', `\tVendor: ${s.bios.vendor}`, `\tVersion: ${s.bios.version}`, `\tRelease Date: ${s.bios.date}`];
  if (t === 'system' || t === '1') return ['System Information', `\tManufacturer: ${s.board.vendor}`, `\tProduct Name: ${s.board.model}`, '\tSerial Number: To be filled by O.E.M.'];
  return [`Nieznany typ: ${type}. Użyj: bios, system, baseboard, processor, memory`];
}

export function freeH(s: HwSpec, unit: 'h' | 'm' = 'h'): string[] {
  const tot = gib(ramTotal(s)) * 0.97;
  const used = tot * 0.23, free = tot * 0.58, buff = tot - used - free;
  const f = (g: number) => (unit === 'h' ? `${g.toFixed(1)}Gi` : String(Math.round(g * 1024)));
  return [
    '               total        used        free      shared  buff/cache   available',
    `Mem:     ${f(tot).padStart(12)}${f(used).padStart(12)}${f(free).padStart(12)}${f(0.2).padStart(12)}${f(buff).padStart(12)}${f(tot - used).padStart(12)}`,
    `Swap:    ${f(2).padStart(12)}${f(0).padStart(12)}${f(2).padStart(12)}`,
  ];
}

export const diskGiB = (d: Disk) => gib(d.sizeGB);
