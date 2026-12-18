// =====================================================================
//  Silnik symulacji sieci: L1 (okablowanie) → L2 (VLAN, przełączanie)
//  → L3 (adresacja, ARP, routing, NAT, przekierowania portów)
//  + usługi (DHCP, DNS, HTTP) + zapora ICMP hostów Windows.
//  Model jest wyliczany deterministycznie z obiektu Project.
// =====================================================================
import type { CableType, Device, DhcpPool, HostNet, Link, LinkEnd, Port, Project, WebSite } from './types';
import { isHost } from './types';
import {
  cidr,
  hostAddressProblem,
  ipToStr,
  isLoopback,
  isPrivate,
  maskToPrefix,
  networkOf,
  parseIp,
  parseIpRanges,
  parseMask,
  parseVlanList,
  sameSubnet,
} from './ip';

export interface VLink {
  id: string;
  type: CableType;
  a: LinkEnd;
  b: LinkEnd;
  virtual: boolean;
}

export interface LinkState {
  up: boolean;
  reason?: string;
}

export interface L3Iface {
  key: string;
  deviceId: string;
  name: string;
  portId: string;
  portName: string;
  tag: number | null;
  ip: number | null;
  mask: number | null;
  mac: string;
  up: boolean;
  downReason?: string;
  kind: 'host' | 'router' | 'subif' | 'cloud' | 'svi';
  source: 'static' | 'dhcp' | 'apipa' | 'none';
  gateway: number | null;
  dns: number | null;
  dns2: number | null;
  configError?: string;
  /** Konfiguracja karty hosta (dla kind = host) */
  cfg?: HostNet;
  /** Sufiks DNS połączenia (opcja DHCP 015) */
  dnsSuffix?: string;
  /** Nazwa połączenia sieciowego (hosty) */
  connName?: string;
}

export interface DhcpInfo {
  ok: boolean;
  message: string;
  serverName?: string;
  serverIp?: number;
  poolName?: string;
  leaseMinutes?: number;
  /** Opcja 015 – nazwa domeny */
  domain?: string;
  /** Adres przydzielony z rezerwacji */
  reserved?: boolean;
}

export interface WifiInfo {
  ok: boolean;
  apId?: string;
  message: string;
}

export interface Route {
  network: number;
  mask: number;
  prefix: number;
  code: 'C' | 'L' | 'S' | 'S*';
  iface: L3Iface;
  nextHop: number | null;
}

export interface InactiveRoute {
  text: string;
  reason: string;
}

export interface PathSeg {
  linkId: string;
  from: string;
  to: string;
}

export interface Learn {
  switchId: string;
  port: string;
  vlan: number;
  mac: string;
}

export interface Failure {
  kind: 'timeout' | 'unreachable' | 'general' | 'ttl' | 'refused';
  reporter?: number;
  atDevice: string;
  message: string;
  hints: string[];
}

interface NatEntry {
  routerId: string;
  orig: number;
  translated: number;
  remote: number;
}

export interface FwdCtx {
  segs: PathSeg[];
  learns: Learn[];
  hops: Array<{ deviceId: string; ip: number | null }>;
  nat: NatEntry[];
  /** Port docelowy TCP/UDP (brak = ICMP) */
  dport?: number;
}

export interface FwdResult {
  ok: boolean;
  deliveredTo?: string;
  finalSrc: number;
  finalDst: number;
  lastIngress?: L3Iface | null;
  failure?: Failure;
  ttl: number;
}

export interface PingResult {
  ok: boolean;
  srcIp: number | null;
  dst: number;
  ttl?: number;
  failure?: Failure;
  segs: PathSeg[];
  learns: Learn[];
  hops: Array<{ deviceId: string; ip: number | null }>;
  natUsed: boolean;
  /** Urządzenie, które faktycznie odebrało żądanie (po NAT/przekierowaniu) */
  deliveredTo?: string;
  /** Usługa, która przyjęła połączenie TCP */
  service?: 'http' | 'dns' | 'gui' | 'print';
  finalDst?: number;
  /** Port docelowy po przekierowaniu (DNAT) */
  finalPort?: number;
}

export interface DnsResult {
  ok: boolean;
  ip?: number;
  server?: number;
  serverName?: string;
  error?: string;
  hints: string[];
  ping?: PingResult;
  /** Nazwa kanoniczna, jeśli zapytanie przeszło przez rekordy CNAME */
  canonical?: string;
  aliases?: string[];
}

export interface HttpResult {
  ok: boolean;
  /** Kod odpowiedzi HTTP (serwer IIS) */
  status?: number;
  /** Nazwa witryny IIS, która obsłużyła żądanie */
  site?: string;
  ip?: number;
  port?: number;
  title?: string;
  body?: string;
  error?: string;
  hints: string[];
  ping?: PingResult;
}

interface Arrival {
  deviceId: string;
  portId: string;
  tag: number | null;
  segs: PathSeg[];
  learns: Array<{ switchId: string; port: string; vlan: number }>;
}

interface L2Result {
  arrivals: Arrival[];
  drops: string[];
}

const pk = (deviceId: string, portId: string) => `${deviceId}|${portId}`;
export const sviPortId = (vlan: number) => `svi:${vlan}`;
const isSviPort = (portId: string) => portId.startsWith('svi:');

/** Klasa interfejsu dla klasycznej reguły doboru skrętki */
export function mdiClass(d: Device, p?: Port): 'MDI' | 'MDI-X' {
  if (d.type === 'switch' || d.type === 'cloud') return 'MDI-X';
  if (d.type === 'soho' && p?.name.startsWith('LAN')) return 'MDI-X';
  return 'MDI';
}

export function vlanAllowed(port: Port, vlan: number): boolean {
  const set = parseVlanList(port.allowedVlans);
  return set === null || set.has(vlan);
}

/** Konfiguracja karty sieciowej hosta przypisanej do portu */
export function nicCfg(d: Device, p: Port): HostNet | undefined {
  const extra = d.nics?.find((n) => n.portId === p.id);
  if (extra) return extra;
  return isHost(d.type) ? d.net : undefined;
}

const sohoVlanName = (v: number) => (v === 1 ? 'LAN' : `VLAN${v}`);

export class NetworkModel {
  readonly project: Project;
  readonly devices = new Map<string, Device>();
  readonly ports = new Map<string, { dev: Device; port: Port }>();
  readonly links: VLink[] = [];
  readonly linkState = new Map<string, LinkState>();
  readonly adj = new Map<string, Array<{ link: VLink; peer: LinkEnd }>>();
  readonly wifi = new Map<string, WifiInfo>();
  readonly ifaces: L3Iface[] = [];
  /** Główna karta hosta */
  readonly hostIface = new Map<string, L3Iface>();
  /** DHCP dla głównej karty hosta (klucz: id urządzenia) */
  readonly dhcp = new Map<string, DhcpInfo>();
  /** DHCP dla każdej karty (klucz: L3Iface.key) */
  readonly dhcpByIface = new Map<string, DhcpInfo>();
  readonly warnings: string[] = [];
  private l2cache = new Map<string, L2Result>();

  constructor(project: Project) {
    this.project = project;
    for (const d of project.devices) {
      this.devices.set(d.id, d);
      for (const p of d.ports) this.ports.set(pk(d.id, p.id), { dev: d, port: p });
    }
    for (const l of project.links) {
      if (!this.ports.has(pk(l.a.deviceId, l.a.portId)) || !this.ports.has(pk(l.b.deviceId, l.b.portId))) continue;
      this.links.push({ ...l, virtual: false });
      this.linkState.set(l.id, this.checkCable(l));
    }
    this.buildWireless();
    for (const l of this.links) {
      this.addAdj(l.a, l, l.b);
      this.addAdj(l.b, l, l.a);
    }
    this.buildIfaces();
    this.resolveDhcp();
    this.detectConflicts();
  }

  // ------------------------------------------------------------------ L1
  private addAdj(end: LinkEnd, link: VLink, peer: LinkEnd) {
    const k = pk(end.deviceId, end.portId);
    if (!this.adj.has(k)) this.adj.set(k, []);
    this.adj.get(k)!.push({ link, peer });
  }

  dev(id: string): Device | undefined {
    return this.devices.get(id);
  }

  port(end: LinkEnd): Port | undefined {
    return this.ports.get(pk(end.deviceId, end.portId))?.port;
  }

  endLabel(end: LinkEnd): string {
    const d = this.devices.get(end.deviceId);
    const p = this.port(end);
    return `${d?.name ?? '?'}:${p?.name ?? '?'}`;
  }

  checkCable(l: Link): LinkState {
    const A = this.ports.get(pk(l.a.deviceId, l.a.portId))!;
    const B = this.ports.get(pk(l.b.deviceId, l.b.portId))!;
    if (l.type === 'fiber') {
      for (const x of [A, B])
        if (x.port.medium !== 'fiber')
          return { up: false, reason: `Port ${x.dev.name}:${x.port.name} jest portem miedzianym (RJ-45) — światłowód wymaga portów SFP` };
    } else if (l.type === 'straight' || l.type === 'crossover') {
      for (const x of [A, B])
        if (x.port.medium !== 'copper')
          return { up: false, reason: `Port ${x.dev.name}:${x.port.name} jest portem światłowodowym (SFP) — skrętka do niego nie pasuje` };
      if (!this.project.settings.autoMdix) {
        const ca = mdiClass(A.dev, A.port), cb = mdiClass(B.dev, B.port);
        if (ca === cb && l.type === 'straight')
          return { up: false, reason: `${A.dev.name} ↔ ${B.dev.name}: oba interfejsy są typu ${ca} — wymagana skrętka SKROSOWANA (crossover) lub włączony Auto-MDIX` };
        if (ca !== cb && l.type === 'crossover')
          return { up: false, reason: `${A.dev.name} (${ca}) ↔ ${B.dev.name} (${cb}): wymagana skrętka PROSTA (straight-through) lub włączony Auto-MDIX` };
      }
    }
    for (const x of [A, B]) {
      if (x.port.shutdown) return { up: false, reason: `Port ${x.dev.name}:${x.port.name} jest wyłączony administracyjnie (shutdown)` };
      const cfg = nicCfg(x.dev, x.port);
      if (cfg && cfg.enabled === false) return { up: false, reason: `Karta sieciowa „${cfg.connName ?? x.port.name}” na ${x.dev.name} jest wyłączona` };
    }
    return { up: true };
  }

