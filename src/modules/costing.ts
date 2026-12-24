// ===== Moduł 21 — kosztorys: mini-arkusz kalkulacyjny z formułami =====
import { int, pick, shuffle, type ModuleCheck, type Rng } from './common';

export type CellFormat = 'general' | 'currency' | 'percent';
export interface Cell {
  raw: string;
  fmt: CellFormat;
}
export type Sheet = Record<string, Cell>;

export const COLS = 'ABCDEFGHIJ'.split('');

// ---------------------------------------------------------------- adresy
export const addr = (c: number, r: number) => `${COLS[c]}${r + 1}`;
export function parseAddr(a: string): { c: number; r: number } | null {
  const m = /^\$?([A-J])\$?(\d{1,3})$/i.exec(a.trim());
  if (!m) return null;
  return { c: COLS.indexOf(m[1].toUpperCase()), r: Number(m[2]) - 1 };
}
const normAddr = (a: string) => a.replace(/\$/g, '').toUpperCase();

// ---------------------------------------------------------------- formuły
export class FormulaError extends Error {
  constructor(readonly code: string, msg: string) {
    super(msg);
  }
}

type Tok = { t: 'num'; v: number } | { t: 'ref'; v: string } | { t: 'op'; v: string } | { t: 'fn'; v: string } | { t: 'sep' } | { t: 'lp' } | { t: 'rp' } | { t: 'colon' } | { t: 'pct' };

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const num = /^\d+(?:[.,]\d+)?/.exec(src.slice(i));
    // przecinek po cyfrze i przed cyfrą = część dziesiętna (zapis polski), w innym miejscu = separator argumentów
    if (num) {
      out.push({ t: 'num', v: Number(num[0].replace(',', '.')) });
      i += num[0].length;
      continue;
    }
    const ref = /^\$?[A-Ja-j]\$?\d{1,3}(?![\w(])/.exec(src.slice(i));
    if (ref) {
      out.push({ t: 'ref', v: ref[0] });
      i += ref[0].length;
      continue;
    }
    const fn = /^[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż.]+(?=\s*\()/.exec(src.slice(i));
    if (fn) {
      out.push({ t: 'fn', v: fn[0].toUpperCase() });
      i += fn[0].length;
      continue;
    }
    if ('+-*/^'.includes(ch)) out.push({ t: 'op', v: ch });
    else if (ch === ';' || ch === ',') out.push({ t: 'sep' });
    else if (ch === '(') out.push({ t: 'lp' });
    else if (ch === ')') out.push({ t: 'rp' });
    else if (ch === ':') out.push({ t: 'colon' });
    else if (ch === '%') out.push({ t: 'pct' });
    else throw new FormulaError('#NAZWA?', `Nieznany znak „${ch}”`);
    i++;
  }
  return out;
}

export type Node =
  | { k: 'num'; v: number }
  | { k: 'ref'; a: string }
  | { k: 'range'; from: string; to: string }
  | { k: 'un'; op: string; x: Node }
  | { k: 'bin'; op: string; a: Node; b: Node }
  | { k: 'pct'; x: Node }
  | { k: 'fn'; name: string; args: Node[] };

