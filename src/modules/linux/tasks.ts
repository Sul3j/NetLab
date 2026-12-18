// ===== Zadania Linux: tabela poleceń + scenariusz konfiguracji serwera =====
import { int, pick, shuffle, type ModuleCheck, type Rng } from '../common';
import { cidrInSubnet, parseDhcpd } from './config';
import { cloneMachine, createMachine, findGroup, findUser, getNode, mkdirP, putNode, file, readFile, userGroups, type LinuxMachine } from './machine';
import { exec } from './shell';

// ---------------------------------------------------------------- tabela „wpisz pełne polecenie”
export interface CmdRow {
  id: string;
  text: string;
  /** przykładowe poprawne polecenie */
  example: string;
  /** polecenia „tylko do odczytu” — dopasowanie wzorcem */
  pattern?: RegExp;
  /** polecenia zmieniające system — ocena skutku na kopii maszyny */
  verify?: (m: LinuxMachine, cmd: string) => string | null;
}

interface RowCtx {
  x: number;
  user: string;
  group: string;
  dir: string;
}

const ROWS: Array<(c: RowCtx) => CmdRow> = [
  () => ({ id: 'ipa', text: 'Wyświetl konfigurację adresów IP wszystkich interfejsów sieciowych.', example: 'ip a', pattern: /^(sudo )?(ip (-4 )?(a|addr|address)( show)?|ifconfig( -a)?)$/ }),
  () => ({ id: 'ipr', text: 'Wyświetl tablicę routingu.', example: 'ip route', pattern: /^(sudo )?(ip (r|route|ro)( show)?|route -n|netstat -rn?)$/ }),
  () => ({ id: 'cpu', text: 'Wyświetl informacje o procesorze (model, liczba rdzeni i wątków).', example: 'lscpu', pattern: /^(sudo )?(lscpu|cat \/proc\/cpuinfo|lshw -c (cpu|processor)|dmidecode -t (processor|4))$/i }),
  () => ({ id: 'ram', text: 'Wyświetl ilość pamięci RAM w jednostkach czytelnych dla człowieka.', example: 'free -h', pattern: /^(sudo )?free (-h|--human)$/ }),
  () => ({ id: 'blk', text: 'Wyświetl drzewo urządzeń blokowych (dyski i partycje).', example: 'lsblk', pattern: /^(sudo )?lsblk( -f)?$/ }),
  () => ({ id: 'df', text: 'Wyświetl zajętość zamontowanych systemów plików w formacie czytelnym.', example: 'df -h', pattern: /^(sudo )?df -h$/ }),
  () => ({ id: 'fdisk', text: 'Wyświetl listę wszystkich dysków i ich partycji (tablice partycji).', example: 'fdisk -l', pattern: /^(sudo )?fdisk -l$/ }),
  () => ({ id: 'mem', text: 'Wyświetl informacje o modułach pamięci z tabel DMI (typ, częstotliwość, gniazda).', example: 'dmidecode -t memory', pattern: /^(sudo )?dmidecode (-t|--type) (memory|17)$/ }),
  () => ({ id: 'hw', text: 'Wyświetl skróconą listę sprzętu komputera.', example: 'lshw -short', pattern: /^(sudo )?lshw -short$/ }),
  (c) => ({
    id: 'groupadd',
    text: `Utwórz grupę ${c.group}.`,
    example: `groupadd ${c.group}`,
    verify: (m) => (findGroup(m, c.group) ? null : `grupa ${c.group} nie istnieje`),
  }),
  (c) => ({
    id: 'useradd',
    text: `Utwórz konto ${c.user} z katalogiem domowym /home/${c.user} i powłoką /bin/bash.`,
    example: `useradd -m -s /bin/bash ${c.user}`,
    verify: (m) => {
      const u = findUser(m, c.user);
      if (!u) return `konto ${c.user} nie istnieje`;
      if (getNode(m, `/home/${c.user}`)?.t !== 'd') return 'nie utworzono katalogu domowego (opcja -m)';
      if (u.shell !== '/bin/bash') return `powłoka ${u.shell} zamiast /bin/bash (opcja -s)`;
      return null;
    },
  }),
  (c) => ({
    id: 'usermod',
    text: `Dodaj użytkownika ${c.user} do grupy dodatkowej ${c.group}, nie usuwając go z pozostałych grup.`,
    example: `usermod -aG ${c.group} ${c.user}`,
    verify: (m, cmd) => {
      if (!userGroups(m, c.user).includes(c.group)) return `${c.user} nie należy do grupy ${c.group}`;
      if (!userGroups(m, c.user).includes('uczniowie')) return 'użytkownik został usunięty z innych grup dodatkowych (brak -a)';
      return /usermod/.test(cmd) || /gpasswd -a/.test(cmd) || /adduser/.test(cmd) ? null : 'użyj polecenia usermod';
    },
  }),
  (c) => ({
    id: 'passwd',
    text: `Ustaw hasło dla konta ${c.user} (polecenie interaktywne).`,
    example: `passwd ${c.user}`,
    pattern: new RegExp(`^(sudo )?passwd ${c.user}$`),
  }),
  (c) => ({
    id: 'chmod750',
    text: `Nadaj katalogowi ${c.dir} uprawnienia: właściciel — pełne, grupa — odczyt i wykonywanie, pozostali — brak (zapis liczbowy).`,
    example: `chmod 750 ${c.dir}`,
    verify: (m, cmd) => {
      const n = getNode(m, c.dir);
      if (!n) return `${c.dir} nie istnieje`;
      if ((n.mode & 0o777) !== 0o750) return `uprawnienia ${(n.mode & 0o777).toString(8)} zamiast 750`;
      return /chmod\s+(-R\s+)?0?750\b/.test(cmd) ? null : 'wymagany zapis liczbowy (750)';
    },
  }),
  (c) => ({
    id: 'chmodsym',
    text: `Dodaj prawo wykonywania dla właściciela pliku ${c.dir}/skrypt.sh, nie zmieniając pozostałych uprawnień (zapis symboliczny).`,
    example: `chmod u+x ${c.dir}/skrypt.sh`,
    verify: (m, cmd) => {
      const n = getNode(m, `${c.dir}/skrypt.sh`);
      if (!n) return 'plik nie istnieje';
      if ((n.mode & 0o777) !== 0o744) return `uprawnienia ${(n.mode & 0o777).toString(8)} — oczekiwano 744 (rw-r--r-- + x dla właściciela)`;
      return /chmod\s+u\+x/.test(cmd) ? null : 'wymagany zapis symboliczny (u+x)';
    },
  }),
  (c) => ({
    id: 'chown',
    text: `Zmień właściciela katalogu ${c.dir} na ${c.user}, a grupę na ${c.group} (jednym poleceniem).`,
    example: `chown ${c.user}:${c.group} ${c.dir}`,
    verify: (m, cmd) => {
      const n = getNode(m, c.dir);
      if (!n) return `${c.dir} nie istnieje`;
      if (n.owner !== c.user || n.group !== c.group) return `właściciel ${n.owner}:${n.group}`;
      return /^(sudo )?chown /.test(cmd) ? null : 'użyj jednego polecenia chown';
    },
  }),
  (c) => ({
    id: 'tar',
    text: `Spakuj katalog ${c.dir} do skompresowanego (gzip) archiwum /root/kopia${c.x}.tar.gz.`,
    example: `tar -czvf /root/kopia${c.x}.tar.gz ${c.dir}`,
    verify: (m) => {
      const t = readFile(m, `/root/kopia${c.x}.tar.gz`);
      if (!t) return 'archiwum nie istnieje';
      if (!t.startsWith('TAR+GZ')) return 'archiwum nie jest skompresowane (opcja -z)';
      return t.includes(c.dir.slice(1)) ? null : `archiwum nie zawiera ${c.dir}`;
    },
  }),
  (c) => ({
    id: 'mount',
    text: `Zamontuj partycję /dev/sdb1 (ma system plików ext4) w istniejącym katalogu /mnt/dane${c.x}.`,
    example: `mount /dev/sdb1 /mnt/dane${c.x}`,
    verify: (m) => (m.disks.flatMap((d) => d.parts).find((p) => p.dev === 'sdb1')?.mount === `/mnt/dane${c.x}` ? null : 'partycja nie jest zamontowana we wskazanym katalogu'),
  }),
  () => ({ id: 'restartdhcp', text: 'Uruchom ponownie usługę serwera DHCP (isc-dhcp-server).', example: 'systemctl restart isc-dhcp-server', pattern: /^(sudo )?(systemctl restart isc-dhcp-server(\.service)?|service isc-dhcp-server restart|\/etc\/init\.d\/isc-dhcp-server restart)$/ }),
  () => ({ id: 'netplan', text: 'Zastosuj zmiany zapisane w plikach konfiguracyjnych netplan.', example: 'netplan apply', pattern: /^(sudo )?netplan apply$/ }),
  (c) => ({ id: 'idu', text: `Wyświetl UID, GID i grupy użytkownika ${c.user}.`, example: `id ${c.user}`, pattern: new RegExp(`^(sudo )?id ${c.user}$`) }),
];