  private buildWireless() {
    type ApLike = { dev: Device; ssid: string; security: 'open' | 'wpa2'; password: string; mode: 'ap' | 'bridge' };
    const aps: ApLike[] = [];
    for (const d of this.project.devices) {
      if (d.type === 'ap' && d.ap) aps.push({ dev: d, ...d.ap });
      if (d.type === 'soho' && d.soho?.wifi.enabled) aps.push({ dev: d, ssid: d.soho.wifi.ssid, security: d.soho.wifi.security, password: d.soho.wifi.password, mode: 'ap' });
    }
    const wlan = (d: Device) => d.ports.find((p) => p.medium === 'wireless');
    const ethLinked = (d: Device) => {
      const eth = d.ports.find((p) => p.name === 'eth0');
      return !!eth && this.project.links.some((l) => (l.a.deviceId === d.id && l.a.portId === eth.id) || (l.b.deviceId === d.id && l.b.portId === eth.id));
    };
    for (const c of this.project.devices) {
      if ((c.type !== 'laptop' && c.type !== 'smartphone') || !c.wifi) continue;
      const cw = wlan(c);
      if (!cw) continue;
      if (c.type === 'laptop' && ethLinked(c)) {
        this.wifi.set(c.id, { ok: false, message: 'Wi-Fi nieużywane — laptop korzysta z połączenia przewodowego eth0' });
        continue;
      }
      if (c.net?.enabled === false) {
        this.wifi.set(c.id, { ok: false, message: 'Karta sieciowa jest wyłączona' });
        continue;
      }
      const ssid = c.wifi.ssid.trim();
      if (!ssid) {
        this.wifi.set(c.id, { ok: false, message: 'Nie wybrano sieci Wi-Fi (SSID)' });
        continue;
      }
      const cands = aps.filter((a) => a.mode === 'ap' && a.ssid === ssid);
      if (!cands.length) {
        const ci = aps.find((a) => a.ssid.toLowerCase() === ssid.toLowerCase());
        this.wifi.set(c.id, {
          ok: false,
          message: ci
            ? `Nie znaleziono SSID "${ssid}" (wielkość liter ma znaczenie — ${ci.dev.name} rozgłasza "${ci.ssid}"${ci.mode === 'bridge' ? ', a ponadto pracuje w trybie Most' : ''})`
            : `Nie znaleziono sieci o SSID "${ssid}" w zasięgu`,
        });
        continue;
      }
      let info: WifiInfo = { ok: false, message: '' };
      for (const ap of cands) {
        if (ap.security === 'wpa2') {
          if (ap.password.length < 8) {
            info = { ok: false, message: `${ap.dev.name}: klucz WPA2-PSK musi mieć co najmniej 8 znaków — punkt dostępowy nie przyjmuje klientów` };
            continue;
          }
          if (c.wifi.password !== ap.password) {
            info = { ok: false, message: `Uwierzytelnianie WPA2-PSK w sieci "${ssid}" nie powiodło się — błędne hasło` };
            continue;
          }
        }
        info = { ok: true, apId: ap.dev.id, message: `Połączono z "${ssid}" (${ap.dev.name}, ${ap.security === 'wpa2' ? 'WPA2-PSK' : 'sieć otwarta'})` };
        const id = `wifi:${ap.dev.id}:${c.id}`;
        this.links.push({ id, type: 'wireless', a: { deviceId: ap.dev.id, portId: wlan(ap.dev)!.id }, b: { deviceId: c.id, portId: cw.id }, virtual: true });
        this.linkState.set(id, { up: true });
        break;
      }
      this.wifi.set(c.id, info);
    }
    // Tryb Most (WDS): dwa AP w trybie "bridge" z tym samym SSID i kluczem łączą się punkt-punkt
    const bridges = aps.filter((a) => a.dev.type === 'ap' && a.mode === 'bridge' && a.ssid.trim());
    for (let i = 0; i < bridges.length; i++)
      for (let j = i + 1; j < bridges.length; j++) {
        const A = bridges[i], B = bridges[j];
        if (A.ssid !== B.ssid || A.security !== B.security) continue;
        if (A.security === 'wpa2' && (A.password !== B.password || A.password.length < 8)) continue;
        const id = `wifi:${A.dev.id}:${B.dev.id}`;
        this.links.push({ id, type: 'wireless', a: { deviceId: A.dev.id, portId: wlan(A.dev)!.id }, b: { deviceId: B.dev.id, portId: wlan(B.dev)!.id }, virtual: true });
        this.linkState.set(id, { up: true });
      }
  }

  portUp(deviceId: string, portId: string): boolean {
    return (this.adj.get(pk(deviceId, portId)) ?? []).some((a) => this.linkState.get(a.link.id)?.up);
  }

  portDownReason(deviceId: string, portId: string): string {
    const p = this.ports.get(pk(deviceId, portId));
    if (!p) return 'brak portu';
    if (p.port.shutdown) return `port ${p.port.name} jest wyłączony (shutdown)`;
    const adj = this.adj.get(pk(deviceId, portId)) ?? [];
    if (p.port.medium === 'wireless') {
      const w = this.wifi.get(deviceId);
      return w?.message || 'brak połączenia bezprzewodowego';
    }
    if (!adj.length) return `kabel nie jest podłączony do portu ${p.port.name}`;
    return this.linkState.get(adj[0].link.id)?.reason ?? 'łącze nieaktywne';
  }

  // ------------------------------------------------------------ interfejsy L3
  hostActivePort(d: Device): Port | undefined {
    if (d.type === 'smartphone') return d.ports.find((p) => p.medium === 'wireless');
    if (d.type === 'laptop') {
      const eth = d.ports.find((p) => p.name === 'eth0');
      if (eth && (this.adj.get(pk(d.id, eth.id)) ?? []).some((a) => !a.link.virtual)) return eth;
      return d.ports.find((p) => p.medium === 'wireless');
    }
    return d.ports.find((p) => p.name === 'eth0');
  }

  private makeHostIface(d: Device, port: Port, cfg: HostNet): L3Iface {
    const enabled = cfg.enabled !== false;
    const up = enabled && this.portUp(d.id, port.id);
    let connName = cfg.connName || (port.medium === 'wireless' ? 'Wi-Fi' : 'Ethernet');
    if (d.type === 'laptop' && port.medium === 'wireless' && connName === 'Ethernet') connName = 'Wi-Fi';
    const i: L3Iface = {
      key: `${d.id}/${port.name}`,
      deviceId: d.id,
      name: port.name,
      portId: port.id,
      portName: port.name,
      tag: null,
      ip: null,
      mask: null,
      mac: port.mac,
      up,
      downReason: up ? undefined : !enabled ? `karta „${connName}” jest wyłączona (Połączenia sieciowe)` : this.portDownReason(d.id, port.id),
      kind: 'host',
      source: 'none',
      gateway: null,
      dns: null,
      dns2: null,
      cfg,
      connName,
    };
    if (cfg.mode === 'static') {
      i.source = 'static';
      i.ip = parseIp(cfg.ip);
      i.mask = parseMask(cfg.mask);
      i.gateway = parseIp(cfg.gateway);
      i.dns = parseIp(cfg.dns);
      i.dns2 = parseIp(cfg.dns2);
      const errs: string[] = [];
      if (cfg.ip && i.ip === null) errs.push(`nieprawidłowy adres IP "${cfg.ip}"`);
      if (cfg.mask && i.mask === null) errs.push(`nieprawidłowa maska "${cfg.mask}"`);
      if (i.ip !== null && i.mask === null && !cfg.mask) errs.push('brak maski podsieci');
      if (cfg.gateway && i.gateway === null) errs.push(`nieprawidłowa brama "${cfg.gateway}"`);
      if (i.ip !== null && i.mask !== null) {
        const pr = hostAddressProblem(i.ip, i.mask);
        if (pr) errs.push(pr);
      }
      if (errs.length) i.configError = errs.join('; ');
    }
    return i;
  }