export function parseFormula(src: string): Node {
  const toks = lex(src);
  let p = 0;
  const peek = () => toks[p];
  const eat = () => toks[p++];
  const PREC: Record<string, number> = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 3 };
  function primary(): Node {
    const t = eat();
    if (!t) throw new FormulaError('#ARG!', 'Niepełna formuła');
    let n: Node;
    if (t.t === 'num') n = { k: 'num', v: t.v };
    else if (t.t === 'ref') {
      if (peek()?.t === 'colon') {
        eat();
        const e = eat();
        if (e?.t !== 'ref') throw new FormulaError('#ADR!', 'Błędny zakres');
        n = { k: 'range', from: t.v, to: e.v };
      } else n = { k: 'ref', a: t.v };
    } else if (t.t === 'op' && (t.v === '-' || t.v === '+')) n = { k: 'un', op: t.v, x: unary() };
    else if (t.t === 'lp') {
      n = expr(0);
      if (eat()?.t !== 'rp') throw new FormulaError('#ARG!', 'Brak nawiasu zamykającego');
    } else if (t.t === 'fn') {
      if (eat()?.t !== 'lp') throw new FormulaError('#ARG!', 'Brak nawiasu po nazwie funkcji');
      const args: Node[] = [];
      if (peek()?.t !== 'rp')
        for (;;) {
          args.push(expr(0));
          if (peek()?.t === 'sep') {
            eat();
            continue;
          }
          break;
        }
      if (eat()?.t !== 'rp') throw new FormulaError('#ARG!', `Brak nawiasu zamykającego w ${t.v}`);
      n = { k: 'fn', name: t.v, args };
    } else throw new FormulaError('#ARG!', 'Nieoczekiwany element formuły');
    while (peek()?.t === 'pct') {
      eat();
      n = { k: 'pct', x: n };
    }
    return n;
  }
  function unary(): Node {
    return primary();
  }
  function expr(min: number): Node {
    let a = primary();
    for (;;) {
      const t = peek();
      if (!t || t.t !== 'op' || PREC[t.v] < min || PREC[t.v] === undefined) break;
      eat();
      const b = expr(t.v === '^' ? PREC[t.v] : PREC[t.v] + 1);
      a = { k: 'bin', op: t.v, a, b };
    }
    return a;
  }
  const n = expr(0);
  if (p < toks.length) throw new FormulaError('#ARG!', 'Nadmiarowe elementy w formule');
  return n;
}

export const isFormula = (raw: string) => raw.trim().startsWith('=');

/** Liczba z komórki wpisanej ręcznie: „1 234,50 zł”, „23%” */
export function parseNumber(raw: string): number | null {
  const s = raw.trim().replace(/\s|zł|PLN/gi, '');
  if (!s) return null;
  const pct = s.endsWith('%');
  const v = Number(s.replace('%', '').replace(',', '.'));
  if (!Number.isFinite(v)) return null;
  return pct ? v / 100 : v;
}

export interface Evaluated {
  value: number | string | null;
  error?: string;
}

function rangeAddrs(from: string, to: string): string[] {
  const a = parseAddr(from), b = parseAddr(to);
  if (!a || !b) throw new FormulaError('#ADR!', 'Błędny zakres');
  const out: string[] = [];
  for (let r = Math.min(a.r, b.r); r <= Math.max(a.r, b.r); r++) for (let c = Math.min(a.c, b.c); c <= Math.max(a.c, b.c); c++) out.push(addr(c, r));
  return out;
}

