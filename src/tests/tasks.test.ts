import { describe, expect, it } from 'vitest';
import { TASKS, runTask } from '../tasks/tasks';
import type { Project, WebSite } from '../engine/types';
import { D, link, port, setIp } from './helpers';

const score = (p: Project) => {
  const r = runTask(TASKS.find((t) => t.id === p.taskId)!, p);
  return { pct: r.percent, failed: r.checks.filter((c) => !c.ok).map((c) => `${c.label} | ${c.detail}`) };
};
const build = (id: string) => TASKS.find((t) => t.id === id)!.build(0);

describe('zadania INF.02 — rozwiązania wzorcowe dają 100%', () => {
  it('T1 — podstawowa sieć LAN (z wykryciem błędów)', () => {
    const p = build('t1');
    link(p, 'straight', 't1-pc1', 'eth0', 't1-sw', 'Fa0/1');
    link(p, 'crossover', 't1-pc2', 'eth0', 't1-sw', 'Fa0/2');
    setIp(p, 't1-pc1', '192.168.1.10');
    setIp(p, 't1-pc2', '192.168.1.20', '255.255.255.128');
    expect(score(p).pct).toBeLessThan(60);
    p.links[1].type = 'straight';
    setIp(p, 't1-pc2', '192.168.1.20');
    expect(score(p)).toEqual({ pct: 100, failed: [] });
  });

  it('T2 — PC ↔ PC kablem skrosowanym', () => {
    const p = build('t2');
    link(p, 'crossover', 't2-pc1', 'eth0', 't2-pc2', 'eth0');
    setIp(p, 't2-pc1', '10.0.0.1');
    setIp(p, 't2-pc2', '10.0.0.2');
    expect(score(p)).toEqual({ pct: 100, failed: [] });
  });

  it('T3 — serwer DHCP/DNS/WWW', () => {
    const p = build('t3');
    setIp(p, 't3-srv', '192.168.10.5');
    const s = D(p, 't3-srv').services!;
    s.dhcp.enabled = true;
    Object.assign(s.dhcp.pool, { start: '192.168.10.100', end: '192.168.10.150', mask: '255.255.255.0', dns: '192.168.10.5' });
    s.dns.enabled = true;
    s.dns.records.push({ id: 'r', name: 'www.egzamin.local', ip: '192.168.10.5' });
    s.http.enabled = true;
    D(p, 't3-pc1').net!.mode = 'dhcp';
    D(p, 't3-pc2').net!.mode = 'dhcp';
    expect(score(p)).toEqual({ pct: 100, failed: [] });
  });

  it('T4 — VLAN-y na przełączniku', () => {
    const p = build('t4');
    const sw = D(p, 't4-sw');
    sw.sw!.vlans.push({ id: 10, name: 'Administracja' }, { id: 20, name: 'Księgowość' });
    ['Fa0/1', 'Fa0/2'].forEach((n) => (port(p, 't4-sw', n).accessVlan = 10));
    ['Fa0/3', 'Fa0/4'].forEach((n) => (port(p, 't4-sw', n).accessVlan = 20));
    expect(score(p)).toEqual({ pct: 100, failed: [] });
  });

  it('T5 — router-on-a-stick (routing między VLAN)', () => {
    const p = build('t5');
    const fa8 = port(p, 't5-sw', 'Fa0/8');
    fa8.mode = 'trunk';
    fa8.allowedVlans = '10,20';
    const r = D(p, 't5-r');
    port(p, 't5-r', 'Gi0/0').shutdown = false;
    r.router!.subifs.push(
      { id: 'a', parent: 'Gi0/0', vlan: 10, ip: '192.168.10.1', mask: '255.255.255.0', shutdown: false },
      { id: 'b', parent: 'Gi0/0', vlan: 20, ip: '192.168.20.1', mask: '255.255.255.0', shutdown: false },
    );
    D(p, 't5-pc1').net!.gateway = '192.168.10.1';
    D(p, 't5-pc2').net!.gateway = '192.168.20.1';
    expect(score(p)).toEqual({ pct: 100, failed: [] });
    fa8.mode = 'access';
    expect(score(p).pct).toBeLessThan(100);
  });

  it('T6 — NAT, DHCP na routerze, Wi-Fi', () => {
    const p = build('t6');
    const r = D(p, 't6-r');
    Object.assign(port(p, 't6-r', 'WAN'), { ip: '203.0.113.2', mask: '255.255.255.252', shutdown: false });
    Object.assign(port(p, 't6-r', 'Gi0/0'), { ip: '192.168.0.1', mask: '255.255.255.0', shutdown: false });
    r.router!.routes.push({ id: 'd', network: '0.0.0.0', mask: '0.0.0.0', nextHop: '203.0.113.1' });
    r.router!.dhcpPools.push({ id: 'p', name: 'LAN', iface: 'Gi0/0', enabled: true, start: '192.168.0.100', end: '192.168.0.199', mask: '255.255.255.0', gateway: '192.168.0.1', dns: '8.8.8.8', excluded: '' });
    Object.assign(D(p, 't6-ap').ap!, { ssid: 'INF02-WiFi', security: 'wpa2', password: 'Egzamin2025!', mode: 'ap' });
    D(p, 't6-lap').wifi = { ssid: 'INF02-WiFi', password: 'Egzamin2025!' };
    expect(score(p).pct).toBeLessThan(100); // bez NAT brak Internetu
    r.router!.nat.enabled = true;
    expect(score(p)).toEqual({ pct: 100, failed: [] });
  });

  it('T7 — ruter SOHO, SVI, nazwy połączeń, zapora, przekierowanie portu', () => {
    const p = build('t7');
    expect(score(p).pct).toBeLessThan(20);
    const s = D(p, 't7-r').soho!;
    Object.assign(s.wan, { ip: '203.0.113.2', mask: '255.255.255.252', gateway: '203.0.113.1', dns1: '8.8.8.8', dns2: '8.8.4.4' });
    Object.assign(s.vlans[0], { ip: '192.168.10.1', mask: '255.255.255.0' });
    Object.assign(s.vlans[0].dhcp, { enabled: true, start: '192.168.10.100', end: '192.168.10.150', leaseMinutes: 60, gateway: '192.168.10.1', dns1: '192.168.10.1' });
    Object.assign(s.wifi, { ssid: 'INF02_Egzamin', security: 'wpa2', password: 'Egzamin2024', band: '5' });
    s.adminPassword = 'Zaq1@wsx';
    s.forwards.push({ id: 'f', name: 'WWW', proto: 'TCP', extPort: 80, intIp: '192.168.10.10', intPort: 80, enabled: true });
    Object.assign(D(p, 't7-sw').sw!.mgmt!, { vlan: 1, ip: '192.168.10.2', mask: '255.255.255.0', gateway: '192.168.10.1' });
    setIp(p, 't7-srv', '192.168.10.10', '255.255.255.0', '192.168.10.1', '192.168.10.1');
    D(p, 't7-srv').net!.connName = 'LAN_WWW';
    D(p, 't7-srv').services!.http.enabled = true;
    D(p, 't7-pc').net!.mode = 'dhcp';
    D(p, 't7-pc').net!.connName = 'LAN1';
    const before = score(p);
    expect(before.failed.some((f) => f.includes('zapora'))).toBe(true);
    D(p, 't7-srv').firewall!.icmpEcho = true;
    expect(score(p)).toEqual({ pct: 100, failed: [] });
  });
});