  private buildIfaces() {
    for (const d of this.project.devices) {
      if (isHost(d.type) && d.net) {
        const port = this.hostActivePort(d);
        if (port) {
          const i = this.makeHostIface(d, port, d.net);
          this.ifaces.push(i);
          this.hostIface.set(d.id, i);
        }
        for (const nic of d.nics ?? []) {
          const p = d.ports.find((x) => x.id === nic.portId);
          if (p) this.ifaces.push(this.makeHostIface(d, p, nic));
        }
      } else if (d.type === 'switch' && d.sw?.mgmt && d.sw.mgmt.ip.trim()) {
        const mg = d.sw.mgmt;
        const vlanExists = d.sw.vlans.some((v) => v.id === mg.vlan);
        const member = d.ports.some((p) => !p.shutdown && this.portUp(d.id, p.id) && (p.mode === 'access' ? p.accessVlan === mg.vlan : vlanAllowed(p, mg.vlan)));
        const up = vlanExists && member;
        this.ifaces.push({
          key: `${d.id}/Vlan${mg.vlan}`,
          deviceId: d.id,
          name: `Vlan${mg.vlan}`,
          portId: sviPortId(mg.vlan),
          portName: `Vlan${mg.vlan}`,
          tag: mg.vlan,
          ip: parseIp(mg.ip),
          mask: parseMask(mg.mask),
          mac: d.ports[0]?.mac ?? '00:00:00:00:00:00',
          up,
          downReason: up
            ? undefined
            : !vlanExists
              ? `VLAN ${mg.vlan} (zarządzający) nie istnieje w bazie VLAN przełącznika`
              : `interfejs Vlan${mg.vlan} jest nieaktywny — żaden aktywny port przełącznika nie należy do VLAN ${mg.vlan}`,
          kind: 'svi',
          source: 'static',
          gateway: parseIp(mg.gateway),
          dns: null,
          dns2: null,
        });
      } else if (d.type === 'soho' && d.soho) {
        const s = d.soho;
        const base = d.ports.find((p) => p.name === 'LAN1')?.mac ?? d.ports[0].mac;
        for (const v of s.vlans) {
          this.ifaces.push({
            key: `${d.id}/${sohoVlanName(v.vlan)}`,
            deviceId: d.id,
            name: sohoVlanName(v.vlan),
            portId: sviPortId(v.vlan),
            portName: sohoVlanName(v.vlan),
            tag: v.vlan,
            ip: parseIp(v.ip),
            mask: parseMask(v.mask),
            mac: base,
            up: true,
            kind: 'svi',
            source: 'static',
            gateway: null,
            dns: null,
            dns2: null,
          });
        }
        const wan = d.ports.find((p) => p.name === 'WAN')!;
        const up = !wan.shutdown && this.portUp(d.id, wan.id);
        this.ifaces.push({
          key: `${d.id}/WAN`,
          deviceId: d.id,
          name: 'WAN',
          portId: wan.id,
          portName: 'WAN',
          tag: null,
          ip: parseIp(s.wan.ip),
          mask: parseMask(s.wan.mask),
          mac: wan.mac,
          up,
          downReason: up ? undefined : this.portDownReason(d.id, wan.id),
          kind: 'router',
          source: 'static',
          gateway: null,
          dns: null,
          dns2: null,
        });
      } else if (d.type === 'router' || d.type === 'cloud') {
        for (const p of d.ports) {
          const up = !p.shutdown && this.portUp(d.id, p.id);
          this.ifaces.push({
            key: `${d.id}/${p.name}`,
            deviceId: d.id,
            name: p.name,
            portId: p.id,
            portName: p.name,
            tag: null,
            ip: parseIp(p.ip),
            mask: parseMask(p.mask),
            mac: p.mac,
            up,
            downReason: up ? undefined : this.portDownReason(d.id, p.id),
            kind: d.type === 'cloud' ? 'cloud' : 'router',
            source: 'static',
            gateway: null,
            dns: null,
            dns2: null,
          });
        }
        for (const s of d.router?.subifs ?? []) {
          const parent = d.ports.find((p) => p.name === s.parent);
          if (!parent) continue;
          const parentUp = !parent.shutdown && this.portUp(d.id, parent.id);
          const up = parentUp && !s.shutdown;
          this.ifaces.push({
            key: `${d.id}/${s.parent}.${s.vlan}`,
            deviceId: d.id,
            name: `${s.parent}.${s.vlan}`,
            portId: parent.id,
            portName: parent.name,
            tag: s.vlan,
            ip: parseIp(s.ip),
            mask: parseMask(s.mask),
            mac: parent.mac,
            up,
            downReason: up ? undefined : s.shutdown ? 'subinterfejs wyłączony (shutdown)' : `interfejs nadrzędny ${parent.name}: ${this.portDownReason(d.id, parent.id)}`,
            kind: 'subif',
            source: 'static',
            gateway: null,
            dns: null,
            dns2: null,
          });
        }
      }
    }
  }

  ifacesOf(deviceId: string): L3Iface[] {
    return this.ifaces.filter((i) => i.deviceId === deviceId);
  }

  /** Wszystkie karty sieciowe hosta (główna jako pierwsza) */
  hostIfacesOf(deviceId: string): L3Iface[] {
    const prim = this.hostIface.get(deviceId);
    const rest = this.ifaces.filter((i) => i.deviceId === deviceId && i.kind === 'host' && i !== prim);
    return prim ? [prim, ...rest] : rest;
  }

  /** Interfejsy urządzenia końcowego L3 (host lub zarządzalny przełącznik) */
  endpointIfaces(deviceId: string): L3Iface[] {
    const d = this.devices.get(deviceId);
    if (!d) return [];
    if (d.type === 'switch') return this.ifacesOf(deviceId).filter((i) => i.kind === 'svi');
    return this.hostIfacesOf(deviceId);
  }

  findIface(deviceId: string, name: string): L3Iface | undefined {
    return this.ifaces.find((i) => i.deviceId === deviceId && i.name === name);
  }

  /** Adres "główny" urządzenia – używany np. przez narzędzie PDU */
  primaryIp(deviceId: string): number | null {
    const d = this.devices.get(deviceId);
    if (!d) return null;
    if (isHost(d.type)) {
      const all = this.hostIfacesOf(deviceId);
      return (all.find((i) => i.up && i.ip !== null) ?? all[0])?.ip ?? null;
    }
    if (d.type === 'cloud') {
      const h = d.cloud?.hosted.map((x) => parseIp(x.ip)).find((x) => x !== null);
      if (h !== undefined && h !== null) return h;
    }
    const i = this.ifacesOf(deviceId).find((x) => x.up && x.ip !== null) ?? this.ifacesOf(deviceId).find((x) => x.ip !== null);
    return i?.ip ?? null;
  }

  // ------------------------------------------------------------------ L2
  private switchIngress(dev: Device, port: Port, tag: number | null): { vlan: number } | { drop: string } {
    const hasVlan = (v: number) => (dev.sw?.vlans ?? []).some((x) => x.id === v);
    if (port.mode === 'access') {
      if (tag !== null)
        return { drop: `${dev.name}:${port.name} jest portem ACCESS — odrzuca ramki z tagiem 802.1Q (VLAN ${tag}). Port do rutera/przełącznika powinien być w trybie TRUNK` };
      if (!hasVlan(port.accessVlan))
        return { drop: `VLAN ${port.accessVlan} przypisany do ${dev.name}:${port.name} nie istnieje w bazie VLAN przełącznika — utwórz go` };
      return { vlan: port.accessVlan };
    }
    const vlan = tag ?? port.nativeVlan;
    if (!vlanAllowed(port, vlan)) return { drop: `VLAN ${vlan} nie jest dozwolony na trunku ${dev.name}:${port.name} (allowed: ${port.allowedVlans})` };
    if (!hasVlan(vlan)) return { drop: `VLAN ${vlan} nie istnieje w bazie VLAN przełącznika ${dev.name}` };
    return { vlan };
  }

  private switchEgress(dev: Device, port: Port, vlan: number): { tag: number | null } | { drop: string } {
    if (port.mode === 'access') {
      if (port.accessVlan === vlan) return { tag: null };
      return { drop: `${dev.name}:${port.name} należy do VLAN ${port.accessVlan}, a ramka podróżuje w VLAN ${vlan} — hosty w różnych VLAN-ach nie komunikują się bez routera` };
    }
    if (!vlanAllowed(port, vlan)) return { drop: `VLAN ${vlan} nie jest dozwolony na trunku ${dev.name}:${port.name}` };
    return { tag: vlan === port.nativeVlan ? null : vlan };
  }

  /** Członkostwo portu rutera SOHO w VLAN-ie */
  sohoMode(dev: Device, portName: string, vlan: number): 'U' | 'T' | '-' {
    const s = dev.soho!;
    if (portName === 'wlan0') return s.wifi.enabled && s.wifi.vlan === vlan ? 'U' : '-';
    return s.vlans.find((v) => v.vlan === vlan)?.ports[portName] ?? '-';
  }

  private sohoIngress(dev: Device, port: Port, tag: number | null): { vlan: number } | { drop: string } {
    const s = dev.soho!;
    if (tag === null) {
      const pv = s.vlans.find((v) => this.sohoMode(dev, port.name, v.vlan) === 'U');
      if (!pv) return { drop: `Port ${port.name} rutera ${dev.name} nie jest członkiem nietagowanym (untagged) żadnego VLAN-u — ramki bez tagu są odrzucane` };
      return { vlan: pv.vlan };
    }
    if (this.sohoMode(dev, port.name, tag) === 'T') return { vlan: tag };
    return { drop: `Port ${port.name} rutera ${dev.name} odrzuca ramki z tagiem VLAN ${tag} — nie jest tagowanym (tagged) członkiem VLAN ${tag}` };
  }

  private sohoEgress(dev: Device, port: Port, vlan: number): { tag: number | null } | { drop: string } {
    const m = this.sohoMode(dev, port.name, vlan);
    if (m === 'U') return { tag: null };
    if (m === 'T') return { tag: vlan };
    return { drop: `Port ${port.name} rutera ${dev.name} nie należy do VLAN ${vlan}` };
  }

  /** Czy port urządzenia przełącza ramki (switch, porty LAN/Wi-Fi rutera SOHO) */
  private bridged(dev: Device, port: Port): boolean {
    return dev.type === 'switch' || (dev.type === 'soho' && port.name !== 'WAN');
  }

  private bridgeIngress(dev: Device, port: Port, tag: number | null) {
    return dev.type === 'soho' ? this.sohoIngress(dev, port, tag) : this.switchIngress(dev, port, tag);
  }

  private bridgeEgress(dev: Device, port: Port, vlan: number) {
    return dev.type === 'soho' ? this.sohoEgress(dev, port, vlan) : this.switchEgress(dev, port, vlan);
  }

  private sviOf(deviceId: string, vlan: number): L3Iface | undefined {
    return this.ifaces.find((i) => i.kind === 'svi' && i.deviceId === deviceId && i.tag === vlan);
  }

