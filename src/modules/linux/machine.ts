// ===== Wirtualna maszyna Linux: system plików, użytkownicy, sieć, dyski, usługi (moduł 17) =====
import { generateSpec, type HwSpec } from '../hardware';
import { rngFrom } from '../common';

export interface FNode {
  t: 'd' | 'f';
  mode: number;
  owner: string;
  group: string;
  content?: string;
  kids?: Record<string, FNode>;
  mtime: string;
}

export interface LUser {
  name: string;
  uid: number;
  group: string;
  home: string;
  shell: string;
  /** stan hasła: ustawione / zablokowane / brak */
  pw: 'set' | 'locked' | 'none';
  comment: string;
}

export interface LGroup {
  name: string;
  gid: number;
  members: string[];
}

export interface Iface {
  name: string;
  mac: string;
  up: boolean;
  addrs: string[];
  dhcp: boolean;
}

export interface LRoute {
  dst: string;
  via?: string;
  dev: string;
}

export interface Service {
  installed: boolean;
  active: boolean;
  enabled: boolean;
  /** przyczyna awarii (ostatnie uruchomienie) */
  failed?: string[];
}

export interface Part {
  dev: string;
  sizeGB: number;
  fs: 'ext4' | 'vfat' | 'ntfs' | 'swap' | null;
  mount?: string;
}

export interface VDisk {
  dev: string;
  model: string;
  sizeGB: number;
  parts: Part[];
}

export interface LinuxMachine {
  hostname: string;
  distro: 'ubuntu' | 'debian';
  cwd: string;
  fs: FNode;
  users: LUser[];
  groups: LGroup[];
  ifaces: Iface[];
  routes: LRoute[];
  dns: string[];
  services: Record<string, Service>;
  packages: string[];
  disks: VDisk[];
  hw: HwSpec;
  history: string[];
  /** oczekiwanie na dane (np. passwd pyta o hasło) */
  pending?: { kind: 'passwd'; user: string; step: 1 | 2; first?: string };
}