export function evaluate(sheet: Sheet): Record<string, Evaluated> {
  const res: Record<string, Evaluated> = {};
  const visiting = new Set<string>();
  const num = (a: string): number => {
    const v = cell(normAddr(a));
    if (v.error) throw new FormulaError(v.error, 'Błąd w komórce ' + normAddr(a));
    if (v.value === null || v.value === '') return 0;
    if (typeof v.value === 'string') throw new FormulaError('#ARG!', `Komórka ${normAddr(a)} zawiera tekst`);
    return v.value;
  };
  const ev = (n: Node): number => {
    switch (n.k) {
      case 'num':
        return n.v;
      case 'ref':
        return num(n.a);
      case 'range':
        throw new FormulaError('#ARG!', 'Zakres można użyć tylko w funkcji (np. SUMA)');
      case 'un':
        return n.op === '-' ? -ev(n.x) : ev(n.x);
      case 'pct':
        return ev(n.x) / 100;
      case 'bin': {
        const a = ev(n.a), b = ev(n.b);
        if (n.op === '+') return a + b;
        if (n.op === '-') return a - b;
        if (n.op === '*') return a * b;
        if (n.op === '^') return a ** b;
        if (b === 0) throw new FormulaError('#DZIEL/0!', 'Dzielenie przez zero');
        return a / b;
      }
      case 'fn': {
        const flat = () => n.args.flatMap((x) => (x.k === 'range' ? rangeAddrs(x.from, x.to).map(num) : [ev(x)]));
        switch (n.name) {
          case 'SUMA':
          case 'SUM':
            return flat().reduce((s, x) => s + x, 0);
          case 'ZAOKR':
          case 'ROUND': {
            const [x, d = 0] = n.args.map(ev);
            const f = 10 ** d;
            return Math.round((x + Number.EPSILON) * f) / f;
          }
          case 'ŚREDNIA':
          case 'SREDNIA':
          case 'AVERAGE': {
            const v = flat();
            if (!v.length) throw new FormulaError('#DZIEL/0!', 'Brak wartości');
            return v.reduce((s, x) => s + x, 0) / v.length;
          }
          case 'ILOCZYN':
          case 'PRODUCT':
            return flat().reduce((s, x) => s * x, 1);
          case 'MIN':
            return Math.min(...flat());
          case 'MAX':
            return Math.max(...flat());
          default:
            throw new FormulaError('#NAZWA?', `Nieznana funkcja ${n.name}`);
        }
      }
    }
  };
  function cell(a: string): Evaluated {
    if (res[a]) return res[a];
    const c = sheet[a];
    if (!c || !c.raw.trim()) return (res[a] = { value: null });
    if (!isFormula(c.raw)) {
      const v = parseNumber(c.raw);
      return (res[a] = { value: v ?? c.raw });
    }
    if (visiting.has(a)) throw new FormulaError('#CYKL!', 'Odwołanie cykliczne');
    visiting.add(a);
    try {
      const v = ev(parseFormula(c.raw.trim().slice(1)));
      res[a] = Number.isFinite(v) ? { value: v } : { value: null, error: '#LICZBA!' };
    } catch (e) {
      res[a] = { value: null, error: e instanceof FormulaError ? e.code : '#ARG!' };
    } finally {
      visiting.delete(a);
    }
    return res[a];
  }
  for (const a of Object.keys(sheet)) cell(a);
  return res;
}

/** Odwołania użyte w formule (z rozwinięciem zakresów) */
export function refsOf(raw: string): string[] {
  if (!isFormula(raw)) return [];
  try {
    const out: string[] = [];
    const walk = (n: Node) => {
      if (n.k === 'ref') out.push(normAddr(n.a));
      else if (n.k === 'range') out.push(...rangeAddrs(n.from, n.to));
      else if (n.k === 'un' || n.k === 'pct') walk(n.x);
      else if (n.k === 'bin') (walk(n.a), walk(n.b));
      else if (n.k === 'fn') n.args.forEach(walk);
    };
    walk(parseFormula(raw.trim().slice(1)));
    return out;
  } catch {
    return [];
  }
}

/** Liczby wpisane wprost w formułę (np. =150*3) */
export function literalsOf(raw: string): number[] {
  if (!isFormula(raw)) return [];
  try {
    const out: number[] = [];
    const walk = (n: Node, inPct = false) => {
      if (n.k === 'num') out.push(inPct ? n.v / 100 : n.v);
      else if (n.k === 'pct') walk(n.x, true);
      else if (n.k === 'un') walk(n.x);
      else if (n.k === 'bin') (walk(n.a), walk(n.b));
      else if (n.k === 'fn' && !['ZAOKR', 'ROUND'].includes(n.name)) n.args.forEach((x) => walk(x));
      else if (n.k === 'fn') walk(n.args[0]);
    };
    walk(parseFormula(raw.trim().slice(1)));
    return out;
  } catch {
    return [];
  }
}

export function formatValue(v: Evaluated, fmt: CellFormat): string {
  if (v.error) return v.error;
  if (v.value === null) return '';
  if (typeof v.value === 'string') return v.value;
  if (fmt === 'currency') return v.value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' zł';
  if (fmt === 'percent') return (v.value * 100).toLocaleString('pl-PL', { maximumFractionDigits: 2 }) + '%';
  return Number.isInteger(v.value) ? String(v.value) : v.value.toLocaleString('pl-PL', { maximumFractionDigits: 6 });
}

