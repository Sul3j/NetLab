// ===== Zadania egzaminacyjne INF.02 – topologie startowe + checklisty =====
import { createDevice, emptyProject, uid } from '../engine/factory';
import { ipToStr, parseIp, parseMask } from '../engine/ip';
import { NetworkModel, serverDnsLookup, sitesOf, vlanAllowed } from '../engine/network';
import type { CableType, Device, DeviceType, Link, Project } from '../engine/types';

export interface Check {
  label: string;
  ok: boolean;
  detail?: string;
  points: number;
  /** Rezultat (część karty oceny jak u CKE) */
  group?: string;
}

export interface TaskResult {
  taskId: string;
  checks: Check[];
  score: number;
  max: number;
  percent: number;
  time: string;
}

export interface TaskDef {
  id: string;
  title: string;
  level: 'Podstawowy' | 'Średni' | 'Zaawansowany';
  summary: string;
  /** Treść poleceń dla numeru stanowiska X */
  steps: (x: number) => string[];
  /** Buduje projekt startowy; bez argumentu losuje numer stanowiska X (1–20) */
  build: (x?: number) => Project;
  check: (p: Project, m: NetworkModel) => Check[];
}

/** Numer stanowiska egzaminacyjnego X (1–20) */
export const randomStationX = () => 1 + Math.floor(Math.random() * 20);
/** Numer stanowiska projektu; brak = 0, czyli adresy z pierwotnej wersji zadania (stare zapisy) */
export const stationX = (p: Project) => p.stationX ?? 0;
const pad2 = (x: number) => String(x).padStart(2, '0');
/** SSID zależny od X (egzamin_XX); X = 0 – nazwa z pierwotnej wersji zadania */
const wifiName = (x: number, legacy: string) => (x ? `egzamin_${pad2(x)}` : legacy);

interface TaskBody extends Omit<TaskDef, 'steps' | 'build'> {
  steps: string[];
  build: () => Project;
}

/** Zadanie sparametryzowane numerem stanowiska X */
function task(make: (x: number) => TaskBody): TaskDef {
  const meta = make(0);
  return {
    id: meta.id,
    title: meta.title,
    level: meta.level,
    summary: meta.summary,
    steps: (x) => make(x).steps,
    build: (x = randomStationX()) => {
      const p = make(x).build();
      p.stationX = x;
      return p;
    },
    check: (p, m) => make(stationX(p)).check(p, m),
  };
}

// ---------------------------------------------------------------- helpery
export function dev(p: Project, type: DeviceType, id: string, name: string, x: number, y: number, fn?: (d: Device) => void): Device {
  const d = createDevice(type, name, x, y, id);
  // W zadaniach/lekcjach sprzed Etapu 1 zapora nie jest tematem — hosty odpowiadają na ping.
  if (d.firewall) d.firewall.icmpEcho = true;
  fn?.(d);
  p.devices.push(d);
  return d;
}

export function link(p: Project, type: CableType, a: string, ap: string, b: string, bp: string) {
  const A = p.devices.find((d) => d.id === a)!, B = p.devices.find((d) => d.id === b)!;
  const l: Link = { id: uid('l'), type, a: { deviceId: a, portId: A.ports.find((x) => x.name === ap)!.id }, b: { deviceId: b, portId: B.ports.find((x) => x.name === bp)!.id } };
  p.links.push(l);
}

export const D = (p: Project, id: string) => p.devices.find((d) => d.id === id);
export const nameOf = (p: Project, id: string) => D(p, id)?.name ?? id;

export function linkBetween(p: Project, a: string, b: string): Link | undefined {
  return p.links.find((l) => (l.a.deviceId === a && l.b.deviceId === b) || (l.a.deviceId === b && l.b.deviceId === a));
}

export function linkOnPort(p: Project, devId: string, portName: string): Link | undefined {
  const port = D(p, devId)?.ports.find((x) => x.name === portName);
  if (!port) return undefined;
  return p.links.find((l) => (l.a.deviceId === devId && l.a.portId === port.id) || (l.b.deviceId === devId && l.b.portId === port.id));
}

export function cableCheck(p: Project, m: NetworkModel, a: string, b: string, type: CableType, pts = 1): Check[] {
  const l = linkBetween(p, a, b);
  const names = `${nameOf(p, a)} ↔ ${nameOf(p, b)}`;
  const typeLabel = { straight: 'prostą', crossover: 'skrosowaną', fiber: 'światłowodem', wireless: 'Wi-Fi' }[type];
  return [
    { label: `${names} połączone skrętką ${typeLabel}`, ok: !!l && l.type === type, detail: !l ? 'Brak połączenia' : l.type !== type ? `Użyto kabla: ${l.type}` : undefined, points: pts },
    { label: `Łącze ${names} jest aktywne (zielone)`, ok: !!l && !!m.linkState.get(l.id)?.up, detail: l ? m.linkState.get(l.id)?.reason : 'Brak połączenia', points: pts },
  ];
}

export function hostIpCheck(p: Project, m: NetworkModel, id: string, ip: string, mask: string, pts = 1): Check {
  const d = D(p, id);
  const i = m.hostIface.get(id);
  const ok = d?.net?.mode === 'static' && i?.ip === parseIp(ip) && i?.mask === parseMask(mask);
  return {
    label: `${nameOf(p, id)}: statyczny adres ${ip} / ${mask}`,
    ok,
    detail: ok ? undefined : d?.net?.mode !== 'static' ? 'Tryb DHCP zamiast adresu statycznego' : `Jest: ${d?.net?.ip || '—'} / ${d?.net?.mask || '—'}`,
    points: pts,
  };
}

export function pingCheck(m: NetworkModel, p: Project, from: string, to: string, expectOk: boolean, pts = 2): Check {
  const ip = parseIp(to);
  const r = ip !== null ? m.ping(from, ip) : null;
  const ok = !!r && r.ok === expectOk;
  return {
    label: `ping ${nameOf(p, from)} → ${to} ${expectOk ? 'kończy się sukcesem' : 'NIE przechodzi (izolacja)'}`,
    ok,
    detail: ok ? undefined : expectOk ? [r?.failure?.message, ...(r?.failure?.hints ?? [])].filter(Boolean).join(' • ') : 'Ruch przechodzi, a powinien być zablokowany',
    points: pts,
  };
}

export function pingDevCheck(m: NetworkModel, p: Project, from: string, toDev: string, expectOk: boolean, pts = 2): Check {
  const ip = m.primaryIp(toDev);
  if (ip === null) return { label: `ping ${nameOf(p, from)} → ${nameOf(p, toDev)}`, ok: false, detail: `${nameOf(p, toDev)} nie ma adresu IP`, points: pts };
  const c = pingCheck(m, p, from, ipToStr(ip), expectOk, pts);
  c.label = `ping ${nameOf(p, from)} → ${nameOf(p, toDev)} (${ipToStr(ip)}) ${expectOk ? 'kończy się sukcesem' : 'NIE przechodzi (izolacja VLAN)'}`;
  return c;
}

// ---------------------------------------------------------------- helpery Etapu 1 (SVI, nazwy kart, zapora, SOHO)
const eqIp = (a: string | undefined, b: string) => parseIp(a ?? '') !== null && parseIp(a ?? '') === parseIp(b);
const eqMask = (a: string | undefined, b: string) => parseMask(a ?? '') !== null && parseMask(a ?? '') === parseMask(b);

