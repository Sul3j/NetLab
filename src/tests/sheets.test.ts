import { describe, expect, it } from 'vitest';
import {
  addr,
  applyFaults,
  buildSheetProject,
  buildStart,
  eligibleFaults,
  generateFaultSheet,
  generateSheet,
  groupScores,
  presetSheet,
  renderSheet,
  runSheet,
  SHEET_PRESETS,
  solveSheet,
} from '../tasks/sheets';
import { normalizeProject } from '../engine/factory';
import { parseIp, parseMask } from '../engine/ip';
import type { SheetSpec } from '../engine/types';

const failed = (spec: SheetSpec, p = solveSheet(buildStart(spec))) =>
  runSheet(p)
    .checks.filter((c) => !c.ok)
    .map((c) => `${c.label} | ${c.detail}`);

describe('generator arkuszy', () => {
  it('ten sam seed daje ten sam arkusz', () => {
    expect(generateSheet(1234)).toEqual(generateSheet(1234));
    expect(generateSheet(1234)).not.toEqual(generateSheet(4321));
  });

  it('podstawia numer stanowiska X w adresach', () => {
    expect(addr('192.168.X.1', 7)).toBe('192.168.7.1');
    expect(addr('172.16.X+100.254', 12)).toBe('172.16.112.254');
  });

  it('adresy w arkuszu są poprawnymi adresami hostów w swoich podsieciach', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const s = generateSheet(seed);
      const net = (ip: string, prefix: number) => (parseIp(ip)! >>> (32 - prefix)) << (32 - prefix);
      const A = [s.router.ipA, s.sw.ip, s.server.ip].map((t) => addr(t, s.x));
      expect(new Set(A).size).toBe(3);
      for (const ip of A) expect(net(ip, s.prefixA)).toBe(net(A[0], s.prefixA));
      expect(parseMask(`/${s.prefixA}`)).not.toBeNull();
      const B = [s.router.ipB, s.station.ip, s.dhcpRange?.start, s.dhcpRange?.end].filter(Boolean).map((t) => addr(t, s.x));
      for (const ip of B) expect({ seed, ip, ok: parseIp(ip) !== null }).toEqual({ seed, ip, ok: true });
      if (s.vlan) expect(net(addr(s.router.ipB, s.x), s.prefixB)).not.toBe(net(A[0], s.prefixA));
    }
  });

  it('rozwiązanie wzorcowe daje 100% dla 300 losowych arkuszy', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const s = generateSheet(seed);
      expect({ seed, failed: failed(s) }).toEqual({ seed, failed: [] });
    }
  });

  it('topologia startowa (ustawienia fabryczne) daje niski wynik', () => {
    for (let seed = 1; seed <= 50; seed++) expect(runSheet(buildStart(generateSheet(seed))).percent).toBeLessThan(35);
  });

  it('wynik dzieli się na rezultaty jak w karcie oceny CKE', () => {
    const r = runSheet(solveSheet(buildStart(generateSheet(77))));
    expect(groupScores(r.checks).map((g) => g.group)).toEqual(['Połączenie urządzeń', 'Urządzenia sieciowe', 'Serwer', 'Stacja robocza', 'Testy komunikacji']);
  });

  it('treść arkusza zawiera polecenia w stylu CKE i szablony z X', () => {
    const s = generateSheet(5, { vlan: true });
    const t = renderSheet(s);
    const all = t.sections.flatMap((q) => [q.title, ...q.items, q.note ?? '']).join('\n');
    expect(all).toMatch(/X/);
    expect(all).toMatch(/zgłoś przewodniczącemu ZN/);
    expect(all).toMatch(/trunk/);
    expect(t.intro[0]).toContain(`X = ${s.x}`);
  });

  it('ocena nie wysypuje się, gdy uczeń usunie urządzenie', () => {
    const base = solveSheet(buildStart(generateSheet(3, { wifi: true, dhcp: 'router' })));
    for (const id of ['isp', 'r', 'sw', 'srv', 'st', 'lap']) {
      const p = structuredClone(base);
      p.devices = p.devices.filter((d) => d.id !== id);
      p.links = p.links.filter((l) => l.a.deviceId !== id && l.b.deviceId !== id);
      expect(runSheet(p).percent).toBeLessThan(100);
    }
  });

  it('arkusz przetrwa eksport i import JSON', () => {
    const p = buildStart(generateSheet(99));
    const n = normalizeProject(JSON.parse(JSON.stringify(p)));
    expect(n.sheet).toEqual(p.sheet);
  });
});

describe('scenariusze wzorowane na arkuszach', () => {
  it('jest co najmniej 10 scenariuszy', () => expect(SHEET_PRESETS.length).toBeGreaterThanOrEqual(10));

  for (const pr of SHEET_PRESETS)
    it(`${pr.title}: rozwiązanie = 100% dla różnych X`, () => {
      for (let seed = 1; seed <= 25; seed++) {
        const s = presetSheet(pr.id, seed * 7919);
        expect({ seed, failed: failed(s) }).toEqual({ seed, failed: [] });
      }
    });

  it('A1 ma VLAN 2 i 3 na porcie LAN2, A2 ma WAN /29 i DHCP na serwerze', () => {
    const a1 = presetSheet('a1', 1);
    expect(a1.vlan).toMatchObject({ a: 2, b: 3 });
    expect(a1.ports.routerLan).toBe('LAN2');
    const a2 = presetSheet('a2', 1);
    expect(a2.wan.prefix).toBe(29);
    expect(a2.dhcp).toBe('server');
  });
});

describe('tryb „Znajdź błąd”', () => {
  it('każdy możliwy błąd obniża wynik, a jego naprawa przywraca 100%', () => {
    for (let seed = 1; seed <= 80; seed++) {
      const base = generateSheet(seed, { autoMdix: seed % 2 === 0 ? false : undefined });
      for (const f of eligibleFaults(base)) {
        const p = solveSheet(buildStart({ ...base, faults: [f] }));
        applyFaults(p, [f]);
        const r = runSheet(p);
        expect({ seed, f, below: r.percent < 100 }).toEqual({ seed, f, below: true });
      }
    }
  });

  it('wygenerowany projekt z błędami: 1–3 błędy, wynik poniżej 100%', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = generateFaultSheet(seed);
      expect(s.faults!.length).toBeGreaterThanOrEqual(1);
      expect(s.faults!.length).toBeLessThanOrEqual(3);
      const p = buildSheetProject(s);
      expect(p.links.length).toBe(4);
      expect(runSheet(p).percent).toBeLessThan(100);
      // „naprawa” = ponowne rozwiązanie wg arkusza
      expect(runSheet(solveSheet(buildStart(s))).percent).toBe(100);
    }
  });
});