export interface CmdTable {
  ctx: RowCtx;
  rows: CmdRow[];
  machine: LinuxMachine;
}

/** Maszyna przygotowana pod tabelę: istnieje grupa uczniowie, katalog, skrypt, partycja sformatowana */
function tableMachine(c: RowCtx): LinuxMachine {
  const m = createMachine({ seed: c.x, hostname: `srv${c.x}` });
  m.groups.push({ name: 'uczniowie', gid: 1500, members: [] });
  mkdirP(m, c.dir);
  putNode(m, `${c.dir}/skrypt.sh`, file('#!/bin/bash\necho test\n', 'root', 'root', 0o644));
  mkdirP(m, `/mnt/dane${c.x}`);
  const sdb = m.disks.flatMap((d) => d.parts).find((p) => p.dev === 'sdb1');
  if (sdb) sdb.fs = 'ext4';
  return m;
}

export function generateCmdTable(r: Rng, n = 8): CmdTable {
  const x = int(r, 1, 20);
  const ctx: RowCtx = { x, user: `uczen${x}`, group: pick(r, ['informatycy', 'sieciowcy', 'technicy']), dir: `/srv/projekt${x}` };
  const all = ROWS.map((f) => f(ctx));
  // kolejność logiczna: najpierw grupa i konto, potem operacje na nich
  const order = ['groupadd', 'useradd', 'usermod', 'passwd', 'chown', 'idu'];
  const required = all.filter((q) => ['groupadd', 'useradd'].includes(q.id));
  const optional = shuffle(r, all.filter((q) => !['groupadd', 'useradd'].includes(q.id))).slice(0, Math.max(0, n - required.length));
  const rows = [...required, ...optional].sort((a, b) => {
    const ia = order.indexOf(a.id), ib = order.indexOf(b.id);
    return (ia < 0 ? 50 : ia) - (ib < 0 ? 50 : ib);
  });
  return { ctx, rows, machine: tableMachine(ctx) };
}