describe('Tryb egzaminacyjny — checklista wykrywa błędy', () => {
  it('stan startowy żadnego zadania nie jest zaliczony, a każdy punkt ma dodatnią wagę', () => {
    for (const t of TASKS) {
      const p = t.build(3);
      const r = runTask(t, p);
      expect(r.checks.length, t.id).toBeGreaterThanOrEqual(5);
      expect(r.checks.every((c) => c.points > 0), t.id).toBe(true);
      expect(r.percent, t.id).toBeLessThan(100);
      expect(r.max, t.id).toBe(r.checks.reduce((s, c) => s + c.points, 0));
    }
  });

  it('co najmniej 6 zadań, unikalne id i numerowane tytuły', () => {
    expect(TASKS.length).toBeGreaterThanOrEqual(6);
    expect(new Set(TASKS.map((t) => t.id)).size).toBe(TASKS.length);
    TASKS.forEach((t, k) => expect(t.title.startsWith(`${k + 1}.`), t.id).toBe(true));
  });

  it('T3 — klient ze statycznym adresem zamiast DHCP jest wskazany z powodem', () => {
    const p = build('t3');
    setIp(p, 't3-srv', '192.168.10.5');
    const s = D(p, 't3-srv').services!;
    s.dhcp.enabled = true;
    Object.assign(s.dhcp.pool, { start: '192.168.10.100', end: '192.168.10.150', mask: '255.255.255.0', dns: '192.168.10.5' });
    D(p, 't3-pc1').net!.mode = 'dhcp';
    const f = score(p).failed.find((x) => x.startsWith('PC2 uzyskał adres z puli DHCP'));
    expect(f).toMatch(/adres statyczny/);
    expect(score(p).failed.some((x) => x.startsWith('PC1 uzyskał'))).toBe(false);
  });

  it('T4 — wszystkie porty w jednym VLAN-ie: brak izolacji jest wykrywany', () => {
    const p = build('t4');
    D(p, 't4-sw').sw!.vlans.push({ id: 10, name: 'Administracja' }, { id: 20, name: 'Ksiegowosc' });
    ['Fa0/1', 'Fa0/2', 'Fa0/3', 'Fa0/4'].forEach((n) => (port(p, 't4-sw', n).accessVlan = 10));
    const { failed } = score(p);
    expect(failed.some((x) => x.includes('NIE przechodzi') && x.includes('powinien być zablokowany'))).toBe(true);
    expect(failed.some((x) => x.startsWith('Port Fa0/3: tryb Access, VLAN 20'))).toBe(true);
  });
});

