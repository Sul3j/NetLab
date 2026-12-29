// ===== Interpretery skryptów: bash (na wirtualnym Linuksie) i .cmd (na wirtualnym Windows) — moduł 18 =====
import { int, pick, type ModuleCheck, type Rng } from './common';
import { createMachine, findGroup, findUser, getNode, userGroups, type LinuxMachine } from './linux/machine';
import { exec, type OutLine } from './linux/shell';

const MAX_STEPS = 3000;

export interface RunResult {
  out: OutLine[];
  error?: string;
  steps: number;
}

// ---------------------------------------------------------------- wyrażenia arytmetyczne (wspólne)
export function arith(expr: string, get: (name: string) => string): number {
  const toks = expr.match(/\d+|[A-Za-z_]\w*|<=|>=|==|!=|&&|\|\||\+\+|--|[-+*/%()<>!]/g) ?? [];
  let i = 0;
  const peek = () => toks[i];
  const num = (s: string) => {
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  };
  const primary = (): number => {
    const t = toks[i++];
    if (t === '(') {
      const v = or();
      i++;
      return v;
    }
    if (t === '-') return -primary();
    if (t === '!') return primary() ? 0 : 1;
    if (t === undefined) throw new Error('niepełne wyrażenie');
    if (/^\d+$/.test(t)) return Number(t);
    if (/^[A-Za-z_]/.test(t)) return num(get(t));
    throw new Error(`nieoczekiwany znak „${t}”`);
  };
  const mul = (): number => {
    let v = primary();
    while (['*', '/', '%'].includes(peek())) {
      const op = toks[i++];
      const r = primary();
      if ((op === '/' || op === '%') && r === 0) throw new Error('dzielenie przez zero');
      v = op === '*' ? v * r : op === '/' ? Math.trunc(v / r) : v % r;
    }
    return v;
  };
  const add = (): number => {
    let v = mul();
    while (peek() === '+' || peek() === '-') v = toks[i++] === '+' ? v + mul() : v - mul();
    return v;
  };
  const cmp = (): number => {
    let v = add();
    while (['<', '>', '<=', '>=', '==', '!='].includes(peek())) {
      const op = toks[i++];
      const r = add();
      v = Number(op === '<' ? v < r : op === '>' ? v > r : op === '<=' ? v <= r : op === '>=' ? v >= r : op === '==' ? v === r : v !== r);
    }
    return v;
  };
  const and = (): number => {
    let v = cmp();
    while (peek() === '&&') {
      i++;
      const r = cmp();
      v = Number(!!v && !!r);
    }
    return v;
  };
  const or = (): number => {
    let v = and();
    while (peek() === '||') {
      i++;
      const r = and();
      v = Number(!!v || !!r);
    }
    return v;
  };
  const v = or();
  if (i < toks.length) throw new Error(`nadmiarowy element „${toks[i]}”`);
  return v;
}

// ================================================================ BASH
interface BEnv {
  vars: Record<string, string>;
  args: string[];
  m: LinuxMachine;
  out: OutLine[];
  steps: number;
  exited: boolean;
  lastCode: number;
}

type BNode =
  | { k: 'cmd'; text: string; line: number }
  | { k: 'for'; v: string; list: string; body: BNode[]; line: number }
  | { k: 'cfor'; init: string; cond: string; step: string; body: BNode[]; line: number }
  | { k: 'while'; cond: string; body: BNode[]; line: number }
  | { k: 'if'; branches: Array<{ cond: string; body: BNode[] }>; else?: BNode[]; line: number };

class ScriptError extends Error {
  line: number;
  constructor(msg: string, line: number) {
    super(msg);
    this.line = line;
  }
}

/** Dzieli tekst skryptu na instrukcje (nowa linia lub ; poza cudzysłowami) */
function splitStatements(src: string): Array<{ text: string; line: number }> {
  const out: Array<{ text: string; line: number }> = [];
  src.split('\n').forEach((raw, li) => {
    let cur = '';
    let q: string | null = null;
    let depth = 0;
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i];
      if (q) {
        cur += c;
        if (c === q) q = null;
        continue;
      }
      if (c === '"' || c === "'") {
        q = c;
        cur += c;
      } else if (c === '#' && (i === 0 || /\s/.test(raw[i - 1])) && depth === 0) break;
      else if (c === '(') {
        depth++;
        cur += c;
      } else if (c === ')') {
        depth--;
        cur += c;
      } else if (c === ';' && depth === 0) {
        if (cur.trim()) out.push({ text: cur.trim(), line: li + 1 });
        cur = '';
      } else cur += c;
    }
    if (cur.trim()) out.push({ text: cur.trim(), line: li + 1 });
  });
  // „do cmd”, „then cmd”, „else cmd” → rozdziel słowo kluczowe
  const res: Array<{ text: string; line: number }> = [];
  for (const s of out) {
    const m = /^(do|then|else)\s+(.+)$/.exec(s.text);
    if (m) res.push({ text: m[1], line: s.line }, { text: m[2], line: s.line });
    else res.push(s);
  }
  return res;
}

