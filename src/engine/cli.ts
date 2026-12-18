// ===== Mini-terminal hosta: ipconfig / ping / tracert / nslookup ... =====
import { ipToStr, maskToPrefix, parseIp } from './ip';
import type { Failure, L3Iface, Learn, NetworkModel, PathSeg, PingResult } from './network';
import { isHost, type Device } from './types';

/** Polecenia zmieniające stan karty: ipconfig /release i /renew */
export type CliEffect = 'release' | 'renew';
export function cliEffect(line: string): CliEffect | null {
  const a = line.trim().toLowerCase().split(/\s+/);
  if (a[0] !== 'ipconfig') return null;
  return a[1] === '/release' ? 'release' : a[1] === '/renew' ? 'renew' : null;
}
/** Stosuje efekt do urządzenia (zwolnienie/odnowienie dzierżaw na kartach w trybie DHCP) */
export function applyCliEffect(d: Device, effect: CliEffect) {
  for (const c of [d.net, ...(d.nics ?? [])]) if (c && c.mode === 'dhcp') c.released = effect === 'release';
}

export interface CliResult {
  lines: string[];
  clear?: boolean;
  learns: Learn[];
  anim?: { segs: PathSeg[]; ok: boolean; failAt?: string };
  log?: { ok: boolean; text: string };
}

const dots = (label: string) => {
  let s = label;
  while (s.length < 36) s += s.length % 2 ? ' ' : '.';
  return `   ${s}: `;
};
const macDash = (m: string) => m.replace(/:/g, '-');

function hintLines(f: Failure | undefined, inspector: boolean): string[] {
  if (!inspector || !f) return [];
  return [`[Inspektor] ${f.message}`, ...f.hints.filter(Boolean).map((h) => `[Inspektor] → ${h}`)];
}

function adapterBlock(m: NetworkModel, deviceId: string, i: L3Iface, all: boolean): string[] {
  const d = m.dev(deviceId)!;
  const cfg = i.cfg;
  const wireless = d.ports.find((p) => p.id === i.portId)?.medium === 'wireless';
  const out = [`Karta ${wireless ? 'sieci bezprzewodowej' : 'Ethernet'} ${i.connName ?? i.name}:`, ''];
  const dhcpOn = cfg?.mode === 'dhcp';
  if (!i.up) {
    out.push(dots('Stan nośnika') + 'Nośnik odłączony', dots('Sufiks DNS konkretnego połączenia') + '');
    if (all) out.push(dots('Opis') + `Karta sieciowa (${i.name})`, dots('Adres fizyczny') + macDash(i.mac), dots('DHCP włączone') + (dhcpOn ? 'Tak' : 'Nie'));
    return out;
  }
  out.push(dots('Sufiks DNS konkretnego połączenia') + (i.dnsSuffix ?? ''));
  if (all) {
    out.push(dots('Opis') + (wireless ? `Symulowana karta Wi-Fi 802.11ac (${i.name})` : `Symulowana karta Gigabit Ethernet (${i.name})`));
    out.push(dots('Adres fizyczny') + macDash(i.mac));
    out.push(dots('DHCP włączone') + (dhcpOn ? 'Tak' : 'Nie'));
    out.push(dots('Autokonfiguracja włączona') + 'Tak');
  }
  if (i.ip !== null) {
    const label = i.source === 'apipa' ? 'Autokonfiguracja adresu IPv4' : 'Adres IPv4';
    out.push(dots(label) + ipToStr(i.ip) + (all ? '(Preferowany)' : ''));
  }
  if (i.mask !== null) out.push(dots('Maska podsieci') + ipToStr(i.mask));
  const dh = m.dhcpByIface.get(i.key);
  if (all && dhcpOn && dh?.ok) {
    const now = new Date();
    const exp = new Date(now.getTime() + (dh.leaseMinutes ?? 480) * 60000);
    const fmt = (x: Date) => x.toLocaleString('pl-PL', { dateStyle: 'full', timeStyle: 'medium' });
    out.push(dots('Dzierżawa uzyskana') + fmt(now), dots('Dzierżawa wygasa') + fmt(exp));
  }
  out.push(dots('Brama domyślna') + (i.gateway !== null ? ipToStr(i.gateway) : ''));
  if (all) {
    if (dhcpOn && dh?.ok && dh.serverIp != null) out.push(dots('Serwer DHCP') + ipToStr(dh.serverIp));
    out.push(dots('Serwery DNS') + (i.dns !== null ? ipToStr(i.dns) : ''));
    if (i.dns2 !== null) out.push(' '.repeat(42) + ipToStr(i.dns2));
  }
  if (i.configError) out.push('', `UWAGA: ${i.configError}`);
  return out;
}

