import { describe, expect, it } from 'vitest';
import { parseIp } from '../engine/ip';
import { applyCliEffect, cliEffect } from '../engine/cli';
import { normalizeProject } from '../engine/factory';
import type { Project, WebSite } from '../engine/types';
import { cli, D, dev, link, model, project, setIp } from './helpers';

const ip = (s: string) => parseIp(s)!;

/** Serwer 192.168.1.10 + przełącznik + 2 stacje */
function lan(): Project {
  const p = project();
  dev(p, 'switch', 'sw', 'SW', 0, 0);
  dev(p, 'server', 'srv', 'Serwer', 0, 0);
  dev(p, 'pc', 'pc1', 'PC1', 0, 0);
  dev(p, 'pc', 'pc2', 'PC2', 0, 0);
  link(p, 'straight', 'srv', 'eth0', 'sw', 'Fa0/1');
  link(p, 'straight', 'pc1', 'eth0', 'sw', 'Fa0/2');
  link(p, 'straight', 'pc2', 'eth0', 'sw', 'Fa0/3');
  setIp(p, 'srv', '192.168.1.10', '255.255.255.0', '192.168.1.1', '127.0.0.1');
  return p;
}

function withDhcp(p: Project) {
  const s = D(p, 'srv').services!.dhcp;
  s.enabled = true;
  Object.assign(s.pool, { start: '192.168.1.100', end: '192.168.1.110', mask: '255.255.255.0', gateway: '192.168.1.1', dns: '192.168.1.10', domain: 'egzamin.local', leaseMinutes: 60 });
  D(p, 'pc1').net!.mode = 'dhcp';
  D(p, 'pc2').net!.mode = 'dhcp';
  return p;
}

describe('DHCP na serwerze: rezerwacje, opcje, dzierżawa', () => {
  it('rezerwacja MAC → IP; zarezerwowany adres nie trafia do innych klientów', () => {
    const p = withDhcp(lan());
    // pc1 dostałby .100 dynamicznie – rezerwujemy .100 dla pc2
    D(p, 'srv').services!.dhcp.pool.reservations = [{ id: 'r', name: 'PC2', mac: D(p, 'pc2').ports[0].mac.replace(/:/g, '-'), ip: '192.168.1.100' }];
    const m = model(p);
    expect(m.hostIface.get('pc2')!.ip).toBe(ip('192.168.1.100'));
    expect(m.dhcp.get('pc2')!.reserved).toBe(true);
    expect(m.hostIface.get('pc1')!.ip).toBe(ip('192.168.1.101'));
  });

  it('rezerwacja może być spoza zakresu dynamicznego, ale w podsieci', () => {
    const p = withDhcp(lan());
    D(p, 'srv').services!.dhcp.pool.reservations = [{ id: 'r', name: 'PC1', mac: D(p, 'pc1').ports[0].mac, ip: '192.168.1.50' }];
    expect(model(p).hostIface.get('pc1')!.ip).toBe(ip('192.168.1.50'));
    D(p, 'srv').services!.dhcp.pool.reservations![0].ip = '10.0.0.5';
    expect(model(p).dhcp.get('pc1')!.message).toMatch(/spoza podsieci/);
  });

  it('opcje 003/006/015 i czas dzierżawy widać w ipconfig /all', () => {
    const p = withDhcp(lan());
    const m = model(p);
    const i = m.hostIface.get('pc1')!;
    expect(i.gateway).toBe(ip('192.168.1.1'));
    expect(i.dns).toBe(ip('192.168.1.10'));
    expect(i.dnsSuffix).toBe('egzamin.local');
    expect(m.dhcp.get('pc1')!.leaseMinutes).toBe(60);
    const out = cli(p, 'pc1', 'ipconfig /all');
    expect(out).toMatch(/Sufiks DNS konkretnego połączenia \. : egzamin\.local/);
    expect(out).toMatch(/Serwer DHCP.*192\.168\.1\.10/);
    expect(out).toMatch(/Dzierżawa wygasa/);
  });

  it('ipconfig /release zwalnia adres, /renew pobiera go ponownie', () => {
    const p = withDhcp(lan());
    expect(cliEffect('ipconfig /release')).toBe('release');
    applyCliEffect(D(p, 'pc1'), 'release');
    let m = model(p);
    expect(m.hostIface.get('pc1')!.ip).toBeNull();
    expect(m.ping('pc1', ip('192.168.1.10')).ok).toBe(false);
    expect(cli(p, 'pc1', 'ipconfig /release')).toMatch(/DHCPRELEASE/);
    applyCliEffect(D(p, 'pc1'), 'renew');
    m = model(p);
    expect(m.hostIface.get('pc1')!.ip).not.toBeNull();
    expect(cli(p, 'pc1', 'ipconfig /renew')).toMatch(/DHCPACK \(Serwer\)/);
  });

  it('stare projekty bez nowych pól puli wczytują się z domyślnymi wartościami', () => {
    const p = withDhcp(lan());
    const raw = JSON.parse(JSON.stringify(p));
    const pool = raw.devices.find((d: { id: string }) => d.id === 'srv').services.dhcp.pool;
    delete pool.reservations;
    delete pool.leaseMinutes;
    delete pool.domain;
    const n = normalizeProject(raw);
    expect(D(n, 'srv').services!.dhcp.pool.reservations).toEqual([]);
    expect(model(n).dhcp.get('pc1')!.leaseMinutes).toBe(480);
  });
});

