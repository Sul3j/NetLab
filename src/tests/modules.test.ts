// Etap 3 — moduły: kosztorys (21), montaż (20), Windows Server (16)
import { describe, expect, it } from 'vitest';
import { rngFrom } from '../modules/common';
import { evaluate, generateCostTask, gradeCost, isFormula, literalsOf, parseNumber, refsOf, shiftFormula, solveCost, type Sheet } from '../modules/costing';
import { generateBuild, generateCompatQuiz, gradeBuild, postResult, tryPlace, type Build, type SlotId } from '../modules/assembly';
import {
  addFolder,
  addGpo,
  addGroup,
  addMember,
  addOu,
  addUser,
  effectiveAccess,
  generateWinTask,
  gradeWin,
  joinDomain,
  passwordError,
  promote,
  serverForTask,
  setAce,
  setGpoSetting,
  setInherit,
  setRole,
  setShare,
  setSharePerm,
  setStationDns,
  solveWin,
  BUILTIN,
} from '../modules/winserver';

const sheet = (cells: Record<string, string>): Sheet => Object.fromEntries(Object.entries(cells).map(([k, raw]) => [k, { raw, fmt: 'general' as const }]));

describe('kosztorys — silnik formuł', () => {
  it('liczby w zapisie polskim, procenty, działania i priorytety', () => {
    const ev = evaluate(sheet({ A1: '12,5', A2: '4', A3: '=A1*A2', A4: '=A3*23%', A5: '=2+3*4', A6: '=(2+3)*4', A7: '=-A2^2', B1: '23%', B2: '=A3*$B$1' }));
    expect(ev.A3.value).toBe(50);
    expect(ev.A4.value).toBeCloseTo(11.5);
    expect(ev.A5.value).toBe(14);
    expect(ev.A6.value).toBe(20);
    expect(ev.A7.value).toBe(16); // jak w Excelu: minus jednoargumentowy przed potęgowaniem
    expect(ev.B1.value).toBeCloseTo(0.23);
    expect(ev.B2.value).toBeCloseTo(11.5);
  });

  it('funkcje SUMA/ZAOKR, separatory ; i , oraz błędy', () => {
    const ev = evaluate(sheet({ A1: '1', A2: '2', A3: '3,5', B1: '=SUMA(A1:A3)', B2: '=sum(A1;A2)', B3: '=ZAOKR(A3/3;2)', B4: '=ROUND(B3,1)', B5: '=ROUND(A3/3,1)', C1: '=A1/0', C2: '=C3', C3: '=C2', C4: '=FOO(1)', C5: '=A1+' }));
    expect(ev.B1.value).toBe(6.5);
    expect(ev.B2.value).toBe(3);
    expect(ev.B3.value).toBe(1.17);
    expect(ev.B4.value).toBe(1.2);
    // „3,1” po cyfrze to liczba dziesiętna (zapis polski) — argumenty rozdziela się średnikiem
    expect(ev.B5.value).toBe(1);
    expect(ev.C1.error).toBe('#DZIEL/0!');
    expect(ev.C2.error).toBeTruthy();
    expect(ev.C4.error).toBe('#NAZWA?');
    expect(ev.C5.error).toBe('#ARG!');
  });

  it('odwołania, literały i kopiowanie formuł', () => {
    expect(refsOf('=SUMA(F2:F4)+$J$1')).toEqual(['F2', 'F3', 'F4', 'J1']);
    expect(literalsOf('=D2*150')).toEqual([150]);
    expect(literalsOf('=F2*23%')).toEqual([0.23]);
    expect(shiftFormula('=D2*E2*$J$1', 1, 0)).toBe('=D3*E3*$J$1');
    expect(shiftFormula('=D$2+$D2', 2, 1)).toBe('=E$2+$D4');
    expect(isFormula(' =1')).toBe(true);
    expect(parseNumber('1 234,50 zł')).toBe(1234.5);
  });

  it('zadanie: rozwiązanie wzorcowe = 100%, typowe błędy są wykrywane', () => {
    for (const seed of [1, 2, 3, 4]) {
      const t = generateCostTask(rngFrom(seed));
      const sol = solveCost(t);
      expect(gradeCost(t, sol).filter((c) => !c.ok), `seed ${seed}`).toEqual([]);
      expect(gradeCost(t, t.sheet).every((c) => !c.ok)).toBe(true);
    }
    const t = generateCostTask(rngFrom(9));
    const ev = evaluate(solveCost(t));
    // wpisane liczby zamiast formuł
    const typed = solveCost(t);
    const a = `F${t.rows[0] + 1}`;
    typed[a] = { raw: String(ev[a].value), fmt: 'currency' };
    expect(gradeCost(t, typed).find((c) => c.label.startsWith('Kolumna F'))!.detail).toMatch(/wartość zamiast formuły/);
    // stawka VAT wpisana na sztywno
    const hard = solveCost(t);
    for (const row of t.rows) hard[`G${row + 1}`] = { raw: `=F${row + 1}*23%`, fmt: 'currency' };
    const c = gradeCost(t, hard);
    expect(c.find((x) => x.label.startsWith('Kolumna G'))!.ok).toBe(true);
    expect(c.find((x) => x.label.startsWith('VAT liczony'))!.ok).toBe(false);
    // adres względny J1 zamiast $J$1
    const rel = solveCost(t);
    for (const row of t.rows) rel[`G${row + 1}`] = { raw: `=F${row + 1}*J1`, fmt: 'currency' };
    expect(gradeCost(t, rel).find((x) => x.label.startsWith('VAT liczony'))!.detail).toMatch(/bezwzględnego/);
    // brak formatu walutowego
    const nofmt = solveCost(t);
    for (const k of Object.keys(nofmt)) nofmt[k] = { ...nofmt[k], fmt: 'general' };
    expect(gradeCost(t, nofmt).find((x) => x.label.startsWith('Format walutowy'))!.ok).toBe(false);
  });
});

