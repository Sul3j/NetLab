import { describe, expect, it } from 'vitest';
import { parseIp } from '../engine/ip';
import { normalizeProject, sohoVlan } from '../engine/factory';
import { cli, D, dev, link, model, port, project, rawHost, setIp } from './helpers';

const ip = (s: string) => parseIp(s)!;

describe('przełącznik — adres zarządzający (SVI)', () => {
  const build = () => {
    const p = project();
    dev(p, 'switch', 'sw', 'Przełącznik', 0, 0);
    dev(p, 'pc', 'pc', 'PC1', 0, 0);
    link(p, 'straight', 'pc', 'eth0', 'sw', 'Fa0/1');
    setIp(p, 'pc', '192.168.1.10', '255.255.255.0', '192.168.1.1');
    return p;
  };

  it('bez adresu przełącznik nie odpowiada na ping', () => {
    expect(model(build()).ping('pc', ip('192.168.1.2')).ok).toBe(false);
  });

  it('z adresem w VLAN 1 odpowiada na ping', () => {
    const p = build();
    Object.assign(D(p, 'sw').sw!.mgmt!, { ip: '192.168.1.2', mask: '255.255.255.0', gateway: '192.168.1.1' });
    const r = model(p).ping('pc', ip('192.168.1.2'));
    expect(r.ok).toBe(true);
    expect(r.ttl).toBe(255);
  });

  it('VLAN zarządzający bez portów członkowskich → interfejs down', () => {
    const p = build();
    D(p, 'sw').sw!.vlans.push({ id: 99, name: 'MGMT' });
    Object.assign(D(p, 'sw').sw!.mgmt!, { vlan: 99, ip: '192.168.1.2', mask: '255.255.255.0' });
    const m = model(p);
    const svi = m.ifacesOf('sw').find((i) => i.kind === 'svi')!;
    expect(svi.up).toBe(false);
    expect(svi.downReason).toMatch(/VLAN 99/);
    expect(m.ping('pc', ip('192.168.1.2')).ok).toBe(false);
    port(p, 'sw', 'Fa0/1').accessVlan = 99;
    setIp(p, 'pc', '192.168.1.10', '255.255.255.0');
    expect(model(p).ping('pc', ip('192.168.1.2')).ok).toBe(true);
  });
});

describe('zapora Windows — ICMP Echo', () => {
  const build = () => {
    const p = project();
    dev(p, 'switch', 'sw', 'SW', 0, 0);
    dev(p, 'pc', 'pc', 'PC1', 0, 0);
    rawHost(p, 'server', 'srv', 'Serwer');
    link(p, 'straight', 'pc', 'eth0', 'sw', 'Fa0/1');
    link(p, 'straight', 'srv', 'eth0', 'sw', 'Fa0/2');
    setIp(p, 'pc', '10.0.0.1');
    setIp(p, 'srv', '10.0.0.2');
    D(p, 'srv').services!.http.enabled = true;
    return p;
  };

  it('nowy serwer domyślnie blokuje ping, ale ARP i HTTP działają', () => {
    const p = build();
    const m = model(p);
    const r = m.ping('pc', ip('10.0.0.2'));
    expect(r.ok).toBe(false);
    expect(r.failure?.message).toMatch(/zapora/);
    expect(r.failure?.hints.join(' ')).toMatch(/żądanie echa/);
    expect(m.httpGet('pc', 'http://10.0.0.2').ok).toBe(true);
    expect(cli(p, 'pc', 'arp -a')).toMatch(/10\.0\.0\.2/);
  });

  it('włączenie reguły przywraca ping', () => {
    const p = build();
    D(p, 'srv').firewall!.icmpEcho = true;
    expect(model(p).ping('pc', ip('10.0.0.2')).ok).toBe(true);
  });

  it('stare projekty (bez pola firewall) nadal odpowiadają na ping', () => {
    const p = build();
    const raw = JSON.parse(JSON.stringify(p));
    for (const d of raw.devices) delete d.firewall;
    const n = normalizeProject(raw);
    expect(D(n, 'srv').firewall?.icmpEcho).toBe(true);
    expect(model(n).ping('pc', ip('10.0.0.2')).ok).toBe(true);
  });
});

