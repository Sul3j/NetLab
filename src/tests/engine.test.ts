// Etap 3 – silnik symulacji: L1 (kable), L2 (VLAN/trunk/MAC), L3 (brama, routing, RoaS, NAT), CLI
import { describe, expect, it } from 'vitest';
import { parseIp } from '../engine/ip';
import { runCommand } from '../engine/cli';
import { cli, D, dev, link, model, port, project, setIp } from './helpers';
import type { Project } from '../engine/types';

const ip = (s: string) => parseIp(s)!;
const fail = (p: Project, src: string, dst: string) => {
  const r = model(p).ping(src, ip(dst));
  expect(r.ok).toBe(false);
  return [r.failure!.message, ...r.failure!.hints].join(' | ');
};

/** PC1, PC2 → SW1 (Fa0/1, Fa0/2), jedna podsieć /24 */
function lan(autoMdix = false): Project {
  const p = project(autoMdix);
  dev(p, 'pc', 'pc1', 'PC1', 0, 0);
  dev(p, 'pc', 'pc2', 'PC2', 0, 0);
  dev(p, 'switch', 'sw', 'SW1', 0, 0);
  link(p, 'straight', 'pc1', 'eth0', 'sw', 'Fa0/1');
  link(p, 'straight', 'pc2', 'eth0', 'sw', 'Fa0/2');
  setIp(p, 'pc1', '192.168.1.10');
  setIp(p, 'pc2', '192.168.1.20');
  return p;
}

/** Router-on-a-Stick: PC10 (VLAN 10, Fa0/1), PC20 (VLAN 20, Fa0/2), trunk Fa0/8 ↔ R1 Gi0/0 */
function roas(): Project {
  const p = project(false);
  dev(p, 'pc', 'a', 'PC10', 0, 0);
  dev(p, 'pc', 'b', 'PC20', 0, 0);
  dev(p, 'switch', 'sw', 'SW1', 0, 0, (d) => {
    d.sw!.vlans.push({ id: 10, name: 'Biuro' }, { id: 20, name: 'Serwery' });
    d.ports[0].accessVlan = 10;
    d.ports[1].accessVlan = 20;
    Object.assign(d.ports[7], { mode: 'trunk', allowedVlans: '10,20' });
  });
  dev(p, 'router', 'r', 'R1', 0, 0, (d) => {
    d.ports[0].shutdown = false;
    d.router!.subifs.push(
      { id: 's10', parent: 'Gi0/0', vlan: 10, ip: '10.0.10.1', mask: '255.255.255.0', shutdown: false },
      { id: 's20', parent: 'Gi0/0', vlan: 20, ip: '10.0.20.1', mask: '255.255.255.0', shutdown: false },
    );
  });
  link(p, 'straight', 'a', 'eth0', 'sw', 'Fa0/1');
  link(p, 'straight', 'b', 'eth0', 'sw', 'Fa0/2');
  link(p, 'straight', 'sw', 'Fa0/8', 'r', 'Gi0/0');
  setIp(p, 'a', '10.0.10.10', '255.255.255.0', '10.0.10.1');
  setIp(p, 'b', '10.0.20.10', '255.255.255.0', '10.0.20.1');
  return p;
}

/** PC → R1 (Gi0/1 LAN, WAN z NAT) → Internet (8.8.8.8) */
function wan(nat: boolean): Project {
  const p = project(true);
  dev(p, 'pc', 'pc', 'PC1', 0, 0);
  dev(p, 'router', 'r', 'R1', 0, 0, (d) => {
    Object.assign(d.ports[1], { shutdown: false, ip: '192.168.1.1', mask: '255.255.255.0' });
    Object.assign(d.ports[3], { shutdown: false, ip: '203.0.113.2', mask: '255.255.255.252' });
    d.router!.routes.push({ id: 'def', network: '0.0.0.0', mask: '0.0.0.0', nextHop: '203.0.113.1' });
    d.router!.nat = { enabled: nat, outside: 'WAN' };
  });
  dev(p, 'cloud', 'net', 'Internet', 0, 0);
  link(p, 'straight', 'pc', 'eth0', 'r', 'Gi0/1');
  link(p, 'straight', 'r', 'WAN', 'net', 'eth0');
  setIp(p, 'pc', '192.168.1.10', '255.255.255.0', '192.168.1.1', '8.8.8.8');
  return p;
}