const MONTHS = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
export function stamp(d = new Date()): string {
  return `${MONTHS[d.getMonth()]} ${String(d.getDate()).padStart(2, ' ')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const dir = (owner = 'root', group = owner, mode = 0o755): FNode => ({ t: 'd', mode, owner, group, kids: {}, mtime: stamp() });
export const file = (content = '', owner = 'root', group = owner, mode = 0o644): FNode => ({ t: 'f', mode, owner, group, content, mtime: stamp() });

// ---------------------------------------------------------------- ścieżki
export function normPath(cwd: string, p: string, home = '/root'): string {
  let s = p.trim();
  if (s === '~' || s.startsWith('~/')) s = home + s.slice(1);
  const abs = s.startsWith('/') ? s : `${cwd}/${s}`;
  const out: string[] = [];
  for (const part of abs.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return '/' + out.join('/');
}

export const parentOf = (p: string) => (p === '/' ? '/' : p.slice(0, p.lastIndexOf('/')) || '/');
export const baseName = (p: string) => p.slice(p.lastIndexOf('/') + 1);

export function getNode(m: LinuxMachine, path: string): FNode | undefined {
  if (path === '/') return m.fs;
  let n: FNode | undefined = m.fs;
  for (const part of path.split('/').filter(Boolean)) {
    if (!n || n.t !== 'd') return undefined;
    n = n.kids![part];
  }
  return n;
}

/** Tworzy węzeł; null gdy katalog nadrzędny nie istnieje */
export function putNode(m: LinuxMachine, path: string, node: FNode): boolean {
  const par = getNode(m, parentOf(path));
  if (!par || par.t !== 'd') return false;
  par.kids![baseName(path)] = node;
  par.mtime = stamp();
  return true;
}

export function removeNode(m: LinuxMachine, path: string): boolean {
  const par = getNode(m, parentOf(path));
  if (!par?.kids?.[baseName(path)]) return false;
  delete par.kids[baseName(path)];
  return true;
}

export function mkdirP(m: LinuxMachine, path: string, owner = 'root', group = owner, mode = 0o755): FNode {
  let cur = '';
  let n = m.fs;
  for (const part of path.split('/').filter(Boolean)) {
    cur += '/' + part;
    if (!n.kids![part]) n.kids![part] = dir(owner, group, mode);
    n = n.kids![part];
  }
  return n;
}

export function writeFile(m: LinuxMachine, path: string, content: string, append = false): string | null {
  const ex = getNode(m, path);
  if (ex?.t === 'd') return `${path}: Jest katalogiem`;
  if (ex) {
    ex.content = append ? (ex.content ?? '') + content : content;
    ex.mtime = stamp();
    applyVirtualWrite(m, path);
    return null;
  }
  if (!putNode(m, path, file(content))) return `${path}: Nie ma takiego pliku ani katalogu`;
  applyVirtualWrite(m, path);
  return null;
}

export const readFile = (m: LinuxMachine, path: string): string | undefined => {
  syncVirtual(m);
  const n = getNode(m, path);
  return n?.t === 'f' ? (n.content ?? '') : undefined;
};

// ---------------------------------------------------------------- pliki wirtualne (/etc/passwd itd.)
export function syncVirtual(m: LinuxMachine) {
  const set = (p: string, c: string, mode = 0o644, group = 'root') => {
    const n = getNode(m, p);
    if (n) n.content = c;
    else putNode(m, p, file(c, 'root', group, mode));
  };
  set('/etc/passwd', m.users.map((u) => `${u.name}:x:${u.uid}:${m.groups.find((g) => g.name === u.group)?.gid ?? u.uid}:${u.comment}:${u.home}:${u.shell}`).join('\n') + '\n');
  set('/etc/group', m.groups.map((g) => `${g.name}:x:${g.gid}:${g.members.join(',')}`).join('\n') + '\n');
  set('/etc/shadow', m.users.map((u) => `${u.name}:${u.pw === 'set' ? '$y$j9T$' + btoa(u.name).slice(0, 8) + '…' : u.pw === 'locked' ? '!$y$j9T$…' : '!'}:19700:0:99999:7:::`).join('\n') + '\n', 0o640, 'shadow');
  set('/etc/hostname', m.hostname + '\n');
  set('/etc/resolv.conf', ['# plik generowany przez systemd-resolved', ...m.dns.map((d) => `nameserver ${d}`)].join('\n') + '\n');
}

function applyVirtualWrite(m: LinuxMachine, path: string) {
  if (path === '/etc/hostname') {
    const h = (getNode(m, path)?.content ?? '').trim().split(/\s+/)[0];
    if (h) m.hostname = h;
  }
}

// ---------------------------------------------------------------- użytkownicy
export const findUser = (m: LinuxMachine, n: string) => m.users.find((u) => u.name === n);
export const findGroup = (m: LinuxMachine, n: string) => m.groups.find((g) => g.name === n);
export const nextUid = (m: LinuxMachine) => Math.max(999, ...m.users.map((u) => u.uid).filter((x) => x < 60000)) + 1;
export const nextGid = (m: LinuxMachine) => Math.max(999, ...m.groups.map((g) => g.gid).filter((x) => x < 60000)) + 1;
export const userGroups = (m: LinuxMachine, n: string) => {
  const u = findUser(m, n);
  return [...new Set([u?.group, ...m.groups.filter((g) => g.members.includes(n)).map((g) => g.name)].filter(Boolean) as string[])];
};

// ---------------------------------------------------------------- konfiguracja startowa
const DEFAULT_NETPLAN = `# Plik konfiguracji sieci (netplan)
network:
  version: 2
  ethernets:
    enp0s3:
      dhcp4: true
`;

const DEFAULT_INTERFACES = `# /etc/network/interfaces
source /etc/network/interfaces.d/*

auto lo
iface lo inet loopback

allow-hotplug enp0s3
iface enp0s3 inet dhcp
`;

export const DEFAULT_DHCPD = `# dhcpd.conf — przykładowa konfiguracja serwera isc-dhcp-server
option domain-name "example.org";
option domain-name-servers ns1.example.org, ns2.example.org;

default-lease-time 600;
max-lease-time 7200;

# Jeśli ten serwer DHCP jest oficjalnym serwerem dla sieci lokalnej,
# odkomentuj dyrektywę authoritative.
#authoritative;

# Przykład deklaracji podsieci:
#subnet 10.5.5.0 netmask 255.255.255.224 {
#  range 10.5.5.26 10.5.5.30;
#  option domain-name-servers ns1.internal.example.org;
#  option routers 10.5.5.1;
#  default-lease-time 600;
#  max-lease-time 7200;
#}
`;

export const DEFAULT_DHCPD_DEFAULTS = `# Domyślne ustawienia isc-dhcp-server
# Na jakich interfejsach serwer DHCP ma obsługiwać żądania?
# Oddziel wiele interfejsów spacjami, np. "eth0 eth1".
INTERFACESv4=""
INTERFACESv6=""
`;

export interface MachineOptions {
  seed?: number;
  distro?: 'ubuntu' | 'debian';
  hostname?: string;
  /** dodatkowy, niesformatowany dysk na dane (/dev/sdX) */
  dataDisk?: boolean;
}