describe('nazwy połączeń i wiele kart sieciowych', () => {
  it('serwer z dwiema kartami w dwóch sieciach, nazwy w ipconfig, wyłączenie karty', () => {
    const p = project();
    dev(p, 'server', 'srv', 'Serwer', 0, 0);
    dev(p, 'pc', 'a', 'PCA', 0, 0);
    dev(p, 'pc', 'b', 'PCB', 0, 0);
    const s = D(p, 'srv');
    s.ports.push({ ...s.ports[0], id: 'p-eth1', name: 'eth1', mac: '00:11:22:33:44:55' });
    s.nics = [{ portId: 'p-eth1', mode: 'static', ip: '10.2.0.1', mask: '255.255.255.0', gateway: '', dns: '', dns2: '', connName: 'LAN2', enabled: true }];
    setIp(p, 'srv', '10.1.0.1');
    s.net!.connName = 'LAN1';
    setIp(p, 'a', '10.1.0.10');
    setIp(p, 'b', '10.2.0.10');
    link(p, 'crossover', 'a', 'eth0', 'srv', 'eth0');
    link(p, 'crossover', 'b', 'eth0', 'srv', 'eth1');
    const m = model(p);
    expect(m.ping('a', ip('10.1.0.1')).ok).toBe(true);
    expect(m.ping('b', ip('10.2.0.1')).ok).toBe(true);
    const out = cli(p, 'srv', 'ipconfig');
    expect(out).toMatch(/Karta Ethernet LAN1/);
    expect(out).toMatch(/Karta Ethernet LAN2/);
    s.nics[0].enabled = false;
    const m2 = model(p);
    expect(m2.ping('b', ip('10.2.0.1')).ok).toBe(false);
    expect(cli(p, 'srv', 'ipconfig')).not.toMatch(/LAN2/);
  });
});

