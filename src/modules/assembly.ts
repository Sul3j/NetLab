// ===== Moduł 20 — montaż podzespołów i dobór kompatybilnych części =====
import { int, pick, shuffle, type ModuleCheck, type Rng } from './common';
import { BOARDS, CPUS, type Board, type Cpu, type MemType } from './hardware';

export type SlotId = 'CPU' | 'COOLER' | 'DIMM_A1' | 'DIMM_A2' | 'DIMM_B1' | 'DIMM_B2' | 'M2_1' | 'PCIE_X16' | 'PCIE_X1' | 'SATA1' | 'ATX24' | 'EPS8' | 'GPU_PWR' | 'SATA_PWR';

export const SLOT_LABEL: Record<SlotId, string> = {
  CPU: 'Gniazdo procesora',
  COOLER: 'Chłodzenie procesora',
  DIMM_A1: 'DIMM_A1',
  DIMM_A2: 'DIMM_A2',
  DIMM_B1: 'DIMM_B1',
  DIMM_B2: 'DIMM_B2',
  M2_1: 'Złącze M.2 (M2_1)',
  PCIE_X16: 'PCIe 4.0 x16 (PCIEX16_1)',
  PCIE_X1: 'PCIe x1 (PCIEX1_1)',
  SATA1: 'Port SATA 6Gb/s (SATA1)',
  ATX24: 'Złącze zasilania ATX 24-pin',
  EPS8: 'Złącze zasilania CPU 8-pin (EPS)',
  GPU_PWR: 'Gniazdo zasilania karty graficznej',
  SATA_PWR: 'Gniazdo zasilania dysku SATA',
};

export type PartKind = 'cpu' | 'cooler' | 'ram' | 'm2' | 'sata' | 'gpu' | 'cable-atx24' | 'cable-eps8' | 'cable-pcie8' | 'cable-satapwr' | 'cable-molex';

export interface Part {
  id: string;
  kind: PartKind;
  name: string;
  desc: string;
  socket?: Cpu['socket'];
  mem?: MemType;
  sizeGB?: number;
}

export interface Build {
  board: Board;
  cpu: Cpu;
  parts: Part[];
  /** slot → id części */
  placed: Partial<Record<SlotId, string>>;
  mistakes: Array<{ part: string; slot: SlotId; reason: string }>;
}

