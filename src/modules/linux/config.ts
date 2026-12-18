// ===== Parsery plików konfiguracyjnych: netplan (YAML), /etc/network/interfaces, dhcpd.conf =====
import { broadcastOf, networkOf, parseIp, parseMask, prefixToMask } from '../../engine/ip';

// ---------------------------------------------------------------- mini-YAML (podzbiór używany przez netplan)
export type Yaml = string | boolean | number | null | Yaml[] | { [k: string]: Yaml };

export class YamlError extends Error {
  line: number;
  constructor(msg: string, line: number) {
    super(msg);
    this.line = line;
  }
}

interface YLine {
  ind: number;
  text: string;
  no: number;
}

function scalar(s: string): Yaml {
  const t = s.trim();
  if (t === '') return null;
  if (/^["'].*["']$/.test(t)) return t.slice(1, -1);
  if (/^(true|yes)$/i.test(t)) return true;
  if (/^(false|no)$/i.test(t)) return false;
  if (/^-?\d+$/.test(t)) return Number(t);
  if (t.startsWith('[')) {
    if (!t.endsWith(']')) throw new Error('niedomknięty nawias [');
    const inner = t.slice(1, -1).trim();
    return inner ? inner.split(',').map((x) => scalar(x)) : [];
  }
  return t;
}

export function parseYaml(src: string): Yaml {
  const lines: YLine[] = [];
  src.split('\n').forEach((raw, i) => {
    const noComment = raw.replace(/\s+#.*$/, '').replace(/^#.*$/, '');
    if (!noComment.trim()) return;
    if (/^\s*\t/.test(raw)) throw new YamlError('znak tabulacji we wcięciu — YAML dopuszcza tylko spacje', i + 1);
    lines.push({ ind: noComment.length - noComment.trimStart().length, text: noComment.trim(), no: i + 1 });
  });
  let pos = 0;
  const block = (ind: number): Yaml => {
    if (pos >= lines.length) return null;
    if (lines[pos].text.startsWith('- ') || lines[pos].text === '-') {
      const arr: Yaml[] = [];
      while (pos < lines.length && lines[pos].ind === ind && (lines[pos].text.startsWith('- ') || lines[pos].text === '-')) {
        const l = lines[pos];
        const rest = l.text.slice(1).trim();
        if (/^[^:\s"'[]+:(\s|$)/.test(rest)) {
          // element listy będący mapą: „- to: default”
          const itemInd = ind + (l.text.length - rest.length);
          lines[pos] = { ind: itemInd, text: rest, no: l.no };
          arr.push(block(itemInd));
        } else {
          pos++;
          arr.push(scalar(rest));
        }
      }
      if (pos < lines.length && lines[pos].ind > ind) throw new YamlError('nieoczekiwane wcięcie', lines[pos].no);
      return arr;
    }
    const obj: { [k: string]: Yaml } = {};
    while (pos < lines.length && lines[pos].ind === ind) {
      const l = lines[pos];
      const m = /^([^:]+?):(?:\s+(.*))?$/.exec(l.text);
      if (!m) throw new YamlError(`oczekiwano „klucz: wartość” (brak dwukropka lub spacji po nim): „${l.text}”`, l.no);
      if (l.text.startsWith('- ')) throw new YamlError('element listy w miejscu klucza — sprawdź wcięcia', l.no);
      const key = m[1].trim();
      if (key in obj) throw new YamlError(`zduplikowany klucz „${key}”`, l.no);
      pos++;
      if (m[2] !== undefined && m[2].trim() !== '') {
        try {
          obj[key] = scalar(m[2]);
        } catch (e) {
          throw new YamlError((e as Error).message, l.no);
        }
      } else if (pos < lines.length && lines[pos].ind > ind) obj[key] = block(lines[pos].ind);
      else if (pos < lines.length && lines[pos].ind === ind && lines[pos].text.startsWith('- ')) obj[key] = block(ind);
      else obj[key] = null;
    }
    if (pos < lines.length && lines[pos].ind > ind) throw new YamlError('niespójne wcięcie (za dużo spacji)', lines[pos].no);
    return obj;
  };
  const v = block(lines.length ? lines[0].ind : 0);
  if (pos < lines.length) throw new YamlError('niespójne wcięcie (za mało spacji względem poziomu nadrzędnego)', lines[pos].no);
  return v;
}

// ---------------------------------------------------------------- netplan
export interface IfaceCfg {
  name: string;
  dhcp: boolean;
  addrs: string[];
  gateway?: string;
  dns: string[];
  search: string[];
}

export interface NetCfgResult {
  ok: boolean;
  ifaces: IfaceCfg[];
  errors: string[];
  warnings: string[];
}

export const validCidr = (s: string) => {
  const m = /^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/.exec(s.trim());
  return !!m && parseIp(m[1]) !== null && Number(m[2]) <= 32;
};

const asList = (v: Yaml | undefined): string[] => (Array.isArray(v) ? v.map((x) => String(x)) : v === undefined || v === null ? [] : [String(v)]);
const isObj = (v: Yaml | undefined): v is { [k: string]: Yaml } => !!v && typeof v === 'object' && !Array.isArray(v);

export function parseNetplan(files: Array<{ path: string; content: string }>): NetCfgResult {
  const errors: string[] = [], warnings: string[] = [];
  const ifaces: IfaceCfg[] = [];
  for (const f of files) {
    let y: Yaml;
    try {
      y = parseYaml(f.content);
    } catch (e) {
      const ln = e instanceof YamlError ? `:${e.line}` : '';
      errors.push(`${f.path}${ln}: Invalid YAML: ${(e as Error).message}`);
      continue;
    }
    if (!isObj(y) || !isObj(y.network)) {
      errors.push(`${f.path}: brak sekcji „network:” na najwyższym poziomie`);
      continue;
    }
    const net = y.network;
    if (net.version !== undefined && net.version !== 2) errors.push(`${f.path}: network.version musi mieć wartość 2`);
    const eths = net.ethernets;
    if (eths === undefined) continue;
    if (!isObj(eths)) {
      errors.push(`${f.path}: „ethernets” powinno zawierać nazwy interfejsów`);
      continue;
    }
    for (const [name, c] of Object.entries(eths)) {
      const cfg: IfaceCfg = { name, dhcp: false, addrs: [], dns: [], search: [] };
      if (c !== null && !isObj(c)) {
        errors.push(`${f.path}: ${name}: oczekiwano mapy ustawień interfejsu (sprawdź wcięcia)`);
        continue;
      }
      const o = c ?? {};
      for (const k of Object.keys(o))
        if (!['dhcp4', 'dhcp6', 'addresses', 'gateway4', 'routes', 'nameservers', 'optional', 'match', 'set-name', 'mtu'].includes(k)) errors.push(`${f.path}: ${name}: nieznany klucz „${k}”`);
      cfg.dhcp = o.dhcp4 === true;
      if (o.dhcp4 !== undefined && typeof o.dhcp4 !== 'boolean') errors.push(`${f.path}: ${name}: dhcp4 przyjmuje wartość true/false`);
      for (const a of asList(o.addresses)) {
        if (!validCidr(a)) errors.push(`${f.path}: ${name}: nieprawidłowy adres „${a}” — wymagany zapis adres/prefiks, np. 192.168.1.10/24`);
        else cfg.addrs.push(a);
      }
      if (o.gateway4 !== undefined) {
        warnings.push(`${f.path}: ${name}: „gateway4” jest przestarzałe — zalecane routes: - to: default, via: …`);
        if (parseIp(String(o.gateway4)) === null) errors.push(`${f.path}: ${name}: nieprawidłowa brama „${o.gateway4}”`);
        else cfg.gateway = String(o.gateway4);
      }
      if (o.routes !== undefined) {
        if (!Array.isArray(o.routes)) errors.push(`${f.path}: ${name}: „routes” musi być listą`);
        else
          for (const r of o.routes) {
            if (!isObj(r)) {
              errors.push(`${f.path}: ${name}: wpis trasy musi zawierać „to:” i „via:”`);
              continue;
            }
            const to = String(r.to ?? '');
            const via = String(r.via ?? '');
            if (!['default', '0.0.0.0/0'].includes(to)) continue;
            if (parseIp(via) === null) errors.push(`${f.path}: ${name}: nieprawidłowy adres „via: ${via}”`);
            else cfg.gateway = via;
          }
      }
      if (o.nameservers !== undefined) {
        if (!isObj(o.nameservers)) errors.push(`${f.path}: ${name}: „nameservers” musi zawierać „addresses:”`);
        else {
          for (const d of asList(o.nameservers.addresses)) {
            if (parseIp(d) === null) errors.push(`${f.path}: ${name}: nieprawidłowy adres DNS „${d}”`);
            else cfg.dns.push(d);
          }
          cfg.search = asList(o.nameservers.search);
        }
      }
      if (!cfg.dhcp && !cfg.addrs.length) warnings.push(`${f.path}: ${name}: brak dhcp4: true i brak adresów — interfejs nie otrzyma IPv4`);
      ifaces.push(cfg);
    }
  }
  return { ok: !errors.length, ifaces, errors, warnings };
}

// ---------------------------------------------------------------- /etc/network/interfaces (Debian)
export function parseInterfaces(src: string): NetCfgResult {
  const errors: string[] = [], warnings: string[] = [];
  const ifaces: IfaceCfg[] = [];
  let cur: (IfaceCfg & { mask?: string; method?: string }) | null = null;
  const flush = () => {
    if (!cur) return;
    if (cur.method === 'static') {
      if (!cur.addrs.length) errors.push(`iface ${cur.name}: metoda static wymaga opcji „address”`);
      else if (!cur.addrs[0].includes('/')) {
        const pm = parseMask(cur.mask ?? '');
        if (pm === null) errors.push(`iface ${cur.name}: brak maski — podaj „address x.x.x.x/prefiks” lub „netmask”`);
        else {
          let p = 0;
          for (let b = pm; b & 0x80000000; b = (b << 1) >>> 0) p++;
          cur.addrs[0] = `${cur.addrs[0]}/${p}`;
        }
      }
    }
    if (cur.method !== 'loopback') ifaces.push({ name: cur.name, dhcp: cur.dhcp, addrs: cur.addrs, gateway: cur.gateway, dns: cur.dns, search: cur.search });
    cur = null;
  };
  src.split('\n').forEach((raw, i) => {
    const l = raw.replace(/#.*$/, '').trim();
    if (!l) return;
    const [kw, ...a] = l.split(/\s+/);
    if (kw === 'iface') {
      flush();
      const [name, fam, method] = a;
      if (fam !== 'inet' && fam !== 'inet6') errors.push(`linia ${i + 1}: oczekiwano „iface <nazwa> inet <static|dhcp>”`);
      if (!['static', 'dhcp', 'loopback', 'manual'].includes(method ?? '')) errors.push(`linia ${i + 1}: nieznana metoda „${method ?? ''}” (static, dhcp, loopback)`);
      cur = { name, dhcp: method === 'dhcp', addrs: [], dns: [], search: [], method };
    } else if (['auto', 'allow-hotplug', 'source'].includes(kw)) flush();
    else if (!cur) errors.push(`linia ${i + 1}: opcja „${kw}” poza blokiem iface`);
    else if (kw === 'address') {
      const v = a[0] ?? '';
      if (parseIp(v.split('/')[0]) === null || (v.includes('/') && !validCidr(v))) errors.push(`linia ${i + 1}: nieprawidłowy adres „${v}”`);
      else cur.addrs.push(v);
    } else if (kw === 'netmask') cur.mask = a[0];
    else if (kw === 'gateway') {
      if (parseIp(a[0]) === null) errors.push(`linia ${i + 1}: nieprawidłowa brama „${a[0] ?? ''}”`);
      else cur.gateway = a[0];
    } else if (kw === 'dns-nameservers') cur.dns.push(...a.filter((x) => parseIp(x) !== null));
    else if (kw === 'dns-search') cur.search.push(...a);
    else warnings.push(`linia ${i + 1}: opcja „${kw}” zignorowana w symulatorze`);
  });
  flush();
  return { ok: !errors.length, ifaces, errors, warnings };
}

// ---------------------------------------------------------------- dhcpd.conf
export interface DhcpSubnet {
  net: string;
  mask: string;
  range?: [string, string];
  routers?: string;
  dns: string[];
  domain?: string;
  line: number;
}

export interface DhcpdCfg {
  ok: boolean;
  authoritative: boolean;
  subnets: DhcpSubnet[];
  globalDns: string[];
  domain?: string;
  defaultLease?: number;
  maxLease?: number;
  errors: string[];
}

export function parseDhcpd(src: string): DhcpdCfg {
  const out: DhcpdCfg = { ok: true, authoritative: false, subnets: [], globalDns: [], errors: [] };
  const lines = src.split('\n');
  let depth = 0;
  let sub: DhcpSubnet | null = null;
  const err = (n: number, m: string) => out.errors.push(`/etc/dhcp/dhcpd.conf line ${n}: ${m}`);
  lines.forEach((raw, i) => {
    const n = i + 1;
    const l = raw.replace(/#.*$/, '').trim();
    if (!l) return;
    if (l === '}') {
      if (!depth) err(n, 'nadmiarowy nawias „}”');
      depth = Math.max(0, depth - 1);
      if (sub) {
        out.subnets.push(sub);
        sub = null;
      }
      return;
    }
    const sm = /^subnet\s+(\S+)\s+netmask\s+(\S+)\s*\{$/.exec(l);
    if (sm) {
      if (depth) err(n, 'zagnieżdżona deklaracja subnet — brakuje „}” poprzedniej');
      depth++;
      const net = parseIp(sm[1]), mask = parseMask(sm[2]);
      if (net === null || mask === null) err(n, `nieprawidłowy adres lub maska podsieci: ${sm[1]} ${sm[2]}`);
      else if (networkOf(net, mask) !== net) err(n, `${sm[1]} nie jest adresem sieci dla maski ${sm[2]}`);
      sub = { net: sm[1], mask: sm[2], dns: [], line: n };
      return;
    }
    if (/^subnet\b/.test(l)) {
      err(n, 'oczekiwano „subnet <adres> netmask <maska> {”');
      return;
    }
    if (l.endsWith('{')) {
      depth++;
      return;
    }
    if (!l.endsWith(';')) {
      err(n, 'semicolon expected. (brak średnika na końcu linii)');
      return;
    }
    const st = l.slice(0, -1).trim();
    const words = st.split(/\s+/);
    if (st === 'authoritative') {
      out.authoritative = true;
      return;
    }
    if (words[0] === 'range') {
      if (!sub) return err(n, 'range poza deklaracją subnet');
      const [a, b] = words.slice(1);
      if (parseIp(a) === null || parseIp(b) === null) return err(n, `nieprawidłowy zakres: ${words.slice(1).join(' ')}`);
      sub.range = [a, b];
      return;
    }
    if (words[0] === 'default-lease-time') out.defaultLease = Number(words[1]);
    else if (words[0] === 'max-lease-time') out.maxLease = Number(words[1]);
    else if (words[0] === 'option') {
      const opt = words[1];
      const val = st.replace(/^option\s+\S+\s*/, '');
      if (opt === 'routers') {
        if (parseIp(val) === null) return err(n, `option routers: nieprawidłowy adres „${val}”`);
        if (sub) sub.routers = val;
      } else if (opt === 'domain-name-servers') {
        const list = val.split(',').map((x) => x.trim());
        if (sub) sub.dns = list;
        else out.globalDns = list;
      } else if (opt === 'domain-name') {
        const d = val.replace(/^"|"$/g, '');
        if (!/^".*"$/.test(val)) return err(n, 'option domain-name: wartość musi być w cudzysłowie');
        if (sub) sub.domain = d;
        else out.domain = d;
      } else if (opt === 'subnet-mask' || opt === 'broadcast-address') {
        /* akceptowane */
      } else err(n, `nieznana opcja „${opt}”`);
    } else if (!['ddns-update-style', 'log-facility'].includes(words[0])) err(n, `nieznana instrukcja „${words[0]}”`);
  });
  if (depth) out.errors.push('/etc/dhcp/dhcpd.conf: brak zamykającego nawiasu „}”');
  for (const s of out.subnets) {
    if (!s.range) continue;
    const net = parseIp(s.net)!, mask = parseMask(s.mask)!;
    const [a, b] = s.range.map((x) => parseIp(x)!);
    if (networkOf(a, mask) !== net || networkOf(b, mask) !== net || a === net || b === broadcastOf(net, mask)) out.errors.push(`/etc/dhcp/dhcpd.conf line ${s.line}: zakres ${s.range.join(' ')} wykracza poza podsieć ${s.net}/${s.mask}`);
    if (a > b) out.errors.push(`/etc/dhcp/dhcpd.conf line ${s.line}: początek zakresu większy niż koniec`);
  }
  out.ok = !out.errors.length;
  return out;
}

/** Czy adres CIDR interfejsu należy do podsieci */
export function cidrInSubnet(cidr: string, net: string, mask: string): boolean {
  const ip = parseIp(cidr.split('/')[0]);
  const m = parseMask(mask);
  return ip !== null && m !== null && networkOf(ip, m) === parseIp(net);
}

export const cidrNet = (cidr: string) => {
  const [a, p] = cidr.split('/');
  const m = prefixToMask(Number(p));
  const ip = parseIp(a)!;
  return { net: networkOf(ip, m), mask: m, ip, prefix: Number(p) };
};
