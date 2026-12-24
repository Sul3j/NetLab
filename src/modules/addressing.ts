// ===== Trener adresacji IPv4 (moduł 15) =====
import { broadcastOf, ipToStr, networkOf, parseIp, prefixToMask, toBinary } from '../engine/ip';
import { int, norm, pick, type Rng } from './common';

export type QKind =
  | 'network'
  | 'broadcast'
  | 'first'
  | 'last'
  | 'hosts'
  | 'mask-dec'
  | 'prefix'
  | 'plus-x'
  | 'subnet-nth'
  | 'subnet-mask'
  | 'subnets-count'
  | 'same-net'
  | 'hosts-mask'
  | 'host-valid';

export const QKIND_LABEL: Record<QKind, string> = {
  network: 'Adres sieci',
  broadcast: 'Adres rozgłoszeniowy',
  first: 'Pierwszy host',
  last: 'Ostatni host',
  hosts: 'Liczba hostów',
  'mask-dec': 'Prefiks → maska dziesiętna',
  prefix: 'Maska dziesiętna → prefiks',
  'plus-x': 'Adres + X (numer stanowiska)',
  'subnet-nth': 'Podział na podsieci — adres podsieci',
  'subnet-mask': 'Podział na podsieci — maska',
  'subnets-count': 'Liczba podsieci',
  'same-net': 'Czy w tej samej sieci?',
  'hosts-mask': 'Dobór maski do liczby hostów',
  'host-valid': 'Czy to poprawny adres hosta?',
};
export const ALL_KINDS = Object.keys(QKIND_LABEL) as QKind[];

export interface Question {
  kind: QKind;
  text: string;
  /** poprawna odpowiedź w postaci kanonicznej */
  answer: string;
  placeholder: string;
  /** odpowiedzi do wyboru (pytania tak/nie) */
  choices?: string[];
  explain: string[];
}

const randIp = (r: Rng): number => {
  const t = int(r, 0, 2);
  const o = (a: number, b: number, c: number, d: number) => ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
  if (t === 0) return o(192, 168, int(r, 0, 254), int(r, 1, 254));
  if (t === 1) return o(10, int(r, 0, 254), int(r, 0, 254), int(r, 1, 254));
  return o(172, int(r, 16, 31), int(r, 0, 254), int(r, 1, 254));
};

const hostsOf = (p: number) => 2 ** (32 - p) - 2;

function binExplain(ip: number, p: number): string[] {
  const m = prefixToMask(p);
  return [
    `IP      ${toBinary(ip)}  (${ipToStr(ip)})`,
    `Maska   ${toBinary(m)}  (${ipToStr(m)} = /${p})`,
    `AND  →  ${toBinary(networkOf(ip, m))}  = adres sieci ${ipToStr(networkOf(ip, m))}`,
    `Blok (krok) w ostatnim oktecie: 256 − ${m & 255} = ${256 - (m & 255)}; hosty: 2^${32 - p} − 2 = ${hostsOf(p)}`,
  ];
}