export function generateBuild(r: Rng): Build {
  const board = pick(r, BOARDS);
  const cpu = pick(r, CPUS.filter((c) => c.socket === board.socket && c.mem.includes(board.mem)));
  const wrongCpu = pick(r, CPUS.filter((c) => c.socket !== board.socket));
  const other: MemType = board.mem === 'DDR4' ? 'DDR5' : 'DDR4';
  const size = pick(r, [8, 16]);
  const speed = board.mem === 'DDR5' ? 5600 : 3200;
  const parts: Part[] = [
    { id: 'cpu', kind: 'cpu', name: cpu.model, desc: `Gniazdo ${cpu.socket}, ${cpu.cores} rdzeni`, socket: cpu.socket },
    { id: 'cpu-x', kind: 'cpu', name: wrongCpu.model, desc: `Gniazdo ${wrongCpu.socket}, ${wrongCpu.cores} rdzeni`, socket: wrongCpu.socket },
    { id: 'cooler', kind: 'cooler', name: 'Chłodzenie powietrzne z pastą termoprzewodzącą', desc: `Mocowanie ${board.socket}` },
    { id: 'ram1', kind: 'ram', name: `${board.mem} ${size} GB ${speed} MT/s`, desc: 'Moduł DIMM — 1 z kompletu 2 szt.', mem: board.mem, sizeGB: size },
    { id: 'ram2', kind: 'ram', name: `${board.mem} ${size} GB ${speed} MT/s`, desc: 'Moduł DIMM — 2 z kompletu 2 szt.', mem: board.mem, sizeGB: size },
    { id: 'ram-x', kind: 'ram', name: `${other} ${size} GB ${other === 'DDR5' ? 5600 : 3200} MT/s`, desc: 'Moduł DIMM', mem: other, sizeGB: size },
    { id: 'm2', kind: 'm2', name: 'Dysk SSD NVMe M.2 2280 1 TB', desc: 'Interfejs PCIe 4.0 x4' },
    { id: 'sata', kind: 'sata', name: 'Dysk HDD 3,5" 2 TB SATA III', desc: 'Dysk na dane (kabel SATA w zestawie)' },
    { id: 'gpu', kind: 'gpu', name: 'Karta graficzna PCIe x16 8 GB', desc: 'Wymaga dodatkowego zasilania 8-pin' },
    { id: 'c24', kind: 'cable-atx24', name: 'Wtyk zasilacza ATX 24-pin (20+4)', desc: 'Główne zasilanie płyty' },
    { id: 'c8', kind: 'cable-eps8', name: 'Wtyk zasilacza EPS 8-pin (4+4) „CPU”', desc: 'Zasilanie sekcji procesora' },
    { id: 'cpcie', kind: 'cable-pcie8', name: 'Wtyk zasilacza PCIe 8-pin (6+2) „VGA”', desc: 'Zasilanie karty graficznej' },
    { id: 'csata', kind: 'cable-satapwr', name: 'Wtyk zasilania SATA (15-pin)', desc: 'Zasilanie dysku SATA' },
    { id: 'cmolex', kind: 'cable-molex', name: 'Wtyk Molex 4-pin', desc: 'Starszy standard zasilania urządzeń peryferyjnych' },
  ];
  return { board, cpu, parts: shuffle(r, parts), placed: {}, mistakes: [] };
}

const part = (b: Build, id: string) => b.parts.find((p) => p.id === id)!;
const at = (b: Build, s: SlotId) => (b.placed[s] ? part(b, b.placed[s]!) : undefined);

/** Gniazda widoczne w danej chwili (np. gniazdo zasilania karty pojawia się po jej montażu) */
export function visibleSlots(b: Build): SlotId[] {
  const s: SlotId[] = ['CPU', 'DIMM_A1', 'DIMM_A2', 'DIMM_B1', 'DIMM_B2', 'M2_1', 'PCIE_X16', 'PCIE_X1', 'SATA1', 'ATX24', 'EPS8'];
  if (b.placed.CPU) s.splice(1, 0, 'COOLER');
  if (b.placed.PCIE_X16 || b.placed.PCIE_X1) s.push('GPU_PWR');
  if (b.placed.SATA1) s.push('SATA_PWR');
  return s;
}

