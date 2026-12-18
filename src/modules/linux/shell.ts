// ===== Powłoka bash (uproszczona) dla wirtualnej maszyny Linux =====
import { ipToStr, networkOf, parseIp, prefixToMask } from '../../engine/ip';
import { dmidecode, freeH, lscpu, lshwShort, ramTotal } from '../hardware';
import { cidrInSubnet, cidrNet, parseDhcpd, parseInterfaces, parseNetplan, validCidr, type IfaceCfg } from './config';
import {
  baseName,
  DEFAULT_DHCPD,
  DEFAULT_DHCPD_DEFAULTS,
  dir,
  file,
  findGroup,
  findUser,
  getNode,
  mkdirP,
  modeStr,
  nextGid,
  nextUid,
  normPath,
  parentOf,
  putNode,
  readFile,
  removeNode,
  stamp,
  syncVirtual,
  userGroups,
  writeFile,
  type FNode,
  type LinuxMachine,
} from './machine';

export type LineCls = 'out' | 'err' | 'hint' | 'cmd';
export interface OutLine {
  text: string;
  cls: LineCls;
}
export interface ShellResult {
  lines: OutLine[];
  /** otwórz edytor dla ścieżki */
  edit?: string;
  clear?: boolean;
  /** następne wejście ukryte (hasło) */
  secret?: boolean;
  code: number;
}

/** Połączenie z symulatorem sieci (opcjonalne) */
export interface NetHooks {
  ping?: (target: string, count: number) => string[];
}

const O = (text: string): OutLine => ({ text, cls: 'out' });
const E = (text: string): OutLine => ({ text, cls: 'err' });
const H = (text: string): OutLine => ({ text, cls: 'hint' });

export function promptOf(m: LinuxMachine): string {
  const home = '/root';
  const p = m.cwd === home ? '~' : m.cwd.startsWith(home + '/') ? '~' + m.cwd.slice(home.length) : m.cwd;
  return `root@${m.hostname}:${p}#`;
}

// ---------------------------------------------------------------- tokenizacja
interface Tok {
  v: string;
  op?: boolean;
}

export function tokenize(line: string): Tok[] {
  const out: Tok[] = [];
  let cur = '';
  let has = false;
  let q: '"' | "'" | null = null;
  const push = () => {
    if (has) out.push({ v: cur });
    cur = '';
    has = false;
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === q) q = null;
      else if (c === '\\' && q === '"' && i + 1 < line.length && '"\\$'.includes(line[i + 1])) cur += line[++i];
      else cur += c;
      continue;
    }
    if (c === '"' || c === "'") {
      q = c;
      has = true;
    } else if (c === '\\' && i + 1 < line.length) {
      cur += line[++i];
      has = true;
    } else if (/\s/.test(c)) push();
    else if (c === '#' && !has) break;
    else if ('|&;><'.includes(c)) {
      push();
      const two = line.slice(i, i + 2);
      if (['&&', '||', '>>', '2>'].includes(two)) {
        out.push({ v: two, op: true });
        i++;
      } else out.push({ v: c, op: true });
    } else {
      cur += c;
      has = true;
    }
  }
  if (q) throw new Error('niezamknięty cudzysłów');
  push();
  return out;
}

// ---------------------------------------------------------------- wykonywanie linii
interface Ctx {
  m: LinuxMachine;
  hooks?: NetHooks;
  out: OutLine[];
  stdin?: string[];
  edit?: string;
  clear?: boolean;
  secret?: boolean;
}

export function exec(m: LinuxMachine, raw: string, hooks?: NetHooks): ShellResult {
  // dane dla polecenia interaktywnego (passwd)
  if (m.pending) return pendingInput(m, raw);
  const line = raw.trim();
  if (!line) return { lines: [], code: 0 };
  m.history.push(line);
  let toks: Tok[];
  try {
    toks = tokenize(line);
  } catch (e) {
    return { lines: [E(`bash: błąd składni: ${(e as Error).message}`)], code: 2 };
  }
  const ctx: Ctx = { m, hooks, out: [] };
  // podział na listy: ; && ||
  let code = 0;
  let skip = false;
  let seg: Tok[] = [];
  const runSeg = () => {
    if (!seg.length) return;
    if (!skip) code = runPipeline(ctx, seg);
    seg = [];
  };
  for (const t of toks) {
    if (t.op && (t.v === ';' || t.v === '&&' || t.v === '||')) {
      runSeg();
      skip = t.v === '&&' ? code !== 0 : t.v === '||' ? code === 0 : false;
    } else seg.push(t);
  }
  runSeg();
  syncVirtual(m);
  return { lines: ctx.out, edit: ctx.edit, clear: ctx.clear, secret: ctx.secret || !!m.pending, code };
}

/** Wykonanie listy argumentów (używane przez interpreter skryptów) */
export function execArgv(m: LinuxMachine, argv: string[], stdin?: string[], hooks?: NetHooks): ShellResult {
  const ctx: Ctx = { m, hooks, out: [], stdin };
  const code = runCommand(ctx, argv);
  syncVirtual(m);
  return { lines: ctx.out, code, edit: ctx.edit };
}

function runPipeline(ctx: Ctx, toks: Tok[]): number {
  const stages: Tok[][] = [[]];
  for (const t of toks) {
    if (t.op && t.v === '|') stages.push([]);
    else stages[stages.length - 1].push(t);
  }
  let input: string[] | undefined;
  let code = 0;
  for (let i = 0; i < stages.length; i++) {
    const argv: string[] = [];
    let redirect: { path: string; append: boolean } | null = null;
    let inFile: string | null = null;
    const st = stages[i];
    for (let k = 0; k < st.length; k++) {
      const t = st[k];
      if (t.op && (t.v === '>' || t.v === '>>')) {
        const target = st[++k];
        if (!target) {
          ctx.out.push(E('bash: błąd składni przy nieoczekiwanym znaczniku „newline”'));
          return 2;
        }
        redirect = { path: target.v, append: t.v === '>>' };
      } else if (t.op && t.v === '2>') k++;
      else if (t.op && t.v === '<') inFile = st[++k]?.v ?? null;
      else if (t.op && t.v === '&') continue;
      else argv.push(expandVars(ctx.m, t.v));
    }
    if (!argv.length) continue;
    const sub: Ctx = { ...ctx, out: [], stdin: input };
    if (inFile) {
      const c = readFile(ctx.m, normPath(ctx.m.cwd, inFile));
      if (c === undefined) {
        ctx.out.push(E(`bash: ${inFile}: Nie ma takiego pliku ani katalogu`));
        return 1;
      }
      sub.stdin = c.replace(/\n$/, '').split('\n');
    }
    code = runCommand(sub, argv);
    ctx.edit = sub.edit ?? ctx.edit;
    ctx.clear = sub.clear ?? ctx.clear;
    ctx.secret = sub.secret ?? ctx.secret;
    const last = i === stages.length - 1;
    const data = sub.out.filter((l) => l.cls === 'out').map((l) => l.text);
    const other = sub.out.filter((l) => l.cls !== 'out');
    if (redirect) {
      const p = normPath(ctx.m.cwd, redirect.path);
      if (p === '/dev/null') {
        /* odrzucone */
      } else {
        const err = writeFile(ctx.m, p, data.length ? data.join('\n') + '\n' : '', redirect.append);
        if (err) {
          ctx.out.push(E(`bash: ${err}`));
          return 1;
        }
      }
      ctx.out.push(...other);
      input = [];
    } else if (last) ctx.out.push(...sub.out);
    else {
      ctx.out.push(...other);
      input = data;
    }
  }
  return code;
}

function expandVars(m: LinuxMachine, s: string): string {
  return s
    .replace(/^~(?=\/|$)/, '/root')
    .replace(/\$(HOME|USER|HOSTNAME|PWD)\b/g, (_, v) => ({ HOME: '/root', USER: 'root', HOSTNAME: m.hostname, PWD: m.cwd })[v as 'HOME']);
}

function pendingInput(m: LinuxMachine, raw: string): ShellResult {
  const p = m.pending!;
  if (p.step === 1) {
    m.pending = { ...p, step: 2, first: raw };
    return { lines: [O('Ponownie wpisz nowe hasło:')], secret: true, code: 0 };
  }
  m.pending = undefined;
  if (raw !== p.first) return { lines: [E('Hasła nie pasują do siebie.'), E('passwd: Błąd przy operacji na tokenie uwierzytelniania'), E('passwd: hasło nie zostało zmienione')], code: 10 };
  if (!raw) return { lines: [E('Nie podano hasła.'), E('passwd: hasło nie zostało zmienione')], code: 10 };
  const u = findUser(m, p.user);
  if (u) u.pw = 'set';
  syncVirtual(m);
  return { lines: [O('passwd: hasło zostało zmienione pomyślnie')], code: 0 };
}

// ---------------------------------------------------------------- pomocnicze
function flags(argv: string[], withValue: string[] = []): { f: Set<string>; v: Record<string, string>; rest: string[] } {
  const f = new Set<string>();
  const v: Record<string, string> = {};
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--') && a.length > 2) {
      const [k, val] = a.slice(2).split('=');
      if (withValue.includes('--' + k)) v['--' + k] = val ?? argv[++i] ?? '';
      else f.add('--' + k);
    } else if (a.startsWith('-') && a.length > 1 && !/^-\d/.test(a)) {
      for (let j = 1; j < a.length; j++) {
        const c = '-' + a[j];
        if (withValue.includes(c)) {
          v[c] = a.slice(j + 1) || argv[++i] || '';
          break;
        }
        f.add(c);
      }
    } else rest.push(a);
  }
  return { f, v, rest };
}

const P = (ctx: Ctx, p: string) => normPath(ctx.m.cwd, p);