describe('numer stanowiska X (Etap 1, pkt 9)', () => {
  const t = (id: string) => TASKS.find((k) => k.id === id)!;

  it('build() losuje X z zakresu 1–20 i zapisuje go w projekcie', () => {
    for (let k = 0; k < 50; k++) {
      const x = t('t1').build().stationX!;
      expect(x).toBeGreaterThanOrEqual(1);
      expect(x).toBeLessThanOrEqual(20);
    }
  });

  it('X jest podstawiany w treści poleceń i w checklistach', () => {
    expect(t('t1').steps(7).join(' ')).toContain('192.168.8.10');
    expect(t('t6').steps(7).join(' ')).toContain('egzamin_07');
    expect(t('t7').steps(12).join(' ')).toContain('egzamin_12');
    expect(t('t8').steps(5).join(' ')).toContain('192.168.0.205');
    const p = t('t1').build(7);
    expect(p.stationX).toBe(7);
    const labels = runTask(t('t1'), p).checks.map((c) => c.label).join(' ');
    expect(labels).toContain('192.168.8.10');
    expect(labels).not.toContain('192.168.1.10');
  });

  it('T1 z X = 7 — rozwiązanie z adresami stanowiska daje 100%, adresy bazowe już nie', () => {
    const p = t('t1').build(7);
    link(p, 'straight', 't1-pc1', 'eth0', 't1-sw', 'Fa0/1');
    link(p, 'straight', 't1-pc2', 'eth0', 't1-sw', 'Fa0/2');
    setIp(p, 't1-pc1', '192.168.1.10');
    setIp(p, 't1-pc2', '192.168.1.20');
    expect(score(p).pct).toBeLessThan(100);
    setIp(p, 't1-pc1', '192.168.8.10');
    setIp(p, 't1-pc2', '192.168.8.20');
    expect(score(p)).toEqual({ pct: 100, failed: [] });
  });

  it('stary zapis zadania bez stationX jest oceniany według adresów pierwotnych', () => {
    const p = t('t2').build(9);
    delete p.stationX;
    link(p, 'crossover', 't2-pc1', 'eth0', 't2-pc2', 'eth0');
    setIp(p, 't2-pc1', '10.0.0.1');
    setIp(p, 't2-pc2', '10.0.0.2');
    expect(score(p)).toEqual({ pct: 100, failed: [] });
  });
});

describe('T8 — serwer usług i drukarka (X = 7)', () => {
  it('rozwiązanie wzorcowe daje 100%, a brak wydruku/rezerwacji jest wykrywany', () => {
    const p = TASKS.find((k) => k.id === 't8')!.build(7);
    expect(score(p).pct).toBeLessThan(10);
    link(p, 'straight', 't8-srv', 'eth0', 't8-sw', 'Fa0/1');
    link(p, 'straight', 't8-prn', 'eth0', 't8-sw', 'Fa0/2');
    link(p, 'straight', 't8-st', 'eth0', 't8-sw', 'Fa0/3');
    setIp(p, 't8-prn', '192.168.0.207', '255.255.255.0', '192.168.0.1');
    setIp(p, 't8-srv', '192.168.0.17', '255.255.255.0', '192.168.0.1', '127.0.0.1');
    const s = D(p, 't8-srv').services!;
    s.dhcp.enabled = true;
    Object.assign(s.dhcp.pool, { start: '192.168.0.100', end: '192.168.0.150', mask: '255.255.255.0', gateway: '192.168.0.1', dns: '192.168.0.17', domain: 'egzamin.local', leaseMinutes: 240 });
    s.dns.enabled = true;
    s.dns.zones = [
      {
        id: 'z',
        name: 'egzamin.local',
        records: [
          { id: 'a', name: 'www', type: 'A', value: '192.168.0.17' },
          { id: 'b', name: 'drukarka', type: 'A', value: '192.168.0.207' },
          { id: 'c', name: 'intranet', type: 'CNAME', value: 'www.egzamin.local' },
        ],
      },
    ];
    s.http.enabled = true;
    const site: WebSite = { id: 'w', name: 'egzamin', path: 'C:\\inetpub\\egzamin', ip: '*', port: 8080, host: '', defaultDoc: 'index.html', enabled: true, title: 'Egzamin', body: 'ok' };
    s.http.sites = [site];
    D(p, 't8-st').printers = [{ id: 'pr', name: 'Drukarka', address: '192.168.0.207', portName: 'IP_192.168.0.207', isDefault: true }];
    D(p, 't8-prn').printer!.jobs.push({ id: 'j', from: 'Stacja1', title: 'Strona testowa', time: '' });
    const before = score(p);
    expect(before.failed.some((f) => f.includes('rezerwac'))).toBe(true);
    s.dhcp.pool.reservations = [{ id: 'r', name: 'Stacja1', mac: D(p, 't8-st').ports[0].mac.toUpperCase().replace(/:/g, '-'), ip: '192.168.0.57' }];
    expect(score(p)).toEqual({ pct: 100, failed: [] });
    D(p, 't8-prn').printer!.jobs = [];
    expect(score(p).failed.some((f) => f.includes('strona testowa'))).toBe(true);
  });
});