describe('L1 — warstwa fizyczna', () => {
  it('PC ↔ Switch skrętką prostą działa bez Auto-MDIX', () => {
    expect(model(lan()).ping('pc1', ip('192.168.1.20')).ok).toBe(true);
  });

  it('PC ↔ PC skrętką prostą bez Auto-MDIX → łącze nieaktywne, wskazówka o crossover', () => {
    const p = project(false);
    dev(p, 'pc', 'pc1', 'PC1', 0, 0);
    dev(p, 'pc', 'pc2', 'PC2', 0, 0);
    link(p, 'straight', 'pc1', 'eth0', 'pc2', 'eth0');
    setIp(p, 'pc1', '192.168.1.10');
    setIp(p, 'pc2', '192.168.1.20');
    const m = model(p);
    expect(m.linkState.get(p.links[0].id)!.up).toBe(false);
    expect(fail(p, 'pc1', '192.168.1.20')).toMatch(/SKROSOWANA/);
    p.links[0].type = 'crossover';
    expect(model(p).ping('pc1', ip('192.168.1.20')).ok).toBe(true);
    // z Auto-MDIX typ skrętki nie ma znaczenia
    p.links[0].type = 'straight';
    p.settings.autoMdix = true;
    expect(model(p).ping('pc1', ip('192.168.1.20')).ok).toBe(true);
  });

  it('Switch ↔ Switch: skrosowana OK, prosta bez Auto-MDIX nie; światłowód tylko na SFP', () => {
    const p = lan();
    dev(p, 'switch', 'sw2', 'SW2', 0, 0);
    dev(p, 'pc', 'pc3', 'PC3', 0, 0);
    link(p, 'straight', 'pc3', 'eth0', 'sw2', 'Fa0/1');
    setIp(p, 'pc3', '192.168.1.30');
    link(p, 'crossover', 'sw', 'Fa0/8', 'sw2', 'Fa0/8');
    expect(model(p).ping('pc1', ip('192.168.1.30')).ok).toBe(true);
    p.links[3].type = 'straight';
    expect(fail(p, 'pc1', '192.168.1.30')).toMatch(/SKROSOWANA|crossover/);
    p.links[3].type = 'fiber';
    expect(model(p).linkState.get(p.links[3].id)!.reason).toMatch(/SFP/);
    p.links.pop();
    link(p, 'fiber', 'sw', 'Gi0/1', 'sw2', 'Gi0/1');
    expect(model(p).ping('pc1', ip('192.168.1.30')).ok).toBe(true);
  });

  it('port w stanie shutdown blokuje ruch', () => {
    const p = lan();
    port(p, 'sw', 'Fa0/2').shutdown = true;
    expect(fail(p, 'pc1', '192.168.1.20')).toMatch(/shutdown/);
  });

  it('niepodłączony kabel', () => {
    const p = lan();
    p.links.pop();
    expect(fail(p, 'pc1', '192.168.1.20')).toMatch(/nieaktywny|kabel/);
  });
});