function lsLine(name: string, n: FNode): string {
  const size = n.t === 'd' ? 4096 : (n.content ?? '').length;
  const links = n.t === 'd' ? 2 + Object.values(n.kids ?? {}).filter((k) => k.t === 'd').length : 1;
  return `${modeStr(n)} ${String(links).padStart(2)} ${n.owner.padEnd(8)} ${n.group.padEnd(8)} ${String(size).padStart(6)} ${n.mtime} ${name}`;
}

function explainMode(mode: number): string {
  const part = (v: number, who: string) => `${who} ${v & 4 ? 'r' : '-'}${v & 2 ? 'w' : '-'}${v & 1 ? 'x' : '-'}=${v}`;
  const o = (mode >> 6) & 7, g = (mode >> 3) & 7, x = mode & 7;
  const sp = (mode >> 9) & 7;
  return `# ${(sp ? String(sp) : '') + String(o) + String(g) + String(x)}: ${part(o, 'właściciel')}, ${part(g, 'grupa')}, ${part(x, 'inni')}  (r=4, w=2, x=1)${sp ? ` + bity specjalne ${sp} (4=SUID, 2=SGID, 1=sticky)` : ''}`;
}

/** chmod: zapis liczbowy lub symboliczny; null = błąd składni */
export function applyChmod(cur: number, spec: string, isDir: boolean): number | null {
  if (/^[0-7]{3,4}$/.test(spec)) return parseInt(spec, 8);
  let mode = cur;
  for (const clause of spec.split(',')) {
    const m = /^([ugoa]*)([+\-=])([rwxXst]*)$/.exec(clause);
    if (!m) return null;
    const who = m[1] || 'a';
    let bits = 0;
    for (const p of m[3]) {
      const sh = (w: string) => (w === 'u' ? 6 : w === 'g' ? 3 : 0);
      for (const w of who === 'a' ? 'ugo' : who) {
        if (p === 'r') bits |= 4 << sh(w);
        if (p === 'w') bits |= 2 << sh(w);
        if (p === 'x' || (p === 'X' && (isDir || cur & 0o111))) bits |= 1 << sh(w);
        if (p === 's' && w === 'u') bits |= 0o4000;
        if (p === 's' && w === 'g') bits |= 0o2000;
        if (p === 't') bits |= 0o1000;
      }
    }
    if (m[2] === '+') mode |= bits;
    else if (m[2] === '-') mode &= ~bits;
    else {
      let clear = 0;
      for (const w of who === 'a' ? 'ugo' : who) clear |= 7 << (w === 'u' ? 6 : w === 'g' ? 3 : 0);
      mode = (mode & ~clear) | bits;
    }
  }
  return mode & 0o7777;
}

function walk(n: FNode, path: string, fn: (p: string, n: FNode) => void) {
  fn(path, n);
  if (n.t === 'd') for (const [k, c] of Object.entries(n.kids ?? {})) walk(c, path === '/' ? `/${k}` : `${path}/${k}`, fn);
}

// ---------------------------------------------------------------- sieć
function ifaceAddr(m: LinuxMachine, ifName: string) {
  return m.ifaces.find((i) => i.name === ifName);
}

export function applyIfaceConfigs(m: LinuxMachine, cfgs: IfaceCfg[]): OutLine[] {
  const out: OutLine[] = [];
  const touched = new Set<string>();
  for (const c of cfgs) {
    const i = ifaceAddr(m, c.name);
    if (!i) {
      out.push(E(`Uwaga: interfejs „${c.name}” nie istnieje w systemie (dostępne: ${m.ifaces.filter((x) => x.name !== 'lo').map((x) => x.name).join(', ')}) — konfiguracja pominięta`));
      continue;
    }
    touched.add(c.name);
    i.up = true;
    i.dhcp = c.dhcp;
    i.addrs = [...c.addrs];
    m.routes = m.routes.filter((r) => r.dev !== c.name);
    if (c.dhcp) {
      i.addrs.push('10.0.2.15/24');
      m.routes.push({ dst: 'default', via: '10.0.2.2', dev: c.name });
    }
    for (const a of i.addrs) {
      const { net, prefix } = cidrNet(a);
      m.routes.push({ dst: `${ipToStr(net)}/${prefix}`, dev: c.name });
    }
    if (c.gateway) {
      const reach = i.addrs.some((a) => {
        const { mask, net } = cidrNet(a);
        return networkOf(parseIp(c.gateway!)!, mask) === net;
      });
      if (!reach) out.push(E(`Uwaga: brama ${c.gateway} nie należy do żadnej podsieci interfejsu ${c.name} — trasa domyślna może nie działać`));
      m.routes.push({ dst: 'default', via: c.gateway, dev: c.name });
    }
    if (c.dns.length) m.dns = [...c.dns];
    else if (c.dhcp) m.dns = ['10.0.2.3'];
  }
  return out;
}

function pingCmd(ctx: Ctx, argv: string[]): number {
  const { v, rest } = flags(argv, ['-c', '-W', '-i']);
  const target = rest[0];
  if (!target) {
    ctx.out.push(E('ping: brak adresu docelowego'), E('Użycie: ping [-c liczba] adres'));
    return 2;
  }
  const count = Math.max(1, Math.min(Number(v['-c'] ?? 4) || 4, 10));
  if (ctx.hooks?.ping) {
    ctx.out.push(...ctx.hooks.ping(target, count).map(O));
    return 0;
  }
  const ip = parseIp(target) ?? (target === 'localhost' ? parseIp('127.0.0.1') : null);
  if (ip === null) {
    if (!ctx.m.dns.length) {
      ctx.out.push(E(`ping: ${target}: Tymczasowy błąd w rozwiązywaniu nazw`));
      return 2;
    }
    ctx.out.push(E(`ping: ${target}: Nazwa lub usługa nieznana`));
    return 2;
  }
  const up = ctx.m.ifaces.filter((i) => i.up);
  const local = up.some((i) => i.addrs.some((a) => cidrNet(a).ip === ip)) || ip >>> 24 === 127;
  const direct = up.some((i) => i.addrs.some((a) => cidrNet(a).net === networkOf(ip, cidrNet(a).mask)));
  const def = ctx.m.routes.find((r) => r.dst === 'default' && up.some((i) => i.name === r.dev));
  if (!local && !direct && !def) {
    ctx.out.push(E('ping: connect: Sieć jest niedostępna (Network is unreachable)'));
    ctx.out.push(H('Podpowiedź: brak trasy do tej sieci — skonfiguruj adres interfejsu i bramę domyślną (ip a, ip r).'));
    return 2;
  }
  ctx.out.push(O(`PING ${target} (${ipToStr(ip)}) 56(84) bajtów danych.`));
  for (let k = 1; k <= count; k++) ctx.out.push(O(`64 bajtów od ${ipToStr(ip)}: icmp_seq=${k} ttl=${local ? 64 : 63} czas=${(local ? 0.03 : 0.6 + k * 0.1).toFixed(2)} ms`));
  ctx.out.push(O(''), O(`--- ${target} statystyki ping ---`), O(`${count} pakietów wysłanych, ${count} odebranych, 0% utraty pakietów`));
  return 0;
}