function ipconfig(m: NetworkModel, deviceId: string, all: boolean): string[] {
  const d = m.dev(deviceId)!;
  const out = ['', 'Konfiguracja IP systemu Windows', ''];
  if (all) out.push(dots('Nazwa hosta') + d.name, dots('Routing IP włączony') + 'Nie', '');
  // Wyłączone karty nie są pokazywane przez ipconfig (jak w Windows)
  const list = m.hostIfacesOf(deviceId).filter((i) => i.cfg?.enabled !== false);
  if (!list.length) return [...out, 'Brak aktywnych kart sieciowych (wszystkie są wyłączone).'];
  for (const i of list) out.push(...adapterBlock(m, deviceId, i, all), '');
  return out;
}

function ifconfig(m: NetworkModel, deviceId: string): string[] {
  const list = m.hostIfacesOf(deviceId);
  if (!list.length) return ['brak interfejsów'];
  const out: string[] = [];
  for (const i of list) {
    out.push(`${i.name}: flags=${i.up ? '4163<UP,BROADCAST,RUNNING,MULTICAST>' : '4099<UP,BROADCAST,MULTICAST>'}  mtu 1500   (${i.connName})`);
    if (i.ip !== null && i.mask !== null) out.push(`        inet ${ipToStr(i.ip)}  netmask ${ipToStr(i.mask)}  (/${maskToPrefix(i.mask)})${i.source === 'dhcp' ? '  dynamic' : ''}`);
    out.push(`        ether ${i.mac.toLowerCase()}  txqueuelen 1000  (Ethernet)`);
    if (!i.up) out.push(`        NO-CARRIER: ${i.downReason}`);
    out.push('');
  }
  out.push('lo: flags=73<UP,LOOPBACK,RUNNING>  mtu 65536', '        inet 127.0.0.1  netmask 255.0.0.0');
  const gw = list.find((i) => i.gateway !== null);
  if (gw) out.push('', `default via ${ipToStr(gw.gateway!)} dev ${gw.name}`);
  return out;
}

function pingLines(m: NetworkModel, target: string, ip: number, r: PingResult, count: number, inspector: boolean): string[] {
  const out = ['', `Badanie ${target !== ipToStr(ip) ? `${target} [${ipToStr(ip)}]` : ipToStr(ip)} z 32 bajtami danych:`];
  let ok = 0;
  for (let n = 0; n < count; n++) {
    if (r.ok) {
      ok++;
      out.push(`Odpowiedź z ${ipToStr(ip)}: bajtów=32 czas${r.hops.length ? '=' + (r.hops.length + 1) + 'ms' : '<1ms'} TTL=${r.ttl}`);
    } else {
      const f = r.failure!;
      if (f.kind === 'general') out.push('Błąd ogólny. (PING: transmit failed)');
      else if (f.kind === 'unreachable' && f.reporter !== undefined) out.push(`Odpowiedź z ${ipToStr(f.reporter)}: Sieć docelowa jest nieosiągalna.`);
      else if (f.kind === 'ttl') out.push(`Odpowiedź z ${f.reporter !== undefined ? ipToStr(f.reporter) : '?'}: Czas wygaśnięcia TTL minął podczas przesyłania.`);
      else if (r.srcIp && !r.segs.length) out.push(`Odpowiedź z ${ipToStr(r.srcIp)}: Host docelowy jest nieosiągalny.`);
      else out.push('Upłynął limit czasu żądania.');
    }
  }
  const lost = count - ok;
  const reportedReply = !r.ok && (r.failure?.kind === 'unreachable' || (r.failure?.kind === 'timeout' && !r.segs.length && r.srcIp));
  out.push('', `Statystyka badania ping dla ${ipToStr(ip)}:`, `    Pakiety: Wysłane = ${count}, Odebrane = ${reportedReply ? count : ok}, Utracone = ${reportedReply ? 0 : lost} (${reportedReply ? 0 : Math.round((lost / count) * 100)}% straty),`);
  if (r.ok) out.push('Szacunkowy czas błądzenia pakietów w millisekundach:', '    Minimum = 0 ms, Maksimum = 1 ms, Czas średni = 0 ms');
  out.push(...hintLines(r.failure, inspector));
  if (inspector && r.ok && r.natUsed) out.push('[Inspektor] Pakiet przeszedł przez NAT (adres źródłowy podmieniony na adres WAN routera).');
  return out;
}