function parseBash(src: string): BNode[] {
  const st = splitStatements(src);
  let i = 0;
  const block = (ends: string[]): BNode[] => {
    const nodes: BNode[] = [];
    while (i < st.length) {
      const { text, line } = st[i];
      const w = text.split(/\s+/)[0];
      if (ends.includes(w)) return nodes;
      i++;
      if (w === 'for') {
        const cm = /^for\s*\(\(\s*(.*?);(.*?);(.*?)\)\)$/.exec(text) ?? /^for\s*\(\(\s*(.*)$/.exec(text);
        let node: BNode;
        if (text.startsWith('for ((') || text.startsWith('for((')) {
          // for (( ; ; )) zostało podzielone przez ; — złącz z powrotem
          let full = text;
          while (!/\)\)$/.test(full) && i < st.length) full += ';' + st[i++].text;
          const mm = /^for\s*\(\(\s*(.*?);(.*?);(.*?)\)\)$/.exec(full);
          if (!mm) throw new ScriptError('błędna składnia for (( init; warunek; krok ))', line);
          node = { k: 'cfor', init: mm[1], cond: mm[2], step: mm[3], body: [], line };
        } else {
          void cm;
          const fm = /^for\s+([A-Za-z_]\w*)\s+in\s+(.*)$/.exec(text) ?? /^for\s+([A-Za-z_]\w*)$/.exec(text);
          if (!fm) throw new ScriptError('oczekiwano: for ZMIENNA in LISTA', line);
          node = { k: 'for', v: fm[1], list: fm[2] ?? '"$@"', body: [], line };
        }
        if (st[i]?.text !== 'do') throw new ScriptError('brak słowa „do” po for (pamiętaj o ; lub nowej linii przed do)', line);
        i++;
        node.body = block(['done']);
        if (st[i]?.text !== 'done') throw new ScriptError('brak „done” zamykającego pętlę for', line);
        i++;
        nodes.push(node);
      } else if (w === 'while') {
        const cond = text.slice(5).trim();
        if (st[i]?.text !== 'do') throw new ScriptError('brak „do” po while', line);
        i++;
        const body = block(['done']);
        if (st[i]?.text !== 'done') throw new ScriptError('brak „done” zamykającego pętlę while', line);
        i++;
        nodes.push({ k: 'while', cond, body, line });
      } else if (w === 'if') {
        const branches: Array<{ cond: string; body: BNode[] }> = [];
        let cond = text.slice(2).trim();
        let els: BNode[] | undefined;
        for (;;) {
          if (st[i]?.text !== 'then') throw new ScriptError('brak „then” po warunku if (pamiętaj o ; przed then)', line);
          i++;
          const body = block(['elif', 'else', 'fi']);
          branches.push({ cond, body });
          const kw = st[i]?.text.split(/\s+/)[0];
          if (kw === 'elif') {
            cond = st[i].text.slice(4).trim();
            i++;
            continue;
          }
          if (kw === 'else') {
            i++;
            els = block(['fi']);
          }
          if (st[i]?.text !== 'fi') throw new ScriptError('brak „fi” zamykającego if', line);
          i++;
          break;
        }
        nodes.push({ k: 'if', branches, else: els, line });
      } else if (['do', 'done', 'then', 'fi', 'else', 'elif'].includes(w)) throw new ScriptError(`nieoczekiwane słowo „${w}”`, line);
      else nodes.push({ k: 'cmd', text, line });
    }
    if (ends.length) throw new ScriptError(`niezamknięty blok — brakuje „${ends[0]}”`, st[st.length - 1]?.line ?? 1);
    return nodes;
  };
  return block([]);
}

function bashVar(env: BEnv, name: string): string {
  if (/^\d$/.test(name)) return name === '0' ? 'skrypt.sh' : (env.args[Number(name) - 1] ?? '');
  if (name === '#') return String(env.args.length);
  if (name === '@' || name === '*') return env.args.join(' ');
  if (name === '?') return String(env.lastCode);
  return env.vars[name] ?? '';
}