function ipCmd(ctx: Ctx, argv: string[]): number {
  const m = ctx.m;
  const args = argv.filter((a) => a !== '-4' && a !== '-br');
  const obj = args[0] ?? '';
  const sub = args[1] ?? 'show';
  const isA = ['a', 'addr', 'address'].includes(obj);
  const isR = ['r', 'route', 'ro'].includes(obj);
  const isL = ['l', 'link'].includes(obj);
  if (isA && ['show', 'list', 's'].includes(sub)) {
    const only = args[2] === 'dev' ? args[3] : args[2];
    m.ifaces
      .filter((i) => !only || i.name === only)
      .forEach((i, k) => {
        const flags = i.name === 'lo' ? 'LOOPBACK,UP,LOWER_UP' : i.up ? 'BROADCAST,MULTICAST,UP,LOWER_UP' : 'BROADCAST,MULTICAST';
        ctx.out.push(O(`${k + 1}: ${i.name}: <${flags}> mtu ${i.name === 'lo' ? 65536 : 1500} qdisc ${i.up ? 'fq_codel' : 'noop'} state ${i.name === 'lo' ? 'UNKNOWN' : i.up ? 'UP' : 'DOWN'} group default qlen 1000`));
        ctx.out.push(O(`    link/${i.name === 'lo' ? 'loopback' : 'ether'} ${i.mac} brd ${i.name === 'lo' ? '00:00:00:00:00:00' : 'ff:ff:ff:ff:ff:ff'}`));
        if (i.up)
          for (const a of i.addrs) {
            const { net, mask } = cidrNet(a);
            ctx.out.push(O(`    inet ${a}${i.name === 'lo' ? '' : ` brd ${ipToStr((net | (~mask >>> 0)) >>> 0)}`} scope ${i.name === 'lo' ? 'host' : 'global'}${i.dhcp && a === '10.0.2.15/24' ? ' dynamic' : ''} ${i.name}`));
          }
      });
    if (only && !m.ifaces.some((i) => i.name === only)) {
      ctx.out.push(E(`Device "${only}" does not exist.`));
      return 1;
    }
    return 0;
  }
  if (isA && (sub === 'add' || sub === 'del')) {
    const cidr = args[2];
    const dev = args[args.indexOf('dev') + 1];
    const i = ifaceAddr(m, dev);
    if (!cidr || !validCidr(cidr)) {
      ctx.out.push(E(`Error: any valid prefix is expected rather than "${cidr ?? ''}".`));
      return 1;
    }
    if (!i) {
      ctx.out.push(E(`Cannot find device "${dev ?? ''}"`));
      return 1;
    }
    if (sub === 'add') {
      if (i.addrs.includes(cidr)) {
        ctx.out.push(E('RTNETLINK answers: File exists'));
        return 2;
      }
      i.addrs.push(cidr);
      const { net, prefix } = cidrNet(cidr);
      m.routes.push({ dst: `${ipToStr(net)}/${prefix}`, dev });
      ctx.out.push(H('Podpowiedź: „ip addr add” działa tylko do restartu — na stałe zapisz adres w netplan lub /etc/network/interfaces.'));
    } else i.addrs = i.addrs.filter((a) => a !== cidr);
    return 0;
  }
  if (isA && sub === 'flush') {
    const i = ifaceAddr(m, args[args.indexOf('dev') + 1] ?? args[2]);
    if (i) i.addrs = [];
    return 0;
  }
  if (isL && sub === 'set') {
    const i = ifaceAddr(m, args[2] === 'dev' ? args[3] : args[2]);
    if (!i) {
      ctx.out.push(E('Cannot find device'));
      return 1;
    }
    i.up = args.includes('up');
    return 0;
  }
  if (isL) {
    m.ifaces.forEach((i, k) => ctx.out.push(O(`${k + 1}: ${i.name}: <${i.up ? 'UP,LOWER_UP' : 'BROADCAST'}> mtu 1500 state ${i.up ? 'UP' : 'DOWN'}`), O(`    link/ether ${i.mac}`)));
    return 0;
  }
  if (isR && ['show', 'list', 's'].includes(sub)) {
    for (const r of m.routes.filter((r) => ifaceAddr(m, r.dev)?.up)) {
      if (r.dst === 'default') ctx.out.push(O(`default via ${r.via} dev ${r.dev} proto ${ifaceAddr(m, r.dev)?.dhcp ? 'dhcp' : 'static'}`));
      else {
        const src = ifaceAddr(m, r.dev)?.addrs.find((a) => cidrInSubnet(a, r.dst.split('/')[0], ipToStr(prefixToMask(Number(r.dst.split('/')[1])))));
        ctx.out.push(O(`${r.dst}${r.via ? ` via ${r.via}` : ''} dev ${r.dev} proto kernel scope link${src ? ` src ${src.split('/')[0]}` : ''}`));
      }
    }
    return 0;
  }
  if (isR && (sub === 'add' || sub === 'del' || sub === 'replace')) {
    const dst = args[2] === '0.0.0.0/0' ? 'default' : args[2];
    const via = args[args.indexOf('via') + 1];
    const devArg = args.includes('dev') ? args[args.indexOf('dev') + 1] : undefined;
    if (sub === 'del') {
      m.routes = m.routes.filter((r) => r.dst !== dst);
      return 0;
    }
    if (!args.includes('via') || parseIp(via) === null) {
      ctx.out.push(E('Error: inet address is expected rather than "' + (via ?? '') + '".'));
      return 1;
    }
    const dev = devArg ?? m.ifaces.find((i) => i.addrs.some((a) => cidrNet(a).net === networkOf(parseIp(via)!, cidrNet(a).mask)))?.name;
    if (!dev) {
      ctx.out.push(E('Error: Nexthop has invalid gateway.'));
      ctx.out.push(H('Podpowiedź: brama musi należeć do sieci jednego z interfejsów.'));
      return 2;
    }
    if (sub === 'replace' || dst !== 'default') m.routes = m.routes.filter((r) => r.dst !== dst);
    else if (m.routes.some((r) => r.dst === 'default')) {
      ctx.out.push(E('RTNETLINK answers: File exists'));
      return 2;
    }
    m.routes.push({ dst, via, dev });
    return 0;
  }
  ctx.out.push(E(`Object "${obj}" is unknown, try "ip help".`));
  return 1;
}

// ---------------------------------------------------------------- usługi
const SVC_ALIASES: Record<string, string> = { sshd: 'ssh', 'isc-dhcp-server.service': 'isc-dhcp-server', 'networking.service': 'networking', samba: 'smbd', apache: 'apache2' };
const svcName = (s: string) => SVC_ALIASES[s] ?? s.replace(/\.service$/, '');

function startService(m: LinuxMachine, name: string): string[] | null {
  if (name === 'isc-dhcp-server') {
    const conf = readFile(m, '/etc/dhcp/dhcpd.conf') ?? '';
    const defs = readFile(m, '/etc/default/isc-dhcp-server') ?? '';
    const cfg = parseDhcpd(conf);
    const errs = [...cfg.errors];
    const ifs = (/^INTERFACESv4="([^"]*)"/m.exec(defs)?.[1] ?? '').trim().split(/\s+/).filter(Boolean);
    if (!ifs.length) errs.push('Nie określono interfejsów w /etc/default/isc-dhcp-server (INTERFACESv4="") — dhcpd nasłuchuje na wszystkich, ale żaden nie pasuje do podsieci');
    if (!cfg.subnets.length) errs.push('Brak deklaracji „subnet … netmask … { }” w /etc/dhcp/dhcpd.conf');
    for (const n of ifs) {
      const i = m.ifaces.find((x) => x.name === n);
      if (!i) errs.push(`Interfejs ${n} z INTERFACESv4 nie istnieje`);
      else if (!i.addrs.length) errs.push(`Interfejs ${n} nie ma adresu IPv4`);
      else if (!cfg.subnets.some((s) => i.addrs.some((a) => cidrInSubnet(a, s.net, s.mask))))
        errs.push(`No subnet declaration for ${n} (${i.addrs.map((a) => a.split('/')[0]).join(', ')}). ** Ignoring requests on ${n}. — dodaj deklarację subnet dla sieci tego interfejsu`);
    }
    return errs.length ? errs : null;
  }
  if (name === 'networking') {
    const r = parseInterfaces(readFile(m, '/etc/network/interfaces') ?? '');
    if (!r.ok) return r.errors;
    applyIfaceConfigs(m, r.ifaces);
    return null;
  }
  if (name === 'apache2' || name === 'smbd' || name === 'ssh' || name === 'cron' || name === 'systemd-networkd') return null;
  return null;
}

function systemctl(ctx: Ctx, argv: string[]): number {
  const m = ctx.m;
  const [action, rawName] = argv.filter((a) => !a.startsWith('-'));
  if (!action) {
    ctx.out.push(O('  UNIT                     LOAD   ACTIVE SUB     DESCRIPTION'));
    for (const [n, s] of Object.entries(m.services).filter(([, s]) => s.installed)) ctx.out.push(O(`  ${(n + '.service').padEnd(24)} loaded ${s.active ? 'active ' : 'failed '} ${s.active ? 'running' : 'dead   '} ${n}`));
    return 0;
  }
  if (action === 'daemon-reload') return 0;
  if (!rawName) {
    ctx.out.push(E(`Too few arguments.`));
    return 1;
  }
  const name = svcName(rawName);
  const s = m.services[name];
  if (!s || !s.installed) {
    ctx.out.push(E(`Failed to ${action} ${name}.service: Unit ${name}.service not found.`));
    if (name === 'isc-dhcp-server' || name === 'apache2' || name === 'smbd') ctx.out.push(H(`Podpowiedź: najpierw zainstaluj pakiet: apt install ${name === 'smbd' ? 'samba' : name}`));
    return 5;
  }
  switch (action) {
    case 'start':
    case 'restart':
    case 'reload': {
      const errs = startService(m, name);
      if (errs) {
        s.active = false;
        s.failed = errs;
        ctx.out.push(E(`Job for ${name}.service failed because the control process exited with error code.`));
        ctx.out.push(E(`See "systemctl status ${name}.service" and "journalctl -xeu ${name}.service" for details.`));
        return 1;
      }
      s.active = true;
      s.failed = undefined;
      return 0;
    }
    case 'stop':
      s.active = false;
      return 0;
    case 'enable':
    case 'disable':
      s.enabled = action === 'enable';
      ctx.out.push(O(action === 'enable' ? `Created symlink /etc/systemd/system/multi-user.target.wants/${name}.service → /lib/systemd/system/${name}.service.` : `Removed "/etc/systemd/system/multi-user.target.wants/${name}.service".`));
      return 0;
    case 'is-active':
      ctx.out.push(O(s.active ? 'active' : s.failed ? 'failed' : 'inactive'));
      return s.active ? 0 : 3;
    case 'is-enabled':
      ctx.out.push(O(s.enabled ? 'enabled' : 'disabled'));
      return s.enabled ? 0 : 1;
    case 'status': {
      const dot = s.active ? '●' : '×';
      ctx.out.push(O(`${dot} ${name}.service`));
      ctx.out.push(O(`     Loaded: loaded (/lib/systemd/system/${name}.service; ${s.enabled ? 'enabled' : 'disabled'}; preset: enabled)`));
      ctx.out.push(s.active ? O(`     Active: active (running) since ${stamp()}`) : s.failed ? E(`     Active: failed (Result: exit-code) since ${stamp()}`) : O('     Active: inactive (dead)'));
      if (s.failed) for (const f of s.failed) ctx.out.push(E(`${m.hostname} ${name}[1234]: ${f}`));
      return s.active ? 0 : 3;
    }
  }
  ctx.out.push(E(`Unknown command verb ${action}.`));
  return 1;
}

const PKG_SVC: Record<string, string> = { 'isc-dhcp-server': 'isc-dhcp-server', apache2: 'apache2', samba: 'smbd', 'openssh-server': 'ssh' };
const KNOWN_PKGS = ['isc-dhcp-server', 'apache2', 'samba', 'openssh-server', 'net-tools', 'mc', 'htop', 'tree', 'nano', 'vim', 'curl'];