export interface RowResult {
  ok: boolean;
  detail?: string;
  output: string[];
}

/** Ocena: polecenia wykonywane po kolei na kopii maszyny (wiersze zależą od poprzednich) */
export function gradeCmdTable(t: CmdTable, answers: string[]): RowResult[] {
  const m = cloneMachine(t.machine);
  // użytkownik wymagany przez zadanie usermod należy już do grupy „uczniowie”
  return t.rows.map((row, i) => {
    const cmd = (answers[i] ?? '').trim().replace(/\s+/g, ' ');
    if (!cmd) return { ok: false, detail: 'brak odpowiedzi', output: [] };
    if (row.id === 'usermod' && findUser(m, t.ctx.user) && !findGroup(m, 'uczniowie')!.members.includes(t.ctx.user)) findGroup(m, 'uczniowie')!.members.push(t.ctx.user);
    if (row.pattern) {
      const ok = row.pattern.test(cmd);
      const res = exec(m, cmd);
      m.pending = undefined;
      return { ok, detail: ok ? undefined : `oczekiwano np.: ${row.example}`, output: res.lines.map((l) => l.text) };
    }
    const res = exec(m, cmd);
    m.pending = undefined;
    const why = row.verify!(m, cmd);
    return { ok: !why, detail: why ? `${why} (np.: ${row.example})` : undefined, output: res.lines.map((l) => l.text) };
  });
}