describe('ruter SOHO', () => {
  /** Internet — ruter SOHO — (LAN1) PC1, (LAN2) PC2, serwer na LAN3 */
  const build = () => {
    const p = project();
    dev(p, 'cloud', 'isp', 'Internet', 0, 0);
    dev(p, 'soho', 'r', 'Ruter', 0, 0);
    dev(p, 'pc', 'pc1', 'PC1', 0, 0);
    dev(p, 'pc', 'pc2', 'PC2', 0, 0);
    dev(p, 'server', 'srv', 'Serwer', 0, 0);
    link(p, 'straight', 'isp', 'eth0', 'r', 'WAN');
    link(p, 'straight', 'pc1', 'eth0', 'r', 'LAN1');
    link(p, 'straight', 'pc2', 'eth0', 'r', 'LAN2');
    link(p, 'straight', 'srv', 'eth0', 'r', 'LAN3');
    Object.assign(D(p, 'r').soho!.wan, { ip: '203.0.113.2', mask: '255.255.255.252', gateway: '203.0.113.1', dns1: '8.8.8.8' });
    D(p, 'pc1').net!.mode = 'dhcp';
    D(p, 'pc2').net!.mode = 'dhcp';
    setIp(p, 'srv', '192.168.0.10', '255.255.255.0', '192.168.0.1', '192.168.0.1');
    D(p, 'srv').services!.http.enabled = true;
    return p;
  };

  it('DHCP z czasem dzierżawy, NAT do Internetu, przekazywanie DNS', () => {
    const p = build();
    const m = model(p);
    const i = m.hostIface.get('pc1')!;
    expect(i.source).toBe('dhcp');
    expect(i.gateway).toBe(ip('192.168.0.1'));
    expect(m.dhcpByIface.get(i.key)?.leaseMinutes).toBe(120);
    const r = m.ping('pc1', ip('8.8.8.8'));
    expect(r.ok).toBe(true);
    expect(r.natUsed).toBe(true);
    expect(m.resolveName('pc1', 'www.example.com').ip).toBe(ip('93.184.216.34'));
    expect(cli(p, 'pc1', 'ipconfig /all')).toMatch(/Dzierżawa wygasa/);
  });

  it('brak bramy WAN → brak Internetu z czytelną przyczyną', () => {
    const p = build();
    D(p, 'r').soho!.wan.gateway = '';
    const r = model(p).ping('pc1', ip('8.8.8.8'));
    expect(r.ok).toBe(false);
  });

  it('VLAN-y na portach LAN i przełącznik routingu między VLAN', () => {
    const p = build();
    const s = D(p, 'r').soho!;
    const v20 = sohoVlan(20, 'GOSCIE', '192.168.20.1', '-');
    v20.ports.LAN2 = 'U';
    s.vlans[0].ports.LAN2 = '-';
    Object.assign(v20.dhcp, { enabled: true, start: '192.168.20.100', end: '192.168.20.120' });
    s.vlans.push(v20);
    let m = model(p);
    expect(m.hostIface.get('pc2')?.ip).toBe(ip('192.168.20.100'));
    const pc1 = m.hostIface.get('pc1')!.ip!;
    D(p, 'pc1').firewall!.icmpEcho = true;
    m = model(p);
    const blocked = m.ping('pc2', pc1);
    expect(blocked.ok).toBe(false);
    expect(blocked.failure?.message + (blocked.failure?.hints.join(' ') ?? '')).toMatch(/routing między VLAN/);
    expect(m.ping('pc2', ip('8.8.8.8')).ok).toBe(true);
    s.interVlanRouting = true;
    expect(model(p).ping('pc2', pc1).ok).toBe(true);
  });

  it('port oznaczony T działa jako trunk 802.1Q do przełącznika', () => {
    const p = build();
    const s = D(p, 'r').soho!;
    const v10 = sohoVlan(10, 'BIURO', '192.168.10.1', '-');
    v10.ports.LAN4 = 'T';
    Object.assign(v10.dhcp, { enabled: true, start: '192.168.10.50', end: '192.168.10.60' });
    s.vlans.push(v10);
    dev(p, 'switch', 'sw', 'SW', 0, 0);
    dev(p, 'pc', 'pc3', 'PC3', 0, 0, (d) => (d.net!.mode = 'dhcp'));
    D(p, 'sw').sw!.vlans.push({ id: 10, name: 'BIURO' });
    Object.assign(port(p, 'sw', 'Fa0/1'), { mode: 'trunk', allowedVlans: 'all' });
    port(p, 'sw', 'Fa0/2').accessVlan = 10;
    link(p, 'straight', 'r', 'LAN4', 'sw', 'Fa0/1');
    link(p, 'straight', 'pc3', 'eth0', 'sw', 'Fa0/2');
    const m = model(p);
    expect(m.hostIface.get('pc3')?.ip).toBe(ip('192.168.10.50'));
    expect(m.ping('pc3', ip('8.8.8.8')).ok).toBe(true);
    // port przełącznika w trybie access zamiast trunk → ramki z tagiem odrzucone
    port(p, 'sw', 'Fa0/1').mode = 'access';
    expect(model(p).hostIface.get('pc3')?.source).not.toBe('dhcp');
  });

  it('przekierowanie portu i DMZ', () => {
    const p = build();
    const s = D(p, 'r').soho!;
    const wan = ip('203.0.113.2');
    let r = model(p).tcpConnect('isp', wan, 80);
    expect(r.ok).toBe(false);
    expect(r.failure?.kind).toBe('refused');
    s.forwards.push({ id: 'f', name: 'WWW', proto: 'TCP', extPort: 8080, intIp: '192.168.0.10', intPort: 80, enabled: true });
    r = model(p).tcpConnect('isp', wan, 8080);
    expect(r.ok).toBe(true);
    expect(r.deliveredTo).toBe('srv');
    expect(r.finalDst).toBe(ip('192.168.0.10'));
    expect(model(p).tcpConnect('isp', wan, 80).ok).toBe(false);
    s.forwards[0].enabled = false;
    s.dmz = { enabled: true, ip: '192.168.0.10' };
    r = model(p).tcpConnect('isp', wan, 80);
    expect(r.ok).toBe(true);
    expect(r.deliveredTo).toBe('srv');
  });

  it('Wi-Fi rutera: WPA2 z poprawnym hasłem daje adres z DHCP', () => {
    const p = build();
    const s = D(p, 'r').soho!;
    dev(p, 'laptop', 'lap', 'Laptop', 0, 0, (d) => (d.wifi = { ssid: s.wifi.ssid, password: 'zle-haslo' }));
    expect(model(p).wifi.get('lap')?.ok).toBe(false);
    D(p, 'lap').wifi!.password = s.wifi.password;
    const m = model(p);
    expect(m.wifi.get('lap')?.ok).toBe(true);
    expect(m.hostIface.get('lap')?.source).toBe('dhcp');
    expect(m.ping('lap', ip('8.8.8.8')).ok).toBe(true);
  });

  it('eksport/import JSON zachowuje konfigurację SOHO', () => {
    const p = build();
    D(p, 'r').soho!.forwards.push({ id: 'f', name: 'RDP', proto: 'TCP', extPort: 3389, intIp: '192.168.0.10', intPort: 3389, enabled: true });
    const n = normalizeProject(JSON.parse(JSON.stringify(p)));
    expect(D(n, 'r').soho).toEqual(D(p, 'r').soho);
  });
});