describe('DNS na serwerze: strefy, CNAME, localhost', () => {
  const zoned = () => {
    const p = lan();
    setIp(p, 'pc1', '192.168.1.20', '255.255.255.0', '192.168.1.1', '192.168.1.10');
    const dns = D(p, 'srv').services!.dns;
    dns.enabled = true;
    dns.zones = [
      {
        id: 'z',
        name: 'egzamin.local',
        records: [
          { id: 'a', name: 'serwer', type: 'A', value: '192.168.1.10' },
          { id: 'b', name: 'www', type: 'CNAME', value: 'serwer' },
          { id: 'c', name: '@', type: 'A', value: '192.168.1.10' },
        ],
      },
    ];
    return p;
  };

  it('rekord A i CNAME w strefie wyszukiwania do przodu', () => {
    const m = model(zoned());
    expect(m.resolveName('pc1', 'serwer.egzamin.local').ip).toBe(ip('192.168.1.10'));
    const w = m.resolveName('pc1', 'www.egzamin.local');
    expect(w.ip).toBe(ip('192.168.1.10'));
    expect(w.canonical).toBe('serwer.egzamin.local');
    expect(w.aliases).toEqual(['www.egzamin.local']);
    expect(m.resolveName('pc1', 'egzamin.local').ip).toBe(ip('192.168.1.10'));
    const nx = m.resolveName('pc1', 'ftp.egzamin.local');
    expect(nx.ok).toBe(false);
    expect(nx.error).toMatch(/Non-existent/);
  });

  it('nslookup pokazuje alias, a przeglądarka otwiera http://www.egzamin.local', () => {
    const p = zoned();
    D(p, 'srv').services!.http.enabled = true;
    const out = cli(p, 'pc1', 'nslookup www.egzamin.local');
    expect(out).toMatch(/Nazwa:\s+serwer\.egzamin\.local/);
    expect(out).toMatch(/Aliases:\s+www\.egzamin\.local/);
    expect(model(p).httpGet('pc1', 'http://www.egzamin.local').ok).toBe(true);
  });

  it('serwer z DNS 127.0.0.1 rozwiązuje nazwy sam u siebie (localhost)', () => {
    const p = zoned();
    const r = model(p).resolveName('srv', 'www.egzamin.local');
    expect(r.ok).toBe(true);
    expect(r.serverName).toBe('localhost');
    D(p, 'srv').services!.dns.enabled = false;
    expect(model(p).resolveName('srv', 'www.egzamin.local').ok).toBe(false);
  });

  it('nazwa jednoczłonowa z sufiksem DNS z DHCP (opcja 015)', () => {
    const p = withDhcp(zoned());
    expect(model(p).resolveName('pc2', 'serwer').ip).toBe(ip('192.168.1.10'));
  });

  it('nazwy spoza strefy są przekazywane do DNS z karty serwera', () => {
    const p = zoned();
    dev(p, 'soho', 'r', 'Ruter', 0, 0);
    dev(p, 'cloud', 'isp', 'Internet', 0, 0);
    link(p, 'straight', 'r', 'LAN4', 'sw', 'Fa0/8');
    link(p, 'straight', 'isp', 'eth0', 'r', 'WAN');
    Object.assign(D(p, 'r').soho!.wan, { ip: '203.0.113.2', mask: '255.255.255.252', gateway: '203.0.113.1', dns1: '8.8.8.8' });
    Object.assign(D(p, 'r').soho!.vlans[0], { ip: '192.168.1.1' });
    D(p, 'r').soho!.vlans[0].dhcp.enabled = false;
    expect(model(p).resolveName('pc1', 'www.example.com').ok).toBe(false);
    D(p, 'srv').net!.dns2 = '8.8.8.8';
    expect(model(p).resolveName('pc1', 'www.example.com').ip).toBe(ip('93.184.216.34'));
  });
});