  /** Rozgłoszenie ramki z danego portu – zwraca wszystkie urządzenia końcowe (L3), do których ramka dotrze. */
  l2Reach(deviceId: string, portId: string, tag: number | null): L2Result {
    const key = `${deviceId}|${portId}|${tag}`;
    const cached = this.l2cache.get(key);
    if (cached) return cached;
    const arrivals: Arrival[] = [];
    const drops: string[] = [];
    const visited = new Set<string>();
    type Q = { end: LinkEnd; linkId: string; tag: number | null; segs: PathSeg[]; learns: Arrival['learns'] };
    const queue: Q[] = [];
    const emit = (from: LinkEnd, t: number | null, segs: PathSeg[], learns: Arrival['learns'], exceptLink?: string) => {
      for (const a of this.adj.get(pk(from.deviceId, from.portId)) ?? []) {
        if (a.link.id === exceptLink) continue;
        if (!this.linkState.get(a.link.id)?.up) continue;
        const vk = `${a.link.id}>${a.peer.deviceId}>${a.peer.portId}>${t}`;
        if (visited.has(vk)) continue;
        visited.add(vk);
        queue.push({ end: a.peer, linkId: a.link.id, tag: t, segs: [...segs, { linkId: a.link.id, from: from.deviceId, to: a.peer.deviceId }], learns });
      }
    };
    const flood = (dev: Device, exceptPortId: string | null, vlan: number, segs: PathSeg[], learns: Arrival['learns']) => {
      for (const out of dev.ports) {
        if (out.id === exceptPortId || out.shutdown || !this.bridged(dev, out)) continue;
        const eg = this.bridgeEgress(dev, out, vlan);
        if ('drop' in eg) continue;
        emit({ deviceId: dev.id, portId: out.id }, eg.tag, segs, learns);
      }
    };
    if (isSviPort(portId)) {
      // Ramka wysyłana przez interfejs VLAN urządzenia (SVI)
      flood(this.devices.get(deviceId)!, null, tag ?? 1, [], []);
    } else emit({ deviceId, portId }, tag, [], []);
    while (queue.length) {
      const q = queue.shift()!;
      const dev = this.devices.get(q.end.deviceId)!;
      const port = this.port(q.end)!;
      if (this.bridged(dev, port)) {
        const ing = this.bridgeIngress(dev, port, q.tag);
        if ('drop' in ing) {
          drops.push(ing.drop);
          continue;
        }
        const learns = dev.type === 'switch' ? [...q.learns, { switchId: dev.id, port: port.name, vlan: ing.vlan }] : q.learns;
        const svi = this.sviOf(dev.id, ing.vlan);
        if (svi && !(dev.id === deviceId && isSviPort(portId))) arrivals.push({ deviceId: dev.id, portId: svi.portId, tag: ing.vlan, segs: q.segs, learns });
        flood(dev, port.id, ing.vlan, q.segs, learns);
      } else if (dev.type === 'ap') {
        // AP działa jak most L2 pomiędzy eth0 a klientami bezprzewodowymi
        for (const out of dev.ports) emit({ deviceId: dev.id, portId: out.id }, q.tag, q.segs, q.learns, q.linkId);
      } else {
        arrivals.push({ deviceId: dev.id, portId: port.id, tag: q.tag, segs: q.segs, learns: q.learns });
      }
    }
    const res = { arrivals, drops };
    this.l2cache.set(key, res);
    return res;
  }

  /** Interfejsy L3 osiągalne w tej samej domenie rozgłoszeniowej (L2) co dany interfejs. */
  l2Neighbors(i: L3Iface): Array<{ iface: L3Iface; arrival: Arrival }> {
    if (!i.up) return [];
    const out: Array<{ iface: L3Iface; arrival: Arrival }> = [];
    for (const a of this.l2Reach(i.deviceId, i.portId, i.tag).arrivals) {
      const t = this.ifaces.find((x) => x.deviceId === a.deviceId && x.portId === a.portId && x.tag === a.tag && x.up);
      if (t && t !== i) out.push({ iface: t, arrival: a });
    }
    return out;
  }

  // ------------------------------------------------------------------ DHCP
  private dhcpServers(): Array<{ iface: L3Iface; pool: DhcpPool; name: string; dns2?: string; lease?: number }> {
    const out: Array<{ iface: L3Iface; pool: DhcpPool; name: string; dns2?: string; lease?: number }> = [];
    for (const d of this.project.devices) {
      if (d.type === 'server' && d.services?.dhcp.enabled) {
        const i = this.hostIface.get(d.id);
        if (i && i.source === 'static') out.push({ iface: i, pool: d.services.dhcp.pool, name: d.name });
      }
      if (d.type === 'router')
        for (const pool of d.router?.dhcpPools ?? []) {
          if (!pool.enabled) continue;
          const i = this.findIface(d.id, pool.iface);
          if (i) out.push({ iface: i, pool, name: d.name });
        }
      if (d.type === 'soho')
        for (const v of d.soho?.vlans ?? []) {
          if (!v.dhcp.enabled) continue;
          const i = this.sviOf(d.id, v.vlan);
          if (!i) continue;
          out.push({
            iface: i,
            name: d.name,
            dns2: v.dhcp.dns2,
            lease: v.dhcp.leaseMinutes,
            pool: { id: v.id, name: sohoVlanName(v.vlan), iface: i.name, enabled: true, start: v.dhcp.start, end: v.dhcp.end, mask: v.mask, gateway: v.dhcp.gateway, dns: v.dhcp.dns1, excluded: '' },
          });
        }
    }
    return out;
  }

  private resolveDhcp() {
    const used = new Set<number>();
    for (const i of this.ifaces) if (i.ip !== null) used.add(i.ip);
    const servers = this.dhcpServers();
    const normMac = (m: string) => m.trim().toLowerCase().replace(/-/g, ':');
    // adresy zarezerwowane nie trafiają do przydziału dynamicznego
    const reservedIps = new Set<number>();
    for (const sv of servers) for (const r of sv.pool.reservations ?? []) {
      const a = parseIp(r.ip);
      if (a !== null) reservedIps.add(a);
    }
    const clients = this.ifaces.filter((i) => i.kind === 'host' && i.cfg?.mode === 'dhcp');
    for (const i of clients) {
      const primary = this.hostIface.get(i.deviceId) === i;
      const setInfo = (info: DhcpInfo) => {
        this.dhcpByIface.set(i.key, info);
        if (primary) this.dhcp.set(i.deviceId, info);
      };
      i.source = 'dhcp';
      if (!i.up) {
        setInfo({ ok: false, message: `Brak łącza — ${i.downReason}` });
        continue;
      }
      if (i.cfg?.released) {
        setInfo({ ok: false, message: 'Dzierżawa zwolniona poleceniem ipconfig /release — wpisz ipconfig /renew, aby pobrać adres ponownie' });
        continue;
      }
      const reach = this.l2Neighbors(i);
      const found = servers.filter((s) => reach.some((r) => r.iface === s.iface));
      if (!found.length) {
        const mac = i.mac.split(':').map((h) => parseInt(h, 16));
        i.ip = ((169 << 24) | (254 << 16) | (((mac[4] % 254) + 1) << 8) | ((mac[5] % 253) + 1)) >>> 0;
        i.mask = 0xffff0000;
        i.source = 'apipa';
        setInfo({
          ok: false,
          message: servers.length
            ? 'Brak odpowiedzi serwera DHCP w tej domenie rozgłoszeniowej (inny VLAN/segment lub brak łącza do serwera) — przydzielono adres APIPA 169.254.x.x'
            : 'W sieci nie działa żaden serwer DHCP — przydzielono adres APIPA 169.254.x.x',
        });
        continue;
      }
      let lastErr = '';
      let done = false;
      for (const s of found) {
        const p = s.pool;
        const start = parseIp(p.start), end = parseIp(p.end), mask = parseMask(p.mask);
        if (start === null || end === null || mask === null || start > end) {
          lastErr = `${s.name}: pula DHCP "${p.name}" jest źle skonfigurowana (zakres początek/koniec/maska)`;
          continue;
        }
        if (s.iface.ip === null || s.iface.mask === null) {
          lastErr = `${s.name}: interfejs serwera DHCP ${s.iface.name} nie ma adresu IP`;
          continue;
        }
        if (!sameSubnet(start, s.iface.ip, s.iface.mask) || !sameSubnet(end, s.iface.ip, s.iface.mask)) {
          lastErr = `${s.name}: pula ${p.start}–${p.end} nie należy do podsieci interfejsu ${s.iface.name} (${cidr(s.iface.ip, s.iface.mask)})`;
          continue;
        }
        const excl = parseIpRanges(p.excluded);
        const gw = parseIp(p.gateway);
        let got: number | null = null;
        let reserved = false;
        const res = (p.reservations ?? []).find((r) => normMac(r.mac) === normMac(i.mac));
        if (res) {
          const a = parseIp(res.ip);
          if (a === null || !sameSubnet(a, s.iface.ip, s.iface.mask)) {
            lastErr = `${s.name}: rezerwacja „${res.name || res.mac}” ma adres ${res.ip || '—'} spoza podsieci zakresu ${cidr(s.iface.ip, s.iface.mask)}`;
            continue;
          }
          if (used.has(a)) {
            lastErr = `${s.name}: zarezerwowany adres ${res.ip} jest już używany przez inne urządzenie (konflikt adresów)`;
            continue;
          }
          got = a;
          reserved = true;
        }
        for (let a = start; got === null && a <= end && a - start < 65536; a++) {
          if (used.has(a) || a === gw || reservedIps.has(a)) continue;
          if (excl.some(([x, y]) => a >= x && a <= y)) continue;
          if (hostAddressProblem(a, mask)) continue;
          got = a;
          break;
        }
        if (got === null) {
          lastErr = `${s.name}: pula DHCP "${p.name}" jest wyczerpana`;
          continue;
        }
        used.add(got);
        i.ip = got;
        i.mask = mask;
        i.gateway = gw;
        i.dns = parseIp(p.dns);
        i.dns2 = parseIp(s.dns2);
        if (p.domain?.trim()) i.dnsSuffix = p.domain.trim().toLowerCase();
        setInfo({
          ok: true,
          message: reserved ? `Adres ${ipToStr(got)} z rezerwacji (MAC ${i.mac}) na serwerze ${s.name}` : `Adres ${ipToStr(got)} z puli "${p.name}" serwera ${s.name}`,
          serverName: s.name,
          serverIp: s.iface.ip,
          poolName: p.name,
          leaseMinutes: s.lease ?? p.leaseMinutes ?? 480,
          domain: p.domain?.trim() || undefined,
          reserved,
        });
        done = true;
        break;
      }
      if (!done) setInfo({ ok: false, message: lastErr });
    }
  }