/** Fizyczna próba montażu: null = pasuje, tekst = dlaczego nie pasuje */
export function fitError(b: Build, p: Part, slot: SlotId): string | null {
  if (b.placed[slot]) return `${SLOT_LABEL[slot]} jest już zajęte`;
  const dimm = slot.startsWith('DIMM');
  switch (p.kind) {
    case 'cpu':
      if (slot !== 'CPU') return 'Procesor montuje się wyłącznie w gnieździe procesora';
      if (p.socket !== b.board.socket) {
        // AM4 to PGA (piny w procesorze); LGA1200/LGA1700 i AM5 to LGA (piny w gnieździe)
        const pga = (s?: string) => s === 'AM4';
        return `Procesor ma gniazdo ${p.socket}, a płyta ${b.board.socket} — ${pga(p.socket) !== pga(b.board.socket) ? 'inny typ mocowania (LGA: styki w gnieździe płyty, PGA: piny w procesorze)' : 'inna liczba styków i rozstaw wycięć'}`;
      }
      return null;
    case 'cooler':
      if (slot !== 'COOLER') return 'Chłodzenie montuje się na procesorze';
      return null;
    case 'ram':
      if (!dimm) return 'Moduł pamięci montuje się w gnieździe DIMM';
      if (p.mem !== b.board.mem) return `Moduł ${p.mem} nie pasuje do gniazda ${b.board.mem} — wycięcie (klucz) w module jest w innym miejscu`;
      return null;
    case 'm2':
      return slot === 'M2_1' ? null : 'Dysk M.2 montuje się w złączu M.2 na płycie głównej (przykręcany śrubką)';
    case 'sata':
      return slot === 'SATA1' ? null : 'Dysk SATA podłącza się kablem danych do portu SATA na płycie';
    case 'gpu':
      if (slot === 'PCIE_X1') return 'Karta x16 nie zmieści się w krótkim gnieździe PCIe x1';
      return slot === 'PCIE_X16' ? null : 'Kartę graficzną montuje się w gnieździe PCIe x16';
    case 'cable-atx24':
      return slot === 'ATX24' ? null : 'Wtyk 24-pin podłącza się do głównego złącza zasilania płyty (przy gniazdach RAM)';
    case 'cable-eps8':
      if (slot === 'GPU_PWR') return 'Wtyk EPS „CPU” ma inny układ klucza niż PCIe „VGA” — nie wolno go wpinać do karty graficznej';
      return slot === 'EPS8' ? null : 'Wtyk EPS 8-pin zasila procesor — złącze jest przy gnieździe CPU (zwykle w lewym górnym rogu)';
    case 'cable-pcie8':
      if (slot === 'EPS8') return 'Wtyk PCIe „VGA” nie pasuje do złącza EPS procesora (inny klucz)';
      return slot === 'GPU_PWR' ? null : 'Wtyk PCIe 6+2 zasila kartę graficzną';
    case 'cable-satapwr':
      return slot === 'SATA_PWR' ? null : 'Wtyk SATA 15-pin zasila dysk SATA';
    case 'cable-molex':
      return 'Molex nie jest potrzebny w tym zestawie — nowoczesne dyski i karty używają SATA i PCIe';
  }
}

export function tryPlace(b: Build, partId: string, slot: SlotId): { ok: boolean; msg: string } {
  const p = part(b, partId);
  if (Object.values(b.placed).includes(partId)) return { ok: false, msg: `${p.name} jest już zamontowany` };
  if (slot === 'COOLER' && !b.placed.CPU) return { ok: false, msg: 'Najpierw zamontuj procesor' };
  const err = fitError(b, p, slot);
  if (err) {
    b.mistakes.push({ part: p.name, slot, reason: err });
    return { ok: false, msg: err };
  }
  b.placed[slot] = partId;
  return { ok: true, msg: `Zamontowano: ${p.name} → ${SLOT_LABEL[slot]}` };
}

export function remove(b: Build, slot: SlotId) {
  delete b.placed[slot];
  // zależne gniazda
  if (slot === 'CPU') delete b.placed.COOLER;
  if ((slot === 'PCIE_X16' || slot === 'PCIE_X1') && !b.placed.PCIE_X16 && !b.placed.PCIE_X1) delete b.placed.GPU_PWR;
  if (slot === 'SATA1') delete b.placed.SATA_PWR;
}