describe('IIS: witryny, powiązania, dokument domyślny', () => {
  const site = (o: Partial<WebSite>): WebSite => ({ id: 's', name: 'egzamin', path: 'C:\\www\\egzamin', ip: '*', port: 80, host: '', defaultDoc: 'index.html', enabled: true, title: 'Egzamin', body: '<h1>OK</h1>', ...o });
  const web = (sites: WebSite[]) => {
    const p = lan();
    setIp(p, 'pc1', '192.168.1.20');
    const h = D(p, 'srv').services!.http;
    h.enabled = true;
    h.sites = sites;
    return p;
  };

  it('witryna na porcie 8080 z powiązaniem do adresu IP', () => {
    const m = model(web([site({ port: 8080, ip: '192.168.1.10' })]));
    expect(m.httpGet('pc1', 'http://192.168.1.10:8080').ok).toBe(true);
    const r = m.httpGet('pc1', 'http://192.168.1.10');
    expect(r.ok).toBe(false);
    expect(r.hints.join(' ')).toMatch(/powiązania/);
  });

  it('brak dokumentu domyślnego → 403.14, zła ścieżka → 404, dokument wprost → 200', () => {
    let m = model(web([site({ defaultDoc: '' })]));
    expect(m.httpGet('pc1', 'http://192.168.1.10').status).toBe(403);
    m = model(web([site({})]));
    expect(m.httpGet('pc1', 'http://192.168.1.10/inny.html').status).toBe(404);
    expect(m.httpGet('pc1', 'http://192.168.1.10/index.html').status).toBe(200);
  });

  it('nazwa hosta w powiązaniu wybiera witrynę', () => {
    const p = web([site({ name: 'A', host: 'www.egzamin.local', title: 'Witryna A' }), site({ id: 's2', name: 'B', host: 'intranet.egzamin.local', title: 'Witryna B' })]);
    const dns = D(p, 'srv').services!.dns;
    dns.enabled = true;
    dns.zones = [{ id: 'z', name: 'egzamin.local', records: [{ id: '1', name: 'www', type: 'A', value: '192.168.1.10' }, { id: '2', name: 'intranet', type: 'A', value: '192.168.1.10' }] }];
    D(p, 'pc1').net!.dns = '192.168.1.10';
    const m = model(p);
    expect(m.httpGet('pc1', 'http://intranet.egzamin.local').title).toBe('Witryna B');
    expect(m.httpGet('pc1', 'http://www.egzamin.local').title).toBe('Witryna A');
    expect(m.httpGet('pc1', 'http://192.168.1.10').status).toBe(400);
  });

  it('przekierowanie portu 80 z WAN na witrynę 8080 serwera', () => {
    const p = web([site({ port: 8080 })]);
    dev(p, 'soho', 'r', 'Ruter', 0, 0);
    dev(p, 'cloud', 'isp', 'Internet', 0, 0);
    link(p, 'straight', 'r', 'LAN4', 'sw', 'Fa0/8');
    link(p, 'straight', 'isp', 'eth0', 'r', 'WAN');
    const so = D(p, 'r').soho!;
    Object.assign(so.wan, { ip: '203.0.113.2', mask: '255.255.255.252', gateway: '203.0.113.1' });
    so.vlans[0].ip = '192.168.1.1';
    so.forwards.push({ id: 'f', name: 'WWW', proto: 'TCP', extPort: 80, intIp: '192.168.1.10', intPort: 8080, enabled: true });
    const r = model(p).httpGet('isp', 'http://203.0.113.2');
    expect(r.ok).toBe(true);
    expect(r.site).toBe('egzamin');
  });

  it('stary projekt bez listy witryn działa jak „Default Web Site”', () => {
    const p = lan();
    setIp(p, 'pc1', '192.168.1.20');
    D(p, 'srv').services!.http.enabled = true;
    const r = model(p).httpGet('pc1', 'http://192.168.1.10');
    expect(r.ok).toBe(true);
    expect(r.site).toBe('Default Web Site');
  });
});

describe('drukarka sieciowa', () => {
  it('ma statyczny IP, odpowiada na ping, przyjmuje wydruki na 9100 i ma stronę WWW', () => {
    const p = lan();
    setIp(p, 'pc1', '192.168.1.20');
    dev(p, 'printer', 'prn', 'Drukarka1', 0, 0);
    link(p, 'straight', 'prn', 'eth0', 'sw', 'Fa0/5');
    setIp(p, 'prn', '192.168.1.50');
    const m = model(p);
    expect(m.ping('pc1', ip('192.168.1.50')).ok).toBe(true);
    const t = m.tcpConnect('pc1', ip('192.168.1.50'), 9100);
    expect(t.ok).toBe(true);
    expect(t.service).toBe('print');
    expect(m.httpGet('pc1', 'http://192.168.1.50').ok).toBe(true);
    expect(cli(p, 'prn', 'ipconfig')).toMatch(/nie ma wiersza poleceń/);
  });
});