describe('L2 — VLAN, trunk 802.1Q, tablica MAC', () => {
  it('hosty w różnych VLAN-ach na portach Access nie komunikują się (z powodem)', () => {
    const p = lan();
    D(p, 'sw').sw!.vlans.push({ id: 10, name: 'A' }, { id: 20, name: 'B' });
    port(p, 'sw', 'Fa0/1').accessVlan = 10;
    port(p, 'sw', 'Fa0/2').accessVlan = 20;
    expect(fail(p, 'pc1', '192.168.1.20')).toMatch(/VLAN 20.*VLAN 10|różnych VLAN/);
    port(p, 'sw', 'Fa0/2').accessVlan = 10;
    expect(model(p).ping('pc1', ip('192.168.1.20')).ok).toBe(true);
  });

  it('VLAN nieistniejący w bazie przełącznika jest wykrywany', () => {
    const p = lan();
    port(p, 'sw', 'Fa0/1').accessVlan = 30;
    port(p, 'sw', 'Fa0/2').accessVlan = 30;
    expect(fail(p, 'pc1', '192.168.1.20')).toMatch(/VLAN 30.*nie istnieje/);
  });

  it('trunk między przełącznikami przenosi tylko dozwolone VLAN-y', () => {
    const p = lan();
    dev(p, 'switch', 'sw2', 'SW2', 0, 0);
    dev(p, 'pc', 'pc3', 'PC3', 0, 0);
    link(p, 'straight', 'pc3', 'eth0', 'sw2', 'Fa0/1');
    link(p, 'fiber', 'sw', 'Gi0/1', 'sw2', 'Gi0/1');
    setIp(p, 'pc3', '192.168.1.30');
    for (const s of ['sw', 'sw2']) {
      D(p, s).sw!.vlans.push({ id: 10, name: 'A' });
      Object.assign(port(p, s, 'Gi0/1'), { mode: 'trunk', allowedVlans: '10' });
    }
    port(p, 'sw', 'Fa0/1').accessVlan = 10;
    port(p, 'sw2', 'Fa0/1').accessVlan = 10;
    expect(model(p).ping('pc1', ip('192.168.1.30')).ok).toBe(true);
    port(p, 'sw2', 'Gi0/1').allowedVlans = '20';
    expect(fail(p, 'pc1', '192.168.1.30')).toMatch(/nie jest dozwolony na trunku/);
  });

  it('ping uczy przełącznik adresów MAC (port + VLAN)', () => {
    const p = lan();
    const r = model(p).ping('pc1', ip('192.168.1.20'));
    const macs = new Set(r.learns.filter((l) => l.switchId === 'sw').map((l) => `${l.mac}@${l.port}/${l.vlan}`));
    expect(macs).toContain(`${port(p, 'pc1', 'eth0').mac}@Fa0/1/1`);
    expect(macs).toContain(`${port(p, 'pc2', 'eth0').mac}@Fa0/2/1`);
    expect(r.segs.length).toBeGreaterThanOrEqual(2);
  });
});

describe('L3 — adresacja, brama, routing', () => {
  it('niezgodna maska w tym samym segmencie → czytelna podpowiedź', () => {
    const p = lan();
    setIp(p, 'pc2', '192.168.2.20');
    const s = fail(p, 'pc1', '192.168.2.20');
    expect(s).toMatch(/Brak bramy domyślnej/);
    expect(s).toMatch(/innej podsieci/);
    setIp(p, 'pc2', '192.168.1.20', '255.255.0.0');
    expect(model(p).ping('pc1', ip('192.168.1.20')).ok).toBe(true); // w obie strony ta sama sieć /24 ⊂ /16
  });

  it('Router-on-a-Stick: komunikacja między VLAN 10 i 20, tracert pokazuje skok przez R1', () => {
    const p = roas();
    const r = model(p).ping('a', ip('10.0.20.10'));
    expect(r.ok).toBe(true);
    expect(r.hops.map((h) => h.deviceId)).toEqual(['r']);
    const t = cli(p, 'a', 'tracert 10.0.20.10');
    expect(t).toMatch(/10\.0\.10\.1/);
    expect(t).toMatch(/Śledzenie zakończone/);
  });

  it('RoaS: brak bramy na PC, zła brama, port ACCESS zamiast TRUNK, subinterfejs shutdown', () => {
    let p = roas();
    setIp(p, 'a', '10.0.10.10', '255.255.255.0', '');
    expect(fail(p, 'a', '10.0.20.10')).toMatch(/Brak bramy domyślnej/);

    p = roas();
    setIp(p, 'a', '10.0.10.10', '255.255.255.0', '10.0.10.254');
    expect(fail(p, 'a', '10.0.20.10')).toMatch(/brama domyślna 10\.0\.10\.254 nie odpowiada/);

    p = roas();
    Object.assign(port(p, 'sw', 'Fa0/8'), { mode: 'access', accessVlan: 1 });
    expect(fail(p, 'a', '10.0.20.10')).toMatch(/ACCESS|TRUNK/);

    p = roas();
    D(p, 'r').router!.subifs[1].shutdown = true;
    expect(fail(p, 'a', '10.0.20.10')).toMatch(/nieosiągalna/);
  });

  it('trasa statyczna między dwoma routerami (Connected + Static)', () => {
    const p = project(true);
    dev(p, 'pc', 'a', 'PCA', 0, 0);
    dev(p, 'pc', 'b', 'PCB', 0, 0);
    dev(p, 'router', 'r1', 'R1', 0, 0, (d) => {
      Object.assign(d.ports[0], { shutdown: false, ip: '192.168.1.1', mask: '255.255.255.0' });
      Object.assign(d.ports[1], { shutdown: false, ip: '10.0.0.1', mask: '255.255.255.252' });
    });
    dev(p, 'router', 'r2', 'R2', 0, 0, (d) => {
      Object.assign(d.ports[0], { shutdown: false, ip: '192.168.2.1', mask: '255.255.255.0' });
      Object.assign(d.ports[1], { shutdown: false, ip: '10.0.0.2', mask: '255.255.255.252' });
    });
    link(p, 'straight', 'a', 'eth0', 'r1', 'Gi0/0');
    link(p, 'straight', 'b', 'eth0', 'r2', 'Gi0/0');
    link(p, 'crossover', 'r1', 'Gi0/1', 'r2', 'Gi0/1');
    setIp(p, 'a', '192.168.1.10', '255.255.255.0', '192.168.1.1');
    setIp(p, 'b', '192.168.2.10', '255.255.255.0', '192.168.2.1');

    const s = fail(p, 'a', '192.168.2.10');
    expect(s).toMatch(/R1: sieć docelowa jest nieosiągalna/);
    expect(cli(p, 'a', 'ping 192.168.2.10')).toMatch(/Odpowiedź z 192\.168\.1\.1: Sieć docelowa jest nieosiągalna/);

    D(p, 'r1').router!.routes.push({ id: 'x', network: '192.168.2.0', mask: '255.255.255.0', nextHop: '10.0.0.2' });
    // brak trasy powrotnej na R2
    expect(fail(p, 'a', '192.168.2.10')).toMatch(/odpowiedź nie wróciła/);
    D(p, 'r2').router!.routes.push({ id: 'y', network: '192.168.1.0', mask: '255.255.255.0', nextHop: '10.0.0.1' });
    const r = model(p).ping('a', ip('192.168.2.10'));
    expect(r.ok).toBe(true);
    expect(r.hops.map((h) => h.deviceId)).toEqual(['r1', 'r2']);
    const rt = model(p).routingTable('r1').routes.map((x) => x.code);
    expect(rt).toEqual(expect.arrayContaining(['C', 'L', 'S']));
  });

  it('trasa statyczna z next-hopem spoza sieci Connected jest nieaktywna', () => {
    const p = wan(true);
    D(p, 'r').router!.routes.push({ id: 'bad', network: '172.16.0.0', mask: '255.255.0.0', nextHop: '10.9.9.9' });
    const { inactive } = model(p).routingTable('r');
    expect(inactive[0].reason).toMatch(/następny skok/);
  });
});