/** Adres zarządzający przełącznika (SVI) + opcjonalnie brama i VLAN */
export function mgmtIpCheck(p: Project, m: NetworkModel, id: string, ip: string, mask: string, gateway?: string, vlan = 1, pts = 2): Check {
  const mg = D(p, id)?.sw?.mgmt;
  const svi = m.ifacesOf(id).find((i) => i.kind === 'svi');
  const errs: string[] = [];
  if (!mg || !eqIp(mg.ip, ip) || !eqMask(mg.mask, mask)) errs.push(`Jest: ${mg?.ip || '—'} / ${mg?.mask || '—'}`);
  if (gateway && !eqIp(mg?.gateway, gateway)) errs.push(`brama domyślna: ${mg?.gateway || '—'} (oczekiwano ${gateway})`);
  if (mg && mg.vlan !== vlan) errs.push(`VLAN zarządzający ${mg.vlan} zamiast ${vlan}`);
  if (!errs.length && svi && !svi.up) errs.push(`interfejs Vlan${vlan} nieaktywny: ${svi.downReason}`);
  return {
    label: `${nameOf(p, id)}: adres zarządzający ${ip} / ${mask}${gateway ? `, brama ${gateway}` : ''} (VLAN ${vlan})`,
    ok: !errs.length,
    detail: errs.join('; ') || undefined,
    points: pts,
  };
}

/** Nazwa połączenia sieciowego karty hosta (domyślnie karty głównej; port – np. "eth1") */
export function connNameCheck(p: Project, id: string, name: string, port?: string, pts = 1): Check {
  const d = D(p, id);
  let cfg = d?.net;
  if (port && d) {
    const pid = d.ports.find((x) => x.name === port)?.id;
    cfg = port === 'eth0' ? d.net : d.nics?.find((n) => n.portId === pid);
  }
  const ok = !!cfg && (cfg.connName ?? '').trim() === name;
  return {
    label: `${nameOf(p, id)}: połączenie sieciowe${port ? ` (${port})` : ''} nazwane „${name}”`,
    ok,
    detail: ok ? undefined : !cfg ? `Brak karty ${port ?? ''}` : `Jest: „${cfg.connName || 'Ethernet'}”`,
    points: pts,
  };
}

/** Reguła zapory „żądanie echa ICMPv4” włączona i host faktycznie odpowiada na ping */
export function icmpAllowedCheck(p: Project, m: NetworkModel, id: string, from?: string, pts = 1): Check {
  const fw = D(p, id)?.firewall;
  let detail: string | undefined;
  let ok = !!fw?.icmpEcho;
  if (!ok) detail = 'Reguła „Udostępnianie plików i drukarek (żądanie echa – ICMPv4-Przychodzące)” jest wyłączona';
  else if (from) {
    const ip = m.primaryIp(id);
    const r = ip !== null ? m.ping(from, ip) : null;
    ok = !!r?.ok;
    if (!ok) detail = r?.failure?.message ?? 'Brak adresu IP';
  }
  return { label: `${nameOf(p, id)}: zapora zezwala na ping (ICMP Echo)${from ? ` z ${nameOf(p, from)}` : ''}`, ok, detail, points: pts };
}

export function sohoWanCheck(p: Project, id: string, w: { ip: string; mask: string; gateway: string; dns1?: string; dns2?: string }, pts = 2): Check {
  const x = D(p, id)?.soho?.wan;
  const errs: string[] = [];
  if (!x || !eqIp(x.ip, w.ip) || !eqMask(x.mask, w.mask)) errs.push(`adres: ${x?.ip || '—'} / ${x?.mask || '—'}`);
  if (!eqIp(x?.gateway, w.gateway)) errs.push(`brama: ${x?.gateway || '—'}`);
  if (w.dns1 && !eqIp(x?.dns1, w.dns1)) errs.push(`DNS1: ${x?.dns1 || '—'}`);
  if (w.dns2 && !eqIp(x?.dns2, w.dns2)) errs.push(`DNS2: ${x?.dns2 || '—'}`);
  return {
    label: `${nameOf(p, id)}: WAN ${w.ip} / ${w.mask}, brama ${w.gateway}${w.dns1 ? `, DNS ${[w.dns1, w.dns2].filter(Boolean).join(' i ')}` : ''}`,
    ok: !errs.length,
    detail: errs.length ? `Jest — ${errs.join(', ')}` : undefined,
    points: pts,
  };
}

export function sohoLanCheck(p: Project, id: string, ip: string, mask: string, vlan = 1, pts = 1): Check {
  const v = D(p, id)?.soho?.vlans.find((x) => x.vlan === vlan);
  const ok = !!v && eqIp(v.ip, ip) && eqMask(v.mask, mask);
  return { label: `${nameOf(p, id)}: adres LAN${vlan !== 1 ? ` (VLAN ${vlan})` : ''} ${ip} / ${mask}`, ok, detail: ok ? undefined : v ? `Jest: ${v.ip} / ${v.mask}` : `Brak VLAN ${vlan}`, points: pts };
}

export function sohoDhcpCheck(p: Project, id: string, o: { start: string; end: string; lease?: number; vlan?: number }, pts = 2): Check {
  const v = D(p, id)?.soho?.vlans.find((x) => x.vlan === (o.vlan ?? 1));
  const dh = v?.dhcp;
  const errs: string[] = [];
  if (!dh?.enabled) errs.push('serwer DHCP wyłączony');
  if (!eqIp(dh?.start, o.start) || !eqIp(dh?.end, o.end)) errs.push(`zakres ${dh?.start || '—'}–${dh?.end || '—'}`);
  if (o.lease !== undefined && dh?.leaseMinutes !== o.lease) errs.push(`dzierżawa ${dh?.leaseMinutes ?? '—'} min`);
  return {
    label: `${nameOf(p, id)}: DHCP ${o.start}–${o.end}${o.lease !== undefined ? `, dzierżawa ${o.lease} min` : ''}`,
    ok: !errs.length,
    detail: errs.join('; ') || undefined,
    points: pts,
  };
}

/** VLAN na ruterze SOHO: istnieje, (opcjonalnie) ma adres i podane porty U/T */
export function sohoVlanCheck(p: Project, id: string, vlan: number, ports: Record<string, 'U' | 'T'>, ip?: string, pts = 2): Check {
  const v = D(p, id)?.soho?.vlans.find((x) => x.vlan === vlan);
  const errs: string[] = [];
  if (!v) errs.push(`brak VLAN ${vlan}`);
  else {
    if (ip && !eqIp(v.ip, ip)) errs.push(`adres interfejsu ${v.ip || '—'}`);
    for (const [port, mode] of Object.entries(ports)) if (v.ports[port] !== mode) errs.push(`${port}: ${v.ports[port] ?? '-'} zamiast ${mode}`);
  }
  const desc = Object.entries(ports).map(([k, md]) => `${k}=${md}`).join(', ');
  return { label: `${nameOf(p, id)}: VLAN ${vlan}${ip ? ` (${ip})` : ''} — porty ${desc}`, ok: !errs.length, detail: errs.join('; ') || undefined, points: pts };
}

export function sohoWifiCheck(p: Project, id: string, o: { ssid: string; password?: string; band?: '2.4' | '5' }, pts = 2): Check {
  const w = D(p, id)?.soho?.wifi;
  const errs: string[] = [];
  if (!w?.enabled) errs.push('Wi-Fi wyłączone');
  if (w?.ssid !== o.ssid) errs.push(`SSID „${w?.ssid ?? ''}”`);
  if (o.password !== undefined && (w?.security !== 'wpa2' || w.password !== o.password)) errs.push(w?.security !== 'wpa2' ? 'brak WPA2-PSK' : 'inne hasło');
  if (o.band && w?.band !== o.band) errs.push(`pasmo ${w?.band} GHz`);
  return {
    label: `${nameOf(p, id)}: Wi-Fi „${o.ssid}”${o.password !== undefined ? ', WPA2-PSK z podanym hasłem' : ''}${o.band ? `, ${o.band} GHz` : ''}`,
    ok: !errs.length,
    detail: errs.join('; ') || undefined,
    points: pts,
  };
}

