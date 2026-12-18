// ===== Arkusze egzaminacyjne w stylu CKE: generator, scenariusze, checklisty, „Znajdź błąd” =====
//
// Szkielet arkusza (z analizy arkuszy INF.02): połączenie wg schematu → ruter SOHO → przełącznik
// (IP zarządzania) → serwer → stacja robocza → testy komunikacji. Adresy zależą od numeru stanowiska X.

import { createDevice, emptyProject, sohoVlan, uid } from '../engine/factory';
import { ipToStr, parseIp, parseMask, prefixToMask } from '../engine/ip';
import { mdiClass, NetworkModel, serverDnsLookup, vlanAllowed } from '../engine/network';
import type { AddrTpl, CableType, Device, DeviceType, Project, SheetFault, SheetSpec } from '../engine/types';
import {
  adminPasswordCheck,
  connNameCheck,
  D,
  icmpAllowedCheck,
  linkOnPort,
  mgmtIpCheck,
  nameOf,
  pingCheck,
  portForwardCheck,
  sohoDhcpCheck,
  sohoLanCheck,
  sohoVlanCheck,
  sohoWanCheck,
  sohoWifiCheck,
  type Check,
  type TaskResult,
} from './tasks';

// ---------------------------------------------------------------- losowanie (deterministyczne)
export type Rng = () => number;