// ---------------------------------------------------------------- zadanie kosztorysu
const SERVICES: Array<{ name: string; unit: string; price: [number, number]; qty: [number, number] }> = [
  { name: 'Montaż gniazda RJ-45 (moduł Keystone)', unit: 'szt.', price: [12, 25], qty: [4, 16] },
  { name: 'Ułożenie kabla U/UTP kat. 6 w korytku', unit: 'm', price: [3, 6], qty: [40, 160] },
  { name: 'Kabel U/UTP kat. 6', unit: 'm', price: [2, 4], qty: [40, 160] },
  { name: 'Korytko kablowe 40×25 mm', unit: 'm', price: [6, 12], qty: [10, 40] },
  { name: 'Patchcord RJ-45 1 m', unit: 'szt.', price: [6, 14], qty: [4, 16] },
  { name: 'Przełącznik zarządzalny 16×1 Gb/s', unit: 'szt.', price: [450, 900], qty: [1, 2] },
  { name: 'Ruter z Wi-Fi 6', unit: 'szt.', price: [250, 600], qty: [1, 1] },
  { name: 'Panel krosowy 24-portowy', unit: 'szt.', price: [120, 260], qty: [1, 2] },
  { name: 'Szafa RACK 19" 9U', unit: 'szt.', price: [400, 800], qty: [1, 1] },
  { name: 'Konfiguracja przełącznika', unit: 'h', price: [80, 150], qty: [1, 3] },
  { name: 'Wykonanie pomiarów okablowania', unit: 'punkt', price: [10, 20], qty: [4, 16] },
  { name: 'Instalacja i konfiguracja systemu operacyjnego', unit: 'h', price: [90, 160], qty: [1, 4] },
];

export interface CostTask {
  sheet: Sheet;
  rows: number[]; // indeksy wierszy pozycji (0-based)
  sumRow: number;
  discountRow: number;
  payRow: number;
  discount: number; // np. 0.05
  vat: number;
  text: string[];
  /** komórka ze stawką VAT */
  vatCell: string;
  discountCell: string;
}

const C = { lp: 0, name: 1, unit: 2, price: 3, qty: 4, net: 5, vat: 6, gross: 7 };

export function generateCostTask(r: Rng): CostTask {
  const n = int(r, 4, 6);
  const items = shuffle(r, SERVICES).slice(0, n);
  const sheet: Sheet = {};
  const put = (c: number, row: number, raw: string, fmt: CellFormat = 'general') => (sheet[addr(c, row)] = { raw, fmt });
  ['Lp.', 'Nazwa usługi / towaru', 'J.m.', 'Cena jedn. netto', 'Ilość', 'Wartość netto', 'Kwota VAT', 'Wartość brutto'].forEach((h, c) => put(c, 0, h));
  const rows: number[] = [];
  items.forEach((it, k) => {
    const row = k + 1;
    rows.push(row);
    const price = int(r, it.price[0] * 2, it.price[1] * 2) / 2;
    put(C.lp, row, String(k + 1));
    put(C.name, row, it.name);
    put(C.unit, row, it.unit);
    put(C.price, row, String(price).replace('.', ','));
    put(C.qty, row, String(int(r, it.qty[0], it.qty[1])));
  });
  const sumRow = n + 1, discountRow = n + 2, payRow = n + 3;
  put(C.name, sumRow, 'RAZEM');
  const discount = pick(r, [0.03, 0.05, 0.1, 0.15]);
  put(C.name, discountRow, 'Rabat');
  put(C.name, payRow, 'DO ZAPŁATY (brutto po rabacie)');
  // parametry kosztorysu
  put(9 - 1, 0, 'Stawka VAT');
  put(9, 0, '23%', 'percent');
  put(9 - 1, 1, 'Rabat');
  put(9, 1, `${Math.round(discount * 100)}%`, 'percent');
  return {
    sheet,
    rows,
    sumRow,
    discountRow,
    payRow,
    discount,
    vat: 0.23,
    vatCell: 'J1',
    discountCell: 'J2',
    text: [
      `Kosztorys zawiera ${n} pozycji z cennika (kolumny A–E są wypełnione).`,
      'W kolumnie F (Wartość netto) oblicz formułą: cena jednostkowa netto × ilość.',
      'W kolumnie G (Kwota VAT) oblicz podatek VAT według stawki z komórki J1 (23%). Użyj adresu bezwzględnego $J$1.',
      'W kolumnie H (Wartość brutto) oblicz: wartość netto + kwota VAT.',
      `W wierszu RAZEM (wiersz ${sumRow + 1}) zsumuj kolumny F, G i H funkcją SUMA.`,
      `W wierszu Rabat (wiersz ${discountRow + 1}) w kolumnie H oblicz kwotę rabatu ${Math.round(discount * 100)}% (komórka J2) od sumy brutto.`,
      `W wierszu DO ZAPŁATY (wiersz ${payRow + 1}) w kolumnie H oblicz: suma brutto − rabat.`,
      'Komórki z kwotami (D, F, G, H) sformatuj jako walutowe (zł, 2 miejsca po przecinku).',
      'Wszystkie obliczenia muszą być formułami — wpisane ręcznie liczby nie są akceptowane.',
    ],
  };
}