/** Przekierowanie portu działa: połączenie z Internetu na WAN:extPort trafia do intIp */
export function portForwardCheck(p: Project, m: NetworkModel, sohoId: string, cloudId: string, extPort: number, intIp: string, pts = 3): Check {
  const wan = parseIp(D(p, sohoId)?.soho?.wan.ip ?? '');
  const label = `Przekierowanie: Internet → ${nameOf(p, sohoId)}:${extPort} → ${intIp}`;
  if (wan === null) return { label, ok: false, detail: 'Brak adresu WAN', points: pts };
  const r = m.tcpConnect(cloudId, wan, extPort);
  const ok = r.ok && r.finalDst === parseIp(intIp);
  return {
    label,
    ok,
    detail: ok ? undefined : r.ok ? `Połączenie trafiło do ${r.finalDst != null ? ipToStr(r.finalDst) : '?'}` : [r.failure?.message, ...(r.failure?.hints ?? [])].filter(Boolean).join(' • '),
    points: pts,
  };
}

export function adminPasswordCheck(p: Project, id: string, expected?: string, pts = 1): Check {
  const pw = D(p, id)?.soho?.adminPassword;
  const ok = expected !== undefined ? pw === expected : !!pw && pw !== 'admin';
  return { label: `${nameOf(p, id)}: zmienione hasło administratora${expected ? ` na „${expected}”` : ''}`, ok, detail: ok ? undefined : 'Hasło nie zostało zmienione', points: pts };
}

// ---------------------------------------------------------------- zadania
// ---------------------------------------------------------------- drukarka, DHCP/DNS/IIS na serwerze (Etap 1, pkt 5–8)
const normMac = (s: string) => s.trim().toLowerCase().replace(/[-.]/g, ':');

/** Drukarka zainstalowana na hoście (port TCP/IP wskazujący adres drukarki) i osiągalna na porcie 9100 */
export function printerInstalledCheck(p: Project, m: NetworkModel, hostId: string, printerIp: string, pts = 2): Check {
  const h = D(p, hostId);
  const want = parseIp(printerIp);
  const resolve = (a: string) => parseIp(a) ?? (m.resolveName(hostId, a).ip ?? null);
  const pr = (h?.printers ?? []).find((x) => resolve(x.address) === want);
  let detail: string | undefined;
  if (!pr) detail = (h?.printers ?? []).length ? `Zainstalowane: ${(h?.printers ?? []).map((x) => `${x.name} (${x.address})`).join(', ')}` : 'Brak zainstalowanej drukarki (zakładka Drukarki → Dodaj drukarkę)';
  else {
    const c = m.tcpConnect(hostId, want!, 9100);
    if (!c.ok) detail = `Drukarka nie odpowiada na porcie 9100: ${c.failure?.message ?? ''}`;
  }
  return { label: `${nameOf(p, hostId)}: zainstalowana drukarka sieciowa na porcie TCP/IP ${printerIp}`, ok: !detail, detail, points: pts };
}

/** Na drukarce jest wydruk (strona testowa) wysłany z danego hosta */
export function testPageCheck(p: Project, printerId: string, hostId: string, pts = 1): Check {
  const jobs = D(p, printerId)?.printer?.jobs ?? [];
  const ok = jobs.some((j) => j.from === nameOf(p, hostId));
  return { label: `${nameOf(p, printerId)}: wydrukowana strona testowa z ${nameOf(p, hostId)}`, ok, detail: ok ? undefined : jobs.length ? `Wydruki tylko z: ${[...new Set(jobs.map((j) => j.from))].join(', ')}` : 'Brak wydruków', points: pts };
}

/** Zakres DHCP na serwerze + opcje 003/006/015 + czas dzierżawy */
export function serverDhcpCheck(
  p: Project,
  id: string,
  o: { start: string; end: string; mask: string; gateway?: string; dns?: string; domain?: string; lease?: number },
  pts = 2,
): Check[] {
  const d = D(p, id);
  const dh = d?.services?.dhcp;
  const pool = dh?.pool;
  const scopeErr: string[] = [];
  if (!dh?.enabled) scopeErr.push('usługa DHCP wyłączona');
  if (!eqIp(pool?.start, o.start) || !eqIp(pool?.end, o.end)) scopeErr.push(`zakres ${pool?.start || '—'}–${pool?.end || '—'}`);
  if (!eqMask(pool?.mask, o.mask)) scopeErr.push(`maska ${pool?.mask || '—'}`);
  if (o.lease !== undefined && (pool?.leaseMinutes ?? 480) !== o.lease) scopeErr.push(`dzierżawa ${pool?.leaseMinutes ?? 480} min`);
  const optErr: string[] = [];
  if (o.gateway && !eqIp(pool?.gateway, o.gateway)) optErr.push(`003 brama: ${pool?.gateway || '—'}`);
  if (o.dns && !eqIp(pool?.dns, o.dns)) optErr.push(`006 DNS: ${pool?.dns || '—'}`);
  if (o.domain && (pool?.domain ?? '').trim().toLowerCase() !== o.domain.toLowerCase()) optErr.push(`015 domena: ${pool?.domain || '—'}`);
  const opts = [o.gateway && `003 ${o.gateway}`, o.dns && `006 ${o.dns}`, o.domain && `015 ${o.domain}`].filter(Boolean).join(', ');
  return [
    {
      label: `${nameOf(p, id)}: zakres DHCP ${o.start}–${o.end} / ${o.mask}${o.lease !== undefined ? `, dzierżawa ${o.lease} min` : ''}`,
      ok: !scopeErr.length,
      detail: scopeErr.length ? `Jest — ${scopeErr.join(', ')}` : undefined,
      points: pts,
    },
    ...(opts ? [{ label: `${nameOf(p, id)}: opcje zakresu DHCP ${opts}`, ok: !optErr.length, detail: optErr.join('; ') || undefined, points: pts }] : []),
  ];
}

/** Rezerwacja DHCP (MAC klienta → IP) i faktycznie przydzielony adres z rezerwacji */
export function dhcpReservationCheck(p: Project, m: NetworkModel, srvId: string, clientId: string, ip: string, pts = 2): Check[] {
  const client = D(p, clientId);
  const mac = client?.ports.find((x) => x.medium !== 'wireless')?.mac ?? client?.ports[0]?.mac ?? '';
  const res = (D(p, srvId)?.services?.dhcp.pool.reservations ?? []).find((r) => normMac(r.mac) === normMac(mac));
  const info = m.dhcp.get(clientId);
  const got = m.primaryIp(clientId);
  return [
    {
      label: `${nameOf(p, srvId)}: rezerwacja DHCP dla ${nameOf(p, clientId)} (MAC ${mac}) → ${ip}`,
      ok: !!res && eqIp(res.ip, ip),
      detail: !res ? 'Brak rezerwacji z adresem MAC tej stacji (sprawdź ipconfig /all → Adres fizyczny)' : !eqIp(res.ip, ip) ? `Rezerwacja wskazuje ${res.ip}` : undefined,
      points: pts,
    },
    {
      label: `${nameOf(p, clientId)}: pobiera z DHCP zarezerwowany adres ${ip}`,
      ok: client?.net?.mode === 'dhcp' && got === parseIp(ip) && !!info?.reserved,
      detail: client?.net?.mode !== 'dhcp' ? 'Karta nie jest ustawiona na automatyczne uzyskiwanie adresu (DHCP)' : info && !info.ok ? info.message : `Adres: ${got !== null ? ipToStr(got) : '—'} (wykonaj ipconfig /renew)`,
      points: pts,
    },
  ];
}