/** Generator liczb pseudolosowych z ziarnem (mulberry32) – ten sam seed = ten sam arkusz */
export function rngFrom(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const int = (r: Rng, a: number, b: number) => a + Math.floor(r() * (b - a + 1));
const pick = <T,>(r: Rng, arr: readonly T[]): T => arr[Math.floor(r() * arr.length)];
const chance = (r: Rng, p: number) => r() < p;
export const randomSeed = () => Math.floor(Math.random() * 2 ** 31);

// ---------------------------------------------------------------- szablony adresów z X
export const pad2 = (x: number) => String(x).padStart(2, '0');

/** "192.168.X+100.1" → "192.168.107.1" dla X = 7 */
export function addr(t: AddrTpl | undefined, x: number): string {
  if (!t) return '';
  return t
    .split('.')
    .map((o) => (/^X(\+\d+)?$/.test(o) ? String(x + Number(o.slice(2) || 0)) : o))
    .join('.');
}
/** Podstawia XX (dwucyfrowy numer stanowiska) w nazwach, np. egzamin_XX */
export const text = (t: string | undefined, x: number) => (t ?? '').replace(/XX/g, pad2(x));
export const maskStr = (prefix: number) => ipToStr(prefixToMask(prefix));

// ---------------------------------------------------------------- generator
export type DhcpPlace = SheetSpec['dhcp'];

export interface GenOptions {
  x?: number;
  vlan?: boolean;
  vlanIds?: [number, number];
  dhcp?: DhcpPlace;
  wifi?: boolean;
  forward?: boolean;
  dns?: boolean;
  http?: boolean;
  autoMdix?: boolean;
  prefix?: number;
  wanPrefix?: number;
  routerLast?: boolean;
  admin?: boolean;
  routerLan?: string;
  title?: string;
  preset?: string;
}

const LAN_PREFIXES = [24, 24, 24, 24, 24, 24, 25, 26, 27, 28];
const VLAN_SETS: Array<[number, number, string, string]> = [
  [2, 3, 'SERWERY', 'UCZNIOWIE'],
  [10, 20, 'ADMIN', 'BIURO'],
  [20, 30, 'SERWERY', 'PRACOWNIA'],
  [100, 200, 'ZARZAD', 'GOSCIE'],
  [5, 6, 'SRV', 'LAB'],
];
const DNS_PAIRS: Array<[string, string]> = [
  ['8.8.8.8', '8.8.4.4'],
  ['1.1.1.1', '1.0.0.1'],
  ['8.8.8.8', '1.1.1.1'],
];

interface NetPlan {
  base: string; // np. "192.168.X"
  off: number; // początek sieci (4. oktet)
  n: number; // liczba hostów
}
const hostT = (np: NetPlan, i: number): AddrTpl => `${np.base}.${np.off + i}`;

/** Generuje arkusz; ten sam seed i opcje → ten sam arkusz. */
export function generateSheet(seed: number, o: GenOptions = {}): SheetSpec {
  const r = rngFrom(seed);
  const x = o.x ?? int(r, 1, 20);
  const vlan = o.vlan ?? chance(r, 0.45);
  let dhcp: DhcpPlace = o.dhcp ?? pick(r, ['router', 'router', 'server', 'none'] as const);
  if (vlan && dhcp === 'server') dhcp = 'router'; // bez DHCP relay serwer nie obsłuży drugiego VLAN-u
  const prefix = o.prefix ?? pick(r, LAN_PREFIXES);
  const wanPrefix = o.wanPrefix ?? pick(r, [30, 30, 30, 29]);
  const routerLast = o.routerLast ?? chance(r, 0.25);
  const autoMdix = o.autoMdix ?? chance(r, 0.6);
  const wifi = o.wifi ?? chance(r, 0.4);
  const forward = o.forward ?? chance(r, 0.3);
  const dns = o.dns ?? chance(r, 0.5);
  const http = forward || (o.http ?? (dns || chance(r, 0.5)));

  // ---- sieci LAN (X zawsze w 3. oktecie)
  const base2 = prefix === 24 ? pick(r, ['192.168', '172.16', '10.0']) : pick(r, ['192.168', '172.16']);
  const block = 2 ** (32 - prefix);
  const blocks = 256 / block;
  const k = prefix === 24 ? 0 : int(r, 0, blocks - 2);
  const A: NetPlan = { base: `${base2}.X`, off: k * block, n: block - 2 };
  const B: NetPlan = prefix === 24 ? { base: `${base2}.X+100`, off: 0, n: 254 } : { base: `${base2}.X`, off: (k + 1) * block, n: block - 2 };

  const rA = routerLast ? A.n : 1;
  const swI = routerLast ? A.n - 1 : 2;
  let srvI: number, stI: number;
  let range: [number, number];
  const stNet = vlan ? B : A;
  if (prefix === 24) {
    srvI = pick(r, [10, 20, 50]);
    stI = pick(r, [30, 40, 60]);
    range = pick(r, [
      [100, 150],
      [100, 199],
      [150, 200],
      [200, 220],
    ] as Array<[number, number]>);
  } else if (!vlan) {
    srvI = routerLast ? A.n - 2 : 3;
    stI = routerLast ? A.n - 3 : 4;
    range = routerLast ? [1, Math.min(A.n - 4, 10)] : [5, Math.min(A.n, 5 + 9)];
  } else {
    srvI = routerLast ? A.n - 2 : 3;
    stI = routerLast ? B.n - 1 : 2;
    range = routerLast ? [1, Math.min(B.n - 2, 10)] : [3, Math.min(B.n, 3 + 9)];
  }
  const rB = routerLast ? B.n : 1;

  // ---- WAN
  const wBlock = 2 ** (32 - wanPrefix);
  const wNet = `${pick(r, ['203.0.113', '198.51.100', '192.0.2'])}`;
  const wOff = int(r, 0, 256 / wBlock - 1) * wBlock;
  const isp = `${wNet}.${wOff + 1}`;
  const wanIp = `${wNet}.${wanPrefix === 30 ? wOff + 2 : wOff + int(r, 2, wBlock - 2)}`;
  const [dns1, dns2] = pick(r, DNS_PAIRS);

  const swPorts = ['Fa0/1', 'Fa0/2', 'Fa0/3', 'Fa0/4', 'Fa0/5', 'Fa0/6', 'Fa0/7', 'Fa0/8'];
  const sw3: string[] = [];
  while (sw3.length < 3) {
    const pp = pick(r, swPorts);
    if (!sw3.includes(pp)) sw3.push(pp);
  }
  const vs = o.vlanIds ? ([...o.vlanIds, ...pick(r, VLAN_SETS).slice(2)] as [number, number, string, string]) : pick(r, VLAN_SETS);

  const spec: SheetSpec = {
    version: 1,
    seed,
    title: o.title ?? `Arkusz losowy nr ${(seed % 9000) + 1000}`,
    preset: o.preset,
    x,
    autoMdix,
    maskStyle: pick(r, ['prefix', 'dotted'] as const),
    wan: { ip: wanIp, prefix: wanPrefix, gateway: isp, dns1, dns2 },
    ports: { routerLan: o.routerLan ?? pick(r, ['LAN1', 'LAN2', 'LAN3', 'LAN4']), swUplink: sw3[0], swServer: sw3[1], swStation: sw3[2] },
    vlan: vlan ? { a: vs[0], b: vs[1], nameA: vs[2], nameB: vs[3] } : null,
    prefixA: prefix,
    prefixB: prefix,
    router: {
      ipA: hostT(A, rA),
      ipB: vlan ? hostT(B, rB) : undefined,
      adminPassword: (o.admin ?? chance(r, 0.35)) ? pick(r, ['Egzamin_XX', 'Adm1n#XX', 'Zaq12wsx', 'Ruter!XX']) : undefined,
      wifi: wifi ? { ssid: pick(r, ['egzamin_XX', 'INF02_XX', 'Pracownia_XX']), password: pick(r, ['Egzamin2025', 'Inf02_Siec', 'Haslo_XX!', 'Zaq1@wsx']), band: pick(r, ['2.4', '5'] as const) } : undefined,
      forward: forward ? { ext: pick(r, [80, 8080, 8000]), int: 80 } : undefined,
    },
    dhcp,
    dhcpRange: dhcp !== 'none' ? { start: hostT(stNet, range[0]), end: hostT(stNet, range[1]), lease: pick(r, [60, 120, 240, 480, 1440]) } : undefined,
    sw: { ip: hostT(A, swI) },
    server: { ip: hostT(A, srvI), connName: pick(r, ['LAN_WWW', 'LAN_SERWER', 'SERWER_LAN', 'LAN1']), dns, http, domain: 'egzamin.local' },
    station: { ip: dhcp === 'none' ? hostT(stNet, stI) : undefined, connName: pick(r, ['LAN1', 'LAN_STACJA', 'Stacja_LAN', 'LAN']) },
    laptop: wifi && dhcp !== 'none',
  };
  if (spec.server.connName === spec.station.connName) spec.station.connName = 'LAN_STACJA';
  return spec;
}

// ---------------------------------------------------------------- 10 scenariuszy wzorowanych na arkuszach
export interface SheetPreset {
  id: string;
  title: string;
  summary: string;
  level: 'Podstawowy' | 'Średni' | 'Zaawansowany';
  opts: GenOptions;
}

export const SHEET_PRESETS: SheetPreset[] = [
  {
    id: 'a1',
    title: 'A1. VLAN 2 i 3 na trunku portu LAN2 + DNS egzamin.local + WWW',
    summary: 'Ruter z interfejsami VLAN 2/3 i routingiem między VLAN, przełącznik trunk/access z IP zarządzania, serwer DNS i WWW.',
    level: 'Zaawansowany',
    opts: { vlan: true, vlanIds: [2, 3], routerLan: 'LAN2', prefix: 24, dhcp: 'router', dns: true, http: true, wifi: false, forward: false },
  },
  {
    id: 'a2',
    title: 'A2. WAN /29 + serwer DHCP (DHCP na ruterze wyłączony)',
    summary: 'Adresacja WAN z podsieci /29, DHCP przeniesiony z rutera na serwer, sieć LAN /25.',
    level: 'Średni',
    opts: { vlan: false, wanPrefix: 29, dhcp: 'server', prefix: 25, wifi: false, forward: false, dns: false },
  },
  {
    id: 'a3',
    title: 'A3. Wi-Fi egzamin_XX i laptop',
    summary: 'Sieć bezprzewodowa WPA2-PSK z SSID zależnym od numeru stanowiska, laptop pobiera adres z DHCP rutera.',
    level: 'Podstawowy',
    opts: { vlan: false, wifi: true, dhcp: 'router', prefix: 24, forward: false },
  },
  {
    id: 'a4',
    title: 'A4. Przekierowanie portu do serwera WWW',
    summary: 'Serwer WWW w sieci LAN dostępny z Internetu przez przekierowanie portu na interfejsie WAN.',
    level: 'Średni',
    opts: { vlan: false, forward: true, http: true, dhcp: 'router', wifi: false },
  },
  {
    id: 'a5',
    title: 'A5. Sieć /28 z adresacją statyczną',
    summary: 'Mała podsieć /28, wszystkie adresy statyczne, DHCP na ruterze wyłączony.',
    level: 'Średni',
    opts: { vlan: false, prefix: 28, dhcp: 'none', wifi: false, forward: false, dns: false },
  },
  {
    id: 'a6',
    title: 'A6. VLAN 10/20 w podsieciach /26, DHCP dla VLAN 20',
    summary: 'Podział na dwie podsieci /26 w VLAN 10 i 20, DHCP na ruterze tylko dla sieci stacji roboczych.',
    level: 'Zaawansowany',
    opts: { vlan: true, vlanIds: [10, 20], prefix: 26, dhcp: 'router', wifi: false, forward: false },
  },
  {
    id: 'a7',
    title: 'A7. Okablowanie bez Auto-MDIX',
    summary: 'Przełącznik Auto-MDIX wyłączony – trzeba dobrać skrętkę prostą lub skrosowaną; sieć /27.',
    level: 'Podstawowy',
    opts: { vlan: false, autoMdix: false, prefix: 27, dhcp: 'router', wifi: false, forward: false },
  },
  {
    id: 'a8',
    title: 'A8. Ruter z ostatnim adresem podsieci /25',
    summary: 'Brama domyślna to ostatni użyteczny adres podsieci – typowa pułapka w obliczeniach.',
    level: 'Średni',
    opts: { vlan: false, prefix: 25, routerLast: true, dhcp: 'server', dns: true, wifi: false, forward: false },
  },
  {
    id: 'a9',
    title: 'A9. VLAN + Wi-Fi w VLAN stacji + zmiana hasła rutera',
    summary: 'Sieć bezprzewodowa w VLAN-ie stacji roboczych, zmiana hasła administratora rutera.',
    level: 'Zaawansowany',
    opts: { vlan: true, wifi: true, admin: true, dhcp: 'router', forward: false },
  },
  {
    id: 'a10',
    title: 'A10. Arkusz pełny: VLAN, DNS, WWW, przekierowanie, Wi-Fi',
    summary: 'Wszystkie elementy części praktycznej w jednym arkuszu – próba generalna przed egzaminem.',
    level: 'Zaawansowany',
    opts: { vlan: true, wifi: true, dns: true, http: true, forward: true, admin: true, dhcp: 'router' },
  },
];

export function presetSheet(id: string, seed = randomSeed()): SheetSpec {
  const pr = SHEET_PRESETS.find((p) => p.id === id)!;
  return generateSheet(seed, { ...pr.opts, title: pr.title, preset: pr.id });
}

// ---------------------------------------------------------------- „Znajdź błąd”
export const FAULT_LABEL: Record<SheetFault, string> = {
  gateway: 'zła brama domyślna serwera',
  trunk: 'port przełącznika do rutera w trybie access zamiast trunk',
  'dhcp-dup': 'dwa serwery DHCP w jednej sieci',
  firewall: 'zapora serwera blokuje ping',
  cable: 'zły rodzaj skrętki przy wyłączonym Auto-MDIX',
  'switch-ip': 'przełącznik bez adresu IP zarządzania',
  'wan-gw': 'zła brama domyślna na interfejsie WAN rutera',
  'station-dns': 'zły adres serwera DNS stacji roboczej',
};

export function eligibleFaults(s: SheetSpec): SheetFault[] {
  const f: SheetFault[] = ['gateway', 'firewall', 'switch-ip', 'wan-gw'];
  if (s.vlan) f.push('trunk');
  if (!s.vlan && s.dhcp !== 'none') f.push('dhcp-dup');
  if (!s.autoMdix) f.push('cable');
  if (s.server.dns) f.push('station-dns');
  return f;
}

export function generateFaultSheet(seed: number, count?: number): SheetSpec {
  const r = rngFrom(seed ^ 0x5bd1e995);
  const spec = generateSheet(seed, { autoMdix: chance(r, 0.5) ? false : undefined });
  const pool = eligibleFaults(spec);
  const n = Math.min(count ?? int(r, 1, 3), pool.length);
  const faults: SheetFault[] = [];
  while (faults.length < n) {
    const f = pick(r, pool);
    if (!faults.includes(f)) faults.push(f);
  }
  return { ...spec, title: `Znajdź błąd nr ${(seed % 9000) + 1000}`, faults };
}

// ---------------------------------------------------------------- topologia startowa
const POS: Record<string, [number, number]> = {
  isp: [780, 90],
  r: [520, 150],
  sw: [520, 330],
  srv: [320, 500],
  st: [720, 500],
  lap: [820, 300],
};
export const SHEET_NAMES: Record<string, string> = { isp: 'Internet', r: 'Ruter', sw: 'Przełącznik', srv: 'Serwer', st: 'Stacja', lap: 'Laptop' };

/** Projekt startowy: urządzenia z ustawieniami fabrycznymi, bez połączeń (jak na stanowisku egzaminacyjnym). */
export function buildStart(spec: SheetSpec): Project {
  const p = emptyProject(spec.title);
  p.taskId = 'sheet';
  p.settings.autoMdix = spec.autoMdix;
  p.sheet = spec;
  const add = (type: DeviceType, id: string, fn?: (d: Device) => void) => {
    const d = createDevice(type, SHEET_NAMES[id], POS[id][0], POS[id][1], id);
    fn?.(d);
    p.devices.push(d);
  };
  add('cloud', 'isp', (d) => {
    d.ports[0].ip = spec.wan.gateway;
    d.ports[0].mask = maskStr(spec.wan.prefix);
  });
  add('soho', 'r');
  add('switch', 'sw');
  add('server', 'srv');
  add('pc', 'st');
  if (spec.laptop) add('laptop', 'lap');
  return p;
}

/** Projekt do rozwiązania: start albo (w trybie „Znajdź błąd”) poprawna sieć z wstrzykniętymi błędami. */
export function buildSheetProject(spec: SheetSpec): Project {
  const start = buildStart(spec);
  if (!spec.faults?.length) return start;
  const p = solveSheet(start);
  applyFaults(p, spec.faults);
  p.name = spec.title;
  return p;
}

// ---------------------------------------------------------------- rozwiązanie wzorcowe
function stationNetIp(s: SheetSpec) {
  return s.vlan ? s.router.ipB! : s.router.ipA;
}
function stationDns(s: SheetSpec) {
  return s.server.dns ? addr(s.server.ip, s.x) : addr(stationNetIp(s), s.x);
}
function stationPrefix(s: SheetSpec) {
  return s.vlan ? s.prefixB : s.prefixA;
}

/** Zwraca kopię projektu skonfigurowaną dokładnie wg arkusza (wzorzec dla testów i trybu „Znajdź błąd”). */
export function solveSheet(src: Project): Project {
  const p: Project = structuredClone(src);
  const s = p.sheet!;
  const x = s.x;
  const dev = (id: string) => p.devices.find((d) => d.id === id)!;
  const cable = (a: string, ap: string, b: string, bp: string) => {
    const A = dev(a), B = dev(b);
    const pa = A.ports.find((q) => q.name === ap)!, pb = B.ports.find((q) => q.name === bp)!;
    const type: CableType = s.autoMdix || mdiClass(A, pa) !== mdiClass(B, pb) ? 'straight' : 'crossover';
    p.links.push({ id: uid('l'), type, a: { deviceId: a, portId: pa.id }, b: { deviceId: b, portId: pb.id } });
  };
  p.links = [];
  cable('isp', 'eth0', 'r', 'WAN');
  cable('r', s.ports.routerLan, 'sw', s.ports.swUplink);
  cable('srv', 'eth0', 'sw', s.ports.swServer);
  cable('st', 'eth0', 'sw', s.ports.swStation);

  // ruter
  const so = dev('r').soho!;
  so.wan = { ip: s.wan.ip, mask: maskStr(s.wan.prefix), gateway: s.wan.gateway, dns1: s.wan.dns1, dns2: s.wan.dns2 };
  const range = s.dhcpRange;
  const dhcpCfg = (gw: string) =>
    range && s.dhcp === 'router'
      ? { enabled: true, start: addr(range.start, x), end: addr(range.end, x), leaseMinutes: range.lease, gateway: gw, dns1: stationDns(s), dns2: '' }
      : undefined;
  if (s.vlan) {
    const va = sohoVlan(s.vlan.a, s.vlan.nameA, addr(s.router.ipA, x), '-');
    va.mask = maskStr(s.prefixA);
    va.ports[s.ports.routerLan] = 'T';
    const vb = sohoVlan(s.vlan.b, s.vlan.nameB, addr(s.router.ipB, x), '-');
    vb.mask = maskStr(s.prefixB);
    vb.ports[s.ports.routerLan] = 'T';
    const d = dhcpCfg(addr(s.router.ipB, x));
    if (d) vb.dhcp = d;
    so.vlans.push(va, vb);
    so.interVlanRouting = true;
  } else {
    const v1 = so.vlans[0];
    v1.ip = addr(s.router.ipA, x);
    v1.mask = maskStr(s.prefixA);
    v1.dhcp = dhcpCfg(v1.ip) ?? { ...v1.dhcp, enabled: false };
  }
  if (s.router.wifi) so.wifi = { enabled: true, ssid: text(s.router.wifi.ssid, x), security: 'wpa2', password: text(s.router.wifi.password, x), band: s.router.wifi.band, vlan: s.vlan ? s.vlan.b : 1 };
  if (s.router.forward) so.forwards.push({ id: uid('pf'), name: 'WWW', proto: 'TCP', extPort: s.router.forward.ext, intIp: addr(s.server.ip, x), intPort: s.router.forward.int, enabled: true });
  if (s.router.adminPassword) so.adminPassword = text(s.router.adminPassword, x);

  // przełącznik
  const sw = dev('sw');
  if (s.vlan) {
    sw.sw!.vlans.push({ id: s.vlan.a, name: s.vlan.nameA }, { id: s.vlan.b, name: s.vlan.nameB });
    const up = sw.ports.find((q) => q.name === s.ports.swUplink)!;
    up.mode = 'trunk';
    up.allowedVlans = `${s.vlan.a},${s.vlan.b}`;
    sw.ports.find((q) => q.name === s.ports.swServer)!.accessVlan = s.vlan.a;
    sw.ports.find((q) => q.name === s.ports.swStation)!.accessVlan = s.vlan.b;
  }
  sw.sw!.mgmt = { vlan: s.vlan ? s.vlan.a : 1, ip: addr(s.sw.ip, x), mask: maskStr(s.prefixA), gateway: addr(s.router.ipA, x) };

  // serwer
  const srv = dev('srv');
  const srvIp = addr(s.server.ip, x);
  Object.assign(srv.net!, { mode: 'static', ip: srvIp, mask: maskStr(s.prefixA), gateway: addr(s.router.ipA, x), dns: s.server.dns ? srvIp : addr(s.router.ipA, x), connName: s.server.connName, enabled: true });
  srv.firewall!.icmpEcho = true;
  if (s.dhcp === 'server' && range) {
    srv.services!.dhcp.enabled = true;
    Object.assign(srv.services!.dhcp.pool, { start: addr(range.start, x), end: addr(range.end, x), mask: maskStr(s.prefixA), gateway: addr(s.router.ipA, x), dns: stationDns(s) });
  }
  if (s.server.dns) {
    srv.services!.dns.enabled = true;
    srv.services!.dns.records.push({ id: uid('r'), name: `www.${s.server.domain}`, ip: srvIp });
  }
  if (s.server.http) srv.services!.http.enabled = true;

  // stacja robocza
  const st = dev('st');
  st.net!.connName = s.station.connName;
  if (s.dhcp === 'none') Object.assign(st.net!, { mode: 'static', ip: addr(s.station.ip, x), mask: maskStr(stationPrefix(s)), gateway: addr(stationNetIp(s), x), dns: stationDns(s) });
  else st.net!.mode = 'dhcp';

  if (s.laptop && s.router.wifi) dev('lap').wifi = { ssid: text(s.router.wifi.ssid, x), password: text(s.router.wifi.password, x) };
  return p;
}

/** Wprowadza do poprawnej sieci wybrane błędy (tryb „Znajdź błąd”). */
export function applyFaults(p: Project, faults: SheetFault[]) {
  const s = p.sheet!;
  const x = s.x;
  const dev = (id: string) => p.devices.find((d) => d.id === id)!;
  for (const f of faults) {
    switch (f) {
      case 'gateway':
        dev('srv').net!.gateway = addr(s.sw.ip, x);
        break;
      case 'trunk': {
        const up = dev('sw').ports.find((q) => q.name === s.ports.swUplink)!;
        up.mode = 'access';
        up.accessVlan = s.vlan?.a ?? 1;
        break;
      }
      case 'dhcp-dup': {
        const range = s.dhcpRange!;
        if (s.dhcp === 'router') {
          const srv = dev('srv').services!.dhcp;
          srv.enabled = true;
          Object.assign(srv.pool, { start: addr(range.start, x), end: addr(range.end, x), mask: maskStr(s.prefixA), gateway: addr(s.router.ipA, x), dns: stationDns(s) });
        } else {
          const v1 = dev('r').soho!.vlans[0];
          v1.dhcp = { ...v1.dhcp, enabled: true, start: addr(range.start, x), end: addr(range.end, x) };
        }
        break;
      }
      case 'firewall':
        dev('srv').firewall!.icmpEcho = false;
        break;
      case 'cable': {
        const l = linkOnPort(p, 'st', 'eth0');
        if (l) l.type = l.type === 'straight' ? 'crossover' : 'straight';
        break;
      }
      case 'switch-ip':
        dev('sw').sw!.mgmt!.ip = '';
        break;
      case 'wan-gw':
        dev('r').soho!.wan.gateway = s.wan.ip;
        break;
      case 'station-dns': {
        const wrong = '192.0.2.53';
        const st = dev('st');
        if (s.dhcp === 'none') st.net!.dns = wrong;
        else if (s.dhcp === 'server') dev('srv').services!.dhcp.pool.dns = wrong;
        else {
          const so = dev('r').soho!;
          const v = s.vlan ? so.vlans.find((q) => q.vlan === s.vlan!.b)! : so.vlans[0];
          v.dhcp.dns1 = wrong;
        }
        break;
      }
    }
  }
}

// ---------------------------------------------------------------- checklista (karta oceny)
export const GROUPS = ['Połączenie urządzeń', 'Urządzenia sieciowe', 'Serwer', 'Stacja robocza', 'Testy komunikacji'] as const;

function linkCheck(p: Project, m: NetworkModel, a: string, ap: string, b: string, bp: string, pts = 1): Check {
  const la = linkOnPort(p, a, ap);
  const lb = linkOnPort(p, b, bp);
  const label = `${nameOf(p, a)} (${ap}) ↔ ${nameOf(p, b)} (${bp}) — połączenie wg schematu, łącze aktywne`;
  if (!la || la !== lb) {
    const other = la ? (la.a.deviceId === a ? la.b : la.a) : undefined;
    const port = other ? D(p, other.deviceId)?.ports.find((q) => q.id === other.portId)?.name : undefined;
    return { label, ok: false, detail: la ? `Port ${ap} połączono z ${nameOf(p, other!.deviceId)}:${port}` : `Port ${ap} nie jest podłączony`, points: pts };
  }
  const st = m.linkState.get(la.id);
  return { label, ok: !!st?.up, detail: st?.up ? undefined : st?.reason, points: pts };
}

function hostCfgCheck(p: Project, id: string, c: { ip: string; prefix: number; gateway: string; dns: string }, pts = 2): Check {
  const n = D(p, id)?.net;
  const errs: string[] = [];
  if (n?.mode !== 'static') errs.push('tryb DHCP zamiast adresu statycznego');
  else {
    if (parseIp(n.ip) !== parseIp(c.ip)) errs.push(`IP ${n.ip || '—'}`);
    if (parseMask(n.mask) !== prefixToMask(c.prefix)) errs.push(`maska ${n.mask || '—'}`);
    if (parseIp(n.gateway) !== parseIp(c.gateway)) errs.push(`brama ${n.gateway || '—'}`);
    if (parseIp(n.dns) !== parseIp(c.dns)) errs.push(`DNS ${n.dns || '—'}`);
  }
  return {
    label: `${nameOf(p, id)}: IP ${c.ip}/${c.prefix}, brama ${c.gateway}, DNS ${c.dns}`,
    ok: !errs.length,
    detail: errs.length ? `Jest: ${errs.join(', ')}` : undefined,
    points: pts,
  };
}

const grp = (g: string, list: Check[]) => list.map((c) => ({ ...c, group: g }));

export function sheetChecks(p: Project, m: NetworkModel): Check[] {
  const s = p.sheet!;
  const x = s.x;
  const A = (t: AddrTpl | undefined) => addr(t, x);
  const out: Check[] = [];

  // --- połączenie
  out.push(
    ...grp(GROUPS[0], [
      linkCheck(p, m, 'isp', 'eth0', 'r', 'WAN'),
      linkCheck(p, m, 'r', s.ports.routerLan, 'sw', s.ports.swUplink),
      linkCheck(p, m, 'srv', 'eth0', 'sw', s.ports.swServer),
      linkCheck(p, m, 'st', 'eth0', 'sw', s.ports.swStation),
    ]),
  );

  // --- urządzenia sieciowe
  const dev: Check[] = [sohoWanCheck(p, 'r', { ip: s.wan.ip, mask: maskStr(s.wan.prefix), gateway: s.wan.gateway, dns1: s.wan.dns1, dns2: s.wan.dns2 }, 2)];
  const so = D(p, 'r')?.soho;
  if (s.vlan) {
    dev.push(sohoVlanCheck(p, 'r', s.vlan.a, { [s.ports.routerLan]: 'T' }, A(s.router.ipA), 2));
    dev.push(sohoVlanCheck(p, 'r', s.vlan.b, { [s.ports.routerLan]: 'T' }, A(s.router.ipB), 2));
    const masksOk = [s.vlan.a, s.vlan.b].every((v) => parseMask(so?.vlans.find((q) => q.vlan === v)?.mask) === prefixToMask(v === s.vlan!.a ? s.prefixA : s.prefixB));
    dev.push({ label: `Ruter: maski interfejsów VLAN ${s.vlan.a} i ${s.vlan.b}`, ok: masksOk, detail: masksOk ? undefined : 'Niepoprawna maska interfejsu VLAN', points: 1 });
    dev.push({ label: 'Ruter: włączony routing między VLAN-ami', ok: !!so?.interVlanRouting, points: 1 });
  } else dev.push(sohoLanCheck(p, 'r', A(s.router.ipA), maskStr(s.prefixA), 1, 2));
  const stVlan = s.vlan ? s.vlan.b : 1;
  if (s.dhcp === 'router' && s.dhcpRange)
    dev.push(sohoDhcpCheck(p, 'r', { start: A(s.dhcpRange.start), end: A(s.dhcpRange.end), lease: s.dhcpRange.lease, vlan: stVlan }, 2));
  else {
    const on = !!so?.vlans.find((q) => q.vlan === stVlan)?.dhcp.enabled;
    dev.push({ label: `Ruter: serwer DHCP wyłączony${s.vlan ? ` w VLAN ${stVlan}` : ''}`, ok: !on, detail: on ? 'DHCP na ruterze nadal działa' : undefined, points: 1 });
  }
  if (s.router.wifi) dev.push(sohoWifiCheck(p, 'r', { ssid: text(s.router.wifi.ssid, x), password: text(s.router.wifi.password, x), band: s.router.wifi.band }, 2));
  if (s.router.adminPassword) dev.push(adminPasswordCheck(p, 'r', text(s.router.adminPassword, x), 1));
  if (s.vlan) {
    const sw = D(p, 'sw');
    const has = (v: number) => !!sw?.sw?.vlans.some((q) => q.id === v);
    dev.push({ label: `Przełącznik: utworzone VLAN ${s.vlan.a} i ${s.vlan.b}`, ok: has(s.vlan.a) && has(s.vlan.b), points: 1 });
    const up = sw?.ports.find((q) => q.name === s.ports.swUplink);
    const trunkOk = up?.mode === 'trunk' && vlanAllowed(up, s.vlan.a) && vlanAllowed(up, s.vlan.b);
    dev.push({ label: `Przełącznik: ${s.ports.swUplink} – trunk z VLAN ${s.vlan.a} i ${s.vlan.b}`, ok: !!trunkOk, detail: trunkOk ? undefined : up?.mode !== 'trunk' ? `Port w trybie ${up?.mode}` : `Dozwolone: ${up?.allowedVlans}`, points: 2 });
    const acc = (port: string, v: number) => {
      const q = sw?.ports.find((z) => z.name === port);
      return q?.mode === 'access' && q.accessVlan === v;
    };
    dev.push({ label: `Przełącznik: ${s.ports.swServer} – access VLAN ${s.vlan.a}, ${s.ports.swStation} – access VLAN ${s.vlan.b}`, ok: acc(s.ports.swServer, s.vlan.a) && acc(s.ports.swStation, s.vlan.b), points: 1 });
  }
  dev.push(mgmtIpCheck(p, m, 'sw', A(s.sw.ip), maskStr(s.prefixA), A(s.router.ipA), s.vlan ? s.vlan.a : 1, 2));
  out.push(...grp(GROUPS[1], dev));

  // --- serwer
  const srvIp = A(s.server.ip);
  const srv: Check[] = [
    hostCfgCheck(p, 'srv', { ip: srvIp, prefix: s.prefixA, gateway: A(s.router.ipA), dns: s.server.dns ? srvIp : A(s.router.ipA) }, 2),
    connNameCheck(p, 'srv', s.server.connName, undefined, 1),
    icmpAllowedCheck(p, m, 'srv', undefined, 1),
  ];
  const sd = D(p, 'srv')?.services;
  if (s.dhcp === 'server' && s.dhcpRange) {
    const pool = sd?.dhcp.pool;
    const errs: string[] = [];
    if (!sd?.dhcp.enabled) errs.push('usługa wyłączona');
    if (parseIp(pool?.start) !== parseIp(A(s.dhcpRange.start)) || parseIp(pool?.end) !== parseIp(A(s.dhcpRange.end))) errs.push(`zakres ${pool?.start || '—'}–${pool?.end || '—'}`);
    if (parseMask(pool?.mask) !== prefixToMask(s.prefixA)) errs.push(`maska ${pool?.mask}`);
    if (parseIp(pool?.gateway) !== parseIp(A(s.router.ipA))) errs.push(`brama ${pool?.gateway || '—'}`);
    if (parseIp(pool?.dns) !== parseIp(stationDns(s))) errs.push(`DNS ${pool?.dns || '—'}`);
    srv.push({ label: `Serwer: DHCP ${A(s.dhcpRange.start)}–${A(s.dhcpRange.end)}, brama ${A(s.router.ipA)}, DNS ${stationDns(s)}`, ok: !errs.length, detail: errs.join('; ') || undefined, points: 2 });
  } else
    srv.push({ label: 'Serwer: usługa DHCP nieuruchomiona (w sieci jeden serwer DHCP)', ok: !sd?.dhcp.enabled, detail: sd?.dhcp.enabled ? 'Na serwerze działa DHCP – konflikt z innym serwerem DHCP' : undefined, points: 1 });
  if (s.server.dns) {
    // rekord w strefie wyszukiwania do przodu (lub prosty rekord FQDN) – oba sposoby są poprawne
    const sdev = D(p, 'srv');
    const look = sdev ? serverDnsLookup(sdev, `www.${s.server.domain}`) : undefined;
    const ok = !!sd?.dns.enabled && look?.ip === parseIp(srvIp);
    srv.push({ label: `Serwer: DNS – rekord A www.${s.server.domain} → ${srvIp}`, ok, detail: ok ? undefined : !sd?.dns.enabled ? 'Usługa DNS wyłączona' : look?.ip != null ? `Nazwa wskazuje ${ipToStr(look.ip)}` : look?.hint ?? 'Brak rekordu', points: 2 });
  }
  if (s.server.http) srv.push({ label: 'Serwer: uruchomiona usługa WWW (HTTP)', ok: !!sd?.http.enabled, points: 1 });
  out.push(...grp(GROUPS[2], srv));

  // --- stacja robocza
  const stc: Check[] = [connNameCheck(p, 'st', s.station.connName, undefined, 1)];
  if (s.dhcp === 'none') stc.push(hostCfgCheck(p, 'st', { ip: A(s.station.ip), prefix: stationPrefix(s), gateway: A(stationNetIp(s)), dns: stationDns(s) }, 2));
  else {
    const i = m.hostIface.get('st');
    const ok = D(p, 'st')?.net?.mode === 'dhcp' && i?.source === 'dhcp';
    stc.push({ label: 'Stacja: adres IP i DNS pobierane automatycznie (DHCP)', ok, detail: ok ? undefined : D(p, 'st')?.net?.mode !== 'dhcp' ? 'Stacja ma adres statyczny' : m.dhcp.get('st')?.message, points: 2 });
  }
  out.push(...grp(GROUPS[3], stc));

  // --- testy
  const t: Check[] = [
    pingCheck(m, p, 'st', srvIp, true, 2),
    pingCheck(m, p, 'st', A(s.sw.ip), true, 2),
    pingCheck(m, p, 'st', A(stationNetIp(s)), true, 1),
    pingCheck(m, p, 'st', s.wan.dns1, true, 2),
  ];
  if (s.server.dns) {
    const r = m.resolveName('st', `www.${s.server.domain}`);
    const ok = r.ok && r.ip === parseIp(srvIp);
    t.push({ label: `nslookup www.${s.server.domain} na stacji zwraca ${srvIp}`, ok, detail: ok ? undefined : r.error, points: 2 });
  }
  if (s.server.http) {
    const url = s.server.dns ? `http://www.${s.server.domain}` : `http://${srvIp}`;
    const r = m.httpGet('st', url);
    t.push({ label: `Stacja otwiera stronę ${url}`, ok: r.ok, detail: r.ok ? undefined : r.error, points: 1 });
  }
  if (s.router.forward) t.push(portForwardCheck(p, m, 'r', 'isp', s.router.forward.ext, srvIp, 2));
  if (s.laptop) {
    const w = m.wifi.get('lap');
    const ok = !!w?.ok && m.hostIface.get('lap')?.source === 'dhcp' && m.ping('lap', parseIp(s.wan.dns1)!).ok;
    t.push({ label: `Laptop łączy się z siecią Wi-Fi, pobiera adres z DHCP i ma dostęp do Internetu`, ok, detail: ok ? undefined : (w?.message ?? 'Brak połączenia'), points: 2 });
  }
  out.push(...grp(GROUPS[4], t));
  return out;
}

export function runSheet(p: Project): TaskResult {
  const checks = sheetChecks(p, new NetworkModel(p));
  const max = checks.reduce((a, c) => a + c.points, 0);
  const score = checks.reduce((a, c) => a + (c.ok ? c.points : 0), 0);
  return { taskId: 'sheet', checks, score, max, percent: max ? Math.round((score / max) * 100) : 0, time: new Date().toLocaleTimeString('pl-PL') };
}

export interface GroupScore {
  group: string;
  score: number;
  max: number;
}
export function groupScores(checks: Check[]): GroupScore[] {
  const out: GroupScore[] = [];
  for (const c of checks) {
    const g = c.group ?? 'Inne';
    let e = out.find((q) => q.group === g);
    if (!e) out.push((e = { group: g, score: 0, max: 0 }));
    e.max += c.points;
    if (c.ok) e.score += c.points;
  }
  return out;
}

// ---------------------------------------------------------------- treść arkusza w stylu CKE
export interface SheetSection {
  title: string;
  items: string[];
  note?: string;
}

const READY = 'UWAGA: Po wykonaniu konfiguracji zgłoś przewodniczącemu ZN – przez podniesienie ręki – gotowość do oceny.';

/** Treść arkusza – adresy pokazywane jako szablony z X (uczeń sam podstawia numer stanowiska). */
export function renderSheet(s: SheetSpec): { intro: string[]; sections: SheetSection[] } {
  const net = (ip: AddrTpl | string, prefix: number) => (s.maskStyle === 'prefix' ? `${ip}/${prefix}` : `${ip}, maska ${maskStr(prefix)}`);
  const sections: SheetSection[] = [];
  const intro = [
    `Numer Twojego stanowiska egzaminacyjnego: X = ${s.x}. W adresach i nazwach zamiast X wpisz numer stanowiska (np. 192.168.X.1 → 192.168.${s.x}.1), a zamiast XX – numer dwucyfrowy (${pad2(s.x)}).`,
    'Urządzenia sieciowe pracują na ustawieniach fabrycznych. Ruter konfiguruje się przez przeglądarkę: http://192.168.0.1, użytkownik admin, hasło admin.',
  ];
  if (s.faults?.length)
    intro.unshift(
      `TRYB „ZNAJDŹ BŁĄD”: sieć została połączona i skonfigurowana według poniższego arkusza, ale zawiera ${s.faults.length} ${s.faults.length === 1 ? 'błąd' : 'błędy'}. Znajdź je, popraw i sprawdź zadanie.`,
    );

  sections.push({
    title: 'Połącz urządzenia zgodnie ze schematem przedstawionym na rysunku 1:',
    items: [
      'Internet (port eth0) z portem WAN rutera,',
      `port ${s.ports.routerLan} rutera z portem ${s.ports.swUplink} przełącznika,`,
      `serwer z portem ${s.ports.swServer} przełącznika,`,
      `stację roboczą z portem ${s.ports.swStation} przełącznika.`,
      s.autoMdix ? 'Funkcja Auto-MDIX jest włączona.' : 'Funkcja Auto-MDIX jest WYŁĄCZONA – dobierz właściwy rodzaj skrętki (prosta / skrosowana).',
    ],
  });

  const r: string[] = [
    `interfejs WAN: adres IP ${net(s.wan.ip, s.wan.prefix)}, brama domyślna ${s.wan.gateway}, serwery DNS: ${s.wan.dns1} i ${s.wan.dns2},`,
  ];
  if (s.vlan) {
    r.push(`utwórz interfejs VLAN ${s.vlan.a} o nazwie ${s.vlan.nameA} z adresem ${net(s.router.ipA, s.prefixA)},`);
    r.push(`utwórz interfejs VLAN ${s.vlan.b} o nazwie ${s.vlan.nameB} z adresem ${net(s.router.ipB!, s.prefixB)},`);
    r.push(`port ${s.ports.routerLan} skonfiguruj jako trunk (ramki tagowane) dla VLAN ${s.vlan.a} i VLAN ${s.vlan.b},`);
    r.push('włącz routing (komunikację) między sieciami VLAN,');
  } else r.push(`interfejs LAN: adres IP ${net(s.router.ipA, s.prefixA)},`);
  if (s.dhcp === 'router' && s.dhcpRange)
    r.push(
      `serwer DHCP${s.vlan ? ` dla VLAN ${s.vlan.b}` : ''}: zakres ${s.dhcpRange.start} – ${s.dhcpRange.end}, czas dzierżawy ${s.dhcpRange.lease} minut${s.server.dns ? `, serwer DNS ${s.server.ip}` : ''},`,
    );
  else r.push(`wyłącz serwer DHCP${s.vlan ? ` w VLAN ${s.vlan.b}` : ''},`);
  if (s.router.wifi)
    r.push(`sieć bezprzewodowa: SSID ${s.router.wifi.ssid}, pasmo ${s.router.wifi.band === '5' ? '5 GHz' : '2,4 GHz'}, zabezpieczenie WPA2-PSK, hasło ${s.router.wifi.password}${s.vlan ? `, sieć w VLAN ${s.vlan.b}` : ''},`);
  if (s.router.forward) r.push(`przekieruj ruch przychodzący na port ${s.router.forward.ext}/TCP interfejsu WAN na port ${s.router.forward.int} serwera,`);
  if (s.router.adminPassword) r.push(`zmień hasło administratora rutera na ${s.router.adminPassword}.`);
  sections.push({ title: 'Skonfiguruj ruter według zaleceń:', items: r, note: READY });

  const sw: string[] = [];
  if (s.vlan) {
    sw.push(`utwórz VLAN ${s.vlan.a} (${s.vlan.nameA}) i VLAN ${s.vlan.b} (${s.vlan.nameB}),`);
    sw.push(`port ${s.ports.swUplink} – trunk dla VLAN ${s.vlan.a} i ${s.vlan.b},`);
    sw.push(`port ${s.ports.swServer} – port dostępowy (access) w VLAN ${s.vlan.a}, port ${s.ports.swStation} – access w VLAN ${s.vlan.b},`);
  }
  sw.push(`adres IP zarządzania ${net(s.sw.ip, s.prefixA)}${s.vlan ? ` w VLAN ${s.vlan.a}` : ''}, brama domyślna ${s.router.ipA}.`);
  sections.push({ title: 'Skonfiguruj przełącznik:', items: sw, note: READY });

  const srv: string[] = [
    `zmień nazwę połączenia sieciowego na ${s.server.connName},`,
    `skonfiguruj interfejs: adres IP ${net(s.server.ip, s.prefixA)}, brama domyślna ${s.router.ipA}, serwer DNS ${s.server.dns ? s.server.ip : s.router.ipA},`,
  ];
  if (s.dhcp === 'server' && s.dhcpRange)
    srv.push(`uruchom serwer DHCP: zakres ${s.dhcpRange.start} – ${s.dhcpRange.end}, brama ${s.router.ipA}, serwer DNS ${s.server.dns ? s.server.ip : s.router.ipA},`);
  if (s.server.dns) srv.push(`uruchom serwer DNS i dodaj rekord A: www.${s.server.domain} → ${s.server.ip},`);
  if (s.server.http) srv.push('uruchom serwer WWW (domyślna witryna),');
  srv.push('w razie potrzeby zmień ustawienia zapory, aby serwer odpowiadał na polecenie ping.');
  sections.push({ title: 'Skonfiguruj serwer:', items: srv, note: READY });

  const st: string[] = [`zmień nazwę połączenia sieciowego na ${s.station.connName},`];
  const stNet = s.vlan ? s.router.ipB! : s.router.ipA;
  if (s.dhcp === 'none') st.push(`skonfiguruj interfejs: adres IP ${net(s.station.ip!, stationPrefix(s))}, brama domyślna ${stNet}, serwer DNS ${s.server.dns ? s.server.ip : stNet}.`);
  else st.push('skonfiguruj interfejs tak, aby adres IP i serwer DNS pobierał automatycznie z serwera DHCP.');
  if (s.laptop && s.router.wifi) st.push(`podłącz laptop do sieci bezprzewodowej ${s.router.wifi.ssid}.`);
  sections.push({ title: 'Skonfiguruj stację roboczą:', items: st });

  const tests = [
    `ping ze stacji roboczej do serwera (${s.server.ip}),`,
    `ping ze stacji roboczej do przełącznika (${s.sw.ip}),`,
    `ping ze stacji roboczej do bramy domyślnej oraz do ${s.wan.dns1} (Internet),`,
  ];
  if (s.server.dns) tests.push(`nslookup www.${s.server.domain} na stacji roboczej,`);
  if (s.server.http) tests.push(`otwórz w przeglądarce stacji stronę ${s.server.dns ? `http://www.${s.server.domain}` : `http://${s.server.ip}`},`);
  if (s.router.forward) tests.push(`sprawdź, czy serwer WWW jest dostępny z Internetu na porcie ${s.router.forward.ext} adresu WAN rutera,`);
  tests.push('w razie potrzeby zmień ustawienia zapory na komputerach.');
  sections.push({ title: 'Sprawdź komunikację między urządzeniami:', items: tests, note: 'UWAGA: Po wykonaniu testów zgłoś przewodniczącemu ZN – przez podniesienie ręki – gotowość do przeprowadzenia testów komunikacji.' });
  return { intro, sections };
}