export const HELP = [
  'Dostępne polecenia:',
  '  ipconfig [/all] [/renew] [/release]  – konfiguracja IP (Windows)',
  '  ifconfig | ip a                     – konfiguracja IP (Linux)',
  '  ping <ip|nazwa> [-n liczba]         – test łączności ICMP',
  '  tracert <ip|nazwa>                  – śledzenie trasy (alias: traceroute)',
  '  nslookup <nazwa> [serwer]           – zapytanie DNS',
  '  arp -a                              – sąsiedzi w domenie L2',
  '  route print                         – tablica routingu hosta',
  '  hostname | getmac | cls | help',
];

export function runCommand(m: NetworkModel, deviceId: string, line: string, inspector: boolean): CliResult {
  const d = m.dev(deviceId);
  const res: CliResult = { lines: [], learns: [] };
  if (!d || !isHost(d.type)) return { ...res, lines: ['Terminal dostępny tylko dla hostów.'] };
  if (d.type === 'printer') return { ...res, lines: ['Drukarka nie ma wiersza poleceń — skonfiguruj ją w panelu urządzenia.'] };
  const args = line.trim().split(/\s+/).filter(Boolean);
  if (!args.length) return res;
  const cmd = args[0].toLowerCase();
  const i: L3Iface | undefined = m.hostIface.get(deviceId);

  switch (cmd) {
    case 'help':
    case '?':
      res.lines = HELP;
      break;
    case 'cls':
    case 'clear':
      res.clear = true;
      break;
    case 'hostname':
      res.lines = [d.name];
      break;
    case 'getmac':
      res.lines = d.ports.map((p) => `${macDash(p.mac)}   ${p.name}`);
      break;
    case 'ipconfig': {
      const flag = (args[1] || '').toLowerCase();
      const dhcpIfs = m.hostIfacesOf(deviceId).filter((x) => x.cfg?.mode === 'dhcp' && x.cfg.enabled !== false);
      if (flag === '/renew' || flag === '/release') {
        if (!dhcpIfs.length) {
          res.lines = ['', 'Konfiguracja IP systemu Windows', '', `Nie można wykonać operacji ${flag}: żadna karta nie korzysta z DHCP (adresy statyczne).`];
          break;
        }
        if (flag === '/release') {
          res.lines = [...dhcpIfs.map((x) => `DHCPRELEASE → ${m.dev(deviceId)!.name}: zwolniono dzierżawę na karcie ${x.connName}`), ...ipconfig(m, deviceId, false)];
          res.log = { ok: true, text: `${d.name}: ipconfig /release` };
          break;
        }
        const bad = dhcpIfs.filter((x) => !m.dhcpByIface.get(x.key)?.ok);
        const good = dhcpIfs.filter((x) => m.dhcpByIface.get(x.key)?.ok);
        res.lines = [
          ...good.map((x) => `DHCPDISCOVER → DHCPOFFER → DHCPREQUEST → DHCPACK (${m.dhcpByIface.get(x.key)!.serverName}) — ${x.connName}`),
          ...ipconfig(m, deviceId, false),
          ...bad.flatMap((x) => [
            `Wystąpił błąd podczas odnawiania interfejsu ${x.connName}: Nie można skontaktować się z serwerem DHCP. Upłynął limit czasu żądania.`,
            ...(inspector ? [`[Inspektor] ${m.dhcpByIface.get(x.key)?.message ?? ''}`] : []),
          ]),
        ];
        res.log = { ok: !bad.length, text: `${d.name}: ipconfig /renew${bad.length ? ' — błąd' : ''}` };
      } else res.lines = ipconfig(m, deviceId, flag === '/all');
      break;
    }
    case 'ifconfig':
      res.lines = ifconfig(m, deviceId);
      break;
    case 'ip':
      if (['a', 'addr', 'address'].includes((args[1] || '').toLowerCase())) res.lines = ifconfig(m, deviceId);
      else if ((args[1] || '').toLowerCase() === 'r' || (args[1] || '').toLowerCase() === 'route')
        res.lines = i?.gateway != null ? [`default via ${ipToStr(i.gateway)} dev ${i.name}`] : ['(brak trasy domyślnej)'];
      else res.lines = ['Użycie: ip a | ip route'];
      break;
    case 'route':
      if (!i || i.ip === null || i.mask === null) res.lines = ['Brak skonfigurowanego interfejsu.'];
      else
        res.lines = [
          'Trasy aktywne IPv4:',
          'Miejsce docelowe     Maska sieci         Brama            Interfejs',
          ...(i.gateway !== null ? [`0.0.0.0              0.0.0.0             ${ipToStr(i.gateway).padEnd(17)}${ipToStr(i.ip)}`] : []),
          `${ipToStr((i.ip & i.mask) >>> 0).padEnd(21)}${ipToStr(i.mask).padEnd(20)}Na łączu          ${ipToStr(i.ip)}`,
          `127.0.0.0            255.0.0.0           Na łączu          127.0.0.1`,
        ];
      break;
    case 'arp': {
      if (!i || !i.up) {
        res.lines = ['Nie znaleziono wpisów ARP.'];
        break;
      }
      const n = m.l2Neighbors(i).filter((x) => x.iface.ip !== null && i.mask !== null && i.ip !== null && ((x.iface.ip! & i.mask) >>> 0) === ((i.ip & i.mask) >>> 0));
      res.lines = [
        `Interfejs: ${i.ip !== null ? ipToStr(i.ip) : '?'} --- ${i.name}`,
        '  Adres internetowy      Adres fizyczny        Typ',
        ...n.map((x) => `  ${ipToStr(x.iface.ip!).padEnd(23)}${macDash(x.iface.mac).toLowerCase().padEnd(22)}dynamiczne`),
      ];
      break;
    }
    case 'ping': {
      let count = 4;
      let target = '';
      for (let k = 1; k < args.length; k++) {
        if ((args[k] === '-n' || args[k] === '-c') && args[k + 1]) count = Math.max(1, Math.min(20, Number(args[++k]) || 4));
        else if (args[k] === '-t') count = 8;
        else target = args[k];
      }
      if (!target) {
        res.lines = ['Użycie: ping <adres IP | nazwa> [-n liczba]'];
        break;
      }
      let ip = parseIp(target);
      if (ip === null) {
        const dns = m.resolveName(deviceId, target);
        if (!dns.ok) {
          res.lines = [`Żądanie ping nie może odnaleźć hosta ${target}. Sprawdź nazwę i ponów próbę.`, ...(inspector ? [`[Inspektor] ${dns.error}`, ...dns.hints.map((h) => `[Inspektor] → ${h}`)] : [])];
          res.log = { ok: false, text: `${d.name}: ping ${target} — błąd DNS` };
          break;
        }
        ip = dns.ip!;
      }
      const r = m.ping(deviceId, ip);
      res.lines = pingLines(m, target, ip, r, count, inspector);
      res.learns = r.learns;
      res.anim = { segs: r.segs, ok: r.ok, failAt: r.failure?.atDevice };
      res.log = { ok: r.ok, text: `${d.name} → ping ${ipToStr(ip)}: ${r.ok ? 'sukces' : r.failure?.message}` };
      break;
    }
    case 'tracert':
    case 'traceroute': {
      const target = args[1];
      if (!target) {
        res.lines = ['Użycie: tracert <adres IP | nazwa>'];
        break;
      }
      let ip = parseIp(target);
      if (ip === null) {
        const dns = m.resolveName(deviceId, target);
        if (!dns.ok) {
          res.lines = [`Nie można rozpoznać nazwy systemu docelowego ${target}.`, ...(inspector ? [`[Inspektor] ${dns.error}`] : [])];
          break;
        }
        ip = dns.ip!;
      }
      const r = m.ping(deviceId, ip);
      const out = ['', `Śledzenie trasy do ${target !== ipToStr(ip) ? `${target} [${ipToStr(ip)}]` : ipToStr(ip)}`, 'przez maksymalnie 30 przeskoków:', ''];
      let n = 1;
      for (const h of r.hops) {
        out.push(`  ${String(n++).padStart(2)}    <1 ms    <1 ms    <1 ms  ${h.ip !== null ? ipToStr(h.ip) : '*'}   [${m.dev(h.deviceId)?.name}]`);
      }
      if (r.ok) out.push(`  ${String(n).padStart(2)}    <1 ms    <1 ms    <1 ms  ${ipToStr(ip)}`, '', 'Śledzenie zakończone.');
      else {
        for (let k = 0; k < 3; k++) out.push(`  ${String(n++).padStart(2)}     *        *        *     Upłynął limit czasu żądania.`);
        out.push('', 'Śledzenie przerwane.', ...hintLines(r.failure, inspector));
      }
      res.lines = out;
      res.learns = r.learns;
      res.anim = { segs: r.segs, ok: r.ok, failAt: r.failure?.atDevice };
      res.log = { ok: r.ok, text: `${d.name} → tracert ${ipToStr(ip)}: ${r.ok ? `${r.hops.length + 1} skok(i)` : r.failure?.message}` };
      break;
    }
    case 'nslookup': {
      const name = args[1];
      if (!name) {
        res.lines = ['Użycie: nslookup <nazwa> [serwer]'];
        break;
      }
      const srv = args[2] ? parseIp(args[2]) : undefined;
      const r = m.resolveName(deviceId, name, srv ?? undefined);
      const server = r.server ?? i?.dns ?? null;
      const out = [`Serwer:  ${r.serverName ?? 'Nieznany'}`, `Address:  ${server !== null ? ipToStr(server) : '—'}`, ''];
      if (r.ok) {
        out.push(`Nazwa:    ${r.canonical ?? name}`, `Address:  ${ipToStr(r.ip!)}`);
        if (r.aliases?.length) out.push(`Aliases:  ${r.aliases.join('\n          ')}`);
      }
      else {
        out.push(`*** ${r.error}`);
        if (inspector) out.push(...r.hints.map((h) => `[Inspektor] → ${h}`));
      }
      res.lines = out;
      if (r.ping) {
        res.learns = r.ping.learns;
        res.anim = { segs: r.ping.segs, ok: r.ok, failAt: r.ping.failure?.atDevice };
      }
      res.log = { ok: r.ok, text: `${d.name}: nslookup ${name} → ${r.ok ? ipToStr(r.ip!) : r.error}` };
      break;
    }
    default:
      res.lines = [`'${args[0]}' nie jest rozpoznawane jako polecenie. Wpisz "help", aby zobaczyć listę poleceń.`];
  }
  return res;
}