export function genQuestion(r: Rng, kind: QKind = pick(r, ALL_KINDS)): Question {
  const p = int(r, 24, 30);
  const m = prefixToMask(p);
  const seedIp = randIp(r);
  const net = networkOf(seedIp, m);
  const bc = broadcastOf(seedIp, m);
  // adres w pytaniu ma być adresem hosta, a nie adresem sieci ani rozgłoszeniowym
  const ip = Math.min(bc - 1, Math.max(net + 1, seedIp));
  const cidr = `${ipToStr(ip)}/${p}`;
  const ipQ = (text: string, ans: number, extra: string[] = []): Question => ({ kind, text, answer: ipToStr(ans), placeholder: 'np. 192.168.1.0', explain: [...binExplain(ip, p), ...extra] });
  switch (kind) {
    case 'network':
      return ipQ(`Podaj adres sieci, do której należy host ${cidr}.`, net);
    case 'broadcast':
      return ipQ(`Podaj adres rozgłoszeniowy (broadcast) sieci hosta ${cidr}.`, bc, [`Broadcast = adres sieci z samymi jedynkami w części hosta = ${ipToStr(bc)}`]);
    case 'first':
      return ipQ(`Podaj adres pierwszego hosta w sieci, do której należy ${cidr}.`, net + 1, [`Pierwszy host = adres sieci + 1 = ${ipToStr(net + 1)}`]);
    case 'last':
      return ipQ(`Podaj adres ostatniego hosta w sieci, do której należy ${cidr}.`, bc - 1, [`Ostatni host = broadcast − 1 = ${ipToStr(bc - 1)} (często brama domyślna w arkuszach)`]);
    case 'hosts':
      return {
        kind,
        text: `Ile adresów hostów można przypisać w sieci z maską /${p} (${ipToStr(m)})?`,
        answer: String(hostsOf(p)),
        placeholder: 'liczba',
        explain: [`Bity hosta: 32 − ${p} = ${32 - p}`, `2^${32 - p} − 2 = ${hostsOf(p)} (odejmujemy adres sieci i rozgłoszeniowy)`],
      };
    case 'mask-dec':
      return {
        kind,
        text: `Zapisz maskę /${p} w postaci dziesiętnej.`,
        answer: ipToStr(m),
        placeholder: '255.255.255.x',
        explain: [`/${p} = ${p} jedynek: ${toBinary(m)}`, `Ostatni oktet: ${(m & 255).toString(2).padStart(8, '0')}₂ = ${m & 255}`],
      };
    case 'prefix':
      return {
        kind,
        text: `Podaj długość prefiksu dla maski ${ipToStr(m)}.`,
        answer: String(p),
        placeholder: 'np. 26',
        explain: [`${ipToStr(m)} = ${toBinary(m)}`, `Liczba jedynek = ${p} → /${p}`],
      };
    case 'plus-x': {
      const x = int(r, 1, 20);
      const t = pick(r, [
        { tpl: '192.168.0.200+X', f: (x: number) => `192.168.0.${200 + x}` },
        { tpl: '10.X.0.1', f: (x: number) => `10.${x}.0.1` },
        { tpl: '172.16.X.100', f: (x: number) => `172.16.${x}.100` },
        { tpl: '192.168.X+100.1', f: (x: number) => `192.168.${x + 100}.1` },
        { tpl: '192.168.10.X*10', f: (x: number) => `192.168.10.${x * 10}` },
      ]);
      return {
        kind,
        text: `Numer stanowiska egzaminacyjnego X = ${x}. Arkusz podaje adres ${t.tpl}. Jaki adres wpiszesz?`,
        answer: t.f(x),
        placeholder: 'adres IP',
        explain: [`Podstaw X = ${x} w oktecie z X: ${t.tpl} → ${t.f(x)}`, 'Uwaga: „200+X” to suma w jednym oktecie, nie dopisanie cyfr.'],
      };
    }
    case 'subnet-nth': {
      const base = int(r, 24, 26);
      const bits = int(r, 1, Math.min(4, 30 - base));
      const n = 2 ** bits;
      const k = int(r, 1, n);
      const np = base + bits;
      const bnet = networkOf(ip, prefixToMask(base));
      const size = 2 ** (32 - np);
      const sub = bnet + (k - 1) * size;
      return {
        kind,
        text: `Sieć ${ipToStr(bnet)}/${base} podzielono na ${n} równe podsieci. Podaj adres ${k}. podsieci.`,
        answer: ipToStr(sub),
        placeholder: 'adres podsieci',
        explain: [`${n} podsieci = 2^${bits} → pożyczamy ${bits} b: nowy prefiks /${np}`, `Rozmiar podsieci: 2^${32 - np} = ${size} adresów`, `Podsieć ${k}: ${ipToStr(bnet)} + (${k} − 1) × ${size} = ${ipToStr(sub)}`],
      };
    }
    case 'subnet-mask': {
      const base = 24;
      const need = pick(r, [2, 3, 4, 5, 6, 8, 10, 12, 16]);
      const bits = Math.ceil(Math.log2(need));
      const np = base + bits;
      return {
        kind,
        text: `Sieć 192.168.${int(r, 0, 254)}.0/24 trzeba podzielić na co najmniej ${need} podsieci. Podaj maskę dziesiętną (najwięcej hostów w podsieci).`,
        answer: ipToStr(prefixToMask(np)),
        placeholder: '255.255.255.x',
        explain: [`Najmniejsze n, dla którego 2^n ≥ ${need}: n = ${bits}`, `Prefiks /${base} + ${bits} = /${np} → ${ipToStr(prefixToMask(np))}`, `Każda podsieć ma ${hostsOf(np)} hostów`],
      };
    }
    case 'subnets-count': {
      const a = int(r, 24, 27);
      const b = int(r, a + 1, 30);
      return {
        kind,
        text: `Ile podsieci /${b} mieści się w jednej sieci /${a}?`,
        answer: String(2 ** (b - a)),
        placeholder: 'liczba',
        explain: [`2^(${b} − ${a}) = 2^${b - a} = ${2 ** (b - a)}`],
      };
    }
    case 'same-net': {
      const same = r() < 0.5;
      const size = 2 ** (32 - p);
      let other = net + int(r, 1, size - 2);
      if (other === ip) other = ip === bc - 1 ? net + 1 : ip + 1;
      if (!same) other = (net + size * (r() < 0.5 ? 1 : -1) + int(r, 1, size - 2)) >>> 0;
      const isSame = networkOf(other, m) === net;
      return {
        kind,
        text: `Czy hosty ${ipToStr(ip)} i ${ipToStr(other)} z maską /${p} są w tej samej sieci?`,
        answer: isSame ? 'tak' : 'nie',
        placeholder: '',
        choices: ['tak', 'nie'],
        explain: [`Sieć ${ipToStr(ip)}/${p} → ${ipToStr(net)}`, `Sieć ${ipToStr(other)}/${p} → ${ipToStr(networkOf(other, m))}`, isSame ? 'Ten sam adres sieci → komunikacja bez rutera' : 'Różne adresy sieci → potrzebny ruter (brama)'],
      };
    }
    case 'hosts-mask': {
      const need = int(r, Math.max(2, hostsOf(p + 1) + 1), hostsOf(p));
      return {
        kind,
        text: `W sieci ma pracować ${need} ${need === 1 ? 'urządzenie' : need % 10 >= 2 && need % 10 <= 4 && (need % 100 < 12 || need % 100 > 14) ? 'urządzenia' : 'urządzeń'} (razem z interfejsem rutera). Podaj najmniejszą wystarczającą sieć — jako maskę dziesiętną lub prefiks.`,
        answer: ipToStr(m),
        placeholder: '255.255.255.x lub /n',
        explain: [`Szukamy najmniejszego h, dla którego 2^h − 2 ≥ ${need}: h = ${32 - p} (2^${32 - p} − 2 = ${hostsOf(p)})`, `Prefiks: 32 − ${32 - p} = /${p} → ${ipToStr(m)}`, `Mniejsza sieć /${p + 1} pomieści tylko ${hostsOf(p + 1)}`],
      };
    }
    case 'host-valid': {
      const t = pick(r, ['host', 'host', 'net', 'bc'] as const);
      const a = t === 'host' ? ip : t === 'net' ? net : bc;
      return {
        kind,
        text: `Czy adres ${ipToStr(a)}/${p} można przypisać karcie sieciowej komputera?`,
        answer: t === 'host' ? 'tak' : 'nie',
        placeholder: '',
        choices: ['tak', 'nie'],
        explain: [`Adres sieci: ${ipToStr(net)}, rozgłoszeniowy: ${ipToStr(bc)}`, `Hosty: ${ipToStr(net + 1)} – ${ipToStr(bc - 1)}`, t === 'host' ? 'Adres mieści się w zakresie hostów' : t === 'net' ? 'To adres sieci — nie można go przypisać hostowi' : 'To adres rozgłoszeniowy — nie można go przypisać hostowi'],
      };
    }
  }
}