function apt(ctx: Ctx, argv: string[]): number {
  const m = ctx.m;
  const { rest } = flags(argv);
  const [action, ...pkgs] = rest;
  if (action === 'update') {
    ctx.out.push(O('Pobieranie:1 http://archive.ubuntu.com/ubuntu noble InRelease'), O('Czytanie list pakietów... Gotowe'));
    return 0;
  }
  if (action === 'install' || action === 'remove' || action === 'purge') {
    if (!pkgs.length) {
      ctx.out.push(E('E: Nie podano nazwy pakietu'));
      return 100;
    }
    for (const p of pkgs) {
      if (!KNOWN_PKGS.includes(p)) {
        ctx.out.push(E(`E: Nie udało się odnaleźć pakietu ${p}`));
        return 100;
      }
    }
    for (const p of pkgs) {
      const svc = PKG_SVC[p];
      if (action === 'install') {
        if (m.packages.includes(p)) {
          ctx.out.push(O(`${p} jest już w najnowszej wersji.`));
          continue;
        }
        m.packages.push(p);
        ctx.out.push(O(`Instalowanie pakietu ${p}...`), O(`Konfigurowanie pakietu ${p}...`));
        if (p === 'isc-dhcp-server') {
          if (!getNode(m, '/etc/dhcp/dhcpd.conf')) putNode(m, '/etc/dhcp/dhcpd.conf', file(DEFAULT_DHCPD));
          if (!getNode(m, '/etc/default/isc-dhcp-server')) putNode(m, '/etc/default/isc-dhcp-server', file(DEFAULT_DHCPD_DEFAULTS));
          ctx.out.push(E('Job for isc-dhcp-server.service failed because the control process exited with error code.'));
          ctx.out.push(H('To normalne: po instalacji serwer DHCP nie ma konfiguracji. Uzupełnij /etc/dhcp/dhcpd.conf i /etc/default/isc-dhcp-server, potem systemctl restart isc-dhcp-server.'));
          m.services[svc] = { installed: true, active: false, enabled: true, failed: ['brak konfiguracji podsieci'] };
        } else if (p === 'apache2') {
          mkdirP(m, '/var/www/html');
          putNode(m, '/var/www/html/index.html', file('<h1>Apache2 Default Page</h1>\n'));
          m.services[svc] = { installed: true, active: true, enabled: true };
        } else if (svc) m.services[svc] = { installed: true, active: true, enabled: true };
      } else {
        m.packages = m.packages.filter((x) => x !== p);
        if (svc && m.services[svc]) m.services[svc] = { installed: false, active: false, enabled: false };
        ctx.out.push(O(`Usuwanie pakietu ${p}...`));
      }
    }
    return 0;
  }
  ctx.out.push(E(`E: Nieprawidłowa operacja ${action ?? ''}`));
  return 100;
}

// ---------------------------------------------------------------- dyski
function allParts(m: LinuxMachine) {
  return m.disks.flatMap((d) => d.parts);
}

function lsblk(ctx: Ctx) {
  ctx.out.push(O('NAME        MAJ:MIN RM   SIZE RO TYPE MOUNTPOINTS'));
  for (const d of ctx.m.disks) {
    ctx.out.push(O(`${d.dev.padEnd(12)}8:0      0 ${(d.sizeGB + 'G').padStart(6)}  0 disk`));
    d.parts.forEach((p, k) => ctx.out.push(O(`${(k === d.parts.length - 1 ? '└─' : '├─') + p.dev}`.padEnd(12) + `8:${k + 1}      0 ${(p.sizeGB + 'G').padStart(6)}  0 part ${p.mount ?? ''}`)));
  }
}

function dfH(ctx: Ctx, human: boolean) {
  ctx.out.push(O(`System plików   ${human ? 'Rozm.' : '1K-bl'}  Użyte  Dost. %uż. Zamont. na`));
  const fmt = (gb: number) => (human ? `${gb >= 1 ? Math.round(gb) + 'G' : Math.round(gb * 1024) + 'M'}` : String(Math.round(gb * 1048576)));
  ctx.out.push(O(`tmpfs           ${fmt(1.6).padStart(5)}  ${fmt(0.002).padStart(5)} ${fmt(1.6).padStart(5)}   1% /run`));
  for (const p of allParts(ctx.m).filter((p) => p.mount)) {
    const used = p.mount === '/' ? p.sizeGB * 0.18 : p.mount === '/boot/efi' ? 0.006 : 0.05;
    ctx.out.push(O(`/dev/${p.dev.padEnd(10)} ${fmt(p.sizeGB).padStart(5)}  ${fmt(used).padStart(5)} ${fmt(p.sizeGB - used).padStart(5)}  ${String(Math.max(1, Math.round((used / p.sizeGB) * 100))).padStart(3)}% ${p.mount}`));
  }
}

function fdiskL(ctx: Ctx) {
  for (const d of ctx.m.disks) {
    ctx.out.push(O(`Dysk /dev/${d.dev}: ${d.sizeGB} GiB, ${d.sizeGB * 1073741824} bajtów, ${d.sizeGB * 2097152} sektorów`), O(`Model dysku: ${d.model}`), O('Jednostki: sektorów, czyli 1 * 512 = 512 bajtów'), O('Typ etykiety dysku: gpt'), O(''));
    ctx.out.push(O('Urządzenie     Początek     Koniec    Sektory Rozmiar Typ'));
    let start = 2048;
    for (const p of d.parts) {
      const sec = p.sizeGB * 2097152;
      ctx.out.push(O(`/dev/${p.dev.padEnd(10)} ${String(start).padStart(8)} ${String(start + sec - 1).padStart(10)} ${String(sec).padStart(10)} ${(p.sizeGB + 'G').padStart(7)} ${p.fs === 'vfat' ? 'EFI System' : 'Linux filesystem'}`));
      start += sec;
    }
    ctx.out.push(O(''));
  }
}

// ---------------------------------------------------------------- tar
interface TarEntry {
  path: string;
  node: FNode;
}

function tarCmd(ctx: Ctx, argv: string[]): number {
  const m = ctx.m;
  let opts = '';
  const args: string[] = [];
  let archive: string | undefined;
  let chdir: string | undefined;
  const a0 = argv[0] ?? '';
  const list = [...argv];
  if (a0 && !a0.startsWith('-') && /^[cxtzvfjp]+$/.test(a0)) list[0] = '-' + a0;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a === '-C' || a === '--directory') chdir = list[++i];
    else if (a.startsWith('-') && !a.startsWith('--')) {
      opts += a.slice(1);
      if (a.endsWith('f')) archive = list[++i];
    } else if (a.startsWith('--file=')) archive = a.slice(7);
    else args.push(a);
  }
  const mode = opts.includes('c') ? 'c' : opts.includes('x') ? 'x' : opts.includes('t') ? 't' : null;
  const verbose = opts.includes('v');
  if (!mode) {
    ctx.out.push(E('tar: Musisz podać jedną z opcji „-Acdtrux”, „--delete” lub „--test-label”'));
    return 2;
  }
  if (!archive) {
    ctx.out.push(E('tar: Odmowa zapisu archiwum na terminal (brakuje -f nazwa_archiwum)'));
    return 2;
  }
  const ap = P(ctx, archive);
  if (mode === 'c') {
    if (!args.length) {
      ctx.out.push(E('tar: Tworzenie pustego archiwum jest bezcelowe'));
      return 2;
    }
    const entries: TarEntry[] = [];
    for (const src of args) {
      const sp = P(ctx, src);
      const n = getNode(m, sp);
      if (!n) {
        ctx.out.push(E(`tar: ${src}: Funkcja stat zwróciła błąd: Nie ma takiego pliku ani katalogu`));
        return 2;
      }
      walk(n, sp, (p, x) => {
        const rel = p.replace(/^\//, '');
        entries.push({ path: rel + (x.t === 'd' ? '/' : ''), node: { ...x, kids: x.t === 'd' ? {} : undefined } });
        if (verbose) ctx.out.push(O(rel + (x.t === 'd' ? '/' : '')));
      });
    }
    if (args.some((x) => x.startsWith('/'))) ctx.out.unshift(E('tar: Usuwanie wiodącego „/” z nazw elementów'));
    const gz = opts.includes('z');
    if (gz && !/\.(tar\.gz|tgz)$/.test(ap)) ctx.out.push(H('Podpowiedź: archiwum skompresowane gzip (-z) zwykle ma rozszerzenie .tar.gz lub .tgz'));
    const e = writeFile(m, ap, `TAR${gz ? '+GZ' : opts.includes('j') ? '+BZ2' : ''}\n${JSON.stringify(entries)}`);
    if (e) {
      ctx.out.push(E(`tar: ${e}`));
      return 2;
    }
    return 0;
  }
  const content = readFile(m, ap);
  if (content === undefined) {
    ctx.out.push(E(`tar: ${archive}: Nie można wykonać open: Nie ma takiego pliku ani katalogu`));
    return 2;
  }
  if (!content.startsWith('TAR')) {
    ctx.out.push(E('tar: To nie wygląda na archiwum tar'));
    return 2;
  }
  const entries = JSON.parse(content.slice(content.indexOf('\n') + 1)) as TarEntry[];
  if (mode === 't') {
    for (const e of entries) ctx.out.push(O(verbose ? `${modeStr(e.node)} ${e.node.owner}/${e.node.group} ${String((e.node.content ?? '').length).padStart(6)} ${e.node.mtime} ${e.path}` : e.path));
    return 0;
  }
  const base = chdir ? P(ctx, chdir) : m.cwd;
  if (!getNode(m, base)) {
    ctx.out.push(E(`tar: ${chdir}: Nie można wykonać chdir: Nie ma takiego pliku ani katalogu`));
    return 2;
  }
  for (const e of entries) {
    const target = normPath(base, e.path.replace(/\/$/, ''));
    if (e.node.t === 'd') mkdirP(m, target, e.node.owner, e.node.group, e.node.mode);
    else {
      mkdirP(m, parentOf(target));
      putNode(m, target, { ...e.node });
    }
    if (verbose) ctx.out.push(O(e.path));
  }
  return 0;
}