const near = (a: number | string | null | undefined, b: number) => typeof a === 'number' && Math.abs(a - b) < 0.006;

/** Oczekiwane wartości kosztorysu */
export function expected(t: CostTask) {
  const ev = evaluate(t.sheet);
  const val = (a: string) => {
    const v = ev[a]?.value;
    return typeof v === 'number' ? v : 0;
  };
  const per = t.rows.map((row) => {
    const net = val(addr(C.price, row)) * val(addr(C.qty, row));
    const vat = net * t.vat;
    return { net, vat, gross: net + vat };
  });
  const sum = per.reduce((s, x) => ({ net: s.net + x.net, vat: s.vat + x.vat, gross: s.gross + x.gross }), { net: 0, vat: 0, gross: 0 });
  const disc = sum.gross * t.discount;
  return { per, sum, disc, pay: sum.gross - disc };
}

export function gradeCost(t: CostTask, sheet: Sheet): ModuleCheck[] {
  const ev = evaluate(sheet);
  const exp = expected({ ...t, sheet });
  const raw = (a: string) => sheet[a]?.raw ?? '';
  const out: ModuleCheck[] = [];
  const colCheck = (col: number, label: string, want: (k: number) => number, mustRef: (row: number) => string[][], pts: number) => {
    const errs: string[] = [];
    t.rows.forEach((row, k) => {
      const a = addr(col, row);
      const r = raw(a);
      if (!r.trim()) return errs.push(`${a}: pusta`);
      if (!isFormula(r)) return errs.push(`${a}: wpisano wartość zamiast formuły`);
      const v = ev[a];
      if (v.error) return errs.push(`${a}: błąd ${v.error}`);
      const refs = refsOf(r);
      if (!mustRef(row).some((alt) => alt.every((x) => refs.includes(x)))) return errs.push(`${a}: formuła nie odwołuje się do komórek ${mustRef(row)[0].join(', ')}`);
      if (!near(v.value, want(k))) return errs.push(`${a}: wynik ${typeof v.value === 'number' ? v.value.toFixed(2) : '—'}, oczekiwano ${want(k).toFixed(2)}`);
    });
    out.push({ label, ok: !errs.length, detail: errs.slice(0, 3).join('; ') || undefined, points: pts });
  };
  colCheck(C.net, 'Kolumna F: wartość netto = cena × ilość (formuły)', (k) => exp.per[k].net, (row) => [[addr(C.price, row), addr(C.qty, row)]], 2);
  colCheck(C.vat, 'Kolumna G: kwota VAT 23% (formuły)', (k) => exp.per[k].vat, (row) => [[addr(C.net, row)], [addr(C.price, row), addr(C.qty, row)]], 2);
  colCheck(C.gross, 'Kolumna H: wartość brutto (formuły)', (k) => exp.per[k].gross, (row) => [[addr(C.net, row)], [addr(C.price, row), addr(C.qty, row)]], 2);

  // VAT ze stawki w J1 (adres bezwzględny)
  const vatRaws = t.rows.map((row) => raw(addr(C.vat, row)));
  const usesJ1 = vatRaws.every((x) => refsOf(x).includes(t.vatCell));
  const absJ1 = vatRaws.every((x) => /\$J\$1\b/i.test(x));
  out.push({
    label: 'VAT liczony ze stawki w komórce J1 (adres bezwzględny $J$1)',
    ok: usesJ1 && absJ1,
    detail: usesJ1 && absJ1 ? undefined : !usesJ1 ? 'Formuły nie korzystają z komórki J1 (stawka wpisana na sztywno?)' : 'Użyj adresu bezwzględnego $J$1 — przy kopiowaniu formuły w dół adres J1 przesunąłby się na J2, J3…',
    points: 1,
  });

  // liczby wpisane w formuły netto/brutto
  const calc = t.rows.flatMap((row) => [C.net, C.gross].map((c) => addr(c, row)));
  const typed = calc.filter((a) => literalsOf(raw(a)).some((n) => n !== 1 && n !== 0.23 && n !== 1.23 && n !== 100));
  const noFormula = calc.filter((a) => !isFormula(raw(a)));
  out.push({
    label: 'Formuły nie zawierają przepisanych liczb (tylko adresy komórek)',
    ok: !typed.length && !noFormula.length,
    detail: typed.length ? `Liczby wpisane w formułę: ${typed.slice(0, 4).join(', ')}` : noFormula.length ? 'Najpierw wpisz formuły w kolumnach F i H' : undefined,
    points: 1,
  });

  // suma
  const sumErr: string[] = [];
  ([
    [C.net, exp.sum.net],
    [C.vat, exp.sum.vat],
    [C.gross, exp.sum.gross],
  ] as const).forEach(([c, want]) => {
    const a = addr(c, t.sumRow);
    const r = raw(a);
    if (!isFormula(r)) return sumErr.push(`${a}: brak formuły`);
    if (!/\b(SUMA|SUM)\s*\(/i.test(r)) return sumErr.push(`${a}: użyj funkcji SUMA`);
    const refs = refsOf(r);
    const missing = t.rows.map((row) => addr(c, row)).filter((x) => !refs.includes(x));
    if (missing.length) return sumErr.push(`${a}: zakres nie obejmuje ${missing.join(', ')}`);
    if (!near(ev[a]?.value, want)) sumErr.push(`${a}: wynik niepoprawny`);
  });
  out.push({ label: 'Wiersz RAZEM: sumy kolumn F, G, H funkcją SUMA', ok: !sumErr.length, detail: sumErr.join('; ') || undefined, points: 2 });

  const da = addr(C.gross, t.discountRow);
  const dRefs = refsOf(raw(da));
  const discOk = isFormula(raw(da)) && dRefs.includes(addr(C.gross, t.sumRow)) && dRefs.includes(t.discountCell) && near(Math.abs((ev[da]?.value as number) ?? NaN), exp.disc);
  out.push({
    label: `Rabat ${Math.round(t.discount * 100)}% od sumy brutto (komórka J2)`,
    ok: discOk,
    detail: discOk ? undefined : !isFormula(raw(da)) ? `${da}: brak formuły` : !dRefs.includes(t.discountCell) ? `${da}: formuła powinna korzystać ze stawki rabatu w J2` : `${da}: oczekiwano ${exp.disc.toFixed(2)}`,
    points: 2,
  });

  const pa = addr(C.gross, t.payRow);
  const pRefs = refsOf(raw(pa));
  const payOk = isFormula(raw(pa)) && pRefs.includes(addr(C.gross, t.sumRow)) && pRefs.includes(da) && near(ev[pa]?.value, exp.pay);
  out.push({ label: 'DO ZAPŁATY = suma brutto − rabat (formuła)', ok: payOk, detail: payOk ? undefined : `${pa}: oczekiwano ${exp.pay.toFixed(2)} wyliczone z ${addr(C.gross, t.sumRow)} i ${da}`, points: 2 });

  const money = [
    ...t.rows.flatMap((row) => [C.price, C.net, C.vat, C.gross].map((c) => addr(c, row))),
    ...[C.net, C.vat, C.gross].map((c) => addr(c, t.sumRow)),
    da,
    pa,
  ];
  const notCur = money.filter((a) => sheet[a]?.fmt !== 'currency');
  out.push({ label: 'Format walutowy (zł) w komórkach z kwotami', ok: !notCur.length, detail: notCur.length ? `Bez formatu walutowego: ${notCur.slice(0, 6).join(', ')}${notCur.length > 6 ? '…' : ''}` : undefined, points: 1 });
  return out;
}

/** Rozwiązanie wzorcowe (do podglądu i testów) */
export function solveCost(t: CostTask): Sheet {
  const s: Sheet = structuredClone(t.sheet);
  const set = (a: string, raw: string) => (s[a] = { raw, fmt: 'currency' });
  for (const row of t.rows) {
    s[addr(C.price, row)].fmt = 'currency';
    set(addr(C.net, row), `=${addr(C.price, row)}*${addr(C.qty, row)}`);
    set(addr(C.vat, row), `=${addr(C.net, row)}*$J$1`);
    set(addr(C.gross, row), `=${addr(C.net, row)}+${addr(C.vat, row)}`);
  }
  const first = t.rows[0], last = t.rows[t.rows.length - 1];
  for (const c of [C.net, C.vat, C.gross]) set(addr(c, t.sumRow), `=SUMA(${addr(c, first)}:${addr(c, last)})`);
  set(addr(C.gross, t.discountRow), `=${addr(C.gross, t.sumRow)}*$J$2`);
  set(addr(C.gross, t.payRow), `=${addr(C.gross, t.sumRow)}-${addr(C.gross, t.discountRow)}`);
  return s;
}

/** Wstawia adres klikniętej komórki w miejscu kursora; null = w tym miejscu formuły adres nie pasuje */
export function insertRef(text: string, caret: number, ref: string, extend = false): { text: string; caret: number } | null {
  if (!isFormula(text)) return null;
  const before = text.slice(0, caret);
  // Shift+klik po adresie tworzy zakres (F2 → F2:F6) albo zmienia koniec istniejącego
  const add = extend && /\$?[A-J]\$?\d{1,3}$/i.test(before) ? null : ref;
  let head = before;
  if (add === null) head = before.replace(/(\$?[A-J]\$?\d{1,3})(:\$?[A-J]\$?\d{1,3})?$/i, `$1:${ref.replace(/\$/g, '$$$$')}`);
  else if (/[=+\-*/^(;:,]\s*$/.test(before)) head = before + add;
  else return null;
  return { text: head + text.slice(caret), caret: head.length };
}

/** Klawisz F4: J1 → $J$1 → J$1 → $J1 → J1 dla adresu przy kursorze */
export function cycleAbs(text: string, caret: number): { text: string; caret: number } | null {
  if (!isFormula(text)) return null;
  for (const m of text.matchAll(/(\$?)([A-J])(\$?)(\d{1,3})(?![\w(])/gi)) {
    const end = m.index + m[0].length;
    if (caret < m.index || caret > end) continue;
    const [c, r] = !m[1] && !m[3] ? ['$', '$'] : m[1] && m[3] ? ['', '$'] : m[3] ? ['$', ''] : ['', ''];
    const ref = `${c}${m[2]}${r}${m[4]}`;
    return { text: text.slice(0, m.index) + ref + text.slice(end), caret: m.index + ref.length };
  }
  return null;
}

/** Kopiowanie formuły z przesunięciem adresów względnych (jak przeciąganie uchwytu wypełnienia) */
export function shiftFormula(raw: string, dr: number, dc: number): string {
  if (!isFormula(raw)) return raw;
  return raw.replace(/(\$?)([A-J])(\$?)(\d{1,3})(?![\w(])/gi, (_, ac: string, col: string, ar: string, row: string) => {
    const c = ac ? COLS.indexOf(col.toUpperCase()) : COLS.indexOf(col.toUpperCase()) + dc;
    const r = ar ? Number(row) : Number(row) + dr;
    if (c < 0 || c >= COLS.length || r < 1) return '#ADR!';
    return `${ac}${COLS[c]}${ar}${r}`;
  });
}