export function createMachine(o: MachineOptions = {}): LinuxMachine {
  const hw = generateSpec(rngFrom(o.seed ?? 1));
  const distro = o.distro ?? 'ubuntu';
  const fs = dir();
  const m: LinuxMachine = {
    hostname: o.hostname ?? 'serwer',
    distro,
    cwd: '/root',
    fs,
    users: [
      { name: 'root', uid: 0, group: 'root', home: '/root', shell: '/bin/bash', pw: 'set', comment: 'root' },
      { name: 'daemon', uid: 1, group: 'daemon', home: '/usr/sbin', shell: '/usr/sbin/nologin', pw: 'none', comment: 'daemon' },
      { name: 'www-data', uid: 33, group: 'www-data', home: '/var/www', shell: '/usr/sbin/nologin', pw: 'none', comment: 'www-data' },
      { name: 'admin', uid: 1000, group: 'admin', home: '/home/admin', shell: '/bin/bash', pw: 'set', comment: 'Administrator' },
    ],
    groups: [
      { name: 'root', gid: 0, members: [] },
      { name: 'daemon', gid: 1, members: [] },
      { name: 'adm', gid: 4, members: ['admin'] },
      { name: 'sudo', gid: 27, members: ['admin'] },
      { name: 'www-data', gid: 33, members: [] },
      { name: 'shadow', gid: 42, members: [] },
      { name: 'users', gid: 100, members: [] },
      { name: 'admin', gid: 1000, members: [] },
    ],
    ifaces: [
      { name: 'lo', mac: '00:00:00:00:00:00', up: true, addrs: ['127.0.0.1/8'], dhcp: false },
      { name: 'enp0s3', mac: '08:00:27:' + hw.nic.mac.slice(9).toLowerCase(), up: true, addrs: ['10.0.2.15/24'], dhcp: true },
    ],
    routes: [
      { dst: 'default', via: '10.0.2.2', dev: 'enp0s3' },
      { dst: '10.0.2.0/24', dev: 'enp0s3' },
    ],
    dns: ['10.0.2.3'],
    services: {
      ssh: { installed: true, active: true, enabled: true },
      cron: { installed: true, active: true, enabled: true },
      networking: { installed: distro === 'debian', active: distro === 'debian', enabled: distro === 'debian' },
      'systemd-networkd': { installed: true, active: distro === 'ubuntu', enabled: distro === 'ubuntu' },
      'isc-dhcp-server': { installed: false, active: false, enabled: false },
      apache2: { installed: false, active: false, enabled: false },
      smbd: { installed: false, active: false, enabled: false },
    },
    packages: ['bash', 'coreutils', 'openssh-server', 'tar', 'nano'],
    disks: [],
    hw,
    history: [],
  };
  for (const d of ['bin', 'boot', 'dev', 'etc', 'home', 'media', 'mnt', 'opt', 'proc', 'srv', 'tmp', 'usr', 'var', 'var/log', 'var/www', 'etc/network', 'etc/default', 'etc/dhcp', 'usr/sbin']) mkdirP(m, '/' + d);
  getNode(m, '/tmp')!.mode = 0o1777;
  m.fs.kids!.root = dir('root', 'root', 0o700);
  m.fs.kids!.home.kids!.admin = dir('admin', 'admin', 0o750);
  putNode(m, '/home/admin/.bashrc', file('# ~/.bashrc\n', 'admin', 'admin'));
  if (distro === 'ubuntu') {
    mkdirP(m, '/etc/netplan');
    putNode(m, '/etc/netplan/50-cloud-init.yaml', file(DEFAULT_NETPLAN, 'root', 'root', 0o600));
  }
  putNode(m, '/etc/network/interfaces', file(DEFAULT_INTERFACES));
  putNode(
    m,
    '/etc/os-release',
    file(distro === 'ubuntu' ? 'PRETTY_NAME="Ubuntu 24.04 LTS"\nNAME="Ubuntu"\nVERSION_ID="24.04"\nID=ubuntu\n' : 'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\nNAME="Debian GNU/Linux"\nVERSION_ID="12"\nID=debian\n'),
  );
  putNode(m, '/etc/fstab', file('# <file system> <mount point> <type> <options> <dump> <pass>\nUUID=7d1c-root  /  ext4  errors=remount-ro  0  1\n'));
  // dyski: systemowy z hw + dysk na dane
  const sys = hw.disks[0];
  const pn = (dev: string, n: number) => `${dev}${dev.startsWith('nvme') ? 'p' : ''}${n}`;
  m.disks.push({ dev: sys.dev, model: sys.model, sizeGB: sys.sizeGB, parts: [{ dev: pn(sys.dev, 1), sizeGB: 1, fs: 'vfat', mount: '/boot/efi' }, { dev: pn(sys.dev, 2), sizeGB: sys.sizeGB - 1, fs: 'ext4', mount: '/' }] });
  if (o.dataDisk !== false) {
    // dysk systemowy to nvme0n1 albo sda — dysk na dane jest zawsze /dev/sdb
    const dev = 'sdb';
    m.disks.push({ dev, model: 'VBOX HARDDISK', sizeGB: 20, parts: [{ dev: `${dev}1`, sizeGB: 20, fs: null }] });
  }
  syncVirtual(m);
  return m;
}

export const cloneMachine = (m: LinuxMachine): LinuxMachine => structuredClone(m);

export function modeStr(n: FNode): string {
  const b = n.mode;
  const tri = (v: number, sp: boolean, ch: string) => `${v & 4 ? 'r' : '-'}${v & 2 ? 'w' : '-'}${sp ? (v & 1 ? ch : ch.toUpperCase()) : v & 1 ? 'x' : '-'}`;
  return (n.t === 'd' ? 'd' : '-') + tri((b >> 6) & 7, !!(b & 0o4000), 's') + tri((b >> 3) & 7, !!(b & 0o2000), 's') + tri(b & 7, !!(b & 0o1000), 't');
}