// ---------------------------------------------------------------- użytkownicy i grupy
function useradd(ctx: Ctx, argv: string[]): number {
  const m = ctx.m;
  const { f, v, rest } = flags(argv, ['-d', '-s', '-g', '-G', '-c', '-u', '-p', '-e']);
  const name = rest[0];
  if (!name) {
    ctx.out.push(E('Użycie: useradd [opcje] LOGIN'), E('  -m  utwórz katalog domowy   -d KATALOG  katalog domowy   -s POWŁOKA'), E('  -g GRUPA  grupa podstawowa   -G GRUPY  grupy dodatkowe (oddzielone przecinkami)'));
    return 2;
  }
  if (!/^[a-z_][a-z0-9_-]*$/.test(name)) {
    ctx.out.push(E(`useradd: nieprawidłowa nazwa użytkownika „${name}”`));
    ctx.out.push(H('Podpowiedź: nazwa konta: małe litery, cyfry, „_” i „-”, bez polskich znaków i wielkich liter.'));
    return 3;
  }
  if (findUser(m, name)) {
    ctx.out.push(E(`useradd: użytkownik „${name}” już istnieje`));
    return 9;
  }
  let group = v['-g'];
  if (group && !findGroup(m, group)) {
    ctx.out.push(E(`useradd: grupa „${group}” nie istnieje`));
    return 6;
  }
  const extra = (v['-G'] ?? '').split(',').filter(Boolean);
  for (const g of extra)
    if (!findGroup(m, g)) {
      ctx.out.push(E(`useradd: grupa „${g}” nie istnieje`));
      return 6;
    }
  const uid = v['-u'] ? Number(v['-u']) : nextUid(m);
  if (!group) {
    group = name;
    if (!findGroup(m, name)) m.groups.push({ name, gid: findUser(m, name) ? nextGid(m) : Math.max(uid, nextGid(m)), members: [] });
  }
  const home = v['-d'] ?? `/home/${name}`;
  m.users.push({ name, uid, group, home, shell: v['-s'] ?? (m.distro === 'debian' ? '/bin/sh' : '/bin/sh'), pw: v['-p'] ? 'set' : 'none', comment: v['-c'] ?? '' });
  for (const g of extra) findGroup(m, g)!.members.push(name);
  if (f.has('-m') || f.has('--create-home')) {
    if (!getNode(m, parentOf(home))) mkdirP(m, parentOf(home));
    if (!getNode(m, home)) putNode(m, home, dir(name, group, 0o750));
    putNode(m, `${home}/.bashrc`, file('# ~/.bashrc\n', name, group));
  } else if (!f.has('-M')) ctx.out.push(H(`Podpowiedź: bez opcji -m katalog domowy ${home} NIE został utworzony.`));
  if (!v['-s']) ctx.out.push(H('Podpowiedź: domyślna powłoka useradd to /bin/sh — dla pełnej powłoki dodaj -s /bin/bash.'));
  return 0;
}

function usermod(ctx: Ctx, argv: string[]): number {
  const m = ctx.m;
  const { f, v, rest } = flags(argv, ['-d', '-s', '-g', '-G', '-c', '-l', '-u', '-e']);
  const u = findUser(m, rest[0] ?? '');
  if (!u) {
    ctx.out.push(E(`usermod: użytkownik „${rest[0] ?? ''}” nie istnieje`));
    return 6;
  }
  if (v['-g']) {
    if (!findGroup(m, v['-g'])) {
      ctx.out.push(E(`usermod: grupa „${v['-g']}” nie istnieje`));
      return 6;
    }
    u.group = v['-g'];
  }
  if (v['-G'] !== undefined) {
    const gs = v['-G'].split(',').filter(Boolean);
    for (const g of gs)
      if (!findGroup(m, g)) {
        ctx.out.push(E(`usermod: grupa „${g}” nie istnieje`));
        return 6;
      }
    if (!f.has('-a')) {
      for (const g of m.groups) g.members = g.members.filter((x) => x !== u.name);
      if (userGroups(m, u.name).length > 1 || gs.length) ctx.out.push(H('Podpowiedź: -G bez -a ZASTĘPUJE listę grup dodatkowych. Aby dopisać grupę, użyj usermod -aG grupa użytkownik.'));
    }
    for (const g of gs) {
      const gr = findGroup(m, g)!;
      if (!gr.members.includes(u.name)) gr.members.push(u.name);
    }
  } else if (f.has('-a')) {
    ctx.out.push(E('usermod: opcja -a może być użyta tylko z -G'));
    return 2;
  }
  if (v['-s']) u.shell = v['-s'];
  if (v['-c'] !== undefined) u.comment = v['-c'];
  if (v['-d']) {
    if (f.has('-m') && getNode(m, u.home)) {
      const n = getNode(m, u.home)!;
      removeNode(m, u.home);
      putNode(m, v['-d'], n);
    }
    u.home = v['-d'];
  }
  if (f.has('-L')) u.pw = 'locked';
  if (f.has('-U') && u.pw === 'locked') u.pw = 'set';
  if (v['-l']) {
    for (const g of m.groups) g.members = g.members.map((x) => (x === u.name ? v['-l'] : x));
    u.name = v['-l'];
  }
  return 0;
}

// ---------------------------------------------------------------- pomoc
export const MAN: Record<string, string> = {
  ls: 'ls [-l] [-a] [ścieżka] — lista plików; -l: format długi (uprawnienia, właściciel, grupa, rozmiar)',
  cd: 'cd [katalog] — zmiana katalogu bieżącego (~ = katalog domowy, .. = nadrzędny)',
  mkdir: 'mkdir [-p] katalog… — tworzy katalogi; -p tworzy także brakujące katalogi nadrzędne',
  chmod: 'chmod [-R] tryb plik… — zmiana uprawnień: liczbowo (np. 750) lub symbolicznie (u+x, g-w, o=r, a+rx)',
  chown: 'chown [-R] właściciel[:grupa] plik… — zmiana właściciela i grupy',
  useradd: 'useradd [-m] [-d dom] [-s powłoka] [-g grupa] [-G grupy] login — dodaje konto',
  usermod: 'usermod [-aG grupy] [-g grupa] [-s powłoka] [-d dom] [-L|-U] login — modyfikuje konto',
  userdel: 'userdel [-r] login — usuwa konto (-r także katalog domowy)',
  groupadd: 'groupadd [-g GID] grupa — tworzy grupę',
  passwd: 'passwd [login] — ustawia hasło (pyta dwukrotnie); -l blokuje, -u odblokowuje',
  ip: 'ip a | ip addr add CIDR dev IF | ip link set IF up|down | ip r | ip route add default via BRAMA',
  netplan: 'netplan apply — zastosowanie konfiguracji z /etc/netplan/*.yaml (Ubuntu)',
  systemctl: 'systemctl start|stop|restart|status|enable|disable usługa',
  tar: 'tar -cvf arch.tar pliki | tar -czvf arch.tar.gz katalog | tar -xvf arch.tar [-C katalog] | tar -tvf arch.tar',
  lsblk: 'lsblk — drzewo urządzeń blokowych (dyski, partycje, punkty montowania)',
  df: 'df [-h] — zajętość zamontowanych systemów plików (-h: jednostki czytelne)',
  free: 'free [-h|-m] — pamięć RAM i swap',
  lscpu: 'lscpu — informacje o procesorze (model, rdzenie, wątki, pamięć podręczna)',
  lshw: 'lshw [-short] [-C klasa] — lista sprzętu (uruchamiaj jako root)',
  dmidecode: 'dmidecode -t memory|processor|baseboard|bios|system — dane z tabel DMI/SMBIOS',
  fdisk: 'fdisk -l — lista dysków i partycji',
  mount: 'mount [urządzenie katalog] — montowanie systemu plików; bez argumentów: lista',
  'mkfs.ext4': 'mkfs.ext4 /dev/sdX1 — tworzy system plików ext4 na partycji',
  apt: 'apt update | apt install pakiet | apt remove pakiet',
};

const HELP = [
  'Dostępne polecenia (symulacja bash, użytkownik root):',
  '  pliki:      ls cd pwd mkdir rmdir touch rm cp mv cat echo head tail grep wc nano tree stat',
  '  uprawnienia: chmod chown chgrp',
  '  konta:      useradd adduser usermod userdel passwd chpasswd groupadd groupdel gpasswd id groups whoami getent',
  '  sieć:       ip ping hostname hostnamectl netplan ifconfig (net-tools)',
  '  usługi:     systemctl service apt journalctl',
  '  sprzęt:     lscpu lshw dmidecode free lsblk df fdisk mount umount mkfs.ext4 uname',
  '  archiwa:    tar',
  '  inne:       clear history man <polecenie>',
  'Pliki konfiguracyjne: /etc/netplan/*.yaml, /etc/network/interfaces, /etc/dhcp/dhcpd.conf, /etc/default/isc-dhcp-server',
];