/** Rekord w strefie wyszukiwania do przodu na serwerze DNS */
export function dnsZoneCheck(p: Project, srvId: string, zone: string, name: string, type: 'A' | 'CNAME', target: string, pts = 1): Check {
  const d = D(p, srvId);
  const z = (d?.services?.dns.zones ?? []).find((x) => x.name.trim().toLowerCase().replace(/\.$/, '') === zone.toLowerCase());
  const fqdn = name === '@' ? zone : `${name}.${zone}`;
  const rel = (n: string) => n.trim().toLowerCase().replace(/\.$/, '');
  const rec = z?.records.find((r) => r.type === type && [name.toLowerCase(), fqdn.toLowerCase()].includes(rel(r.name)));
  const okTarget = type === 'A' ? eqIp(rec?.value, target) : !!rec && [rel(target), rel(target).replace(`.${zone.toLowerCase()}`, '')].includes(rel(rec.value));
  const look = d ? serverDnsLookup(d, fqdn) : undefined;
  const errs: string[] = [];
  if (!d?.services?.dns.enabled) errs.push('rola serwera DNS wyłączona');
  if (!z) errs.push(`brak strefy „${zone}”`);
  else if (!rec) errs.push(`brak rekordu ${type} „${name}”`);
  else if (!okTarget) errs.push(`rekord wskazuje ${rec.value}`);
  else if (!look?.ip) errs.push(look?.hint ?? 'nazwa nie rozwiązuje się na adres');
  return { label: `${nameOf(p, srvId)}: strefa ${zone} — rekord ${type} ${fqdn} → ${target}`, ok: !errs.length, detail: errs.join('; ') || undefined, points: pts };
}

/** Witryna IIS o podanej nazwie z powiązaniem na porcie i dokumentem domyślnym */
export function iisSiteCheck(p: Project, srvId: string, o: { name: string; port: number; defaultDoc?: string }, pts = 2): Check {
  const d = D(p, srvId);
  const sites = d?.services ? sitesOf(d) : [];
  const w = sites.find((x) => x.name.trim().toLowerCase() === o.name.toLowerCase());
  const errs: string[] = [];
  if (!d?.services?.http.enabled) errs.push('rola serwera WWW (IIS) wyłączona');
  if (!w) errs.push(`brak witryny „${o.name}” (są: ${sites.map((x) => x.name).join(', ') || '—'})`);
  else {
    if (!w.enabled) errs.push('witryna zatrzymana');
    if (w.port !== o.port) errs.push(`powiązanie na porcie ${w.port}`);
    if (o.defaultDoc && w.defaultDoc.trim().toLowerCase() !== o.defaultDoc.toLowerCase()) errs.push(`dokument domyślny „${w.defaultDoc || '—'}”`);
  }
  return {
    label: `${nameOf(p, srvId)}: witryna IIS „${o.name}”, port ${o.port}${o.defaultDoc ? `, dokument domyślny ${o.defaultDoc}` : ''}`,
    ok: !errs.length,
    detail: errs.join('; ') || undefined,
    points: pts,
  };
}

/** Konfiguracja DNS hosta wskazuje podany serwer (np. 127.0.0.1 na samym serwerze) */
export function hostDnsCheck(p: Project, id: string, accepted: string[], pts = 1): Check {
  const n = D(p, id)?.net;
  const ok = accepted.some((a) => eqIp(n?.dns, a));
  return { label: `${nameOf(p, id)}: preferowany serwer DNS ${accepted.join(' lub ')}`, ok, detail: ok ? undefined : `Jest: ${n?.dns || '—'}`, points: pts };
}