  private detectConflicts() {
    const seen = new Map<number, L3Iface>();
    for (const i of this.ifaces) {
      if (i.ip === null || i.source === 'apipa') continue;
      const o = seen.get(i.ip);
      if (o && o.deviceId !== i.deviceId) {
        this.warnings.push(`Konflikt adresów IP: ${ipToStr(i.ip)} używa ${this.devices.get(o.deviceId)?.name} i ${this.devices.get(i.deviceId)?.name}`);
      } else seen.set(i.ip, i);
    }
  }

  // ---------------------------------------------------------------- routing
  routingTable(deviceId: string): { routes: Route[]; inactive: InactiveRoute[] } {
    const d = this.devices.get(deviceId);
    const routes: Route[] = [];
    const inactive: InactiveRoute[] = [];
    if (!d) return { routes, inactive };
    for (const i of this.ifacesOf(deviceId)) {
      if (!i.up || i.ip === null || i.mask === null) continue;
      routes.push({ network: networkOf(i.ip, i.mask), mask: i.mask, prefix: maskToPrefix(i.mask)!, code: 'C', iface: i, nextHop: null });
      routes.push({ network: i.ip, mask: 0xffffffff, prefix: 32, code: 'L', iface: i, nextHop: null });
    }
    const connected = routes.filter((r) => r.code === 'C');
    const statics =
      d.type === 'soho'
        ? d.soho?.wan.gateway.trim()
          ? [{ id: 'wan-gw', network: '0.0.0.0', mask: '0.0.0.0', nextHop: d.soho.wan.gateway.trim() }]
          : []
        : (d.router?.routes ?? []);
    for (const s of statics) {
      const net = parseIp(s.network), mask = parseMask(s.mask), nh = parseIp(s.nextHop);
      const text = `${s.network} ${s.mask} via ${s.nextHop}`;
      if (net === null || mask === null || nh === null) {
        inactive.push({ text, reason: 'nieprawidłowy zapis trasy' });
        continue;
      }
      if (networkOf(net, mask) !== net) {
        inactive.push({ text, reason: `adres ${s.network} nie jest adresem sieci dla maski ${s.mask} (powinno być ${ipToStr(networkOf(net, mask))})` });
        continue;
      }
      const via = connected.find((c) => sameSubnet(c.network, nh, c.mask));
      if (!via) {
        inactive.push({ text, reason: `następny skok ${s.nextHop} nie leży w żadnej bezpośrednio podłączonej (aktywnej) sieci` });
        continue;
      }
      routes.push({ network: net, mask, prefix: maskToPrefix(mask)!, code: mask === 0 ? 'S*' : 'S', iface: via.iface, nextHop: nh });
    }
    return { routes, inactive };
  }

  lookupRoute(deviceId: string, dst: number): Route | null {
    let best: Route | null = null;
    for (const r of this.routingTable(deviceId).routes) {
      if (r.code === 'L') continue;
      if (networkOf(dst, r.mask) !== r.network) continue;
      if (!best || r.prefix > best.prefix) best = r;
    }
    return best;
  }

  owns(deviceId: string, ip: number): boolean {
    const d = this.devices.get(deviceId);
    if (!d) return false;
    if (d.type === 'cloud' && d.cloud?.hosted.some((h) => parseIp(h.ip) === ip)) return true;
    return this.ifacesOf(deviceId).some((i) => i.up && i.ip === ip);
  }

  private natOutside(d: Device): string | null {
    if (d.type === 'soho') return 'WAN';
    if (d.type === 'router' && d.router?.nat.enabled) return d.router.nat.outside;
    return null;
  }

  /** Czy zapora hosta blokuje ICMP Echo (ping) */
  icmpBlocked(deviceId: string): boolean {
    const d = this.devices.get(deviceId);
    return !!d && (d.type === 'pc' || d.type === 'laptop' || d.type === 'server') && !!d.firewall && !d.firewall.icmpEcho;
  }

  // ------------------------------------------------------------- ARP + diag
  private arp(egress: L3Iface, nh: number): { ok: true; iface: L3Iface; arrival: Arrival } | { ok: false; hints: string[] } {
    if (!egress.up) return { ok: false, hints: [`Interfejs ${egress.name} jest nieaktywny: ${egress.downReason}`] };
    const n = this.l2Neighbors(egress).find((x) => x.iface.ip === nh);
    if (n) return { ok: true, iface: n.iface, arrival: n.arrival };
    return { ok: false, hints: this.diagnoseArp(egress, nh) };
  }

  /** Inspektor: tłumaczy, dlaczego ramka nie dotarła do adresu nh. */
  diagnoseArp(egress: L3Iface, nh: number): string[] {
    const owners = this.ifaces.filter((i) => i.ip === nh);
    const src = this.devices.get(egress.deviceId)!.name;
    if (!owners.length) return [`ARP: żadne urządzenie w topologii nie posiada adresu ${ipToStr(nh)}.`];
    const owner = owners.find((o) => o.up) ?? owners[0];
    const oname = this.devices.get(owner.deviceId)!.name;
    if (!owner.up) return [`Adres ${ipToStr(nh)} ma ${oname}:${owner.name}, ale interfejs jest nieaktywny — ${owner.downReason}.`];
    const ownerSvi = owner.kind === 'svi';
    type Item = { link: VLink; from: LinkEnd; to: LinkEnd };
    type Q = { end: LinkEnd; path: Item[] };
    const visited = new Set<string>();
    const queue: Q[] = [];
    const push = (from: LinkEnd, path: Item[], except?: string) => {
      for (const a of this.adj.get(pk(from.deviceId, from.portId)) ?? []) {
        if (a.link.id === except) continue;
        const vk = `${a.link.id}>${a.peer.deviceId}`;
        if (visited.has(vk)) continue;
        visited.add(vk);
        queue.push({ end: a.peer, path: [...path, { link: a.link, from, to: a.peer }] });
      }
    };
    if (isSviPort(egress.portId)) {
      const d = this.devices.get(egress.deviceId)!;
      for (const p of d.ports) if (this.bridged(d, p)) push({ deviceId: d.id, portId: p.id }, []);
    } else push({ deviceId: egress.deviceId, portId: egress.portId }, []);
    let found: Item[] | null = null;
    while (queue.length && !found) {
      const q = queue.shift()!;
      const d = this.devices.get(q.end.deviceId)!;
      const port = this.port(q.end)!;
      if (q.end.deviceId === owner.deviceId && (ownerSvi ? this.bridged(d, port) : q.end.portId === owner.portId)) {
        found = q.path;
        break;
      }
      if (this.bridged(d, port) || d.type === 'ap')
        for (const p of d.ports) if (d.type === 'ap' || this.bridged(d, p)) push({ deviceId: d.id, portId: p.id }, q.path, q.path[q.path.length - 1].link.id);
    }
    if (!found)
      return [`Brak fizycznej ścieżki L2 między ${src} a ${oname} (${ipToStr(nh)}) — urządzenia nie są w tym samym segmencie sieci (sprawdź okablowanie lub użyj rutera/bramy).`];
    for (const it of found) {
      const st = this.linkState.get(it.link.id);
      if (!st?.up) return [`Łącze ${this.endLabel(it.from)} ↔ ${this.endLabel(it.to)} jest nieaktywne: ${st?.reason}.`];
    }
    // Subinterfejs rutera (802.1Q) za portem ACCESS przełącznika – typowy błąd Router-on-a-Stick
    const lastHop = found[found.length - 1];
    const lastDev = this.devices.get(lastHop.from.deviceId)!;
    const lastPort = this.port(lastHop.from)!;
    if (owner.kind === 'subif' && lastDev.type === 'switch' && lastPort.mode === 'access')
      return [`Port ${lastDev.name}:${lastPort.name} prowadzący do ${oname} jest w trybie ACCESS — dla subinterfejsów 802.1Q (${owner.name}) musi pracować jako TRUNK.`];
    let tag = isSviPort(egress.portId) ? null : egress.tag;
    if (isSviPort(egress.portId)) {
      const d = this.devices.get(egress.deviceId)!;
      const eg = this.bridgeEgress(d, this.port(found[0].from)!, egress.tag!);
      if ('drop' in eg) return [eg.drop + '.'];
      tag = eg.tag;
    }
    for (let k = 0; k < found.length; k++) {
      const it = found[k];
      const d = this.devices.get(it.to.deviceId)!;
      const port = this.port(it.to)!;
      if (!this.bridged(d, port)) continue;
      const ing = this.bridgeIngress(d, port, tag);
      if ('drop' in ing) return [ing.drop + '.'];
      const next = found[k + 1];
      if (!next) {
        if (ownerSvi && ing.vlan !== owner.tag)
          return [`Adres ${ipToStr(nh)} (${oname}, interfejs ${owner.name}) należy do VLAN ${owner.tag}, a ramka dociera do ${oname}:${port.name} w VLAN ${ing.vlan} — sprawdź VLAN zarządzający / przypisanie portu.`];
        break;
      }
      const eg = this.bridgeEgress(d, this.port(next.from)!, ing.vlan);
      if ('drop' in eg) return [eg.drop + '.'];
      tag = eg.tag;
    }
    if (!ownerSvi && tag !== owner.tag) {
      if (owner.tag === null)
        return [`Ramka dociera do ${oname}:${owner.name} z tagiem VLAN ${tag} — urządzenie końcowe oczekuje ramek nietagowanych (port przełącznika powinien być ACCESS).`];
      return [
        `Ramka dociera do ${oname}:${owner.portName} ${tag === null ? 'bez tagu 802.1Q' : `z tagiem VLAN ${tag}`}, a subinterfejs ${owner.name} obsługuje VLAN ${owner.tag} — port przełącznika do rutera musi być TRUNK przepuszczający ten VLAN.`,
      ];
    }
    return [`Ramka nie dotarła do ${oname} (${ipToStr(nh)}).`];
  }

  // ---------------------------------------------------------- przekazywanie
  private fail(kind: Failure['kind'], atDevice: string, message: string, hints: string[] = [], reporter?: number): Failure {
    return { kind, atDevice, message, hints, reporter };
  }

