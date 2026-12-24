// Moduły: adresacja, historia wyników, wersje robocze, dopełnianie Tab i edycja formuł
import { afterEach, describe, expect, it, vi } from 'vitest';
import { broadcastOf, networkOf, parseIp, prefixToMask } from '../engine/ip';
import { ALL_KINDS, checkAnswer, genQuestion } from '../modules/addressing';
import { mergeRun, restoreDraft, rngFrom, type ModuleRun } from '../modules/common';
import { cycleAbs, insertRef } from '../modules/costing';
import { complete } from '../modules/linux/complete';
import { createMachine } from '../modules/linux/machine';
import { splitArgs } from '../modules/scripts';

describe('adresacja — generator', () => {
  it('odpowiedź wzorcowa jest zawsze uznawana', () => {
    for (const k of ALL_KINDS)
      for (let s = 0; s < 300; s++) {
        const q = genQuestion(rngFrom(s), k);
        expect(checkAnswer(q, q.answer), `${k} #${s}: ${q.text}`).toBe(true);
      }
  });

  it('host w pytaniu nie jest adresem sieci ani rozgłoszeniowym', () => {
    for (let s = 0; s < 500; s++) {
      const [, a, p] = /([\d.]+)\/(\d+)/.exec(genQuestion(rngFrom(s), 'network').text)!;
      const ip = parseIp(a)!, m = prefixToMask(Number(p));
      expect(ip).not.toBe(networkOf(ip, m));
      expect(ip).not.toBe(broadcastOf(ip, m));
    }
  });

  it('„ta sama sieć” porównuje dwa różne hosty', () => {
    for (let s = 0; s < 500; s++) {
      const [a, b] = genQuestion(rngFrom(s), 'same-net').text.match(/\d+\.\d+\.\d+\.\d+/g)!;
      expect(a).not.toBe(b);
    }
  });

  it('dobór maski przyjmuje maskę i prefiks, odrzuca zbyt dużą sieć', () => {
    const q = { kind: 'hosts-mask' as const, text: '', answer: '255.255.255.192', placeholder: '', explain: [] };
    for (const a of ['255.255.255.192', '/26', '26']) expect(checkAnswer(q, a)).toBe(true);
    for (const a of ['/25', '255.255.255.128', '99', '']) expect(checkAnswer(q, a)).toBe(false);
  });
});

describe('historia wyników', () => {
  const run = (percent: number, key?: string): ModuleRun => ({ date: '', module: 'm', title: 't', percent, key });
  it('to samo zadanie ma jeden wpis z najlepszym wynikiem', () => {
    const r = [40, 100, 70].reduce((a, p) => mergeRun(a, run(p, 'k')), [] as ModuleRun[]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ percent: 100, tries: 3 });
  });
  it('po ujawnieniu odpowiedzi liczy się pierwszy wynik', () => {
    expect(mergeRun(mergeRun([], run(40, 'k')), run(100, 'k'), { firstOnly: true })[0].percent).toBe(40);
  });
  it('wpisy bez klucza są niezależne', () => {
    expect(mergeRun(mergeRun([], run(1)), run(2))).toHaveLength(2);
  });
});

describe('wersje robocze', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stub = (v: string | null) => vi.stubGlobal('localStorage', { getItem: () => v });
  const get = () => restoreDraft('x', (d: { a: { b: number } }) => d.a.b, () => -1);
  it('odtwarza zapis, a uszkodzony lub w starej wersji pomija', () => {
    stub('{"v":1,"data":{"a":{"b":7}}}');
    expect(get()).toBe(7);
    for (const bad of [null, '{', '{"v":0,"data":{"a":{"b":7}}}', '{"v":1,"data":{}}']) {
      stub(bad);
      expect(get()).toBe(-1);
    }
  });
});

describe('Linux — dopełnianie Tab', () => {
  const m = createMachine({ seed: 1 });
  it('polecenia, podpolecenia, usługi i ścieżki', () => {
    expect(complete(m, 'hostnamec').line).toBe('hostnamectl ');
    expect(complete(m, 'sudo hostnamec').line).toBe('sudo hostnamectl ');
    expect(complete(m, 'systemctl resta').line).toBe('systemctl restart ');
    expect(complete(m, 'systemctl restart ss').line).toBe('systemctl restart ssh ');
    expect(complete(m, 'nano /etc/netp').line).toBe('nano /etc/netplan/');
    expect(complete(m, 'nano /etc/netplan/').line).toBe('nano /etc/netplan/50-cloud-init.yaml ');
  });
  it('niejednoznaczne: lista kandydatów; brak dopasowań: bez zmian', () => {
    expect(complete(m, 'user').options).toEqual(expect.arrayContaining(['useradd', 'usermod']));
    expect(complete(m, 'cat /nie/ma')).toEqual({ line: 'cat /nie/ma', options: [] });
  });
});

describe('kosztorys — edycja formuł', () => {
  it('kliknięcie komórki wstawia adres tylko tam, gdzie pasuje', () => {
    expect(insertRef('=', 1, 'D2')).toEqual({ text: '=D2', caret: 3 });
    expect(insertRef('=D2*', 4, 'E2')?.text).toBe('=D2*E2');
    expect(insertRef('=SUMA()', 6, 'F2')?.text).toBe('=SUMA(F2)');
    expect(insertRef('=SUMA(F2)', 8, 'F6', true)?.text).toBe('=SUMA(F2:F6)');
    expect(insertRef('=SUMA(F2:F6)', 11, 'F5', true)?.text).toBe('=SUMA(F2:F5)');
    expect(insertRef('=D2', 3, 'E2')).toBeNull();
    expect(insertRef('12', 2, 'E2')).toBeNull();
  });
  it('F4 przełącza adresowanie', () => {
    let s = { text: '=F2*J1', caret: 6 };
    const seen = [0, 1, 2, 3].map(() => (s = cycleAbs(s.text, s.caret)!).text);
    expect(seen).toEqual(['=F2*$J$1', '=F2*J$1', '=F2*$J1', '=F2*J1']);
  });
});

it('parametry skryptu w cudzysłowie są jednym parametrem', () => {
  expect(splitArgs('uczen "Jan Kowalski" \'a b\' 3 ""')).toEqual(['uczen', 'Jan Kowalski', 'a b', '3', '']);
});