export function gradeBuild(b: Build): ModuleCheck[] {
  const rams = (['DIMM_A1', 'DIMM_A2', 'DIMM_B1', 'DIMM_B2'] as SlotId[]).filter((s) => b.placed[s]);
  const dual = rams.length === 2 && rams.includes('DIMM_A2') && rams.includes('DIMM_B2');
  return [
    { label: 'Procesor zgodny z gniazdem płyty zamontowany', ok: at(b, 'CPU')?.socket === b.board.socket, points: 2 },
    { label: 'Chłodzenie z pastą termoprzewodzącą na procesorze', ok: !!b.placed.COOLER, points: 1 },
    {
      label: `Dwa moduły ${b.board.mem} w trybie dwukanałowym (DIMM_A2 + DIMM_B2)`,
      ok: dual,
      detail: dual ? undefined : rams.length < 2 ? `Zamontowano ${rams.length} moduł(y) — do pracy dwukanałowej potrzebne są 2` : `Moduły w gniazdach ${rams.join(', ')} — instrukcja płyty zaleca A2 i B2 (różne kanały, sloty dalej od CPU)`,
      points: 2,
    },
    { label: 'Dysk NVMe w złączu M.2', ok: !!b.placed.M2_1, points: 1 },
    { label: 'Karta graficzna w gnieździe PCIe x16', ok: !!b.placed.PCIE_X16, points: 1 },
    { label: 'Zasilanie płyty ATX 24-pin', ok: !!b.placed.ATX24, points: 1 },
    { label: 'Zasilanie procesora EPS 8-pin', ok: !!b.placed.EPS8, points: 1 },
    { label: 'Zasilanie karty graficznej PCIe 8-pin', ok: !!b.placed.GPU_PWR, points: 1 },
    { label: 'Dysk SATA: kabel danych i zasilanie SATA', ok: !!b.placed.SATA1 && !!b.placed.SATA_PWR, points: 1 },
    {
      label: 'Montaż bez prób wciśnięcia niepasujących części',
      ok: b.mistakes.length === 0,
      detail: b.mistakes.length ? `Błędne próby: ${b.mistakes.length} (np. ${b.mistakes[0].part} → ${SLOT_LABEL[b.mistakes[0].slot]})` : undefined,
      points: 2,
    },
  ];
}

// ---------------------------------------------------------------- próba uruchomienia (POST)
export interface PostResult {
  /** czy zestaw uruchamia się do BIOS-u */
  boots: boolean;
  /** czy wentylatory się kręcą */
  fans: boolean;
  /** dioda diagnostyczna płyty (Q-LED / EZ Debug LED) */
  led: 'CPU' | 'DRAM' | 'VGA' | 'BOOT' | null;
  title: string;
  lines: string[];
  warnings: string[];
}

export function postResult(b: Build): PostResult {
  const rams = (['DIMM_A1', 'DIMM_A2', 'DIMM_B1', 'DIMM_B2'] as SlotId[]).filter((s) => b.placed[s]);
  const gpu = !!b.placed.PCIE_X16 || !!b.placed.PCIE_X1;
  const fail = (led: PostResult['led'], title: string, lines: string[], fans = true): PostResult => ({ boots: false, fans, led, title, lines, warnings: [] });
  if (!b.placed.ATX24) return fail(null, 'Brak reakcji na przycisk zasilania', ['Płyta główna nie jest zasilona — podłącz wtyk ATX 24-pin.'], false);
  if (!b.placed.CPU) return fail('CPU', 'Wentylatory się kręcą, brak obrazu', ['Świeci dioda CPU — brak procesora w gnieździe.']);
  if (!b.placed.EPS8) return fail('CPU', 'Wentylatory ruszają, brak obrazu', ['Świeci dioda CPU — sekcja zasilania procesora (VRM) nie dostaje prądu. Podłącz wtyk EPS 8-pin „CPU”.']);
  if (!rams.length) return fail('DRAM', 'Długie, powtarzające się sygnały dźwiękowe', ['Świeci dioda DRAM — brak pamięci RAM (typowy kod: ciągłe długie piski).']);
  if (!b.placed.COOLER)
    return fail('CPU', 'Komputer wyłącza się po kilku sekundach', ['Procesor bez chłodzenia nagrzewa się w kilka sekund do temperatury krytycznej — zabezpieczenie termiczne wyłącza zasilanie.', 'Zamontuj chłodzenie z pastą termoprzewodzącą.']);
  if (gpu && !b.placed.GPU_PWR) return fail('VGA', 'Brak obrazu', ['Świeci dioda VGA — karta graficzna nie ma dodatkowego zasilania PCIe 8-pin (wiele kart wyświetla wtedy komunikat „podłącz zasilanie”).']);
  if (!gpu && !b.cpu.igpu) return fail('VGA', 'Brak obrazu', [`Świeci dioda VGA — ${b.cpu.model} nie ma zintegrowanego układu graficznego, potrzebna jest karta graficzna.`]);
  const warnings: string[] = [];
  const dual = rams.length === 2 && rams.includes('DIMM_A2') && rams.includes('DIMM_B2');
  if (rams.length === 1) warnings.push('Pamięć pracuje w trybie jednokanałowym (1 moduł) — niższa przepustowość.');
  else if (!dual) warnings.push(`Moduły w gniazdach ${rams.join(' + ')} — ${rams.every((r) => r.includes('_A')) || rams.every((r) => r.includes('_B')) ? 'oba w jednym kanale, tryb jednokanałowy' : 'działa, ale producent zaleca A2 + B2'}.`);
  if (b.placed.PCIE_X1) warnings.push('Karta graficzna w gnieździe x1 — mocno ograniczona przepustowość.');
  if (b.placed.SATA1 && !b.placed.SATA_PWR) warnings.push('Dysk SATA nie został wykryty — brak zasilania SATA.');
  const disks = [b.placed.M2_1 && 'SSD NVMe M.2 1 TB', b.placed.SATA1 && b.placed.SATA_PWR && 'HDD SATA 2 TB'].filter(Boolean) as string[];
  if (!disks.length) warnings.push('Brak nośnika rozruchowego — „Reboot and Select proper Boot device”.');
  const mod = part(b, b.placed[rams[0]]!);
  return {
    boots: true,
    fans: true,
    led: disks.length ? null : 'BOOT',
    title: disks.length ? 'POST zakończony — jeden krótki sygnał dźwiękowy' : 'POST zakończony, brak dysku rozruchowego',
    lines: [
      `CPU: ${b.cpu.model}`,
      `Pamięć: ${rams.length} × ${mod.sizeGB} GB ${b.board.mem} (${dual || rams.length > 2 ? 'Dual Channel' : 'Single Channel'})`,
      `Grafika: ${gpu ? 'karta PCIe 8 GB' : b.cpu.igpu}`,
      `Dyski: ${disks.join(', ') || 'brak'}`,
    ],
    warnings,
  };
}