  /** Wybór karty wyjściowej urządzenia końcowego (host / przełącznik) */
  endpointEgress(deviceId: string, dst: number): { iface: L3Iface; nh: number } | null {
    const usable = this.endpointIfaces(deviceId).filter((i) => i.up && i.ip !== null && i.mask !== null);
    const direct = usable.find((i) => sameSubnet(i.ip!, dst, i.mask!));
    if (direct) return { iface: direct, nh: dst };
    const gw = usable.find((i) => i.gateway !== null);
    if (gw) return { iface: gw, nh: gw.gateway! };
    return null;
  }

  forward(startId: string, src: number, dst: number, ctx: FwdCtx, ttl: number): FwdResult {
    let devId = startId;
    let ingress: L3Iface | null = null;
    const res = (r: Omit<FwdResult, 'finalSrc' | 'finalDst' | 'ttl'>): FwdResult => ({ ...r, finalSrc: src, finalDst: dst, ttl, lastIngress: ingress });
    for (let step = 0; step < 64; step++) {
      const d = this.devices.get(devId)!;
      // NAT – translacja zwrotna / przekierowanie portów na interfejsie zewnętrznym
      const natOut = this.natOutside(d);
      if (natOut && ingress && ingress.portName === natOut) {
        const e = ctx.nat.find((n) => n.routerId === d.id && n.translated === dst && n.remote === src);
        if (e) dst = e.orig;
        else if (d.type === 'soho' && ctx.dport !== undefined && dst === ingress.ip) {
          const s = d.soho!;
          const rule = s.forwards.find((f) => f.enabled && f.extPort === ctx.dport && parseIp(f.intIp) !== null);
          if (rule) {
            dst = parseIp(rule.intIp)!;
            ctx.dport = rule.intPort;
          } else if (s.dmz.enabled && parseIp(s.dmz.ip) !== null) dst = parseIp(s.dmz.ip)!;
        }
      }
      if (this.owns(devId, dst)) return res({ ok: true, deliveredTo: devId });

      let egress: L3Iface;
      let nh: number;
      if (isHost(d.type) || d.type === 'switch') {
        if (ingress)
          return res({
            ok: false,
            failure: this.fail('timeout', devId, `${d.name} otrzymał pakiet do ${ipToStr(dst)}, ale ${d.type === 'switch' ? 'przełącznik L2' : 'host'} nie przekazuje pakietów (nie jest ruterem).`, [
              'Sprawdź, czy brama domyślna wskazuje na ruter, a nie na inne urządzenie.',
            ]),
          });
        const list = this.endpointIfaces(devId);
        const prim = list[0];
        if (!prim)
          return res({ ok: false, failure: this.fail('general', devId, d.type === 'switch' ? `${d.name}: przełącznik nie ma adresu IP zarządzania.` : `${d.name}: brak karty sieciowej.`) });
        const usable = list.filter((i) => i.up && i.ip !== null && i.mask !== null);
        if (!usable.length) {
          if (!prim.up) return res({ ok: false, failure: this.fail('general', devId, `${d.name}: interfejs ${prim.connName ?? prim.name} nie ma łącza — ${prim.downReason}.`) });
          const dh = this.dhcp.get(devId);
          return res({
            ok: false,
            failure: this.fail('general', devId, `${d.name}: interfejs nie ma poprawnie skonfigurowanego adresu IP/maski.`, [prim.configError ?? (dh ? `DHCP: ${dh.message}` : 'Ustaw adres IP i maskę lub włącz DHCP.')]),
          });
        }
        const sel = this.endpointEgress(devId, dst);
        if (!sel) {
          const i = usable[0];
          const hints = [`${d.name} (${cidr(i.ip!, i.mask!)}) wysyła do ${ipToStr(dst)} spoza swojej podsieci, a nie ma ustawionej bramy domyślnej${d.type === 'switch' ? ' (ip default-gateway)' : ''}.`];
          const peer = this.l2Neighbors(i).find((n) => n.iface.ip === dst);
          if (peer && peer.iface.mask !== null)
            hints.push(
              `Host docelowy jest w tym samym segmencie L2, ale w innej podsieci (${cidr(i.ip!, i.mask!)} vs ${cidr(peer.iface.ip!, peer.iface.mask)}) — popraw adres IP lub maskę podsieci${i.mask !== peer.iface.mask ? ' (maski są różne!)' : ''}.`,
            );
          return res({ ok: false, failure: this.fail('general', devId, 'Brak bramy domyślnej', hints) });
        }
        if (sel.nh !== dst && !sameSubnet(sel.nh, sel.iface.ip!, sel.iface.mask!))
          return res({ ok: false, failure: this.fail('general', devId, 'Brama domyślna spoza podsieci', [`Brama ${ipToStr(sel.nh)} nie należy do podsieci ${cidr(sel.iface.ip!, sel.iface.mask!)} urządzenia ${d.name}.`]) });
        egress = sel.iface;
        nh = sel.nh;
      } else if (d.type === 'router' || d.type === 'cloud' || d.type === 'soho') {
        if (d.type === 'cloud' && ingress && isPrivate(src))
          return res({
            ok: false,
            failure: this.fail('timeout', devId, `ISP (${d.name}) odrzucił pakiet ze źródłowym adresem prywatnym ${ipToStr(src)}.`, [
              'Adresy prywatne (RFC 1918) nie są routowane w Internecie — włącz NAT (maskaradę) na interfejsie WAN rutera brzegowego.',
            ]),
          });
        if (ingress) {
          ttl--;
          ctx.hops.push({ deviceId: devId, ip: ingress.ip });
          if (ttl <= 0) return res({ ok: false, failure: this.fail('ttl', devId, 'TTL wygasł podczas przesyłania (pętla routingu?)', [], ingress.ip ?? undefined) });
        }
        const r = this.lookupRoute(devId, dst);
        if (!r) {
          const hints =
            d.type === 'cloud'
              ? [isPrivate(dst) ? `Internet nie zna trasy do adresu prywatnego ${ipToStr(dst)} — odpowiedź nie wróci bez NAT na ruterze brzegowym.` : `Adres ${ipToStr(dst)} nie istnieje w symulowanym Internecie.`]
              : d.type === 'soho'
                ? [`${d.name} nie ma trasy do ${ipToStr(dst)} — ustaw adres i bramę domyślną WAN (zakładka „Sieć / WAN”).`]
                : [`${d.name} nie ma trasy do ${ipToStr(dst)} — dodaj trasę statyczną lub domyślną (0.0.0.0/0) albo skonfiguruj interfejs w tej sieci.`];
          return res({ ok: false, failure: this.fail('unreachable', devId, `${d.name}: sieć docelowa jest nieosiągalna`, hints, ingress?.ip ?? undefined) });
        }
        egress = r.iface;
        nh = r.nextHop ?? dst;
        if (d.type === 'soho' && ingress?.kind === 'svi' && egress.kind === 'svi' && ingress.key !== egress.key && !d.soho!.interVlanRouting)
          return res({
            ok: false,
            failure: this.fail('unreachable', devId, `${d.name}: routing między VLAN-ami jest wyłączony`, [
              `Pakiet z ${ingress.name} do ${egress.name} został odrzucony — włącz opcję „Routing między VLAN” w zakładce VLAN rutera.`,
            ], ingress.ip ?? undefined),
          });
        if (src === 0) src = egress.ip ?? 0;
        if (natOut && egress.portName === natOut && ingress && ingress.portName !== natOut && egress.ip !== null && src !== egress.ip) {
          ctx.nat.push({ routerId: d.id, orig: src, translated: egress.ip, remote: dst });
          src = egress.ip;
        }
      } else {
        return res({ ok: false, failure: this.fail('general', devId, `${d.name} nie jest urządzeniem warstwy 3.`) });
      }
      const a = this.arp(egress, nh);
      if (!a.ok) {
        const isGw = (isHost(d.type) || d.type === 'switch') && nh !== dst;
        return res({
          ok: false,
          failure: this.fail(
            'timeout',
            devId,
            isGw ? `${d.name}: brama domyślna ${ipToStr(nh)} nie odpowiada (ARP)` : `${d.name}: brak odpowiedzi ARP od ${ipToStr(nh)}`,
            a.hints,
            !isHost(d.type) && d.type !== 'switch' ? (ingress?.ip ?? undefined) : undefined,
          ),
        });
      }
      ctx.segs.push(...a.arrival.segs);
      for (const l of a.arrival.learns) ctx.learns.push({ ...l, mac: egress.mac });
      devId = a.iface.deviceId;
      ingress = a.iface;
    }
    return res({ ok: false, failure: this.fail('ttl', devId, 'Przekroczono maksymalną liczbę skoków (pętla routingu)') });
  }

  sourceIp(deviceId: string, dst: number): number | null {
    const d = this.devices.get(deviceId);
    if (!d) return null;
    if (isHost(d.type) || d.type === 'switch') {
      const sel = this.endpointEgress(deviceId, dst);
      return sel?.iface.ip ?? this.endpointIfaces(deviceId)[0]?.ip ?? null;
    }
    const r = this.lookupRoute(deviceId, dst);
    return r?.iface.ip ?? 0;
  }

  initialTtl(deviceId: string): number {
    const t = this.devices.get(deviceId)?.type;
    return t === 'router' || t === 'switch' ? 255 : t === 'cloud' || t === 'soho' ? 64 : 128;
  }

  /** Usługa nasłuchująca na porcie TCP/UDP urządzenia */
  private listening(devId: string, dst: number, port: number, viaWan: boolean): PingResult['service'] | null {
    const d = this.devices.get(devId);
    if (!d) return null;
    if (d.type === 'server' && d.services) {
      if (d.services.http.enabled && sitesOf(d).some((w) => siteBinds(w, dst, port))) return 'http';
      if (d.services.dns.enabled && port === 53) return 'dns';
    }
    if (d.type === 'printer') {
      if (port === 9100 || port === 631) return 'print';
      if (port === 80) return 'http';
    }
    if (d.type === 'cloud') {
      const h = d.cloud?.hosted.find((x) => parseIp(x.ip) === dst);
      if (h?.http && port === 80) return 'http';
      if (h?.dns && port === 53) return 'dns';
    }
    if (d.type === 'soho' && !viaWan) {
      if (port === 80) return 'gui';
      if (port === 53) return 'dns';
    }
    return null;
  }