// ---------------------------------------------------------------- dispatcher
function runCommand(ctx: Ctx, argvIn: string[]): number {
  const m = ctx.m;
  let argv = argvIn;
  if (argv[0] === 'sudo') argv = argv.slice(1);
  if (!argv.length) return 0;
  const [cmd, ...a] = argv;
  const out = (s: string) => ctx.out.push(O(s));
  const err = (s: string) => ctx.out.push(E(s));
  const hint = (s: string) => ctx.out.push(H(s));
  const need = (p: string | undefined, c: string) => {
    if (!p) err(`${c}: brakujący operand`);
    return !!p;
  };
  switch (cmd) {
    case 'help':
      HELP.forEach(out);
      return 0;
    case 'man': {
      const t = MAN[a[0] ?? ''];
      if (!t) {
        err(`Brak strony podręcznika dla ${a[0] ?? ''}`);
        return 16;
      }
      out(t);
      return 0;
    }
    case 'clear':
      ctx.clear = true;
      return 0;
    case 'history':
      m.history.forEach((h, i) => out(`${String(i + 1).padStart(5)}  ${h}`));
      return 0;
    case 'pwd':
      out(m.cwd);
      return 0;
    case 'whoami':
      out('root');
      return 0;
    case 'cd': {
      const p = P(ctx, a[0] ?? '~');
      const n = getNode(m, p);
      if (!n) return err(`bash: cd: ${a[0]}: Nie ma takiego pliku ani katalogu`), 1;
      if (n.t !== 'd') return err(`bash: cd: ${a[0]}: To nie jest katalog`), 1;
      m.cwd = p;
      return 0;
    }
    case 'ls':
    case 'll':
    case 'dir': {
      const { f, rest } = flags(a);
      const long = f.has('-l') || cmd === 'll';
      const all = f.has('-a') || cmd === 'll';
      const targets = rest.length ? rest : ['.'];
      let code = 0;
      for (const t of targets) {
        const p = P(ctx, t);
        const n = getNode(m, p);
        if (!n) {
          err(`ls: nie można uzyskać dostępu do '${t}': Nie ma takiego pliku ani katalogu`);
          code = 2;
          continue;
        }
        if (targets.length > 1 && n.t === 'd') out(`${t}:`);
        if (n.t === 'f' || f.has('-d')) {
          out(long ? lsLine(t, n) : t);
          continue;
        }
        const names = Object.keys(n.kids!).filter((k) => all || !k.startsWith('.')).sort((x, y) => x.localeCompare(y));
        if (long) {
          out(`razem ${names.length * 4}`);
          if (all) {
            out(lsLine('.', n));
            out(lsLine('..', getNode(m, parentOf(p))!));
          }
          names.forEach((k) => out(lsLine(k, n.kids![k])));
        } else if (names.length) out(names.map((k) => (n.kids![k].t === 'd' ? k + '/' : k)).join('  '));
      }
      return code;
    }
    case 'tree': {
      const p = P(ctx, a[0] ?? '.');
      const n = getNode(m, p);
      if (!n) return err(`${a[0]} [error opening dir]`), 2;
      out(a[0] ?? '.');
      const rec = (x: FNode, pre: string) => {
        const ks = Object.keys(x.kids ?? {}).sort();
        ks.forEach((k, i) => {
          const last = i === ks.length - 1;
          out(`${pre}${last ? '└── ' : '├── '}${k}`);
          if (x.kids![k].t === 'd') rec(x.kids![k], pre + (last ? '    ' : '│   '));
        });
      };
      rec(n, '');
      return 0;
    }
    case 'stat': {
      const n = getNode(m, P(ctx, a[0] ?? ''));
      if (!n) return err(`stat: nie można wykonać stat '${a[0] ?? ''}': Nie ma takiego pliku ani katalogu`), 1;
      out(`  Plik: ${a[0]}`);
      out(`Dostęp: (${(n.mode & 0o7777).toString(8).padStart(4, '0')}/${modeStr(n)})  Uid: ( ${findUser(m, n.owner)?.uid ?? '?'}/ ${n.owner})   Gid: ( ${findGroup(m, n.group)?.gid ?? '?'}/ ${n.group})`);
      return 0;
    }
    case 'mkdir': {
      const { f, rest } = flags(a, ['-m']);
      if (!need(rest[0], 'mkdir')) return 1;
      let code = 0;
      for (const d of rest) {
        const p = P(ctx, d);
        if (getNode(m, p)) {
          if (!f.has('-p')) {
            err(`mkdir: nie można utworzyć katalogu '${d}': Plik istnieje`);
            code = 1;
          }
          continue;
        }
        if (f.has('-p')) mkdirP(m, p);
        else if (!putNode(m, p, dir())) {
          err(`mkdir: nie można utworzyć katalogu '${d}': Nie ma takiego pliku ani katalogu`);
          hint('Podpowiedź: katalog nadrzędny nie istnieje — użyj mkdir -p, aby utworzyć całą ścieżkę.');
          code = 1;
        }
      }
      return code;
    }
    case 'rmdir': {
      for (const d of a) {
        const n = getNode(m, P(ctx, d));
        if (!n) return err(`rmdir: nie udało się usunąć '${d}': Nie ma takiego pliku ani katalogu`), 1;
        if (Object.keys(n.kids ?? {}).length) return err(`rmdir: nie udało się usunąć '${d}': Katalog nie jest pusty`), 1;
        removeNode(m, P(ctx, d));
      }
      return 0;
    }
    case 'touch': {
      if (!need(a[0], 'touch')) return 1;
      for (const x of a) {
        const p = P(ctx, x);
        const n = getNode(m, p);
        if (n) n.mtime = stamp();
        else if (!putNode(m, p, file())) return err(`touch: nie można wykonać touch '${x}': Nie ma takiego pliku ani katalogu`), 1;
      }
      return 0;
    }
    case 'rm': {
      const { f, rest } = flags(a);
      if (!need(rest[0], 'rm')) return 1;
      for (const x of rest) {
        const p = P(ctx, x);
        const n = getNode(m, p);
        if (!n) {
          if (!f.has('-f')) return err(`rm: nie można usunąć '${x}': Nie ma takiego pliku ani katalogu`), 1;
          continue;
        }
        if (p === '/') return err("rm: niebezpieczne działanie rekurencyjne na '/'"), 1;
        if (n.t === 'd' && !f.has('-r') && !f.has('-R')) return err(`rm: nie można usunąć '${x}': Jest katalogiem`), 1;
        removeNode(m, p);
      }
      return 0;
    }
    case 'cp':
    case 'mv': {
      const { f, rest } = flags(a);
      if (rest.length < 2) return err(`${cmd}: brakujący operand pliku docelowego`), 1;
      const dst = P(ctx, rest[rest.length - 1]);
      const dn = getNode(m, dst);
      for (const s of rest.slice(0, -1)) {
        const sp = P(ctx, s);
        const n = getNode(m, sp);
        if (!n) return err(`${cmd}: nie można wykonać stat '${s}': Nie ma takiego pliku ani katalogu`), 1;
        if (n.t === 'd' && cmd === 'cp' && !f.has('-r') && !f.has('-R') && !f.has('-a')) return err(`cp: pominięto katalog '${s}' (użyj -r)`), 1;
        const target = dn?.t === 'd' ? `${dst === '/' ? '' : dst}/${baseName(sp)}` : dst;
        if (!putNode(m, target, structuredClone(n))) return err(`${cmd}: nie można utworzyć '${rest[rest.length - 1]}': Nie ma takiego pliku ani katalogu`), 1;
        if (cmd === 'mv') removeNode(m, sp);
      }
      return 0;
    }
    case 'cat':
    case 'less':
    case 'more': {
      if (!a.length && ctx.stdin) {
        ctx.stdin.forEach(out);
        return 0;
      }
      for (const x of a) {
        const p = P(ctx, x);
        const n = getNode(m, p);
        if (!n) return err(`cat: ${x}: Nie ma takiego pliku ani katalogu`), 1;
        if (n.t === 'd') return err(`cat: ${x}: Jest katalogiem`), 1;
        if (p === '/etc/shadow' || (n.content ?? '').startsWith('TAR')) {
          if ((n.content ?? '').startsWith('TAR')) return err(`cat: ${x}: plik binarny (archiwum) — użyj tar -tvf`), 1;
        }
        (readFile(m, p) ?? '').replace(/\n$/, '').split('\n').forEach(out);
      }
      return 0;
    }
    case 'echo': {
      const e = a[0] === '-e' || a[0] === '-n';
      const s = (e ? a.slice(1) : a).join(' ');
      (a[0] === '-e' ? s.replace(/\\n/g, '\n').replace(/\\t/g, '\t') : s).split('\n').forEach(out);
      return 0;
    }
    case 'head':
    case 'tail': {
      const { v, rest } = flags(a, ['-n']);
      const n = Number(v['-n'] ?? 10);
      const src = rest[0] ? (readFile(m, P(ctx, rest[0])) ?? '').replace(/\n$/, '').split('\n') : (ctx.stdin ?? []);
      (cmd === 'head' ? src.slice(0, n) : src.slice(-n)).forEach(out);
      return 0;
    }
    case 'grep': {
      const { f, rest } = flags(a);
      const [pat, fileArg] = rest;
      if (!pat) return err('Użycie: grep [OPCJA]… WZORZEC [PLIK]…'), 2;
      const src = fileArg ? (readFile(m, P(ctx, fileArg)) ?? '').split('\n') : (ctx.stdin ?? []);
      let re: RegExp;
      try {
        re = new RegExp(pat, f.has('-i') ? 'i' : '');
      } catch {
        re = new RegExp(pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      }
      const hits = src.map((l, i) => ({ l, i })).filter(({ l }) => re.test(l) !== f.has('-v'));
      if (f.has('-c')) out(String(hits.length));
      else hits.forEach(({ l, i }) => out(f.has('-n') ? `${i + 1}:${l}` : l));
      return hits.length ? 0 : 1;
    }
    case 'wc': {
      const src = a.find((x) => !x.startsWith('-')) ? (readFile(m, P(ctx, a.find((x) => !x.startsWith('-'))!)) ?? '').replace(/\n$/, '').split('\n') : (ctx.stdin ?? []);
      out(a.includes('-l') ? String(src.length) : `${src.length} ${src.join(' ').split(/\s+/).filter(Boolean).length} ${src.join('\n').length + 1}`);
      return 0;
    }
    case 'sort':
      (ctx.stdin ?? (readFile(m, P(ctx, a[0] ?? '')) ?? '').split('\n')).slice().sort().forEach(out);
      return 0;
    case 'nano':
    case 'vi':
    case 'vim':
    case 'mcedit': {
      if (!a[0]) return err(`${cmd}: podaj nazwę pliku`), 1;
      const p = P(ctx, a[0]);
      if (getNode(m, p)?.t === 'd') return err(`${a[0]} jest katalogiem`), 1;
      if (!getNode(m, parentOf(p))) return err(`[ Katalog '${parentOf(p)}' nie istnieje ]`), 1;
      ctx.edit = p;
      return 0;
    }
    case 'chmod': {
      const { f, rest } = flags(a.filter((x) => !/^[-+=][rwxXst]+$/.test(x) || x.startsWith('-R')));
      const specArg = a.find((x) => /^[ugoa]*[+\-=][rwxXst]*(,[ugoa]*[+\-=][rwxXst]*)*$/.test(x) || /^[0-7]{3,4}$/.test(x));
      const files = rest.filter((x) => x !== specArg);
      if (!specArg || !files.length) return err('chmod: brakujący operand'), hint('Przykład: chmod 750 /srv/dane  lub  chmod u+x skrypt.sh'), 1;
      for (const x of files) {
        const p = P(ctx, x);
        const n = getNode(m, p);
        if (!n) return err(`chmod: nie można uzyskać dostępu do '${x}': Nie ma takiego pliku ani katalogu`), 1;
        const apply = (node: FNode) => {
          const nm = applyChmod(node.mode, specArg, node.t === 'd');
          if (nm !== null) node.mode = nm;
          return nm;
        };
        if (apply(n) === null) return err(`chmod: niepoprawny tryb: '${specArg}'`), 1;
        if (f.has('-R')) walk(n, p, (_, c) => apply(c));
      }
      const final = getNode(m, P(ctx, files[0]))!;
      hint(explainMode(final.mode & 0o7777) + ` → ${modeStr(final)}`);
      return 0;
    }
    case 'chown':
    case 'chgrp': {
      const { f, rest } = flags(a);
      const [spec, ...files] = rest;
      if (!spec || !files.length) return err(`${cmd}: brakujący operand`), 1;
      let owner: string | undefined, group: string | undefined;
      if (cmd === 'chgrp') group = spec;
      else [owner, group] = spec.includes(':') ? spec.split(':') : spec.includes('.') ? spec.split('.') : [spec, undefined];
      if (owner && !findUser(m, owner)) return err(`chown: nieprawidłowy użytkownik: '${spec}'`), 1;
      if (group && !findGroup(m, group)) return err(`${cmd}: nieprawidłowa grupa: '${group}'`), 1;
      for (const x of files) {
        const p = P(ctx, x);
        const n = getNode(m, p);
        if (!n) return err(`${cmd}: nie można uzyskać dostępu do '${x}': Nie ma takiego pliku ani katalogu`), 1;
        const ap = (c: FNode) => {
          if (owner) c.owner = owner;
          if (group) c.group = group;
          else if (owner && spec.endsWith(':')) c.group = findUser(m, owner)!.group;
        };
        ap(n);
        if (f.has('-R')) walk(n, p, (_, c) => ap(c));
      }
      return 0;
    }
    case 'id': {
      const n = a[0] ?? 'root';
      const u = findUser(m, n);
      if (!u) return err(`id: '${n}': nie ma takiego użytkownika`), 1;
      const gs = userGroups(m, n).map((g) => `${findGroup(m, g)?.gid}(${g})`);
      out(`uid=${u.uid}(${u.name}) gid=${findGroup(m, u.group)?.gid}(${u.group}) grupy=${gs.join(',')}`);
      return 0;
    }
    case 'groups': {
      const n = a[0] ?? 'root';
      if (!findUser(m, n)) return err(`groups: '${n}': nie ma takiego użytkownika`), 1;
      out(`${a[0] ? n + ' : ' : ''}${userGroups(m, n).join(' ')}`);
      return 0;
    }
    case 'getent': {
      const [db, key] = a;
      syncVirtual(m);
      const src = db === 'passwd' ? '/etc/passwd' : db === 'group' ? '/etc/group' : null;
      if (!src) return err(`Nieznana baza danych: ${db}`), 1;
      const lines = (readFile(m, src) ?? '').split('\n').filter((l) => l && (!key || l.startsWith(key + ':')));
      lines.forEach(out);
      return lines.length ? 0 : 2;
    }
    case 'useradd':
      return useradd(ctx, a);
    case 'adduser': {
      const { rest } = flags(a, ['--ingroup', '--home', '--shell', '--gecos']);
      if (rest.length === 2 && findUser(m, rest[0]) && findGroup(m, rest[1])) {
        findGroup(m, rest[1])!.members.push(rest[0]);
        out(`Dodawanie użytkownika „${rest[0]}” do grupy „${rest[1]}” ...`);
        return 0;
      }
      const code = useradd({ ...ctx, out: [] }, ['-m', '-s', '/bin/bash', rest[0] ?? '']);
      if (code) return err(`adduser: nie udało się dodać użytkownika ${rest[0] ?? ''}`), code;
      out(`Dodawanie użytkownika „${rest[0]}” ...`, );
      out(`Dodawanie nowej grupy „${rest[0]}” ...`);
      out(`Tworzenie katalogu domowego „/home/${rest[0]}” ...`);
      hint('W prawdziwym systemie adduser zapyta teraz o hasło i dane — w symulatorze ustaw hasło poleceniem passwd.');
      return 0;
    }
    case 'usermod':
      return usermod(ctx, a);
    case 'userdel': {
      const { f, rest } = flags(a);
      const u = findUser(m, rest[0] ?? '');
      if (!u) return err(`userdel: użytkownik „${rest[0] ?? ''}” nie istnieje`), 6;
      m.users = m.users.filter((x) => x !== u);
      for (const g of m.groups) g.members = g.members.filter((x) => x !== u.name);
      const own = findGroup(m, u.name);
      if (own && !m.users.some((x) => x.group === own.name)) m.groups = m.groups.filter((g) => g !== own);
      if (f.has('-r')) removeNode(m, u.home);
      return 0;
    }
    case 'groupadd': {
      const { v, rest } = flags(a, ['-g']);
      if (!rest[0]) return err('Użycie: groupadd [opcje] GRUPA'), 2;
      if (findGroup(m, rest[0])) return err(`groupadd: grupa „${rest[0]}” już istnieje`), 9;
      if (!/^[a-z_][a-z0-9_-]*$/.test(rest[0])) return err(`groupadd: „${rest[0]}” nie jest poprawną nazwą grupy`), 3;
      m.groups.push({ name: rest[0], gid: v['-g'] ? Number(v['-g']) : nextGid(m), members: [] });
      return 0;
    }
    case 'groupdel': {
      if (!findGroup(m, a[0] ?? '')) return err(`groupdel: grupa „${a[0] ?? ''}” nie istnieje`), 6;
      if (m.users.some((u) => u.group === a[0])) return err(`groupdel: nie można usunąć podstawowej grupy użytkownika`), 8;
      m.groups = m.groups.filter((g) => g.name !== a[0]);
      return 0;
    }
    case 'gpasswd': {
      const { v, rest } = flags(a, ['-a', '-d']);
      const g = findGroup(m, rest[0] ?? '');
      const user = v['-a'] ?? v['-d'];
      if (!g || !user || !findUser(m, user)) return err('Użycie: gpasswd -a UŻYTKOWNIK GRUPA | gpasswd -d UŻYTKOWNIK GRUPA'), 2;
      if (v['-a']) {
        if (!g.members.includes(user)) g.members.push(user);
        out(`Dodawanie użytkownika ${user} do grupy ${g.name}`);
      } else {
        g.members = g.members.filter((x) => x !== user);
        out(`Usuwanie użytkownika ${user} z grupy ${g.name}`);
      }
      return 0;
    }
    case 'passwd': {
      const { f, rest } = flags(a);
      const n = rest[0] ?? 'root';
      const u = findUser(m, n);
      if (!u) return err(`passwd: użytkownik „${n}” nie istnieje`), 1;
      if (f.has('-l')) return (u.pw = 'locked'), out(`passwd: zmieniono informację o haśle.`), 0;
      if (f.has('-u')) return (u.pw = 'set'), out(`passwd: zmieniono informację o haśle.`), 0;
      if (f.has('-d')) return (u.pw = 'none'), out(`passwd: zmieniono informację o haśle.`), 0;
      if (f.has('-S')) return out(`${n} ${u.pw === 'set' ? 'P' : u.pw === 'locked' ? 'L' : 'NP'} 18.12.2026 0 99999 7 -1`), 0;
      out('Nowe hasło:');
      m.pending = { kind: 'passwd', user: n, step: 1 };
      ctx.secret = true;
      return 0;
    }
    case 'chpasswd': {
      for (const l of ctx.stdin ?? []) {
        const [n, p] = l.split(':');
        const u = findUser(m, n);
        if (!u) return err(`chpasswd: (użytkownik ${n}) nie istnieje`), 1;
        if (p) u.pw = 'set';
      }
      return 0;
    }
    case 'hostname':
      if (a[0]) m.hostname = a[0];
      else out(m.hostname);
      return 0;
    case 'hostnamectl':
      if (a[0] === 'set-hostname' && a[1]) {
        m.hostname = a[1];
        return 0;
      }
      out(` Static hostname: ${m.hostname}`, );
      out(`Operating System: ${m.distro === 'ubuntu' ? 'Ubuntu 24.04 LTS' : 'Debian GNU/Linux 12 (bookworm)'}`);
      out(`          Kernel: Linux 6.8.0-31-generic`);
      out(`    Architecture: x86-64`);
      return 0;
    case 'uname':
      out(a.includes('-a') ? `Linux ${m.hostname} 6.8.0-31-generic #31-Ubuntu SMP PREEMPT_DYNAMIC x86_64 x86_64 x86_64 GNU/Linux` : a.includes('-r') ? '6.8.0-31-generic' : 'Linux');
      return 0;
    case 'date':
      out(new Date().toLocaleString('pl-PL'));
      return 0;
    case 'ip':
      return ipCmd(ctx, a);
    case 'ifconfig':
      if (!m.packages.includes('net-tools')) return err("Command 'ifconfig' not found, but can be installed with:"), err('apt install net-tools'), hint('Współczesny odpowiednik: ip a'), 127;
      for (const i of m.ifaces) {
        out(`${i.name}: flags=${i.up ? '4163<UP,BROADCAST,RUNNING,MULTICAST>' : '4098<BROADCAST,MULTICAST>'}  mtu 1500`);
        for (const x of i.addrs) {
          const { mask } = cidrNet(x);
          out(`        inet ${x.split('/')[0]}  netmask ${ipToStr(mask)}`);
        }
        out(`        ether ${i.mac}`);
      }
      return 0;
    case 'ping':
      return pingCmd(ctx, a);
    case 'netplan': {
      if (m.distro !== 'ubuntu' && !getNode(m, '/etc/netplan')) return err('bash: netplan: nie znaleziono polecenia'), hint('W Debianie sieć konfiguruje się w /etc/network/interfaces i systemctl restart networking.'), 127;
      const sub = a[0];
      if (!['apply', 'try', 'generate', 'get'].includes(sub ?? '')) return err('Użycie: netplan apply | netplan try | netplan generate'), 1;
      const dirn = getNode(m, '/etc/netplan');
      const files = Object.entries(dirn?.kids ?? {})
        .filter(([k, n]) => n.t === 'f' && /\.ya?ml$/.test(k))
        .sort(([x], [y]) => x.localeCompare(y))
        .map(([k, n]) => ({ path: `/etc/netplan/${k}`, content: n.content ?? '' }));
      const r = parseNetplan(files);
      r.warnings.forEach((w) => hint(w));
      if (!r.ok) {
        r.errors.forEach(err);
        return 78;
      }
      for (const [k, n] of Object.entries(dirn?.kids ?? {})) if ((n.mode & 0o077) !== 0 && /\.ya?ml$/.test(k)) hint(`** (generate:1234): WARNING **: Permissions for /etc/netplan/${k} are too open. Netplan configuration should NOT be accessible by others. (chmod 600)`);
      if (sub === 'apply' || sub === 'try') ctx.out.push(...applyIfaceConfigs(m, r.ifaces));
      return 0;
    }
    case 'systemctl':
      return systemctl(ctx, a);
    case 'service': {
      const [svc, action] = a;
      if (!svc || !action) return err('Użycie: service USŁUGA start|stop|restart|status'), 1;
      return systemctl(ctx, [action, svc]);
    }
    case 'journalctl': {
      const unit = a[a.indexOf('-u') + 1] ?? a.find((x) => x.startsWith('-xeu'))?.slice(4);
      const s = unit ? m.services[svcName(unit)] : undefined;
      if (s?.failed) s.failed.forEach((f) => err(`${m.hostname} dhcpd[1234]: ${f}`));
      else out('-- Brak wpisów --');
      return 0;
    }
    case 'apt':
    case 'apt-get':
      return apt(ctx, a);
    case 'lscpu':
      lscpu(m.hw).forEach(out);
      return 0;
    case 'lshw': {
      const { v, f } = flags(a, ['-C', '-class']);
      const cls = v['-C'] ?? v['-class'];
      let lines = lshwShort(m.hw);
      if (cls) lines = lines.filter((l, i) => i < 2 || l.includes(` ${cls === 'cpu' ? 'processor' : cls === 'disk' || cls === 'storage' ? 'disk' : cls === 'net' ? 'network' : cls}`));
      if (!f.has('-short') && !cls) {
        out(`${m.hostname}`);
        out(`    description: Desktop Computer`);
        out(`    product: ${m.hw.board.model}`);
        out(`    vendor: ${m.hw.board.vendor}`);
        out(`  *-cpu`);
        out(`       product: ${m.hw.cpu.model}`);
        out(`       configuration: cores=${m.hw.cpu.cores} enabledcores=${m.hw.cpu.cores} threads=${m.hw.cpu.threads}`);
        out(`  *-memory`);
        out(`       size: ${ramTotal(m.hw)}GiB`);
        out(`  *-display`);
        out(`       product: ${m.hw.gpu.model}`);
        out(`  *-network`);
        out(`       product: ${m.hw.nic.model}`);
        out(`       serial: ${m.hw.nic.mac.toLowerCase()}`);
        hint('Wskazówka: lshw -short daje zwięzłą tabelę, a lshw -C disk tylko dyski.');
        return 0;
      }
      lines.forEach(out);
      return 0;
    }
    case 'dmidecode': {
      const { v } = flags(a, ['-t', '--type']);
      const t = v['-t'] ?? v['--type'];
      if (!t) return out('# dmidecode 3.5'), hint('Użyj: dmidecode -t memory | processor | baseboard | bios | system'), 0;
      dmidecode(m.hw, t).forEach(out);
      return 0;
    }
    case 'free':
      freeH(m.hw, a.includes('-m') ? 'm' : 'h').forEach(out);
      return 0;
    case 'lsblk':
      lsblk(ctx);
      return 0;
    case 'df':
      dfH(ctx, a.includes('-h') || a.includes('-H'));
      return 0;
    case 'fdisk':
      if (!a.includes('-l')) return err('fdisk: w symulatorze dostępne jest tylko fdisk -l (lista partycji)'), 1;
      fdiskL(ctx);
      return 0;
    case 'mkfs.ext4':
    case 'mkfs': {
      const dev = a.filter((x) => !x.startsWith('-') && x !== 'ext4').pop() ?? '';
      const p = allParts(m).find((x) => `/dev/${x.dev}` === dev);
      if (!p) return err(`mke2fs: Brak takiego pliku lub katalogu podczas próby określenia rozmiaru systemu plików ${dev}`), 1;
      if (p.mount) return err(`${dev} jest zamontowany; system plików nie zostanie tu utworzony!`), 1;
      p.fs = cmd === 'mkfs' && a[a.indexOf('-t') + 1] && a.includes('-t') ? (a[a.indexOf('-t') + 1] as 'ext4') : 'ext4';
      out(`mke2fs 1.47.0`);
      out(`Tworzenie systemu plików z ${p.sizeGB * 262144} 4k blokami`);
      out('Zapisywanie tablic i-węzłów: zakończono');
      return 0;
    }
    case 'mount': {
      const rest = a.filter((x) => !x.startsWith('-') && !['ext4', 'vfat', 'ntfs'].includes(x));
      if (!rest.length) {
        for (const p of allParts(m).filter((x) => x.mount)) out(`/dev/${p.dev} on ${p.mount} type ${p.fs} (rw,relatime)`);
        return 0;
      }
      const [dev, target] = rest;
      const p = allParts(m).find((x) => `/dev/${x.dev}` === dev);
      if (!p) return err(`mount: ${target ?? ''}: urządzenie specjalne ${dev} nie istnieje.`), 32;
      if (!target) return err('mount: podaj punkt montowania'), 1;
      const tp = P(ctx, target);
      if (getNode(m, tp)?.t !== 'd') return err(`mount: ${tp}: punkt montowania nie istnieje.`), hint(`Podpowiedź: utwórz katalog: mkdir -p ${tp}`), 32;
      if (!p.fs) return err(`mount: ${tp}: zły typ systemu plików, błędna opcja, uszkodzony superblok na ${dev}.`), hint(`Podpowiedź: partycja nie ma systemu plików — najpierw mkfs.ext4 ${dev}`), 32;
      if (p.mount) return err(`mount: ${tp}: ${dev} jest już zamontowany.`), 32;
      p.mount = tp;
      return 0;
    }
    case 'umount': {
      const t = a[0] ?? '';
      const p = allParts(m).find((x) => `/dev/${x.dev}` === t || x.mount === P(ctx, t));
      if (!p?.mount) return err(`umount: ${t}: nie jest zamontowany.`), 32;
      if (p.mount === '/') return err('umount: /: cel jest zajęty.'), 32;
      p.mount = undefined;
      return 0;
    }
    case 'tar':
      return tarCmd(ctx, a);
    case 'exit':
    case 'logout':
      hint('Terminal symulatora pozostaje otwarty.');
      return 0;
    case 'true':
      return 0;
    case 'false':
      return 1;
    case 'seq': {
      const n = a.map(Number);
      const [lo, hi] = n.length === 1 ? [1, n[0]] : [n[0], n[n.length - 1]];
      const step = n.length === 3 ? n[1] : 1;
      for (let i = lo; step > 0 ? i <= hi : i >= hi; i += step) out(String(i));
      return 0;
    }
  }
  err(`${cmd}: nie znaleziono polecenia`);
  if (cmd === 'ipconfig') hint('W Linuksie konfigurację wyświetla polecenie ip a (lub ifconfig z pakietu net-tools).');
  return 127;
}

/** Plik istnieje w VFS */
export const exists = (m: LinuxMachine, p: string) => !!getNode(m, p);
