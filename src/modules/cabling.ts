// ===== Trener okablowania T568A / T568B + tester kabla (moduł 14) =====
import { pick, shuffle, type Rng } from './common';

export type Wire = 'wo' | 'o' | 'wg' | 'bl' | 'wbl' | 'g' | 'wbr' | 'br';
export type Std = 'A' | 'B';
/** Zakończenie kabla: żyła na pinie 1…8 (indeks 0…7), null = pusty pin */
export type End = Array<Wire | null>;

export const WIRES: Array<{ id: Wire; name: string; color: string; striped: boolean; pair: number }> = [
  { id: 'wo', name: 'biało-pomarańczowy', color: '#f97316', striped: true, pair: 2 },
  { id: 'o', name: 'pomarańczowy', color: '#f97316', striped: false, pair: 2 },
  { id: 'wg', name: 'biało-zielony', color: '#22c55e', striped: true, pair: 3 },
  { id: 'bl', name: 'niebieski', color: '#3b82f6', striped: false, pair: 1 },
  { id: 'wbl', name: 'biało-niebieski', color: '#3b82f6', striped: true, pair: 1 },
  { id: 'g', name: 'zielony', color: '#22c55e', striped: false, pair: 3 },
  { id: 'wbr', name: 'biało-brązowy', color: '#a16207', striped: true, pair: 4 },
  { id: 'br', name: 'brązowy', color: '#a16207', striped: false, pair: 4 },
];
export const wireInfo = (w: Wire) => WIRES.find((x) => x.id === w)!;

export const STANDARD: Record<Std, Wire[]> = {
  B: ['wo', 'o', 'wg', 'bl', 'wbl', 'g', 'wbr', 'br'],
  A: ['wg', 'g', 'wo', 'bl', 'wbl', 'o', 'wbr', 'br'],
};

/** Pary pinów, na których muszą leżeć żyły jednej pary skręconej */
export const PIN_PAIRS: Array<[number, number]> = [
  [1, 2],
  [3, 6],
  [4, 5],
  [7, 8],
];

export type Target = 'plug' | 'keystone' | 'panel';
export const TARGET_LABEL: Record<Target, string> = {
  plug: 'Wtyk 8P8C (RJ45)',
  keystone: 'Moduł Keystone',
  panel: 'Panel krosowy (port)',
};

export const emptyEnd = (): End => Array(8).fill(null);
export const stdEnd = (s: Std): End => [...STANDARD[s]];

export function endStandard(e: End): Std | null {
  if (e.every((w, i) => w === STANDARD.B[i])) return 'B';
  if (e.every((w, i) => w === STANDARD.A[i])) return 'A';
  return null;
}

/** Porównanie zakończenia ze standardem: lista pinów z błędną żyłą */
export function endErrors(e: End, s: Std): Array<{ pin: number; got: Wire | null; want: Wire }> {
  return STANDARD[s].flatMap((want, i) => (e[i] === want ? [] : [{ pin: i + 1, got: e[i], want }]));
}

export interface CableFaults {
  /** zwarcia: pary pinów zwartych po stronie A */
  shorts?: Array<[number, number]>;
  /** przerwane żyły (numer pinu po stronie A) */
  opens?: number[];
}

export type IssueKind = 'open' | 'short' | 'reversed' | 'crossed' | 'miswire' | 'split' | 'missing';
export interface Issue {
  kind: IssueKind;
  pins: number[];
  text: string;
}

export interface TestResult {
  /** map[i] = piny po stronie B zapalone dla pinu i+1 strony A */
  map: number[][];
  issues: Issue[];
  /** Rozpoznany rodzaj kabla */
  kind: 'straight' | 'crossover' | 'faulty';
  label: string;
}

const CROSS: Record<number, number> = { 1: 3, 2: 6, 3: 1, 6: 2, 4: 4, 5: 5, 7: 7, 8: 8 };