  /** Usługa na porcie niezależnie od adresu docelowego (localhost/127.0.0.1) */
  private listeningAny(devId: string, port: number): PingResult['service'] | null {
    const d = this.devices.get(devId);
    if (d?.type === 'server' && d.services) {
      if (d.services.http.enabled && sitesOf(d).some((w) => w.enabled && w.port === port)) return 'http';
      if (d.services.dns.enabled && port === 53) return 'dns';
    }
    return null;
  }

  private refusedHints(devId: string, port: number, viaWan: boolean): string[] {
    const d = this.devices.get(devId)!;
    if (d.type === 'soho' && viaWan) return [`Na ruterze ${d.name} brak reguły przekierowania portu ${port} (zakładka „Przekierowania”) i wyłączona strefa DMZ.`];
    if (d.type === 'server' && d.services?.http.enabled && port !== 53) {
      const b = sitesOf(d).filter((w) => w.enabled).map((w) => `${w.ip === '*' ? '*' : w.ip}:${w.port}`);
      return [b.length ? `Witryny IIS na ${d.name} mają powiązania ${b.join(', ')}, a połączenie przyszło na port ${port} — sprawdź powiązania witryny (adres IP i port).` : `Na ${d.name} nie ma uruchomionej żadnej witryny IIS.`];
    }
    if (d.type === 'printer') return [`Drukarka ${d.name} przyjmuje wydruki na porcie 9100 (RAW) lub 631 (IPP).`];
    if (port === 53) return [`Na ${d.name} nie działa usługa DNS.`];
    if (port === 80 || port === 8080) return [`Na ${d.name} nie działa serwer HTTP (lub nasłuchuje na innym porcie).`];
    return [`Na ${d.name} żadna usługa nie nasłuchuje na porcie ${port}.`];
  }

  /**
   * Wymiana pakietów tam i z powrotem.
   * dport = undefined → ICMP Echo (ping, z uwzględnieniem zapory); liczba → połączenie TCP/UDP z usługą.
   */
  ping(srcId: string, dst: number, opts: { dport?: number; ignoreFirewall?: boolean } = {}): PingResult {
    if (!this.devices.has(srcId))
      return { ok: false, srcIp: null, dst, segs: [], learns: [], hops: [], natUsed: false, failure: this.fail('general', srcId, 'Urządzenie źródłowe nie istnieje w projekcie') };
    const ctx: FwdCtx = { segs: [], learns: [], hops: [], nat: [], dport: opts.dport };
    const srcIp = this.sourceIp(srcId, dst);
    const base = { srcIp, dst, segs: ctx.segs, learns: ctx.learns, hops: ctx.hops, natUsed: false };
    if (isLoopback(dst) || (srcIp !== null && dst === srcIp)) {
      if (opts.dport === undefined) return { ...base, ok: true, ttl: 128, deliveredTo: srcId };
      const svc = this.listening(srcId, isLoopback(dst) ? (srcIp ?? dst) : dst, opts.dport, false) ?? (isLoopback(dst) && this.listeningAny(srcId, opts.dport));
      if (!svc)
        return { ...base, ok: false, deliveredTo: srcId, failure: this.fail('refused', srcId, `Połączenie odrzucone przez ${this.devices.get(srcId)?.name} (port ${opts.dport} zamknięty)`, this.refusedHints(srcId, opts.dport, false)) };
      return { ...base, ok: true, ttl: 128, deliveredTo: srcId, service: svc, finalDst: dst, finalPort: opts.dport };
    }
    const req = this.forward(srcId, srcIp ?? 0, dst, ctx, this.initialTtl(srcId));
    if (!req.ok) return { ...base, ok: false, failure: req.failure, natUsed: ctx.nat.length > 0 };
    const replier = req.deliveredTo!;
    const rn = this.devices.get(replier)?.name;
    let service: PingResult['service'];
    if (opts.dport === undefined) {
      if (!opts.ignoreFirewall && this.icmpBlocked(replier))
        return {
          ...base,
          ok: false,
          deliveredTo: replier,
          natUsed: ctx.nat.length > 0,
          failure: this.fail('timeout', replier, `${rn}: zapora systemu Windows blokuje żądania ICMP Echo (ping)`, [
            `Host ${rn} odpowiada na ARP (jest osiągalny w sieci), ale zapora blokuje ICMP — włącz regułę »Udostępnianie plików i drukarek (żądanie echa – ICMPv4-Przychodzące)« (sekcja „Zapora Windows Defender” w zakładce Ustawienia IP hosta).`,
          ]),
        };
    } else {
      const viaWan = req.lastIngress?.portName === 'WAN' && this.devices.get(replier)?.type === 'soho';
      const svc = this.listening(replier, req.finalDst, ctx.dport!, viaWan);
      if (!svc)
        return {
          ...base,
          ok: false,
          deliveredTo: replier,
          finalDst: req.finalDst,
          natUsed: ctx.nat.length > 0,
          failure: this.fail('refused', replier, `Połączenie odrzucone przez ${rn} (port ${ctx.dport} zamknięty)`, this.refusedHints(replier, ctx.dport!, viaWan)),
        };
      service = svc;
    }
    const hopsBefore = ctx.hops.length;
    const rep = this.forward(replier, req.finalDst, req.finalSrc, { ...ctx, hops: [], dport: undefined }, this.initialTtl(replier));
    const natUsed = ctx.nat.length > 0;
    ctx.hops.length = hopsBefore;
    if (!rep.ok) {
      const f = rep.failure!;
      const hints = [`Żądanie dotarło do ${rn}, ale odpowiedź nie wróciła: ${f.message}`, ...f.hints];
      const si = this.hostIface.get(srcId), di = this.hostIface.get(replier);
      if (si?.mask != null && di?.mask != null && si.mask !== di.mask)
        hints.push(`Nieprawidłowa maska podsieci: ${this.devices.get(srcId)?.name} ma /${maskToPrefix(si.mask)}, a ${rn} ma /${maskToPrefix(di.mask)}.`);
      return { ...base, ok: false, natUsed, deliveredTo: replier, failure: { ...f, kind: 'timeout', reporter: undefined, hints } };
    }
    if (rep.deliveredTo !== srcId)
      return { ...base, ok: false, natUsed, failure: this.fail('timeout', replier, 'Odpowiedź trafiła do innego urządzenia', ['Prawdopodobny konflikt adresów IP w sieci.']) };
    return { ...base, ok: true, ttl: rep.ttl, natUsed, deliveredTo: replier, service, finalDst: req.finalDst, finalPort: ctx.dport };
  }

  /** Połączenie TCP z usługą (np. HTTP, DNS) – zapora ICMP nie ma znaczenia. */
  tcpConnect(srcId: string, dst: number, port: number): PingResult {
    return this.ping(srcId, dst, { dport: port });
  }

  // ------------------------------------------------------------- DNS / HTTP
  private dnsQuery(fromId: string, server: number, q: string, depth = 0): DnsResult {
    const conn = this.tcpConnect(fromId, server, 53);
    if (!conn.ok) {
      const f = conn.failure;
      if (f?.kind === 'refused') return { ok: false, server, error: `Serwer ${ipToStr(server)} nie odpowiada na zapytania DNS`, hints: f.hints, ping: conn };
      return { ok: false, server, error: `Upłynął limit czasu żądania DNS do ${ipToStr(server)}`, hints: [f?.message ?? '', ...(f?.hints ?? [])].filter(Boolean), ping: conn };
    }
    const owner = this.devices.get(conn.deliveredTo!)!;
    if (owner.type === 'soho') {
      // Ruter SOHO działa jako przekaźnik DNS – zapytanie trafia do serwerów DNS ustawionych na WAN
      const ups = [owner.soho!.wan.dns1, owner.soho!.wan.dns2].map((x) => parseIp(x)).filter((x): x is number => x !== null);
      if (!ups.length || depth > 2)
        return { ok: false, server, serverName: owner.name, error: `Serwer nie może odnaleźć nazwy ${q}: Server failed`, hints: [`Ruter ${owner.name} przekazuje zapytania DNS, ale nie ma ustawionych serwerów DNS na WAN.`], ping: conn };
      let last: DnsResult | null = null;
      for (const up of ups) {
        last = this.dnsQuery(owner.id, up, q, depth + 1);
        if (last.ok) return { ...last, server, serverName: owner.name, ping: conn };
      }
      return { ...last!, server, serverName: owner.name, hints: [`Ruter ${owner.name} nie uzyskał odpowiedzi od serwerów DNS z WAN.`, ...last!.hints], ping: conn };
    }
    if (owner.type === 'server') {
      if (!owner.services?.dns.enabled)
        return { ok: false, server, serverName: owner.name, error: `Serwer ${ipToStr(server)} nie odpowiada na zapytania DNS`, hints: [`Na ${owner.name} nie działa usługa DNS (localhost/127.0.0.1 wskazuje na ten sam komputer).`], ping: conn };
      const sname = isLoopback(server) ? 'localhost' : owner.name;
      const r = serverDnsLookup(owner, q);
      if (r.ip !== undefined)
        return { ok: true, ip: r.ip, server, serverName: sname, hints: [], ping: conn, ...(r.chain.length > 1 ? { canonical: r.chain[r.chain.length - 1], aliases: r.chain.slice(0, -1) } : {}) };
      if (r.authoritative)
        return { ok: false, server, serverName: sname, error: `Serwer nie może odnaleźć nazwy ${q}: Non-existent domain`, hints: [r.hint ?? `Brak rekordu dla "${q}" w strefie ${r.zone} na serwerze ${owner.name}.`], ping: conn };
      // nazwa spoza stref serwera – przekazanie do serwerów DNS z konfiguracji karty serwera (usługa przesyłania dalej)
      const target = r.chain[r.chain.length - 1] ?? q;
      const own = new Set(this.ifacesOf(owner.id).map((x) => x.ip));
      const fwd = [...new Set(this.hostIfacesOf(owner.id).flatMap((x) => [x.dns, x.dns2]))].filter((x): x is number => x !== null && !own.has(x) && !isLoopback(x));
      if (fwd.length && depth < 3) {
        let last: DnsResult | null = null;
        for (const f of fwd) {
          last = this.dnsQuery(owner.id, f, target, depth + 1);
          if (last.ok) return { ...last, server, serverName: sname, ping: conn, ...(r.chain.length ? { canonical: target, aliases: [q, ...r.chain.slice(0, -1)] } : {}) };
        }
        return { ...last!, server, serverName: sname, ping: conn };
      }
      return {
        ok: false,
        server,
        serverName: sname,
        error: `Serwer nie może odnaleźć nazwy ${q}: Non-existent domain`,
        hints: [`Serwer DNS ${owner.name} nie ma strefy dla "${q}" i nie przekazuje zapytań dalej (ustaw na karcie serwera zewnętrzny serwer DNS, np. 8.8.8.8, jako alternatywny).`],
        ping: conn,
      };
    }
    const records = owner.type === 'cloud' ? owner.cloud!.dnsRecords : [];
    const rec = records.find((r) => r.name.trim().toLowerCase().replace(/\.$/, '') === q);
    const rip = rec ? parseIp(rec.ip) : null;
    if (rip === null)
      return { ok: false, server, serverName: owner.name, error: `Serwer nie może odnaleźć nazwy ${q}: Non-existent domain`, hints: [`Brak rekordu A dla "${q}" na serwerze ${owner.name}.`], ping: conn };
    return { ok: true, ip: rip, server, serverName: owner.name, hints: [], ping: conn };
  }