/** Rozwinięcie $VAR, ${VAR}, $((…)), $(…) — poza apostrofami */
function bashExpand(env: BEnv, s: string): string {
  let out = '';
  let sq = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'" && !sq) {
      sq = true;
      out += c;
      continue;
    }
    if (c === "'" && sq) {
      sq = false;
      out += c;
      continue;
    }
    if (sq || c !== '$') {
      out += c;
      continue;
    }
    const rest = s.slice(i + 1);
    let m: RegExpExecArray | null;
    if (rest.startsWith('((')) {
      let d = 0, j = i + 1;
      for (; j < s.length; j++) {
        if (s[j] === '(') d++;
        else if (s[j] === ')') {
          d--;
          if (d === 0) break;
        }
      }
      const expr = s.slice(i + 3, j - 1);
      out += String(arith(bashExpand(env, expr).replace(/\$/g, ''), (n) => bashVar(env, n)));
      i = j;
    } else if (rest.startsWith('(')) {
      let d = 0, j = i + 1;
      for (; j < s.length; j++) {
        if (s[j] === '(') d++;
        else if (s[j] === ')') {
          d--;
          if (d === 0) break;
        }
      }
      const cmd = bashExpand(env, s.slice(i + 2, j));
      const r = exec(env.m, cmd);
      env.m.history.pop();
      out += r.lines.filter((l) => l.cls === 'out').map((l) => l.text).join(' ');
      i = j;
    } else if ((m = /^\{([A-Za-z_]\w*|\d+|#)\}/.exec(rest))) {
      out += bashVar(env, m[1]);
      i += m[0].length;
    } else if ((m = /^([A-Za-z_]\w*|\d|#|@|\*|\?)/.exec(rest))) {
      out += bashVar(env, m[1]);
      i += m[0].length;
    } else out += c;
  }
  return out;
}

/** Rozwinięcie listy pętli for: {1..5}, słowa, cudzysłowy */
function forList(env: BEnv, list: string): string[] {
  // "$@" to osobne słowo dla każdego parametru, a nie jeden napis
  const e = bashExpand(env, list.replace(/"\$(?:@|\{@\})"/g, () => env.args.map((a) => `"${a}"`).join(' ')));
  const words: string[] = [];
  for (const w of e.match(/"[^"]*"|'[^']*'|\S+/g) ?? []) {
    const br = /^(.*)\{(-?\d+)\.\.(-?\d+)\}(.*)$/.exec(w);
    if (br) {
      const [a, b] = [Number(br[2]), Number(br[3])];
      for (let k = a; a <= b ? k <= b : k >= b; k += a <= b ? 1 : -1) words.push(`${br[1]}${k}${br[4]}`);
    } else if (/^".*"$|^'.*'$/.test(w)) words.push(w.slice(1, -1));
    else words.push(w);
  }
  return words;
}

function bashTest(env: BEnv, cond: string): boolean {
  const c = cond.trim();
  const m = /^\[\[?\s+(.*?)\s+\]\]?$/.exec(c);
  if (!m) {
    if (/^\(\(.*\)\)$/.test(c)) return !!arith(bashExpand(env, c.slice(2, -2)).replace(/\$/g, ''), (n) => bashVar(env, n));
    // warunek będący poleceniem
    const r = exec(env.m, bashExpand(env, c));
    env.m.history.pop();
    return r.code === 0;
  }
  const parts = (bashExpand(env, m[1]).match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((w) => (/^".*"$|^'.*'$/.test(w) ? w.slice(1, -1) : w));
  if (parts[0] === '!') return !bashTest(env, `[ ${m[1].replace(/^!\s*/, '')} ]`);
  const path = (p: string) => (p.startsWith('/') ? p : `${env.m.cwd}/${p}`);
  if (parts.length === 2) {
    const [op, a] = parts;
    if (op === '-d') return getNode(env.m, path(a))?.t === 'd';
    if (op === '-f') return getNode(env.m, path(a))?.t === 'f';
    if (op === '-e') return !!getNode(env.m, path(a));
    if (op === '-z') return a === '';
    if (op === '-n') return a !== '';
  }
  if (parts.length === 1) return parts[0] !== '';
  if (parts.length === 0) return false;
  const [a, op, b] = parts;
  const n = (x: string) => Number(x);
  switch (op) {
    case '=':
    case '==':
      return a === b;
    case '!=':
      return a !== b;
    case '-eq':
      return n(a) === n(b);
    case '-ne':
      return n(a) !== n(b);
    case '-lt':
      return n(a) < n(b);
    case '-le':
      return n(a) <= n(b);
    case '-gt':
      return n(a) > n(b);
    case '-ge':
      return n(a) >= n(b);
  }
  throw new Error(`nieznany operator testu „${op}”`);
}

function runBashNodes(env: BEnv, nodes: BNode[]) {
  for (const n of nodes) {
    if (env.exited) return;
    if (++env.steps > MAX_STEPS) throw new ScriptError('przekroczono limit kroków — prawdopodobnie nieskończona pętla', n.line);
    try {
      if (n.k === 'cmd') runBashCmd(env, n.text);
      else if (n.k === 'for') {
        for (const w of forList(env, n.list)) {
          env.vars[n.v] = w;
          runBashNodes(env, n.body);
          if (env.exited) return;
        }
      } else if (n.k === 'cfor') {
        const asg = (e: string) => {
          const t = e.trim();
          if (!t) return;
          const inc = /^([A-Za-z_]\w*)(\+\+|--)$/.exec(t) ?? /^(\+\+|--)([A-Za-z_]\w*)$/.exec(t);
          if (inc) {
            const v = /\w/.test(inc[1][0]) ? inc[1] : inc[2];
            env.vars[v] = String(Number(env.vars[v] ?? 0) + (t.includes('++') ? 1 : -1));
            return;
          }
          const am = /^([A-Za-z_]\w*)\s*([-+*/]?=)\s*(.+)$/.exec(t);
          if (!am) throw new Error(`nieprawidłowe wyrażenie „${t}”`);
          const val = arith(bashExpand(env, am[3]).replace(/\$/g, ''), (x) => bashVar(env, x));
          const cur = Number(env.vars[am[1]] ?? 0);
          env.vars[am[1]] = String(am[2] === '=' ? val : am[2] === '+=' ? cur + val : am[2] === '-=' ? cur - val : am[2] === '*=' ? cur * val : Math.trunc(cur / val));
        };
        asg(n.init);
        let guard = 0;
        while (arith(bashExpand(env, n.cond).replace(/\$/g, ''), (x) => bashVar(env, x)) || !n.cond.trim()) {
          if (++guard > 1000) throw new Error('nieskończona pętla');
          runBashNodes(env, n.body);
          if (env.exited) return;
          asg(n.step);
        }
      } else if (n.k === 'while') {
        let guard = 0;
        while (bashTest(env, n.cond)) {
          if (++guard > 1000) throw new Error('nieskończona pętla while — czy zmienna warunku się zmienia?');
          runBashNodes(env, n.body);
          if (env.exited) return;
        }
      } else if (n.k === 'if') {
        const br = n.branches.find((b) => bashTest(env, b.cond));
        if (br) runBashNodes(env, br.body);
        else if (n.else) runBashNodes(env, n.else);
      }
    } catch (e) {
      if (e instanceof ScriptError) throw e;
      throw new ScriptError((e as Error).message, n.line);
    }
  }
}

function runBashCmd(env: BEnv, text: string) {
  const asg = /^([A-Za-z_]\w*)=(.*)$/.exec(text);
  if (asg && !/\s/.test(asg[2].replace(/"[^"]*"|'[^']*'|\$\([^)]*\)|\$\(\([^)]*\)\)/g, ''))) {
    let v = bashExpand(env, asg[2]);
    if (/^".*"$|^'.*'$/.test(v)) v = v.slice(1, -1);
    env.vars[asg[1]] = v;
    return;
  }
  const lm = /^let\s+(.+)$/.exec(text);
  if (lm) {
    const am = /^"?([A-Za-z_]\w*)(\+\+|--|=(.+?))"?$/.exec(lm[1].trim());
    if (am) {
      env.vars[am[1]] = am[2] === '++' ? String(Number(env.vars[am[1]] ?? 0) + 1) : am[2] === '--' ? String(Number(env.vars[am[1]] ?? 0) - 1) : String(arith(am[3], (x) => bashVar(env, x)));
      return;
    }
  }
  const sh = /^shift(?:\s+(\d+))?$/.exec(text);
  if (sh) {
    const n = Number(sh[1] ?? 1);
    env.lastCode = n > env.args.length ? 1 : 0;
    if (!env.lastCode) env.args = env.args.slice(n);
    return;
  }
  const ex = /^exit(?:\s+(\d+))?$/.exec(text);
  if (ex) {
    env.exited = true;
    env.lastCode = Number(ex[1] ?? 0);
    return;
  }
  if (/^\(\(.*\)\)$/.test(text)) {
    const inner = text.slice(2, -2).trim();
    const inc = /^([A-Za-z_]\w*)(\+\+|--)$/.exec(inner);
    if (inc) env.vars[inc[1]] = String(Number(env.vars[inc[1]] ?? 0) + (inc[2] === '++' ? 1 : -1));
    else {
      const am = /^([A-Za-z_]\w*)\s*=\s*(.+)$/.exec(inner);
      if (am) env.vars[am[1]] = String(arith(am[2], (x) => bashVar(env, x)));
    }
    return;
  }
  const expanded = bashExpand(env, text);
  const r = exec(env.m, expanded);
  env.m.history.pop();
  env.lastCode = r.code;
  env.m.pending = undefined;
  env.out.push(...r.lines);
}

export function runBash(m: LinuxMachine, src: string, args: string[]): RunResult {
  const env: BEnv = { vars: {}, args, m, out: [], steps: 0, exited: false, lastCode: 0 };
  try {
    const ast = parseBash(src);
    runBashNodes(env, ast);
    return { out: env.out, steps: env.steps };
  } catch (e) {
    const line = e instanceof ScriptError ? e.line : 0;
    return { out: env.out, steps: env.steps, error: `skrypt.sh: linia ${line}: ${(e as Error).message}` };
  }
}

// ================================================================ WINDOWS (.cmd)
export interface WinMachine {
  dirs: string[];
  files: Record<string, string>;
  users: Array<{ name: string; password: string; active: boolean; fullName?: string }>;
  groups: Array<{ name: string; members: string[] }>;
  cwd: string;
}

export function createWin(): WinMachine {
  return {
    dirs: ['C:\\', 'C:\\Users', 'C:\\Users\\Administrator', 'C:\\Windows', 'C:\\Windows\\System32', 'D:\\'],
    files: {},
    users: [
      { name: 'Administrator', password: 'x', active: true },
      { name: 'Gość', password: '', active: false },
    ],
    groups: [
      { name: 'Administratorzy', members: ['Administrator'] },
      { name: 'Użytkownicy', members: [] },
      { name: 'Goście', members: ['Gość'] },
    ],
    cwd: 'C:\\Users\\Administrator',
  };
}

const wkey = (p: string) => p.toLowerCase().replace(/\\+$/, '') || p.toLowerCase();
export const winHasDir = (w: WinMachine, p: string) => w.dirs.some((d) => wkey(d) === wkey(p));

function winPath(w: WinMachine, p: string): string {
  let s = p.replace(/\//g, '\\').replace(/^"|"$/g, '');
  if (!/^[a-zA-Z]:/.test(s)) s = s.startsWith('\\') ? w.cwd.slice(0, 2) + s : `${w.cwd}\\${s}`;
  const parts: string[] = [];
  for (const x of s.split('\\')) {
    if (!x || x === '.') continue;
    if (x === '..') {
      if (parts.length > 1) parts.pop();
    } else parts.push(x);
  }
  return parts.length === 1 ? parts[0].toUpperCase() + '\\' : parts[0].toUpperCase() + '\\' + parts.slice(1).join('\\');
}

interface CEnv {
  w: WinMachine;
  vars: Record<string, string>;
  args: string[];
  out: OutLine[];
  echo: boolean;
  delayed: boolean;
  steps: number;
  exited: boolean;
  lines: string[];
  pc: number;
}

const O = (text: string): OutLine => ({ text, cls: 'out' });
const E = (text: string): OutLine => ({ text, cls: 'err' });

function cmdVar(env: CEnv, name: string): string | undefined {
  const k = Object.keys(env.vars).find((x) => x.toLowerCase() === name.toLowerCase());
  return k === undefined ? undefined : env.vars[k];
}

/** %VAR%, %1, %~1 — rozwijane przy wczytaniu linii/bloku */
function cmdExpand(env: CEnv, s: string, loopVars: Record<string, string> = {}): string {
  return s
    .replace(/%%([A-Za-z])/g, (all, v) => loopVars[v] ?? all)
    .replace(/%~(\d)/g, (_, n) => (env.args[Number(n) - 1] ?? '').replace(/^"|"$/g, ''))
    .replace(/%(\d)/g, (_, n) => (n === '0' ? 'skrypt.cmd' : (env.args[Number(n) - 1] ?? '')))
    .replace(/%\*/g, env.args.join(' '))
    .replace(/%([A-Za-z_][\w]*)%/g, (all, v) => cmdVar(env, v) ?? '');
}

const cmdDelayed = (env: CEnv, s: string) => (env.delayed ? s.replace(/!([A-Za-z_]\w*)!/g, (_, v) => cmdVar(env, v) ?? '') : s);

/** Zbiera blok w nawiasach od danej pozycji (wieloliniowy) */
function collectBlock(env: CEnv, first: string): string[] {
  const body: string[] = [];
  let depth = (first.match(/\(/g) ?? []).length - (first.match(/\)/g) ?? []).length;
  const firstRest = first.slice(first.indexOf('(') + 1);
  if (depth <= 0) return [firstRest.replace(/\)\s*$/, '')];
  if (firstRest.trim()) body.push(firstRest);
  while (env.pc < env.lines.length) {
    const l = env.lines[env.pc++];
    depth += (l.match(/\(/g) ?? []).length - (l.match(/\)/g) ?? []).length;
    if (depth <= 0) {
      const t = l.replace(/\)\s*$/, '');
      if (t.trim()) body.push(t);
      return body;
    }
    body.push(l);
  }
  throw new Error('brak nawiasu „)” zamykającego blok');
}

function cmdCond(env: CEnv, c: string): { ok: boolean; rest: string } {
  let s = c.trim();
  let neg = false;
  let ci = false;
  if (/^\/i\s/i.test(s)) {
    ci = true;
    s = s.slice(3).trim();
  }
  if (/^not\s/i.test(s)) {
    neg = true;
    s = s.slice(4).trim();
  }
  let m: RegExpExecArray | null;
  let ok: boolean;
  let rest: string;
  if ((m = /^exist\s+("[^"]+"|\S+)\s+(.*)$/i.exec(s))) {
    const p = winPath(env.w, m[1]);
    ok = winHasDir(env.w, p) || Object.keys(env.w.files).some((f) => wkey(f) === wkey(p));
    rest = m[2];
  } else if ((m = /^defined\s+(\S+)\s+(.*)$/i.exec(s))) {
    ok = cmdVar(env, m[1]) !== undefined;
    rest = m[2];
  } else if ((m = /^("[^"]*"|\S+)\s*==\s*("[^"]*"|\S+)\s+(.*)$/.exec(s))) {
    ok = ci ? m[1].toLowerCase() === m[2].toLowerCase() : m[1] === m[2];
    rest = m[3];
  } else if ((m = /^(\S+)\s+(EQU|NEQ|LSS|LEQ|GTR|GEQ)\s+(\S+)\s+(.*)$/i.exec(s))) {
    const [a, b] = [Number(m[1]), Number(m[3])];
    const op = m[2].toUpperCase();
    ok = op === 'EQU' ? a === b : op === 'NEQ' ? a !== b : op === 'LSS' ? a < b : op === 'LEQ' ? a <= b : op === 'GTR' ? a > b : a >= b;
    rest = m[4];
  } else throw new Error(`nieprawidłowy warunek if: „${c}”`);
  return { ok: neg ? !ok : ok, rest };
}

function runCmdLine(env: CEnv, rawLine: string, loopVars: Record<string, string> = {}) {
  if (env.exited) return;
  if (++env.steps > MAX_STEPS) throw new Error('przekroczono limit kroków — nieskończona pętla?');
  let line = rawLine.trim();
  if (!line || line.startsWith('::') || /^rem(\s|$)/i.test(line) || line.startsWith(':')) return;
  const silent = line.startsWith('@');
  if (silent) line = line.slice(1).trim();
  // blok if / for — rozwinięcie %…% w CAŁYM bloku przed wykonaniem (jak w cmd.exe)
  const word = line.split(/\s+/)[0].toLowerCase();
  if (word === 'if') {
    const { ok, rest } = cmdCond(env, cmdDelayed(env, cmdExpand(env, line.slice(2), loopVars)));
    let thenPart = rest.trim();
    let elsePart: string | null = null;
    let thenBlock: string[] | null = null;
    if (thenPart.startsWith('(')) {
      const block = thenPart.includes(')') && !/\(\s*$/.test(thenPart) ? [thenPart.slice(1, thenPart.lastIndexOf(')'))] : collectBlock(env, thenPart);
      thenBlock = block;
      const after = thenPart.includes(')') && !/\(\s*$/.test(thenPart) ? thenPart.slice(thenPart.lastIndexOf(')') + 1).trim() : '';
      const em = /^else\s+(.*)$/i.exec(after);
      if (em) elsePart = em[1];
    } else {
      const em = /^(.*?)\s+else\s+(.*)$/i.exec(thenPart);
      if (em) {
        thenPart = em[1];
        elsePart = em[2];
      }
    }
    if (ok) {
      if (thenBlock) for (const l of thenBlock) runCmdLine(env, l, loopVars);
      else runCmdLine(env, thenPart, loopVars);
    } else if (elsePart) {
      if (elsePart.trim().startsWith('(')) for (const l of collectBlock(env, elsePart.trim())) runCmdLine(env, l, loopVars);
      else runCmdLine(env, elsePart, loopVars);
    }
    return;
  }
  if (word === 'for') {
    const fm = /^for\s+(\/L\s+)?%%?([A-Za-z])\s+in\s+\(([^)]*)\)\s+do\s+(.*)$/i.exec(line);
    if (!fm) throw new Error('składnia: for /L %%i in (start,krok,koniec) do polecenie  lub  for %%i in (a b c) do polecenie');
    if (!line.includes('%%')) env.out.push(E('Uwaga: w pliku .cmd zmienną pętli zapisuje się podwójnym %% (np. %%i); pojedynczy % działa tylko w wierszu poleceń.'));
    const v = fm[2];
    const listTxt = cmdExpand(env, fm[3], loopVars);
    let items: string[];
    if (fm[1]) {
      const [a, s, b] = listTxt.split(/[,\s]+/).filter(Boolean).map(Number);
      if ([a, s, b].some((n) => !Number.isFinite(n))) throw new Error('for /L wymaga trzech liczb: (start,krok,koniec)');
      items = [];
      for (let k = a; s > 0 ? k <= b : k >= b; k += s) {
        items.push(String(k));
        if (items.length > 1000) break;
      }
    } else items = listTxt.split(/[\s,;]+/).filter(Boolean);
    const bodyTxt = fm[4].trim();
    const body = bodyTxt.startsWith('(') ? collectBlock(env, bodyTxt) : [bodyTxt];
    // %VAR% w bloku rozwijane raz (przed pętlą)
    const pre = body.map((l) => cmdExpand(env, l.replace(/%%([A-Za-z])/g, '\u0000$1'), loopVars).replace(/\u0000/g, '%%'));
    for (const it of items) {
      for (const l of pre) runCmdLine(env, l, { ...loopVars, [v]: it });
      if (env.exited) return;
    }
    return;
  }
  const exp = cmdDelayed(env, cmdExpand(env, line, loopVars));
  if (env.echo && !silent) env.out.push({ text: `${env.w.cwd}>${exp}`, cls: 'cmd' });
  winCommand(env, exp);
}

function winCommand(env: CEnv, line: string) {
  const w = env.w;
  const redir = /^(.*?)\s*(>>?)\s*("[^"]+"|\S+)\s*$/.exec(line);
  if (redir && /^echo\b/i.test(line)) {
    const text = redir[1].replace(/^echo\.?\s?/i, '');
    const p = winPath(w, redir[3]);
    if (!winHasDir(w, p.slice(0, p.lastIndexOf('\\')) || p)) return env.out.push(E('System nie może odnaleźć określonej ścieżki.'));
    w.files[p] = (redir[2] === '>>' ? (w.files[p] ?? '') : '') + text + '\r\n';
    return;
  }
  const [cmd0, ...rest] = line.match(/"[^"]*"|\S+/g) ?? [];
  const cmd = (cmd0 ?? '').toLowerCase();
  const argStr = line.slice((cmd0 ?? '').length).trim();
  switch (cmd) {
    case 'echo':
      if (/^off$/i.test(argStr)) env.echo = false;
      else if (/^on$/i.test(argStr)) env.echo = true;
      else env.out.push(O(argStr || (env.echo ? 'ECHO jest włączone.' : 'ECHO jest wyłączone.')));
      return;
    case 'echo.':
      env.out.push(O(''));
      return;
    case 'setlocal':
      if (/enabledelayedexpansion/i.test(argStr)) env.delayed = true;
      return;
    case 'endlocal':
    case 'pause':
    case 'cls':
    case 'title':
    case 'color':
      return;
    case 'set': {
      const a = /^\/a\s+"?([A-Za-z_]\w*)\s*([-+*/]?=)\s*(.*?)"?$/i.exec(argStr);
      if (a) {
        const cur = Number(cmdVar(env, a[1]) ?? 0);
        const val = arith(a[3], (n) => cmdVar(env, n) ?? '0');
        env.vars[a[1]] = String(a[2] === '=' ? val : a[2] === '+=' ? cur + val : a[2] === '-=' ? cur - val : a[2] === '*=' ? cur * val : Math.trunc(cur / val));
        return;
      }
      const m = /^"?([^=]+)=(.*?)"?$/.exec(argStr);
      if (!m) return env.out.push(E('Składnia: set ZMIENNA=wartość'));
      if (m[1].endsWith(' ')) env.out.push({ text: `Uwaga: spacja przed „=” jest częścią nazwy zmiennej („${m[1]}”)`, cls: 'hint' });
      env.vars[m[1]] = m[2];
      return;
    }
    case 'md':
    case 'mkdir': {
      for (const a of rest) {
        const p = winPath(w, a);
        if (winHasDir(w, p)) {
          env.out.push(E(`Podkatalog lub plik ${a} już istnieje.`));
          continue;
        }
        // md tworzy brakujące katalogi pośrednie
        const parts = p.split('\\');
        for (let k = 2; k <= parts.length; k++) {
          const sub = parts.slice(0, k).join('\\');
          if (!winHasDir(w, sub)) w.dirs.push(sub);
        }
      }
      return;
    }
    case 'rd':
    case 'rmdir': {
      const p = winPath(w, rest.filter((x) => !x.startsWith('/'))[0] ?? '');
      if (!winHasDir(w, p)) return env.out.push(E('System nie może odnaleźć określonego pliku.'));
      const sub = rest.some((x) => /^\/s$/i.test(x));
      const kids = w.dirs.filter((d) => wkey(d).startsWith(wkey(p) + '\\'));
      if (kids.length && !sub) return env.out.push(E('Katalog nie jest pusty.'));
      w.dirs = w.dirs.filter((d) => wkey(d) !== wkey(p) && !wkey(d).startsWith(wkey(p) + '\\'));
      return;
    }
    case 'cd':
    case 'chdir': {
      if (!argStr) return env.out.push(O(w.cwd));
      const p = winPath(w, argStr.replace(/^\/d\s+/i, ''));
      if (!winHasDir(w, p)) return env.out.push(E('System nie może odnaleźć określonej ścieżki.'));
      w.cwd = p;
      return;
    }
    case 'dir': {
      const p = argStr ? winPath(w, argStr) : w.cwd;
      env.out.push(O(` Katalog: ${p}`), O(''));
      for (const d of w.dirs.filter((d) => wkey(d).startsWith(wkey(p) + '\\') && !wkey(d).slice(wkey(p).length + 1).includes('\\'))) env.out.push(O(`<DIR>          ${d.slice(d.lastIndexOf('\\') + 1)}`));
      for (const f of Object.keys(w.files).filter((f) => wkey(f).startsWith(wkey(p) + '\\') && !wkey(f).slice(wkey(p).length + 1).includes('\\'))) env.out.push(O(`${String(w.files[f].length).padStart(14)} ${f.slice(f.lastIndexOf('\\') + 1)}`));
      return;
    }
    case 'type': {
      const p = winPath(w, argStr);
      const k = Object.keys(w.files).find((f) => wkey(f) === wkey(p));
      if (!k) return env.out.push(E('System nie może odnaleźć określonego pliku.'));
      w.files[k].split('\r\n').filter(Boolean).forEach((l) => env.out.push(O(l)));
      return;
    }
    case 'net':
      return netCommand(env, rest);
    case 'goto': {
      const label = argStr.replace(/^:/, '').toLowerCase();
      if (label === 'eof') {
        env.exited = true;
        return;
      }
      const idx = env.lines.findIndex((l) => l.trim().toLowerCase() === ':' + label);
      if (idx < 0) throw new Error(`nie znaleziono etykiety „:${label}”`);
      env.pc = idx + 1;
      return;
    }
    case 'exit':
      env.exited = true;
      return;
    case 'whoami':
      env.out.push(O('stanowisko\\administrator'));
      return;
  }
  env.out.push(E(`'${cmd0}' nie jest rozpoznawane jako polecenie wewnętrzne lub zewnętrzne, program wykonywalny lub plik wsadowy.`));
}

function netCommand(env: CEnv, a: string[]) {
  const w = env.w;
  const sub = (a[0] ?? '').toLowerCase();
  const flagsL = a.filter((x) => x.startsWith('/')).map((x) => x.toLowerCase());
  const pos = a.slice(1).filter((x) => !x.startsWith('/')).map((x) => x.replace(/^"|"$/g, ''));
  const find = (n: string) => w.users.find((u) => u.name.toLowerCase() === n.toLowerCase());
  const findG = (n: string) => w.groups.find((g) => g.name.toLowerCase() === n.toLowerCase());
  if (sub === 'user') {
    if (!pos.length) {
      env.out.push(O('Konta użytkowników dla \\\\STANOWISKO'), O('-------------------------------------------------------------------------------'));
      env.out.push(O(w.users.map((u) => u.name.padEnd(25)).join('')));
      env.out.push(O('Polecenie zostało wykonane pomyślnie.'));
      return;
    }
    const [name, pass] = pos;
    if (flagsL.includes('/add')) {
      if (find(name)) return env.out.push(E('Konto już istnieje.'), E('Aby uzyskać więcej pomocy, wpisz NET HELPMSG 2224.'));
      if (/[\\/[\]:;|=,+*?<>"]/.test(name) || name.length > 20) return env.out.push(E(`Nazwa konta „${name}” zawiera niedozwolone znaki lub jest dłuższa niż 20 znaków.`));
      w.users.push({ name, password: pass ?? '', active: true, fullName: (/\/fullname:"?([^"]*)"?/i.exec(a.join(' ')) ?? [])[1] });
      const ug = findG('Użytkownicy');
      if (ug) ug.members.push(name);
      return env.out.push(O('Polecenie zostało wykonane pomyślnie.'));
    }
    const u = find(name);
    if (!u) return env.out.push(E('Nie można odnaleźć nazwy użytkownika.'), E('Aby uzyskać więcej pomocy, wpisz NET HELPMSG 2221.'));
    if (flagsL.includes('/delete')) {
      w.users = w.users.filter((x) => x !== u);
      w.groups.forEach((g) => (g.members = g.members.filter((x) => x.toLowerCase() !== name.toLowerCase())));
      return env.out.push(O('Polecenie zostało wykonane pomyślnie.'));
    }
    if (flagsL.includes('/active:no')) u.active = false;
    if (flagsL.includes('/active:yes')) u.active = true;
    if (pass !== undefined) u.password = pass;
    return env.out.push(O('Polecenie zostało wykonane pomyślnie.'));
  }
  if (sub === 'localgroup') {
    const [gname, ...members] = pos;
    if (!gname) {
      env.out.push(O('Aliasy dla \\\\STANOWISKO'), ...w.groups.map((g) => O('*' + g.name)));
      return;
    }
    const g = findG(gname);
    if (flagsL.includes('/add') && !members.length) {
      if (g) return env.out.push(E('Określona grupa lokalna już istnieje.'));
      w.groups.push({ name: gname, members: [] });
      return env.out.push(O('Polecenie zostało wykonane pomyślnie.'));
    }
    if (!g) return env.out.push(E('Określona grupa lokalna nie istnieje.'), E('Aby uzyskać więcej pomocy, wpisz NET HELPMSG 1376.'));
    for (const mbr of members) {
      const u = find(mbr);
      if (!u) return env.out.push(E('Nie ma takiego konta: ' + mbr), E('Aby uzyskać więcej pomocy, wpisz NET HELPMSG 1788.'));
      if (flagsL.includes('/add')) {
        if (g.members.some((x) => x.toLowerCase() === mbr.toLowerCase())) return env.out.push(E('Określone konto jest już członkiem grupy.'));
        g.members.push(u.name);
      } else if (flagsL.includes('/delete')) g.members = g.members.filter((x) => x.toLowerCase() !== mbr.toLowerCase());
    }
    if (!members.length) {
      env.out.push(O(`Nazwa aliasu     ${g.name}`), O('Członkowie'), O('-------------------------------------------------------------------------------'), ...g.members.map(O));
      return;
    }
    return env.out.push(O('Polecenie zostało wykonane pomyślnie.'));
  }
  env.out.push(E('Składnia tego polecenia jest następująca: NET USER | NET LOCALGROUP …'));
}

export function runCmd(w: WinMachine, src: string, args: string[]): RunResult {
  const env: CEnv = { w, vars: {}, args, out: [], echo: true, delayed: false, steps: 0, exited: false, lines: src.split(/\r?\n/), pc: 0 };
  try {
    while (env.pc < env.lines.length && !env.exited) {
      const l = env.lines[env.pc++];
      runCmdLine(env, l);
    }
    return { out: env.out, steps: env.steps };
  } catch (e) {
    return { out: env.out, steps: env.steps, error: `skrypt.cmd, wiersz ${env.pc}: ${(e as Error).message}` };
  }
}

// ================================================================ zadania
export type Lang = 'bash' | 'cmd';

export interface ScriptTask {
  id: string;
  lang: Lang;
  title: string;
  text: string;
  /** parametry do uruchomienia pokazane uczniowi */
  args: string[];
  /** parametry ukryte — sprawdzają, czy skrypt naprawdę używa parametrów */
  hiddenArgs: string[];
  starter: string;
  solution: string;
  /** ocena stanu po uruchomieniu (dla danych parametrów) */
  check: (state: LinuxMachine | WinMachine, args: string[], out: OutLine[]) => string[];
}

const L = (s: LinuxMachine | WinMachine) => s as LinuxMachine;
const W = (s: LinuxMachine | WinMachine) => s as WinMachine;

export function generateScriptTasks(r: Rng): ScriptTask[] {
  const n = int(r, 3, 6);
  const klasa = pick(r, ['3TI', '2TI', '4TI', '1A']);
  const prefix = pick(r, ['uczen', 'student', 'kursant']);
  const n2 = int(r, 2, 5);
  const proj = pick(r, ['projekt', 'egzamin', 'kurs']);
  return [
    {
      id: 'bash-users',
      lang: 'bash',
      title: 'Konta użytkowników w pętli (bash)',
      text: `Napisz skrypt, który przyjmuje trzy parametry: $1 — przedrostek nazwy konta, $2 — nazwa klasy, $3 — liczba kont. Skrypt tworzy konta $1 1…$1 N (np. ${prefix}1…${prefix}${n}) z katalogami domowymi /home/$2 1…/home/$2 N (np. /home/${klasa}1…/home/${klasa}${n}) i powłoką /bin/bash.`,
      args: [prefix, klasa, String(n)],
      hiddenArgs: ['test', '9X', '2'],
      starter: '#!/bin/bash\n# $1 = przedrostek, $2 = klasa, $3 = liczba kont\n\n',
      solution: '#!/bin/bash\nfor i in $(seq 1 $3); do\n  useradd -m -d /home/$2$i -s /bin/bash $1$i\ndone\n',
      check: (s, [p, k, cnt]) => {
        const m = L(s);
        const errs: string[] = [];
        for (let i = 1; i <= Number(cnt); i++) {
          const u = findUser(m, `${p}${i}`);
          if (!u) errs.push(`brak konta ${p}${i}`);
          else {
            if (u.home !== `/home/${k}${i}`) errs.push(`${p}${i}: katalog domowy ${u.home} zamiast /home/${k}${i}`);
            else if (getNode(m, u.home)?.t !== 'd') errs.push(`${p}${i}: katalog ${u.home} nie został utworzony (-m)`);
            if (u.shell !== '/bin/bash') errs.push(`${p}${i}: powłoka ${u.shell}`);
          }
        }
        if (findUser(m, `${p}${Number(cnt) + 1}`)) errs.push(`utworzono za dużo kont (${p}${Number(cnt) + 1})`);
        return errs;
      },
    },
    {
      id: 'bash-dirs',
      lang: 'bash',
      title: 'Katalogi i pliki z warunkiem (bash)',
      text: `Napisz skrypt, który: jeśli nie podano dwóch parametrów — wypisuje „Użycie: skrypt.sh nazwa liczba” i kończy działanie (exit 1). W przeciwnym razie tworzy katalog /srv/$1, a w nim katalogi czesc1…czesc$2; w każdym plik info.txt z tekstem „Część N”. Katalog /srv/$1 ma mieć uprawnienia 755.`,
      args: [proj, String(n2)],
      hiddenArgs: ['abc', '3'],
      starter: '#!/bin/bash\n\n',
      solution: '#!/bin/bash\nif [ $# -ne 2 ]; then\n  echo "Użycie: skrypt.sh nazwa liczba"\n  exit 1\nfi\nmkdir -p /srv/$1\nchmod 755 /srv/$1\nfor ((i=1; i<=$2; i++)); do\n  mkdir /srv/$1/czesc$i\n  echo "Część $i" > /srv/$1/czesc$i/info.txt\ndone\n',
      check: (s, [nm, cnt]) => {
        const m = L(s);
        if (nm === undefined) return [];
        const errs: string[] = [];
        const root = getNode(m, `/srv/${nm}`);
        if (!root) return [`brak katalogu /srv/${nm}`];
        if ((root.mode & 0o777) !== 0o755) errs.push(`/srv/${nm}: uprawnienia ${(root.mode & 0o777).toString(8)} zamiast 755`);
        for (let i = 1; i <= Number(cnt); i++) {
          const f = getNode(m, `/srv/${nm}/czesc${i}/info.txt`);
          if (!getNode(m, `/srv/${nm}/czesc${i}`)) errs.push(`brak katalogu czesc${i}`);
          else if (!f) errs.push(`brak pliku czesc${i}/info.txt`);
          else if ((f.content ?? '').trim() !== `Część ${i}`) errs.push(`czesc${i}/info.txt zawiera „${(f.content ?? '').trim()}”`);
        }
        if (getNode(m, `/srv/${nm}/czesc${Number(cnt) + 1}`)) errs.push('utworzono za dużo katalogów');
        return errs;
      },
    },
    {
      id: 'bash-group',
      lang: 'bash',
      title: 'Grupa i członkowie (bash)',
      text: 'Napisz skrypt: $1 — nazwa grupy, kolejne parametry ($2, $3, …) — nazwy istniejących kont. Skrypt tworzy grupę $1 (jeśli nie istnieje) i dodaje do niej każde konto jako grupę dodatkową, nie usuwając kont z innych grup. Skorzystaj z shift lub pętli po "$@".',
      args: ['projekt', 'admin', 'www-data'],
      hiddenArgs: ['zespol', 'admin'],
      starter: '#!/bin/bash\n\n',
      solution: '#!/bin/bash\ngrupa=$1\ngroupadd $grupa\nfor u in $@; do\n  if [ "$u" != "$grupa" ]; then\n    usermod -aG $grupa $u\n  fi\ndone\n',
      check: (s, [g, ...us]) => {
        const m = L(s);
        const errs: string[] = [];
        if (!findGroup(m, g)) return [`grupa ${g} nie istnieje`];
        for (const u of us) {
          if (!userGroups(m, u).includes(g)) errs.push(`${u} nie należy do ${g}`);
          if (u === 'admin' && !userGroups(m, u).includes('sudo')) errs.push('admin utracił członkostwo w grupie sudo (użyj usermod -aG)');
        }
        return errs;
      },
    },
    {
      id: 'cmd-users',
      lang: 'cmd',
      title: 'Konta lokalne i grupa (plik .cmd)',
      text: 'Napisz plik wsadowy: %1 — przedrostek, %2 — liczba kont, %3 — hasło. Skrypt tworzy grupę lokalną Uczniowie, konta %1 1…%1 N (np. uczen1…) z hasłem %3 i dodaje każde konto do grupy Uczniowie.',
      args: [prefix, String(n), 'Zaq1@wsx'],
      hiddenArgs: ['gosc', '2', 'Abc123!'],
      starter: '@echo off\nrem %1 = przedrostek, %2 = liczba kont, %3 = hasło\n\n',
      solution: '@echo off\nnet localgroup Uczniowie /add\nfor /L %%i in (1,1,%2) do (\n  net user %1%%i %3 /add\n  net localgroup Uczniowie %1%%i /add\n)\n',
      check: (s, [p, cnt, pass]) => {
        const w = W(s);
        const errs: string[] = [];
        const g = w.groups.find((x) => x.name.toLowerCase() === 'uczniowie');
        if (!g) errs.push('brak grupy lokalnej Uczniowie');
        for (let i = 1; i <= Number(cnt); i++) {
          const u = w.users.find((x) => x.name.toLowerCase() === `${p}${i}`.toLowerCase());
          if (!u) errs.push(`brak konta ${p}${i}`);
          else {
            if (u.password !== pass) errs.push(`${p}${i}: hasło „${u.password}” zamiast %3`);
            if (g && !g.members.some((x) => x.toLowerCase() === u.name.toLowerCase())) errs.push(`${p}${i} nie należy do grupy Uczniowie`);
          }
        }
        if (w.users.some((x) => x.name.toLowerCase() === `${p}${Number(cnt) + 1}`)) errs.push('utworzono za dużo kont');
        return errs;
      },
    },
    {
      id: 'cmd-dirs',
      lang: 'cmd',
      title: 'Struktura katalogów z kontrolą parametru (.cmd)',
      text: 'Napisz plik wsadowy: jeśli nie podano parametru %1 — wypisz „Podaj nazwę klasy” i zakończ. W przeciwnym razie utwórz katalogi C:\\Dane\\%1\\Grupa1…C:\\Dane\\%1\\Grupa%2 (liczba grup w %2) oraz katalog C:\\Dane\\%1\\Wspolne.',
      args: [klasa, String(n2)],
      hiddenArgs: ['5B', '2'],
      starter: '@echo off\n\n',
      solution: '@echo off\nif "%1"=="" (\n  echo Podaj nazwę klasy\n  exit /b\n)\nfor /L %%g in (1,1,%2) do md C:\\Dane\\%1\\Grupa%%g\nmd C:\\Dane\\%1\\Wspolne\n',
      check: (s, [k, cnt], out) => {
        const w = W(s);
        if (k === undefined) return out.some((l) => l.text.includes('Podaj nazwę klasy')) ? [] : ['brak komunikatu „Podaj nazwę klasy” przy braku parametru'];
        const errs: string[] = [];
        for (let i = 1; i <= Number(cnt); i++) if (!winHasDir(w, `C:\\Dane\\${k}\\Grupa${i}`)) errs.push(`brak katalogu C:\\Dane\\${k}\\Grupa${i}`);
        if (!winHasDir(w, `C:\\Dane\\${k}\\Wspolne`)) errs.push(`brak katalogu C:\\Dane\\${k}\\Wspolne`);
        if (winHasDir(w, `C:\\Dane\\${k}\\Grupa${Number(cnt) + 1}`)) errs.push('utworzono za dużo katalogów');
        return errs;
      },
    },
  ];
}

/** Maszyna startowa dla zadań bash */
export const scriptLinux = () => createMachine({ seed: 3, hostname: 'stanowisko' });

/** Podział wiersza parametrów jak w powłoce: "Jan Kowalski" to jeden parametr */
export const splitArgs = (s: string): string[] => [...s.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);

export function runTask(t: ScriptTask, src: string, args: string[]) {
  const state = t.lang === 'bash' ? scriptLinux() : createWin();
  const r = t.lang === 'bash' ? runBash(state as LinuxMachine, src, args) : runCmd(state as WinMachine, src, args);
  return { state, ...r };
}

export function gradeScript(t: ScriptTask, src: string): ModuleCheck[] {
  const a = runTask(t, src, t.args);
  const b = runTask(t, src, t.hiddenArgs);
  const ea = a.error ? [a.error] : t.check(a.state, t.args, a.out);
  const eb = b.error ? [b.error] : t.check(b.state, t.hiddenArgs, b.out);
  const checks: ModuleCheck[] = [
    { label: `Wynik dla parametrów: ${t.args.join(' ')}`, ok: !ea.length, detail: ea.slice(0, 4).join('; ') || undefined, points: 3 },
    { label: `Skrypt używa parametrów (test ukryty: ${t.hiddenArgs.join(' ')})`, ok: !eb.length, detail: eb.length ? `Dla innych parametrów: ${eb.slice(0, 3).join('; ')} — czy wartości nie są wpisane na sztywno?` : undefined, points: 2 },
    { label: 'Skrypt wykorzystuje pętlę', ok: t.lang === 'bash' ? /\b(for|while)\b/.test(src) : /\bfor\b/i.test(src), points: 1 },
  ];
  if (t.id === 'bash-dirs' || t.id === 'cmd-dirs') {
    const c = runTask(t, src, []);
    const ec = c.error ? [c.error] : t.id === 'cmd-dirs' ? t.check(c.state, [], c.out) : c.out.some((l) => /Użycie/.test(l.text)) ? [] : ['brak komunikatu „Użycie: …” przy braku parametrów'];
    checks.push({ label: 'Obsługa braku parametrów (komunikat i zakończenie)', ok: !ec.length, detail: ec.join('; ') || undefined, points: 2 });
  }
  return checks;
}