export function testCable(a: End, b: End, f: CableFaults = {}): TestResult {
  const map: number[][] = a.map((w, i) => {
    if (!w || f.opens?.includes(i + 1)) return [];
    const j = b.indexOf(w);
    return j < 0 ? [] : [j + 1];
  });
  for (const [p, q] of f.shorts ?? []) {
    const u = [...new Set([...map[p - 1], ...map[q - 1]])].sort((x, y) => x - y);
    map[p - 1] = u;
    map[q - 1] = [...u];
  }
  const issues: Issue[] = [];
  const covered = new Set<number>();
  // nieobsadzone piny
  const missA = a.flatMap((w, i) => (w ? [] : [i + 1]));
  const missB = b.flatMap((w, i) => (w ? [] : [i + 1]));
  if (missA.length) issues.push({ kind: 'missing', pins: missA, text: `Strona A: puste piny ${missA.join(', ')} — żyła nie dochodzi do styku` });
  if (missB.length) issues.push({ kind: 'missing', pins: missB, text: `Strona B: puste piny ${missB.join(', ')} — żyła nie dochodzi do styku` });
  for (const [p, q] of f.shorts ?? []) {
    issues.push({ kind: 'short', pins: [p, q], text: `Zwarcie: piny ${p} i ${q} są połączone ze sobą (zapalają się razem)` });
    covered.add(p).add(q);
  }
  map.forEach((m, i) => {
    if (!m.length && !covered.has(i + 1)) {
      issues.push({ kind: 'open', pins: [i + 1], text: `Rozwarcie na pinie ${i + 1} — dioda po stronie zdalnej nie zapala się` });
      covered.add(i + 1);
    }
  });
  const one = (p: number) => (map[p - 1].length === 1 ? map[p - 1][0] : null);
  // odwrócona para
  for (const [p, q] of PIN_PAIRS) {
    if (covered.has(p) || covered.has(q)) continue;
    if (one(p) === q && one(q) === p) {
      issues.push({ kind: 'reversed', pins: [p, q], text: `Odwrócona para ${p}–${q} — żyły pary zamienione miejscami` });
      covered.add(p).add(q);
    }
  }
  // skrzyżowanie par (para → inna para)
  for (const [p, q] of PIN_PAIRS) {
    if (covered.has(p) || covered.has(q)) continue;
    const rp = one(p), rq = one(q);
    const other = PIN_PAIRS.find(([x, y]) => (x === rp && y === rq) || (x === rq && y === rp));
    if (rp !== p && other && other[0] !== p) {
      const [x, y] = other;
      if (!covered.has(x) && !covered.has(y)) {
        issues.push({ kind: 'crossed', pins: [p, q, x, y], text: `Skrzyżowanie par: piny ${p}-${q} połączone z ${x}-${y}` });
        [p, q, x, y].forEach((n) => covered.add(n));
      }
    }
  }
  map.forEach((m, i) => {
    const p = i + 1;
    if (covered.has(p)) return;
    if (m.length === 1 && m[0] !== p) {
      issues.push({ kind: 'miswire', pins: [p, m[0]], text: `Pin ${p} połączony z pinem ${m[0]} — błędna kolejność żył` });
      covered.add(p);
    }
  });
  // rozdzielona para: ciągłość 1:1, ale żyły jednej pary nie leżą na właściwych pinach
  if (!issues.length) {
    for (const [p, q] of PIN_PAIRS) {
      const wp = a[p - 1], wq = a[q - 1];
      if (wp && wq && wireInfo(wp).pair !== wireInfo(wq).pair)
        issues.push({ kind: 'split', pins: [p, q], text: `Rozdzielona para: na pinach ${p} i ${q} leżą żyły różnych par (${wireInfo(wp).name} + ${wireInfo(wq).name}) — tester pokaże ciągłość, ale kabel będzie zbierał przesłuchy` });
    }
  }
  const straight = map.every((m, i) => m.length === 1 && m[0] === i + 1);
  const crossover = map.every((m, i) => m.length === 1 && m[0] === CROSS[i + 1]);
  const sa = endStandard(a), sb = endStandard(b);
  let kind: TestResult['kind'] = 'faulty';
  let label = 'Kabel uszkodzony lub zarobiony niezgodnie z normą';
  if (straight && !issues.length) {
    kind = 'straight';
    label = sa ? `Kabel prosty (T568${sa} – T568${sa})` : 'Kabel prosty, ale kolejność żył niezgodna z normą';
  } else if (crossover && sa && sb && sa !== sb) {
    kind = 'crossover';
    label = 'Kabel skrosowany (T568A – T568B)';
    return { map, issues: [], kind, label };
  }
  if (kind === 'straight' && !sa) kind = 'faulty';
  return { map, issues, kind, label };
}