describe('NAT (WAN)', () => {
  it('bez NAT Internet odrzuca adres prywatny; z NAT ping 8.8.8.8 działa', () => {
    const p = wan(false);
    expect(fail(p, 'pc', '8.8.8.8')).toMatch(/NAT/);
    const ok = model(wan(true)).ping('pc', ip('8.8.8.8'));
    expect(ok.ok).toBe(true);
    expect(ok.natUsed).toBe(true);
  });

  it('nslookup przez DNS w Internecie i ping po nazwie', () => {
    const p = wan(true);
    expect(cli(p, 'pc', 'nslookup www.example.com')).toMatch(/93\.184\.216\.34/);
    expect(cli(p, 'pc', 'ping www.example.com')).toMatch(/Odpowiedź z 93\.184\.216\.34/);
    expect(cli(p, 'pc', 'nslookup nieistnieje.pl')).toMatch(/Non-existent domain/);
  });
});

describe('CLI', () => {
  it('ipconfig pokazuje adres, maskę i bramę; nieznane polecenie', () => {
    const p = roas();
    const out = cli(p, 'a', 'ipconfig');
    expect(out).toMatch(/Adres IPv4.*10\.0\.10\.10/);
    expect(out).toMatch(/Maska podsieci.*255\.255\.255\.0/);
    expect(out).toMatch(/Brama domyślna.*10\.0\.10\.1/);
    expect(cli(p, 'a', 'foo')).toMatch(/nie jest rozpoznawane/);
  });

  it('ping z błędem zwraca animację z miejscem dropu i wskazówki Inspektora', () => {
    const p = lan();
    D(p, 'sw').sw!.vlans.push({ id: 10, name: 'A' });
    port(p, 'sw', 'Fa0/2').accessVlan = 10;
    const r =runCommand(model(p), 'pc1', 'ping 192.168.1.20', true);
    expect(r.anim?.ok).toBe(false);
    expect(r.anim?.failAt).toBe('pc1');
    expect(r.lines.join('\n')).toMatch(/\[Inspektor\]/);
    expect(r.log?.ok).toBe(false);
  });
});