export const TASKS: TaskDef[] = [
  task((x) => ({
    id: 't1',
    title: '1. Podstawowa sieć LAN (2 PC + Switch)',
    level: 'Podstawowy',
    summary: 'Połącz dwa komputery przez przełącznik i skonfiguruj adresację statyczną w jednej podsieci /24.',
    steps: [
      'Auto-MDIX jest WYŁĄCZONY — dobierz właściwy typ skrętki.',
      'Połącz PC1 z portem Fa0/1, a PC2 z portem Fa0/2 przełącznika Switch1.',
      `PC1: IP 192.168.${1 + x}.10, maska 255.255.255.0.`,
      `PC2: IP 192.168.${1 + x}.20, maska 255.255.255.0.`,
      `Sprawdź łączność poleceniem ping 192.168.${1 + x}.20 w terminalu PC1.`,
    ],
    build: () => {
      const p = emptyProject('Zadanie 1 – Podstawowa sieć LAN');
      p.taskId = 't1';
      dev(p, 'pc', 't1-pc1', 'PC1', 220, 380);
      dev(p, 'pc', 't1-pc2', 'PC2', 620, 380);
      dev(p, 'switch', 't1-sw', 'Switch1', 420, 200);
      return p;
    },
    check: (p, m) => [
      ...cableCheck(p, m, 't1-pc1', 't1-sw', 'straight'),
      ...cableCheck(p, m, 't1-pc2', 't1-sw', 'straight'),
      { label: 'PC1 podłączony do Fa0/1', ok: !!linkOnPort(p, 't1-sw', 'Fa0/1') && linkBetween(p, 't1-pc1', 't1-sw') === linkOnPort(p, 't1-sw', 'Fa0/1'), points: 1 },
      { label: 'PC2 podłączony do Fa0/2', ok: !!linkOnPort(p, 't1-sw', 'Fa0/2') && linkBetween(p, 't1-pc2', 't1-sw') === linkOnPort(p, 't1-sw', 'Fa0/2'), points: 1 },
      hostIpCheck(p, m, 't1-pc1', `192.168.${1 + x}.10`, '255.255.255.0', 2),
      hostIpCheck(p, m, 't1-pc2', `192.168.${1 + x}.20`, '255.255.255.0', 2),
      pingCheck(m, p, 't1-pc1', `192.168.${1 + x}.20`, true, 3),
      pingCheck(m, p, 't1-pc2', `192.168.${1 + x}.10`, true, 2),
    ],
  })),
  task((x) => ({
    id: 't2',
    title: '2. Bezpośrednie połączenie PC ↔ PC',
    level: 'Podstawowy',
    summary: 'Połącz dwa komputery bez przełącznika — klasyczna reguła doboru kabla przy wyłączonym Auto-MDIX.',
    steps: [
      'Auto-MDIX jest WYŁĄCZONY (karty pracują jako MDI).',
      'Połącz PC1:eth0 z PC2:eth0 właściwym kablem.',
      `PC1: 10.0.${x}.1/24, PC2: 10.0.${x}.2/24 (maska 255.255.255.0).`,
      'Brama domyślna nie jest wymagana.',
      'Zweryfikuj komunikację poleceniem ping.',
    ],
    build: () => {
      const p = emptyProject('Zadanie 2 – PC ↔ PC');
      p.taskId = 't2';
      dev(p, 'pc', 't2-pc1', 'PC1', 260, 300);
      dev(p, 'pc', 't2-pc2', 'PC2', 640, 300);
      return p;
    },
    check: (p, m) => [
      ...cableCheck(p, m, 't2-pc1', 't2-pc2', 'crossover', 2),
      { label: 'Auto-MDIX pozostaje wyłączony', ok: !p.settings.autoMdix, detail: p.settings.autoMdix ? 'Wyłącz Auto-MDIX na górnym pasku' : undefined, points: 1 },
      hostIpCheck(p, m, 't2-pc1', `10.0.${x}.1`, '255.255.255.0', 2),
      hostIpCheck(p, m, 't2-pc2', `10.0.${x}.2`, '255.255.255.0', 2),
      pingCheck(m, p, 't2-pc1', `10.0.${x}.2`, true, 3),
    ],
  })),
  task((x) => ({
    id: 't3',
    title: '3. Serwer DHCP, DNS i HTTP',
    level: 'Średni',
    summary: 'Uruchom usługi sieciowe na serwerze i skonfiguruj klientów do automatycznego pobierania adresów.',
    steps: [
      `Server1: adres statyczny 192.168.${10 + x}.5/24.`,
      `Włącz DHCP na Server1: pula 192.168.${10 + x}.100 – 192.168.${10 + x}.150, maska 255.255.255.0, DNS 192.168.${10 + x}.5.`,
      `Włącz DNS: rekord A „www.egzamin.local” → 192.168.${10 + x}.5.`,
      'Włącz HTTP (strona testowa).',
      'PC1 i PC2: ustaw tryb DHCP.',
      `Sprawdź: ipconfig /all, ping 192.168.${10 + x}.5, nslookup www.egzamin.local oraz przeglądarkę na PC2.`,
    ],
    build: () => {
      const p = emptyProject('Zadanie 3 – DHCP i DNS');
      p.taskId = 't3';
      p.settings.autoMdix = true;
      dev(p, 'switch', 't3-sw', 'Switch1', 450, 220);
      dev(p, 'server', 't3-srv', 'Server1', 450, 60);
      dev(p, 'pc', 't3-pc1', 'PC1', 250, 400);
      dev(p, 'pc', 't3-pc2', 'PC2', 650, 400);
      link(p, 'straight', 't3-srv', 'eth0', 't3-sw', 'Fa0/8');
      link(p, 'straight', 't3-pc1', 'eth0', 't3-sw', 'Fa0/1');
      link(p, 'straight', 't3-pc2', 'eth0', 't3-sw', 'Fa0/2');
      return p;
    },
    check: (p, m) => {
      const srv = D(p, 't3-srv')!;
      const s = srv.services!;
      const pool = s.dhcp.pool;
      const inPool = (id: string) => {
        const i = m.hostIface.get(id);
        const a = parseIp(`192.168.${10 + x}.100`)!, b = parseIp(`192.168.${10 + x}.150`)!;
        return D(p, id)?.net?.mode === 'dhcp' && i?.source === 'dhcp' && i.ip !== null && i.ip >= a && i.ip <= b;
      };
      const dhcpDetail = (id: string) => {
        if (D(p, id)?.net?.mode !== 'dhcp') return 'Klient ma ustawiony adres statyczny';
        return m.dhcp.get(id)?.message;
      };
      const rec = s.dns.records.find((r) => r.name.trim().toLowerCase() === 'www.egzamin.local');
      const dns = m.resolveName('t3-pc1', 'www.egzamin.local');
      const http = m.httpGet('t3-pc2', 'http://www.egzamin.local');
      return [
        hostIpCheck(p, m, 't3-srv', `192.168.${10 + x}.5`, '255.255.255.0', 2),
        { label: 'Usługa DHCP na Server1 włączona', ok: s.dhcp.enabled, points: 1 },
        {
          label: `Pula DHCP 192.168.${10 + x}.100 – 192.168.${10 + x}.150 /24`,
          ok: pool.start.trim() === `192.168.${10 + x}.100` && pool.end.trim() === `192.168.${10 + x}.150` && parseMask(pool.mask) === parseMask('255.255.255.0'),
          detail: `Jest: ${pool.start || '—'} – ${pool.end || '—'} / ${pool.mask || '—'}`,
          points: 2,
        },
        { label: `DHCP przekazuje DNS 192.168.${10 + x}.5`, ok: pool.dns.trim() === `192.168.${10 + x}.5`, points: 1 },
        { label: 'PC1 uzyskał adres z puli DHCP', ok: inPool('t3-pc1'), detail: inPool('t3-pc1') ? undefined : dhcpDetail('t3-pc1'), points: 2 },
        { label: 'PC2 uzyskał adres z puli DHCP', ok: inPool('t3-pc2'), detail: inPool('t3-pc2') ? undefined : dhcpDetail('t3-pc2'), points: 2 },
        { label: `Usługa DNS włączona z rekordem A www.egzamin.local → 192.168.${10 + x}.5`, ok: s.dns.enabled && rec?.ip.trim() === `192.168.${10 + x}.5`, points: 2 },
        pingCheck(m, p, 't3-pc1', `192.168.${10 + x}.5`, true, 1),
        { label: `nslookup www.egzamin.local z PC1 zwraca 192.168.${10 + x}.5`, ok: dns.ok && dns.ip === parseIp(`192.168.${10 + x}.5`), detail: dns.ok ? undefined : dns.error, points: 2 },
        { label: 'Usługa HTTP włączona na Server1', ok: s.http.enabled, points: 1 },
        { label: 'PC2 otwiera http://www.egzamin.local w przeglądarce', ok: http.ok, detail: http.ok ? undefined : http.error, points: 2 },
      ];
    },
  })),
  task((x) => ({
    id: 't4',
    title: '4. Podział na VLAN-y',
    level: 'Średni',
    summary: 'Odseparuj ruch działów na przełączniku zarządzalnym za pomocą VLAN-ów.',
    steps: [
      'Na Switch1 utwórz VLAN 10 o nazwie „Administracja” i VLAN 20 o nazwie „Ksiegowosc”.',
      'Porty Fa0/1 i Fa0/2 ustaw w trybie Access, VLAN 10.',
      'Porty Fa0/3 i Fa0/4 ustaw w trybie Access, VLAN 20.',
      `Hosty mają już adresy z jednej podsieci 192.168.${1 + x}.0/24 — sprawdź, że PC1↔PC2 i PC3↔PC4 komunikują się, a ruch między VLAN-ami jest zablokowany.`,
    ],
    build: () => {
      const p = emptyProject('Zadanie 4 – VLAN');
      p.taskId = 't4';
      p.settings.autoMdix = true;
      dev(p, 'switch', 't4-sw', 'Switch1', 450, 160);
      const ips = [`192.168.${1 + x}.11`, `192.168.${1 + x}.12`, `192.168.${1 + x}.21`, `192.168.${1 + x}.22`];
      ips.forEach((ip, k) =>
        dev(p, 'pc', `t4-pc${k + 1}`, `PC${k + 1}`, 180 + k * 180, 380, (d) => {
          d.net = { mode: 'static', ip, mask: '255.255.255.0', gateway: '', dns: '' };
        }),
      );
      for (let k = 1; k <= 4; k++) link(p, 'straight', `t4-pc${k}`, 'eth0', 't4-sw', `Fa0/${k}`);
      return p;
    },
    check: (p, m) => {
      const sw = D(p, 't4-sw')!;
      const v = (id: number) => sw.sw!.vlans.find((x) => x.id === id);
      const norm = (s?: string) => (s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l');
      const port = (n: string) => sw.ports.find((x) => x.name === n)!;
      const acc = (n: string, vlan: number): Check => ({
        label: `Port ${n}: tryb Access, VLAN ${vlan}`,
        ok: port(n).mode === 'access' && port(n).accessVlan === vlan,
        detail: `Jest: ${port(n).mode}, VLAN ${port(n).accessVlan}`,
        points: 1,
      });
      return [
        { label: 'VLAN 10 „Administracja” istnieje', ok: !!v(10) && norm(v(10)!.name) === 'administracja', detail: v(10) ? `Nazwa: ${v(10)!.name}` : 'Brak VLAN 10', points: 1 },
        { label: 'VLAN 20 „Ksiegowosc” istnieje', ok: !!v(20) && norm(v(20)!.name) === 'ksiegowosc', detail: v(20) ? `Nazwa: ${v(20)!.name}` : 'Brak VLAN 20', points: 1 },
        acc('Fa0/1', 10),
        acc('Fa0/2', 10),
        acc('Fa0/3', 20),
        acc('Fa0/4', 20),
        pingDevCheck(m, p, 't4-pc1', 't4-pc2', true),
        pingDevCheck(m, p, 't4-pc3', 't4-pc4', true),
        pingDevCheck(m, p, 't4-pc1', 't4-pc3', false),
        pingDevCheck(m, p, 't4-pc2', 't4-pc4', false),
      ];
    },
  })),
  task((x) => ({
    id: 't5',
    title: '5. Routing między VLAN-ami (Router-on-a-Stick)',
    level: 'Zaawansowany',
    summary: 'Umożliw komunikację między VLAN 10 i VLAN 20 przez jeden fizyczny port routera z subinterfejsami 802.1Q.',
    steps: [
      'Switch1 ma VLAN 10 (Fa0/1 – PC1) i VLAN 20 (Fa0/2 – PC2). Router1:Gi0/0 jest podłączony do Switch1:Fa0/8.',
      'Ustaw port Fa0/8 w trybie TRUNK (dozwolone co najmniej VLAN 10 i 20).',
      'Router1: włącz interfejs Gi0/0 (no shutdown).',
      `Utwórz subinterfejs Gi0/0.10 (VLAN 10) z adresem 192.168.${10 + x}.1/24 oraz Gi0/0.20 (VLAN 20) z adresem 192.168.${20 + x}.1/24.`,
      `Ustaw bramy domyślne: PC1 → 192.168.${10 + x}.1, PC2 → 192.168.${20 + x}.1.`,
      `Zweryfikuj ping oraz tracert z PC1 do PC2 (192.168.${20 + x}.10).`,
    ],
    build: () => {
      const p = emptyProject('Zadanie 5 – Router-on-a-Stick');
      p.taskId = 't5';
      p.settings.autoMdix = true;
      dev(p, 'router', 't5-r', 'Router1', 450, 60);
      dev(p, 'switch', 't5-sw', 'Switch1', 450, 230, (d) => {
        d.sw!.vlans.push({ id: 10, name: 'VLAN10' }, { id: 20, name: 'VLAN20' });
        d.ports.find((x) => x.name === 'Fa0/1')!.accessVlan = 10;
        d.ports.find((x) => x.name === 'Fa0/2')!.accessVlan = 20;
      });
      dev(p, 'pc', 't5-pc1', 'PC1', 260, 420, (d) => (d.net = { mode: 'static', ip: `192.168.${10 + x}.10`, mask: '255.255.255.0', gateway: '', dns: '' }));
      dev(p, 'pc', 't5-pc2', 'PC2', 640, 420, (d) => (d.net = { mode: 'static', ip: `192.168.${20 + x}.10`, mask: '255.255.255.0', gateway: '', dns: '' }));
      link(p, 'straight', 't5-pc1', 'eth0', 't5-sw', 'Fa0/1');
      link(p, 'straight', 't5-pc2', 'eth0', 't5-sw', 'Fa0/2');
      link(p, 'straight', 't5-r', 'Gi0/0', 't5-sw', 'Fa0/8');
      return p;
    },
    check: (p, m) => {
      const sw = D(p, 't5-sw')!;
      const r = D(p, 't5-r')!;
      const fa8 = sw.ports.find((x) => x.name === 'Fa0/8')!;
      const allowed = (v: number) => vlanAllowed(fa8, v);
      const g0 = r.ports.find((x) => x.name === 'Gi0/0')!;
      const sub = (vlan: number, ip: string): Check => {
        const s = r.router!.subifs.find((x) => x.parent === 'Gi0/0' && x.vlan === vlan);
        return {
          label: `Subinterfejs Gi0/0.${vlan}: encapsulation dot1Q ${vlan}, ${ip}/24`,
          ok: !!s && s.ip.trim() === ip && parseMask(s.mask) === parseMask('255.255.255.0') && !s.shutdown,
          detail: s ? `Jest: VLAN ${s.vlan}, ${s.ip || '—'} / ${s.mask || '—'}${s.shutdown ? ' (shutdown)' : ''}` : 'Brak subinterfejsu',
          points: 2,
        };
      };
      const gw = (id: string, g: string): Check => ({
        label: `${nameOf(p, id)}: brama domyślna ${g}`,
        ok: D(p, id)?.net?.gateway.trim() === g,
        detail: `Jest: ${D(p, id)?.net?.gateway || '—'}`,
        points: 1,
      });
      const tr = m.ping('t5-pc1', parseIp(`192.168.${20 + x}.10`)!);
      return [
        { label: 'Switch1 Fa0/8 w trybie TRUNK z VLAN 10 i 20', ok: fa8.mode === 'trunk' && allowed(10) && allowed(20), detail: `Jest: ${fa8.mode}${fa8.mode === 'trunk' ? `, allowed: ${fa8.allowedVlans}` : ''}`, points: 2 },
        { label: 'Router1 Gi0/0 włączony (no shutdown)', ok: !g0.shutdown, points: 1 },
        sub(10, `192.168.${10 + x}.1`),
        sub(20, `192.168.${20 + x}.1`),
        gw('t5-pc1', `192.168.${10 + x}.1`),
        gw('t5-pc2', `192.168.${20 + x}.1`),
        pingCheck(m, p, 't5-pc1', `192.168.${10 + x}.1`, true, 1),
        pingCheck(m, p, 't5-pc1', `192.168.${20 + x}.10`, true, 3),
        { label: 'tracert PC1 → PC2 przechodzi przez Router1', ok: tr.ok && tr.hops.some((h) => h.deviceId === 't5-r'), points: 1 },
      ];
    },
  })),
  task((x) => ({
    id: 't6',
    title: '6. Sieć SOHO z Wi-Fi i dostępem do Internetu',
    level: 'Zaawansowany',
    summary: 'Skonfiguruj router brzegowy (WAN, LAN, DHCP, NAT), punkt dostępowy WPA2 i podłącz laptopa bezprzewodowo.',
    steps: [
      'Router1 WAN: 203.0.113.2 / 255.255.255.252, no shutdown. Trasa domyślna 0.0.0.0/0 przez 203.0.113.1 (ISP).',
      `Router1 Gi0/0 (LAN): 192.168.${x}.1 / 255.255.255.0, no shutdown.`,
      `DHCP na Router1 (interfejs Gi0/0): pula 192.168.${x}.100 – 192.168.${x}.199, brama 192.168.${x}.1, DNS 8.8.8.8.`,
      'Włącz NAT (maskaradę) z interfejsem zewnętrznym WAN.',
      `AP1: SSID „${wifiName(x, 'INF02-WiFi')}”, zabezpieczenia WPA2-PSK, hasło „Egzamin2025!”, tryb AP.`,
      `Laptop1: połącz z siecią ${wifiName(x, 'INF02-WiFi')} (DHCP).`,
      'Z Laptop1 wykonaj ping 8.8.8.8 oraz nslookup dns.google.',
    ],
    build: () => {
      const p = emptyProject('Zadanie 6 – SOHO + Wi-Fi + WAN');
      p.taskId = 't6';
      p.settings.autoMdix = true;
      dev(p, 'cloud', 't6-isp', 'Internet', 760, 120);
      dev(p, 'router', 't6-r', 'Router1', 480, 120);
      dev(p, 'switch', 't6-sw', 'Switch1', 480, 300);
      dev(p, 'ap', 't6-ap', 'AP1', 280, 420);
      dev(p, 'laptop', 't6-lap', 'Laptop1', 120, 560);
      dev(p, 'pc', 't6-pc', 'PC1', 640, 470, (d) => (d.net = { mode: 'dhcp', ip: '', mask: '', gateway: '', dns: '' }));
      link(p, 'straight', 't6-r', 'WAN', 't6-isp', 'eth0');
      link(p, 'straight', 't6-r', 'Gi0/0', 't6-sw', 'Fa0/1');
      link(p, 'straight', 't6-ap', 'eth0', 't6-sw', 'Fa0/2');
      link(p, 'straight', 't6-pc', 'eth0', 't6-sw', 'Fa0/3');
      return p;
    },
    check: (p, m) => {
      const r = D(p, 't6-r')!;
      const ap = D(p, 't6-ap')!.ap!;
      const wan = r.ports.find((x) => x.name === 'WAN')!;
      const lan = r.ports.find((x) => x.name === 'Gi0/0')!;
      const def = r.router!.routes.find((x) => parseIp(x.network) === 0 && parseMask(x.mask) === 0);
      const pool = r.router!.dhcpPools.find((x) => x.iface === 'Gi0/0' && x.enabled);
      const lapI = m.hostIface.get('t6-lap');
      const lo = parseIp(`192.168.${x}.100`)!, hi = parseIp(`192.168.${x}.199`)!;
      const lapDhcp = D(p, 't6-lap')?.net?.mode === 'dhcp' && lapI?.source === 'dhcp' && lapI.ip !== null && lapI.ip >= lo && lapI.ip <= hi;
      const wifi = m.wifi.get('t6-lap');
      const dns = m.resolveName('t6-lap', 'dns.google');
      return [
        { label: 'WAN: 203.0.113.2 /30, interfejs włączony', ok: wan.ip.trim() === '203.0.113.2' && parseMask(wan.mask) === parseMask('255.255.255.252') && !wan.shutdown, detail: `Jest: ${wan.ip || '—'} / ${wan.mask || '—'}${wan.shutdown ? ' (shutdown)' : ''}`, points: 2 },
        { label: 'Trasa domyślna 0.0.0.0/0 → 203.0.113.1', ok: def?.nextHop.trim() === '203.0.113.1', detail: def ? `Next-hop: ${def.nextHop}` : 'Brak trasy domyślnej', points: 2 },
        { label: `LAN Gi0/0: 192.168.${x}.1 /24, interfejs włączony`, ok: lan.ip.trim() === `192.168.${x}.1` && parseMask(lan.mask) === parseMask('255.255.255.0') && !lan.shutdown, detail: `Jest: ${lan.ip || '—'} / ${lan.mask || '—'}${lan.shutdown ? ' (shutdown)' : ''}`, points: 2 },
        {
          label: `Pula DHCP na Gi0/0: 192.168.${x}.100 – 192.168.${x}.199, brama .1, DNS 8.8.8.8`,
          ok: !!pool && pool.start.trim() === `192.168.${x}.100` && pool.end.trim() === `192.168.${x}.199` && pool.gateway.trim() === `192.168.${x}.1` && pool.dns.trim() === '8.8.8.8',
          detail: pool ? `Jest: ${pool.start}–${pool.end}, gw ${pool.gateway || '—'}, dns ${pool.dns || '—'}` : 'Brak puli przypisanej do Gi0/0',
          points: 2,
        },
        { label: 'NAT włączony, interfejs zewnętrzny WAN', ok: r.router!.nat.enabled && r.router!.nat.outside === 'WAN', points: 2 },
        { label: `AP1: SSID „${wifiName(x, 'INF02-WiFi')}”`, ok: ap.ssid === `${wifiName(x, 'INF02-WiFi')}`, detail: `Jest: "${ap.ssid}"`, points: 1 },
        { label: 'AP1: WPA2-PSK z hasłem „Egzamin2025!”', ok: ap.security === 'wpa2' && ap.password === 'Egzamin2025!', points: 2 },
        { label: 'AP1 pracuje w trybie AP', ok: ap.mode === 'ap', points: 1 },
        { label: 'Laptop1 połączony z siecią Wi-Fi', ok: !!wifi?.ok, detail: wifi?.message, points: 2 },
        { label: 'Laptop1 otrzymał adres z puli DHCP routera', ok: lapDhcp, detail: lapDhcp ? undefined : m.dhcp.get('t6-lap')?.message ?? (D(p, 't6-lap')?.net?.mode !== 'dhcp' ? 'Laptop nie korzysta z DHCP' : undefined), points: 2 },
        pingCheck(m, p, 't6-lap', '8.8.8.8', true, 3),
        { label: 'nslookup dns.google z Laptop1 zwraca 8.8.8.8', ok: dns.ok && dns.ip === parseIp('8.8.8.8'), detail: dns.ok ? undefined : dns.error, points: 1 },
      ];
    },
  })),
  task((x) => ({
    id: 't7',
    title: '7. Ruter SOHO, przełącznik zarządzalny i serwer WWW',
    level: 'Zaawansowany',
    summary: 'Skonfiguruj ruter z interfejsem WWW (WAN, LAN, DHCP, Wi-Fi, przekierowanie portu), adres zarządzający przełącznika, nazwy połączeń i zaporę.',
    steps: [
      'Okablowanie jest gotowe. Ruter (panel WWW, login admin / admin): WAN 203.0.113.2 / 255.255.255.252, brama 203.0.113.1, DNS 8.8.8.8 i 8.8.4.4.',
      `Ruter: LAN 192.168.${10 + x}.1 / 255.255.255.0; serwer DHCP 192.168.${10 + x}.100–192.168.${10 + x}.150, dzierżawa 60 min.`,
      `Ruter: Wi-Fi „${wifiName(x, 'INF02_Egzamin')}”, WPA2-PSK, hasło Egzamin2024, pasmo 5 GHz. Zmień hasło administratora na „Zaq1@wsx”.`,
      `Przełącznik: adres zarządzający 192.168.${10 + x}.2 / 24 w VLAN 1, brama 192.168.${10 + x}.1.`,
      `Serwer: 192.168.${10 + x}.10 / 24, brama i DNS 192.168.${10 + x}.1, połączenie sieciowe „LAN_WWW”, włączona usługa WWW i reguła zapory zezwalająca na ping.`,
      'Stacja1: adres z DHCP, połączenie sieciowe „LAN1”.',
      `Ruter: przekierowanie TCP 80 z Internetu do serwera 192.168.${10 + x}.10:80.`,
    ],
    build: () => {
      const p = emptyProject('Zadanie 7 – Ruter SOHO');
      p.taskId = 't7';
      p.settings.autoMdix = true;
      dev(p, 'cloud', 't7-isp', 'Internet', 700, 90);
      dev(p, 'soho', 't7-r', 'Ruter', 480, 170);
      dev(p, 'switch', 't7-sw', 'Przełącznik', 480, 330);
      dev(p, 'pc', 't7-pc', 'Stacja1', 300, 480, (d) => {
        d.firewall!.icmpEcho = false;
        d.net!.mode = 'static';
      });
      dev(p, 'server', 't7-srv', 'Serwer', 660, 480, (d) => void (d.firewall!.icmpEcho = false));
      link(p, 'straight', 't7-isp', 'eth0', 't7-r', 'WAN');
      link(p, 'straight', 't7-r', 'LAN1', 't7-sw', 'Fa0/1');
      link(p, 'straight', 't7-pc', 'eth0', 't7-sw', 'Fa0/2');
      link(p, 'straight', 't7-srv', 'eth0', 't7-sw', 'Fa0/3');
      return p;
    },
    check: (p, m) => {
      const pcDhcp = D(p, 't7-pc')?.net?.mode === 'dhcp' && m.hostIface.get('t7-pc')?.source === 'dhcp';
      const web = m.httpGet('t7-pc', `http://192.168.${10 + x}.10`);
      return [
        sohoWanCheck(p, 't7-r', { ip: '203.0.113.2', mask: '255.255.255.252', gateway: '203.0.113.1', dns1: '8.8.8.8', dns2: '8.8.4.4' }, 3),
        sohoLanCheck(p, 't7-r', `192.168.${10 + x}.1`, '255.255.255.0', 1, 2),
        sohoDhcpCheck(p, 't7-r', { start: `192.168.${10 + x}.100`, end: `192.168.${10 + x}.150`, lease: 60 }, 2),
        sohoWifiCheck(p, 't7-r', { ssid: `${wifiName(x, 'INF02_Egzamin')}`, password: 'Egzamin2024', band: '5' }, 2),
        adminPasswordCheck(p, 't7-r', 'Zaq1@wsx', 1),
        mgmtIpCheck(p, m, 't7-sw', `192.168.${10 + x}.2`, '255.255.255.0', `192.168.${10 + x}.1`, 1, 2),
        hostIpCheck(p, m, 't7-srv', `192.168.${10 + x}.10`, '255.255.255.0', 2),
        connNameCheck(p, 't7-srv', 'LAN_WWW'),
        connNameCheck(p, 't7-pc', 'LAN1'),
        { label: 'Stacja1 otrzymała adres z DHCP rutera', ok: pcDhcp, detail: pcDhcp ? undefined : (m.dhcp.get('t7-pc')?.message ?? 'Stacja1 nie korzysta z DHCP'), points: 2 },
        icmpAllowedCheck(p, m, 't7-srv', 't7-pc', 2),
        pingCheck(m, p, 't7-pc', `192.168.${10 + x}.2`, true, 2),
        pingCheck(m, p, 't7-pc', '8.8.8.8', true, 2),
        { label: `Stacja1 otwiera stronę http://192.168.${10 + x}.10`, ok: web.ok, detail: web.ok ? undefined : web.error, points: 2 },
        portForwardCheck(p, m, 't7-r', 't7-isp', 80, `192.168.${10 + x}.10`, 3),
      ];
    },
  })),
  task((x) => {
    const srv = `192.168.0.${10 + x}`, prn = `192.168.0.${200 + x}`, rsv = `192.168.0.${50 + x}`;
    return {
      id: 't8',
      title: '8. Serwer usług + drukarka sieciowa',
      level: 'Zaawansowany',
      summary: 'Drukarka z adresem statycznym, DHCP z rezerwacją i opcjami, strefa DNS egzamin.local oraz witryna IIS na porcie 8080.',
      steps: [
        'Połącz przełącznik z serwerem, drukarką i stacją kablami prostymi (dowolne porty Fa).',
        `Drukarka: adres statyczny ${prn} / 255.255.255.0, brama 192.168.0.1.`,
        `Serwer: adres statyczny ${srv} / 24, brama 192.168.0.1, preferowany DNS 127.0.0.1 (localhost).`,
        `DHCP na serwerze: zakres 192.168.0.100–192.168.0.150 / 255.255.255.0, dzierżawa 240 min, opcje 003 = 192.168.0.1, 006 = ${srv}, 015 = egzamin.local.`,
        `Rezerwacja DHCP: Stacja1 (adres MAC z ipconfig /all) → ${rsv}. Stacja1 pobiera adres automatycznie (ipconfig /renew).`,
        `DNS: strefa wyszukiwania do przodu egzamin.local z rekordami A www → ${srv}, A drukarka → ${prn} oraz CNAME intranet → www.egzamin.local.`,
        'IIS: witryna „egzamin” (ścieżka C:\\inetpub\\egzamin), powiązanie port 8080, dokument domyślny index.html.',
        `Stacja1: zainstaluj drukarkę przez port TCP/IP ${prn} i wydrukuj stronę testową.`,
        'Sprawdź: ipconfig /all, nslookup intranet.egzamin.local, przeglądarka http://www.egzamin.local:8080.',
      ],
      build: () => {
        const p = emptyProject(`Zadanie 8 — serwer usług i drukarka`);
        p.taskId = 't8';
        dev(p, 'switch', 't8-sw', 'Przełącznik', 420, 200);
        dev(p, 'server', 't8-srv', 'Serwer', 180, 400);
        dev(p, 'printer', 't8-prn', 'Drukarka', 420, 420);
        dev(p, 'pc', 't8-st', 'Stacja1', 660, 400, (d) => (d.net = { ...d.net!, mode: 'dhcp' }));
        return p;
      },
      check: (p, m) => {
        const web = m.httpGet('t8-st', 'http://www.egzamin.local:8080');
        const cname = m.resolveName('t8-st', 'intranet.egzamin.local');
        return [
          ...cableCheck(p, m, 't8-srv', 't8-sw', 'straight', 1),
          ...cableCheck(p, m, 't8-prn', 't8-sw', 'straight', 1),
          ...cableCheck(p, m, 't8-st', 't8-sw', 'straight', 1),
          hostIpCheck(p, m, 't8-prn', prn, '255.255.255.0', 2),
          hostIpCheck(p, m, 't8-srv', srv, '255.255.255.0', 2),
          hostDnsCheck(p, 't8-srv', ['127.0.0.1', srv], 1),
          ...serverDhcpCheck(p, 't8-srv', { start: '192.168.0.100', end: '192.168.0.150', mask: '255.255.255.0', lease: 240, gateway: '192.168.0.1', dns: srv, domain: 'egzamin.local' }, 2),
          ...dhcpReservationCheck(p, m, 't8-srv', 't8-st', rsv, 2),
          dnsZoneCheck(p, 't8-srv', 'egzamin.local', 'www', 'A', srv, 1),
          dnsZoneCheck(p, 't8-srv', 'egzamin.local', 'drukarka', 'A', prn, 1),
          dnsZoneCheck(p, 't8-srv', 'egzamin.local', 'intranet', 'CNAME', 'www.egzamin.local', 1),
          { label: `nslookup intranet.egzamin.local ze Stacji1 zwraca ${srv}`, ok: cname.ok && cname.ip === parseIp(srv), detail: cname.ok ? `Zwrócono ${cname.ip != null ? ipToStr(cname.ip) : '—'}` : cname.error, points: 2 },
          iisSiteCheck(p, 't8-srv', { name: 'egzamin', port: 8080, defaultDoc: 'index.html' }, 2),
          { label: 'Stacja1 otwiera http://www.egzamin.local:8080', ok: web.ok && web.site?.toLowerCase() === 'egzamin', detail: web.ok ? (web.site ? `Odpowiedziała witryna „${web.site}”` : undefined) : [web.error, ...web.hints].filter(Boolean).join(' • '), points: 2 },
          pingCheck(m, p, 't8-st', prn, true, 1),
          printerInstalledCheck(p, m, 't8-st', prn, 2),
          testPageCheck(p, 't8-prn', 't8-st', 2),
        ];
      },
    };
  }),
];

export function runTask(task: TaskDef, project: Project): TaskResult {
  const m = new NetworkModel(project);
  const checks = task.check(project, m);
  const max = checks.reduce((s, c) => s + c.points, 0);
  const score = checks.reduce((s, c) => s + (c.ok ? c.points : 0), 0);
  return { taskId: task.id, checks, score, max, percent: max ? Math.round((score / max) * 100) : 0, time: new Date().toLocaleTimeString('pl-PL') };
}