// ---------------------------------------------------------------- zadania
export type CableJob = 'straight-B' | 'straight-A' | 'crossover';
export const JOB_LABEL: Record<CableJob, string> = {
  'straight-B': 'Kabel prosty T568B (oba końce T568B)',
  'straight-A': 'Kabel prosty T568A (oba końce T568A)',
  crossover: 'Kabel skrosowany (koniec A: T568A, koniec B: T568B)',
};
export const jobEnds = (j: CableJob): [Std, Std] => (j === 'straight-A' ? ['A', 'A'] : j === 'straight-B' ? ['B', 'B'] : ['A', 'B']);

export function jobResult(j: CableJob, a: End, b: End): { ok: boolean; test: TestResult } {
  const test = testCable(a, b);
  const [sa, sb] = jobEnds(j);
  return { ok: endStandard(a) === sa && endStandard(b) === sb, test };
}

// ---------------------------------------------------------------- diagnoza kabla (quiz z testerem)
export type Diagnosis = 'ok-straight' | 'ok-crossover' | 'open' | 'short' | 'reversed' | 'crossed' | 'split';
export const DIAG_LABEL: Record<Diagnosis, string> = {
  'ok-straight': 'Kabel sprawny — prosty',
  'ok-crossover': 'Kabel sprawny — skrosowany',
  open: 'Rozwarcie (przerwana żyła)',
  short: 'Zwarcie dwóch żył',
  reversed: 'Odwrócona para',
  crossed: 'Skrzyżowane pary (w kablu, który miał być prosty)',
  split: 'Rozdzielona para (split pair)',
};

export interface DiagCase {
  a: End;
  b: End;
  faults: CableFaults;
  answer: Diagnosis;
  /** Kabel miał być prosty */
  intended: 'straight' | 'crossover';
}

export function diagCase(r: Rng, forced?: Diagnosis): DiagCase {
  const d = forced ?? pick(r, Object.keys(DIAG_LABEL) as Diagnosis[]);
  const s = pick(r, ['A', 'B'] as Std[]);
  const a = stdEnd(s);
  let b = stdEnd(s);
  const faults: CableFaults = {};
  let intended: DiagCase['intended'] = 'straight';
  switch (d) {
    case 'ok-crossover':
      intended = 'crossover';
      b = stdEnd(s === 'A' ? 'B' : 'A');
      break;
    case 'open':
      faults.opens = [1 + Math.floor(r() * 8)];
      break;
    case 'short': {
      const p = 1 + Math.floor(r() * 7);
      faults.shorts = [[p, p + 1]];
      break;
    }
    case 'reversed': {
      const [p, q] = pick(r, PIN_PAIRS);
      [b[p - 1], b[q - 1]] = [b[q - 1], b[p - 1]];
      break;
    }
    case 'crossed':
      b = stdEnd(s === 'A' ? 'B' : 'A');
      break;
    case 'split': {
      // ta sama błędna kolejność na obu końcach: zamiana pinów 2 i 3
      const w = [...a];
      [w[1], w[2]] = [w[2], w[1]];
      return { a: w, b: [...w], faults, answer: d, intended };
    }
  }
  return { a, b, faults, answer: d, intended };
}

export function diagOptions(r: Rng, c: DiagCase): Diagnosis[] {
  const rest = shuffle(r, (Object.keys(DIAG_LABEL) as Diagnosis[]).filter((x) => x !== c.answer)).slice(0, 3);
  return shuffle(r, [c.answer, ...rest]);
}