describe('montaż komputera', () => {
  const full = (b: Build) => {
    const id = (pred: (p: Build['parts'][number]) => boolean) => b.parts.find(pred)!.id;
    const plan: Array<[string, SlotId]> = [
      [id((p) => p.kind === 'cpu' && p.socket === b.board.socket), 'CPU'],
      [id((p) => p.kind === 'cooler'), 'COOLER'],
      ['ram1', 'DIMM_A2'],
      ['ram2', 'DIMM_B2'],
      ['m2', 'M2_1'],
      ['gpu', 'PCIE_X16'],
      ['sata', 'SATA1'],
      ['c24', 'ATX24'],
      ['c8', 'EPS8'],
      ['cpcie', 'GPU_PWR'],
      ['csata', 'SATA_PWR'],
    ];
    for (const [p, s] of plan) expect(tryPlace(b, p, s), `${p} → ${s}`).toMatchObject({ ok: true });
  };

  it('poprawny montaż daje komplet punktów', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const b = generateBuild(rngFrom(seed));
      full(b);
      expect(gradeBuild(b).filter((c) => !c.ok)).toEqual([]);
    }
  });

  it('niepasujące części są odrzucane z wyjaśnieniem i liczone jako błąd', () => {
    const b = generateBuild(rngFrom(3));
    expect(tryPlace(b, 'cpu-x', 'CPU').msg).toMatch(/gniazdo/);
    expect(tryPlace(b, 'ram-x', 'DIMM_A1').msg).toMatch(/wycięcie/);
    expect(tryPlace(b, 'cooler', 'COOLER').msg).toMatch(/Najpierw/);
    expect(tryPlace(b, 'gpu', 'PCIE_X1').msg).toMatch(/x1/);
    expect(tryPlace(b, 'c8', 'GPU_PWR').ok).toBe(false);
    expect(b.mistakes.length).toBe(4);
    full(b);
    const c = gradeBuild(b);
    expect(c.filter((x) => !x.ok).map((x) => x.label)).toEqual(['Montaż bez prób wciśnięcia niepasujących części']);
  });

  it('POST: objawy braków jak w prawdziwym komputerze', () => {
    const b = generateBuild(rngFrom(2));
    expect(postResult(b)).toMatchObject({ boots: false, fans: false });
    tryPlace(b, 'c24', 'ATX24');
    expect(postResult(b).led).toBe('CPU');
    tryPlace(b, b.parts.find((p) => p.kind === 'cpu' && p.socket === b.board.socket)!.id, 'CPU');
    expect(postResult(b).lines.join()).toMatch(/EPS/);
    tryPlace(b, 'c8', 'EPS8');
    expect(postResult(b).led).toBe('DRAM');
    tryPlace(b, 'ram1', 'DIMM_A2');
    expect(postResult(b).title).toMatch(/wyłącza się/);
    tryPlace(b, 'cooler', 'COOLER');
    tryPlace(b, 'gpu', 'PCIE_X16');
    expect(postResult(b).led).toBe('VGA');
    tryPlace(b, 'cpcie', 'GPU_PWR');
    const p = postResult(b);
    expect(p.boots).toBe(true);
    expect(p.led).toBe('BOOT');
    expect(p.warnings.join()).toMatch(/jednokanałowym/);
    tryPlace(b, 'ram2', 'DIMM_B2');
    tryPlace(b, 'm2', 'M2_1');
    expect(postResult(b)).toMatchObject({ boots: true, led: null, warnings: [] });
  });

  it('RAM w jednym kanale nie daje trybu dwukanałowego', () => {
    const b = generateBuild(rngFrom(1));
    tryPlace(b, 'ram1', 'DIMM_A1');
    tryPlace(b, 'ram2', 'DIMM_A2');
    expect(gradeBuild(b).find((c) => c.label.includes('dwukanałowym'))!.ok).toBe(false);
  });

  it('quiz kompatybilności: poprawna odpowiedź zawsze wśród opcji', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      for (const q of generateCompatQuiz(rngFrom(seed))) {
        expect(q.answer).toBeGreaterThanOrEqual(0);
        expect(q.answer).toBeLessThan(q.options.length);
        expect(new Set(q.options).size).toBe(q.options.length);
      }
    }
  });
});