// ---------------------------------------------------------------- quiz: dobór kompatybilnych części
export interface CompatQ {
  id: string;
  text: string;
  options: string[];
  answer: number;
  explain: string;
}

export function generateCompatQuiz(r: Rng): CompatQ[] {
  const board = pick(r, BOARDS);
  const okCpu = pick(r, CPUS.filter((c) => c.socket === board.socket && c.mem.includes(board.mem)));
  const badCpus = shuffle(r, CPUS.filter((c) => c.socket !== board.socket)).slice(0, 3);
  const cpuOpts = shuffle(r, [okCpu, ...badCpus]);
  const memOpts = shuffle(r, [`${board.mem} DIMM`, `${board.mem === 'DDR4' ? 'DDR5' : 'DDR4'} DIMM`, `${board.mem} SO-DIMM`, 'DDR3 DIMM']);
  const qs: CompatQ[] = [
    {
      id: 'cpu',
      text: `Płyta główna ${board.vendor} ${board.model} (chipset ${board.chipset}, gniazdo ${board.socket}). Który procesor można w niej zamontować?`,
      options: cpuOpts.map((c) => c.model),
      answer: cpuOpts.indexOf(okCpu),
      explain: `Procesor musi mieć to samo gniazdo co płyta: ${board.socket}. ${okCpu.model} ma gniazdo ${okCpu.socket}.`,
    },
    {
      id: 'mem',
      text: `Jakie moduły pamięci RAM należy dobrać do płyty ${board.model} (komputer stacjonarny)?`,
      options: memOpts,
      answer: memOpts.indexOf(`${board.mem} DIMM`),
      explain: `Płyta obsługuje ${board.mem}. Moduły DIMM są do komputerów stacjonarnych, SO-DIMM — do laptopów. Różne generacje DDR mają wycięcie w innym miejscu.`,
    },
  ];
  const fixed: CompatQ[] = [
    {
      id: 'dual',
      text: 'Płyta ma 4 gniazda DIMM (A1, A2, B1, B2). Gdzie zamontować 2 moduły, aby pamięć pracowała w trybie dwukanałowym (wg typowej instrukcji)?',
      options: ['A1 i A2', 'A2 i B2', 'B1 i B2', 'A1 i B1 lub dowolne'],
      answer: 1,
      explain: 'Moduły muszą trafić do różnych kanałów (A i B). Producenci zalecają gniazda A2 i B2 — dalsze od procesora.',
    },
    {
      id: 'psu',
      text: 'Zestaw: procesor 65 W, karta graficzna 170 W, płyta, dysk NVMe i 2 wentylatory (łącznie ok. 300 W). Jaki zasilacz wybrać?',
      options: ['300 W bez certyfikatu', '550 W 80 PLUS Bronze', '1600 W 80 PLUS Titanium', '250 W SFX'],
      answer: 1,
      explain: 'Zasilacz dobiera się z zapasem ok. 30–50% ponad szacowany pobór mocy. 550 W ze sprawnością 80 PLUS jest rozsądnym wyborem; 1600 W to przewymiarowanie.',
    },
    {
      id: 'm2',
      text: 'Dysk SSD M.2 2280 NVMe PCIe 4.0 x4. Co oznacza liczba 2280?',
      options: ['Pojemność 2280 GB', 'Wymiary: 22 mm szerokości, 80 mm długości', 'Prędkość 2280 MB/s', 'Numer standardu NVMe'],
      answer: 1,
      explain: 'Oznaczenie formatu M.2 to szerokość i długość płytki w milimetrach: 22 × 80 mm.',
    },
    {
      id: 'eps',
      text: 'Które złącze zasilacza podłącza się przy gnieździe procesora na płycie głównej?',
      options: ['ATX 24-pin', 'EPS 4+4-pin (CPU)', 'PCIe 6+2-pin (VGA)', 'SATA 15-pin'],
      answer: 1,
      explain: 'Sekcję zasilania procesora zasila złącze EPS 8-pin (4+4) oznaczone CPU. PCIe 6+2 służy do karty graficznej.',
    },
    {
      id: 'pcie',
      text: 'Do którego gniazda montuje się kartę graficzną?',
      options: ['PCIe x1', 'PCIe x16 (najbliższe procesora)', 'M.2', 'PCI (32-bit)'],
      answer: 1,
      explain: 'Karty graficzne wymagają gniazda PCIe x16 — pierwsze gniazdo (najbliżej CPU) ma zwykle pełne 16 linii połączonych z procesorem.',
    },
    {
      id: 'paste',
      text: 'Co należy nałożyć między procesor a radiator?',
      options: ['Klej cyjanoakrylowy', 'Pastę termoprzewodzącą', 'Taśmę izolacyjną', 'Nic — styk metal-metal wystarczy'],
      answer: 1,
      explain: 'Pasta termoprzewodząca wypełnia mikroszczeliny i poprawia odprowadzanie ciepła.',
    },
    {
      id: 'esd',
      text: 'Jak zabezpieczyć podzespoły przed wyładowaniem elektrostatycznym podczas montażu?',
      options: ['Pracować w wełnianym swetrze', 'Używać opaski antystatycznej podłączonej do uziemienia', 'Dotykać styków palcami, aby rozładować ładunek', 'Pracować na dywanie'],
      answer: 1,
      explain: 'Opaska antystatyczna (ESD) połączona z uziemieniem wyrównuje potencjał i chroni układy przed uszkodzeniem.',
    },
  ];
  const n = int(r, 4, 5);
  return [...qs, ...shuffle(r, fixed).slice(0, n)].map((q) => {
    // przetasuj odpowiedzi pytań stałych
    if (q.id === 'cpu' || q.id === 'mem') return q;
    const order = shuffle(r, q.options.map((_, i) => i));
    return { ...q, options: order.map((i) => q.options[i]), answer: order.indexOf(q.answer) };
  });
}