/** Ocena odpowiedzi — akceptuje różne poprawne zapisy */
export function checkAnswer(q: Question, input: string): boolean {
  const s = input.trim();
  if (!s) return false;
  switch (q.kind) {
    case 'hosts':
    case 'subnets-count':
      return s.replace(/[\s.]/g, '') === q.answer;
    case 'prefix':
      return s.replace(/^\//, '') === q.answer;
    case 'same-net':
    case 'host-valid':
      return norm(s) === q.answer;
    case 'hosts-mask':
      if (/^\/?\d{1,2}$/.test(s)) return prefixToMask(Number(s.replace('/', ''))) === parseIp(q.answer);
      return parseIp(s) !== null && parseIp(s) === parseIp(q.answer);
    default:
      return parseIp(s) !== null && parseIp(s) === parseIp(q.answer);
  }
}

export interface KindStat {
  kind: QKind;
  attempts: number;
  correct: number;
  rate: number;
}

/** Statystyka błędów: kategorie posortowane od najsłabszej */
export function weakest(stats: Record<string, { attempts: number; correct: number }>): KindStat[] {
  return ALL_KINDS.map((k) => {
    const s = stats[`addr:${k}`] ?? { attempts: 0, correct: 0 };
    return { kind: k, ...s, rate: s.attempts ? s.correct / s.attempts : 0 };
  }).sort((a, b) => a.rate - b.rate || a.attempts - b.attempts);
}

/** Losuje rodzaj pytania z naciskiem na słabe kategorie */
export function pickWeighted(r: Rng, stats: Record<string, { attempts: number; correct: number }>, kinds: QKind[] = ALL_KINDS): QKind {
  const w = kinds.map((k) => {
    const s = stats[`addr:${k}`];
    return s && s.attempts ? 1 + 4 * (1 - s.correct / s.attempts) : 3;
  });
  let x = r() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < kinds.length; i++) if ((x -= w[i]) <= 0) return kinds[i];
  return kinds[kinds.length - 1];
}