describe('Windows Server', () => {
  it('rozwiązanie wzorcowe każdego wariantu zadania daje 100%', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const t = generateWinTask(rngFrom(seed));
      const bad = gradeWin(t, solveWin(t)).filter((c) => !c.ok);
      expect(bad, `seed ${seed}`).toEqual([]);
      expect(gradeWin(t, serverForTask(t)).every((c) => !c.ok)).toBe(true);
    }
  });

  it('promowanie wymaga roli AD DS i pełnej nazwy DNS', () => {
    const t = generateWinTask(rngFrom(2));
    const s = serverForTask(t);
    expect(promote(s, 'egzamin.local', 'Dsrm#2025')).toMatch(/rolę/);
    setRole(s, 'ADDS', true);
    expect(promote(s, 'egzamin', 'Dsrm#2025')).toMatch(/pełną nazwą DNS/);
    expect(promote(s, 'egzamin.local', 'abc')).toMatch(/DSRM/);
    expect(promote(s, 'egzamin.local', 'Dsrm#2025')).toBeNull();
    expect(s.roles.DNS).toBe(true);
    expect(s.netbios).toBe('EGZAMIN');
    expect(setRole(s, 'ADDS', false)).toMatch(/kontrolera domeny/);
  });

  it('złożoność hasła wg Default Domain Policy, zmiana zasad GPO', () => {
    const s = serverForTask(generateWinTask(rngFrom(3)));
    setRole(s, 'ADDS', true);
    promote(s, 'firma.local', 'Dsrm#2025');
    expect(passwordError(s, 'haslo')).toMatch(/7 znaków/);
    expect(passwordError(s, 'haslohaslo')).toMatch(/złożoności/);
    expect(passwordError(s, 'Jnowak#2025', 'jnowak')).toMatch(/nazwy konta/);
    expect(passwordError(s, 'Zaq1@wsx')).toBeNull();
    setGpoSetting(s, 'Default Domain Policy', 'pwd-complex', { state: 'disabled' });
    setGpoSetting(s, 'Default Domain Policy', 'pwd-min', { state: 'enabled', value: '4' });
    expect(passwordError(s, 'abcd')).toBeNull();
  });

  it('NTFS: dziedziczonego wpisu nie da się usunąć bez wyłączenia dziedziczenia; dostęp efektywny = min(udział, NTFS)', () => {
    const s = serverForTask(generateWinTask(rngFrom(4)));
    setRole(s, 'ADDS', true);
    promote(s, 'firma.local', 'Dsrm#2025');
    addOu(s, 'Biuro');
    addGroup(s, { name: 'g_biuro', ou: 'Biuro', scope: 'global', type: 'security' });
    addUser(s, { login: 'anowak', first: 'Anna', last: 'Nowak', ou: 'Biuro', password: 'Zaq1@wsx', mustChange: false, neverExpires: false, disabled: false, profilePath: '', homeDrive: '', homePath: '' }, 'Zaq1@wsx');
    addMember(s, 'g_biuro', 'anowak');
    addFolder(s, 'c:\\Dane\\');
    expect(setAce(s, 'C:\\Dane', BUILTIN.users, null)).toMatch(/dziedziczone/);
    setShare(s, 'C:\\Dane', 'Dane');
    expect(effectiveAccess(s, 'C:\\Dane', 'anowak').net).toBe(2); // Wszyscy: Odczyt (udział), Użytkownicy: RX (NTFS)
    setSharePerm(s, 'C:\\Dane', 'g_biuro', 'full');
    setAce(s, 'C:\\Dane', 'g_biuro', 'modify');
    expect(effectiveAccess(s, 'C:\\Dane', 'anowak')).toEqual({ ntfs: 3, share: 4, net: 3 });
    setInherit(s, 'C:\\Dane', false, false);
    expect(s.folders[0].acl.map((a) => a.principal)).toEqual(['g_biuro']);
    setAce(s, 'C:\\Dane', 'anowak', 'read', true);
    expect(effectiveAccess(s, 'C:\\Dane', 'anowak').net).toBe(0);
  });

  it('dołączenie stacji wymaga DNS wskazującego na kontroler domeny', () => {
    const t = generateWinTask(rngFrom(5));
    const s = serverForTask(t);
    setRole(s, 'ADDS', true);
    promote(s, t.domain, 'Dsrm#2025');
    expect(joinDomain(s, t.domain, 'x')).toMatch(/SRV/);
    setStationDns(s, t.ip);
    expect(joinDomain(s, 'inna.local', 'x')).toMatch(/Nie można skontaktować/);
    expect(joinDomain(s, s.netbios, 'x')).toBeNull();
    expect(s.station.domain).toBe(t.domain);
  });

  it('GPO łączy się tylko z domeną lub OU', () => {
    const s = serverForTask(generateWinTask(rngFrom(6)));
    setRole(s, 'ADDS', true);
    promote(s, 'firma.local', 'Dsrm#2025');
    expect(addGpo(s, 'Test', null)).toBeNull();
    expect(setGpoSetting(s, 'Test', 'pwd-min', { state: 'enabled', value: 'abc' })).toMatch(/liczbą/);
  });
});