// ---------------------------------------------------------------- scenariusz: konfiguracja serwera
export interface LinuxScenario {
  x: number;
  distro: 'ubuntu' | 'debian';
  steps: string[];
  machine: LinuxMachine;
  check: (m: LinuxMachine) => ModuleCheck[];
}

export function generateScenario(r: Rng): LinuxScenario {
  const x = int(r, 1, 20);
  const distro = pick(r, ['ubuntu', 'ubuntu', 'debian'] as const);
  const net = `192.168.${x}`;
  const ip = `${net}.10`;
  const grp = pick(r, ['uczniowie', 'klasa3', 'informatycy']);
  const users = [`uczen${x}a`, `uczen${x}b`];
  const machine = createMachine({ seed: x * 7, distro, hostname: 'localhost' });
  const cfgFile = distro === 'ubuntu' ? '/etc/netplan/50-cloud-init.yaml' : '/etc/network/interfaces';
  const steps = [
    `Ustaw nazwę hosta na serwer${x}.`,
    distro === 'ubuntu'
      ? `Skonfiguruj interfejs enp0s3 statycznie w ${cfgFile}: ${ip}/24, brama ${net}.1, DNS 1.1.1.1. Zastosuj zmiany (netplan apply).`
      : `Skonfiguruj interfejs enp0s3 statycznie w ${cfgFile}: ${ip}/24, brama ${net}.1, DNS 1.1.1.1. Zastosuj zmiany (systemctl restart networking).`,
    `Utwórz grupę ${grp} oraz konta ${users.join(' i ')} (z katalogami domowymi, powłoka /bin/bash), należące do grupy dodatkowej ${grp}. Ustaw im hasła.`,
    `Utwórz katalog /srv/dane, właściciel root, grupa ${grp}, uprawnienia: właściciel i grupa pełne, inni brak.`,
    `Zainstaluj i skonfiguruj isc-dhcp-server: podsieć ${net}.0/24, zakres ${net}.100–${net}.150, brama ${net}.1, DNS 1.1.1.1, serwer autorytatywny, nasłuch na enp0s3. Usługa ma działać.`,
    `Utwórz kopię konfiguracji: archiwum /root/konfig.tar.gz zawierające katalog /etc/dhcp.`,
  ];
  const check = (m: LinuxMachine): ModuleCheck[] => {
    const i = m.ifaces.find((q) => q.name === 'enp0s3');
    const def = m.routes.find((q) => q.dst === 'default');
    const cfgPersist = readFile(m, cfgFile) ?? '';
    const g = findGroup(m, grp);
    const d = getNode(m, '/srv/dane');
    const dh = parseDhcpd(readFile(m, '/etc/dhcp/dhcpd.conf') ?? '');
    const sub = dh.subnets.find((s) => s.net === `${net}.0`);
    const ifs = /^INTERFACESv4="([^"]*)"/m.exec(readFile(m, '/etc/default/isc-dhcp-server') ?? '')?.[1] ?? '';
    const tar = readFile(m, '/root/konfig.tar.gz') ?? '';
    return [
      { label: `Nazwa hosta serwer${x}`, ok: m.hostname === `serwer${x}`, detail: m.hostname === `serwer${x}` ? undefined : `Jest: ${m.hostname} (hostnamectl set-hostname …)`, points: 1 },
      { label: `enp0s3: adres ${ip}/24 aktywny`, ok: !!i?.addrs.includes(`${ip}/24`) && i.up, detail: i?.addrs.includes(`${ip}/24`) ? undefined : `Adresy: ${i?.addrs.join(', ') || '—'}`, points: 2 },
      { label: 'Adres zapisany na stałe w pliku konfiguracyjnym (nie tylko ip addr add)', ok: cfgPersist.includes(ip), detail: cfgPersist.includes(ip) ? undefined : `Brak ${ip} w ${cfgFile}`, points: 1 },
      { label: 'Wyłączone DHCP na interfejsie (adres statyczny)', ok: !!i && !i.dhcp, points: 1 },
      { label: `Brama domyślna ${net}.1`, ok: def?.via === `${net}.1`, detail: def ? `Jest: ${def.via}` : 'Brak trasy domyślnej', points: 1 },
      { label: 'Serwer DNS 1.1.1.1', ok: m.dns.includes('1.1.1.1'), detail: `Jest: ${m.dns.join(', ') || '—'}`, points: 1 },
      { label: `Grupa ${grp}`, ok: !!g, points: 1 },
      ...users.map((u) => {
        const us = findUser(m, u);
        const errs: string[] = [];
        if (!us) errs.push('brak konta');
        else {
          if (getNode(m, us.home)?.t !== 'd') errs.push('brak katalogu domowego');
          if (us.shell !== '/bin/bash') errs.push(`powłoka ${us.shell}`);
          if (!userGroups(m, u).includes(grp)) errs.push(`nie należy do ${grp}`);
          if (us.pw !== 'set') errs.push('brak hasła');
        }
        return { label: `Konto ${u}: katalog domowy, bash, grupa ${grp}, hasło`, ok: !errs.length, detail: errs.join(', ') || undefined, points: 2 };
      }),
      { label: `/srv/dane: root:${grp}, uprawnienia 770`, ok: !!d && d.owner === 'root' && d.group === grp && (d.mode & 0o777) === 0o770, detail: d ? `Jest: ${d.owner}:${d.group} ${(d.mode & 0o777).toString(8)}` : 'Katalog nie istnieje', points: 2 },
      { label: 'Zainstalowany pakiet isc-dhcp-server', ok: m.packages.includes('isc-dhcp-server'), points: 1 },
      {
        label: `dhcpd.conf: subnet ${net}.0/24, zakres .100–.150, routers ${net}.1, DNS 1.1.1.1`,
        ok: !!sub && sub.range?.[0] === `${net}.100` && sub.range?.[1] === `${net}.150` && sub.routers === `${net}.1` && [...sub.dns, ...dh.globalDns].includes('1.1.1.1') && cidrInSubnet(`${net}.100/24`, sub.net, sub.mask),
        detail: dh.errors[0] ?? (sub ? `range ${sub.range?.join(' ') ?? '—'}, routers ${sub.routers ?? '—'}, dns ${sub.dns.join(',') || dh.globalDns.join(',') || '—'}` : 'Brak deklaracji podsieci'),
        points: 2,
      },
      { label: 'Dyrektywa authoritative', ok: dh.authoritative, points: 1 },
      { label: 'INTERFACESv4="enp0s3"', ok: ifs.trim() === 'enp0s3', detail: `Jest: "${ifs}"`, points: 1 },
      { label: 'Usługa isc-dhcp-server działa (active)', ok: !!m.services['isc-dhcp-server']?.active, detail: m.services['isc-dhcp-server']?.failed?.[0], points: 2 },
      { label: 'Archiwum /root/konfig.tar.gz (gzip) z katalogiem /etc/dhcp', ok: tar.startsWith('TAR+GZ') && tar.includes('etc/dhcp/dhcpd.conf'), detail: !tar ? 'Brak archiwum' : !tar.startsWith('TAR+GZ') ? 'Archiwum nieskompresowane (-z)' : undefined, points: 1 },
    ];
  };
  return { x, distro, steps, machine, check };
}