  resolveName(hostId: string, name: string, serverOverride?: number): DnsResult {
    const ipLit = parseIp(name);
    if (ipLit !== null) return { ok: true, ip: ipLit, hints: [] };
    const q = name.trim().toLowerCase().replace(/\.$/, '');
    const list = this.hostIfacesOf(hostId).filter((i) => i.up);
    const servers = serverOverride !== undefined ? [serverOverride] : [...new Set(list.flatMap((i) => [i.dns, i.dns2]).filter((x): x is number => x !== null))];
    if (!servers.length) return { ok: false, error: 'Brak skonfigurowanego serwera DNS', hints: ['Ustaw adres serwera DNS w konfiguracji IP (lub przekaż go przez DHCP).'] };
    // nazwa jednoczłonowa (np. „www”) – dopisz sufiks DNS połączenia (opcja 015)
    const suffix = list.find((i) => i.dnsSuffix)?.dnsSuffix;
    const names = !q.includes('.') && suffix ? [`${q}.${suffix}`, q] : [q];
    let last: DnsResult | null = null;
    for (const name of names)
      for (const s of servers) {
        last = this.dnsQuery(hostId, s, name);
        if (last.ok) return last;
        if (last.error?.includes('Non-existent')) break;
      }
    return last!;
  }

  httpGet(hostId: string, url: string): HttpResult {
    const m = /^(?:https?:\/\/)?([^/:?#]+)(?::(\d+))?(\/[^?#]*)?/i.exec(url.trim());
    const host = m?.[1];
    const path = decodeURIComponent(m?.[3] ?? '/');
    const port = m?.[2] ? Number(m[2]) : 80;
    if (!host) return { ok: false, error: 'Podaj adres strony', hints: [] };
    const dns = this.resolveName(hostId, host);
    if (!dns.ok) return { ok: false, error: `Nie można rozwiązać nazwy: ${dns.error}`, hints: dns.hints, ping: dns.ping };
    const conn = this.tcpConnect(hostId, dns.ip!, port);
    if (!conn.ok) {
      const f = conn.failure;
      return {
        ok: false,
        ip: dns.ip,
        port,
        error: f?.kind === 'refused' ? `Połączenie odrzucone (${ipToStr(dns.ip!)}:${port})` : `Przekroczono limit czasu połączenia z ${ipToStr(dns.ip!)}:${port}`,
        hints: [f?.message ?? '', ...(f?.hints ?? [])].filter(Boolean),
        ping: conn,
      };
    }
    const owner = this.devices.get(conn.deliveredTo!)!;
    if (conn.service === 'gui')
      return { ok: true, ip: dns.ip, port, title: `${owner.name} — panel administracyjny`, body: `<h2>${owner.name}</h2><p>Panel logowania rutera. Zaloguj się, klikając ruter na planszy.</p>`, hints: [], ping: conn };
    if (owner.type === 'printer')
      return { ok: true, ip: dns.ip, port, title: `${owner.name} — wbudowany serwer WWW`, body: `<h2>${owner.printer?.model ?? 'Drukarka'}</h2><p>Stan: Gotowa. Wydrukowane zadania: ${owner.printer?.jobs.length ?? 0}.</p>`, hints: [], ping: conn };
    if (owner.type === 'server') {
      const dst = conn.finalDst ?? dns.ip!;
      const bound = sitesOf(owner).filter((w) => siteBinds(w, dst, conn.finalPort ?? port));
      const hostName = host.toLowerCase();
      const site = bound.find((w) => w.host.trim().toLowerCase() === hostName) ?? bound.find((w) => !w.host.trim());
      if (!site)
        return { ok: false, ip: dns.ip, port, status: 400, error: `HTTP 400 – Bad Request (Invalid Hostname)`, hints: [`Żadna witryna IIS na ${owner.name} nie ma powiązania z nazwą hosta „${host}” — dodaj ją w powiązaniu witryny albo pozostaw nazwę hosta pustą.`], ping: conn };
      const doc = path.replace(/^\/+/, '');
      if (!doc) {
        if (!site.defaultDoc.trim())
          return { ok: false, ip: dns.ip, port, status: 403, site: site.name, error: 'HTTP 403.14 – Forbidden: serwer sieci Web jest skonfigurowany tak, aby nie wyświetlać listy zawartości tego katalogu', hints: [`Witryna „${site.name}” nie ma dokumentu domyślnego — ustaw go (np. index.html).`], ping: conn };
        return { ok: true, ip: dns.ip, port, status: 200, site: site.name, title: site.title, body: site.body, hints: [], ping: conn };
      }
      if (doc.toLowerCase() === site.defaultDoc.trim().toLowerCase()) return { ok: true, ip: dns.ip, port, status: 200, site: site.name, title: site.title, body: site.body, hints: [], ping: conn };
      return { ok: false, ip: dns.ip, port, status: 404, site: site.name, error: `HTTP 404 – Nie znaleziono pliku /${doc}`, hints: [`W katalogu ${site.path} witryny „${site.name}” jest tylko dokument ${site.defaultDoc || '(brak)'}.`], ping: conn };
    }
    const h = owner.cloud?.hosted.find((x) => parseIp(x.ip) === conn.finalDst);
    return { ok: true, ip: dns.ip, port, title: h?.name ?? owner.name, body: `<h1>${h?.name ?? owner.name}</h1><p>Strona w symulowanym Internecie. Połączenie przez NAT działa poprawnie.</p>`, hints: [], ping: conn };
  }
}

// ------------------------------------------------------------- IIS / DNS (funkcje pomocnicze)
/** Witryny IIS serwera; starsze projekty mają jedną „Default Web Site” zbudowaną z title/body/port */
export function sitesOf(d: Device): WebSite[] {
  const h = d.services?.http;
  if (!h) return [];
  if (h.sites) return h.sites;
  return [{ id: 'default', name: 'Default Web Site', path: 'C:\\inetpub\\wwwroot', ip: '*', port: h.port ?? 80, host: '', defaultDoc: 'index.html', enabled: true, title: h.title, body: h.body }];
}

export function siteBinds(w: WebSite, dst: number, port: number): boolean {
  return w.enabled && w.port === port && (w.ip.trim() === '*' || w.ip.trim() === '' || parseIp(w.ip) === dst);
}

const dnsNorm = (n: string) => n.trim().toLowerCase().replace(/\.$/, '');

/**
 * Wyszukiwanie w danych serwera DNS (rekordy A z pełną nazwą + strefy wyszukiwania do przodu z A/CNAME).
 * chain – kolejne nazwy przy podążaniu za CNAME (ostatnia = nazwa kanoniczna).
 */
export function serverDnsLookup(d: Device, q: string): { ip?: number; authoritative: boolean; zone?: string; chain: string[]; hint?: string } {
  const dns = d.services?.dns;
  const chain: string[] = [];
  let name = dnsNorm(q);
  for (let depth = 0; depth < 8; depth++) {
    const legacy = dns?.records.find((r) => dnsNorm(r.name) === name);
    if (legacy && parseIp(legacy.ip) !== null) return { ip: parseIp(legacy.ip)!, authoritative: true, chain: chain.length ? [...chain, name] : [] };
    const zone = [...(dns?.zones ?? [])].filter((z) => dnsNorm(z.name) && (name === dnsNorm(z.name) || name.endsWith(`.${dnsNorm(z.name)}`))).sort((a, b) => b.name.length - a.name.length)[0];
    if (!zone) return { authoritative: false, chain: chain.length ? [...chain, name] : [] };
    const zn = dnsNorm(zone.name);
    const label = name === zn ? '@' : name.slice(0, -(zn.length + 1));
    const rec = zone.records.find((r) => {
      const rn = dnsNorm(r.name);
      return rn === label || rn === name || (label === '@' && (rn === '' || rn === '@'));
    });
    if (!rec) return { authoritative: true, zone: zn, chain };
    if (rec.type === 'A') {
      const ip = parseIp(rec.value);
      if (ip === null) return { authoritative: true, zone: zn, chain, hint: `Rekord A „${rec.name}” w strefie ${zn} ma nieprawidłowy adres „${rec.value}”.` };
      return { ip, authoritative: true, zone: zn, chain: chain.length ? [...chain, name] : [] };
    }
    const target = dnsNorm(rec.value);
    if (!target) return { authoritative: true, zone: zn, chain, hint: `Rekord CNAME „${rec.name}” w strefie ${zn} nie wskazuje nazwy docelowej.` };
    chain.push(name);
    name = target.includes('.') ? target : `${target}.${zn}`;
  }
  return { authoritative: true, chain, hint: 'Pętla rekordów CNAME.' };
}
