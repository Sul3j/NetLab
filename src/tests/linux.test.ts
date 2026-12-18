import { describe, expect, it } from 'vitest';
import { createMachine, getNode, findUser, userGroups, readFile, writeFile } from '../modules/linux/machine';
import { applyChmod, exec, tokenize } from '../modules/linux/shell';
import { parseDhcpd, parseNetplan, parseYaml } from '../modules/linux/config';
import { generateCmdTable, generateScenario, gradeCmdTable } from '../modules/linux/tasks';
import { rngFrom } from '../modules/common';

const run = (m: ReturnType<typeof createMachine>, ...cmds: string[]) => cmds.map((c) => exec(m, c));
const text = (r: ReturnType<typeof exec>) => r.lines.map((l) => l.text).join('\n');

describe('powłoka Linux — podstawy', () => {
  it('tokenizacja z cudzysłowami i operatorami', () => {
    expect(tokenize(`echo "a b" 'c d' > plik && ls`).map((t) => t.v)).toEqual(['echo', 'a b', 'c d', '>', 'plik', '&&', 'ls']);
  });

  it('pliki, katalogi, przekierowanie, potok z grep', () => {
    const m = createMachine();
    run(m, 'mkdir -p /srv/a/b', 'cd /srv/a', 'echo hello > b/x.txt', 'echo world >> b/x.txt');
    expect(readFile(m, '/srv/a/b/x.txt')).toBe('hello\nworld\n');
    expect(text(exec(m, 'cat b/x.txt | grep wor'))).toBe('world');
    expect(exec(m, 'mkdir /nie/ma/tak').code).toBe(1);
    expect(exec(m, 'cd /brak').code).toBe(1);
  });

  it('chmod liczbowo i symbolicznie z wyjaśnieniem bitów', () => {
    expect(applyChmod(0o644, 'u+x', false)).toBe(0o744);
    expect(applyChmod(0o777, 'go-w', false)).toBe(0o755);
    expect(applyChmod(0o755, 'o=', true)).toBe(0o750);
    expect(applyChmod(0o600, 'a+r,u+x', false)).toBe(0o744);
    expect(applyChmod(0, '2770', true)).toBe(0o2770);
    expect(applyChmod(0o644, 'z+x', false)).toBeNull();
    const m = createMachine();
    run(m, 'mkdir /srv/dane');
    const r = exec(m, 'chmod 750 /srv/dane');
    expect(r.lines.some((l) => l.cls === 'hint' && l.text.includes('właściciel rwx=7'))).toBe(true);
    expect(text(exec(m, 'ls -l /srv'))).toMatch(/drwxr-x--- .* dane/);
  });

  it('useradd / usermod -aG / passwd / chown', () => {
    const m = createMachine();
    run(m, 'groupadd klasa', 'groupadd sport');
    const r = exec(m, 'useradd jan');
    expect(r.lines.some((l) => l.text.includes('bez opcji -m'))).toBe(true);
    expect(getNode(m, '/home/jan')).toBeUndefined();
    run(m, 'useradd -m -s /bin/bash -G klasa ola', 'usermod -aG sport ola');
    expect(userGroups(m, 'ola').sort()).toEqual(['klasa', 'ola', 'sport']);
    run(m, 'usermod -G sport ola');
    expect(userGroups(m, 'ola')).not.toContain('klasa');
    expect(exec(m, 'passwd ola').secret).toBe(true);
    expect(exec(m, 'tajne').secret).toBe(true);
    expect(text(exec(m, 'tajne'))).toContain('pomyślnie');
    expect(findUser(m, 'ola')!.pw).toBe('set');
    run(m, 'chown ola:klasa /home/ola');
    expect(getNode(m, '/home/ola')!.group).toBe('klasa');
    expect(readFile(m, '/etc/passwd')).toContain('ola:x:');
    expect(text(exec(m, 'id ola'))).toContain('uid=');
    expect(exec(m, 'useradd Jan').code).toBe(3);
  });
});

describe('sieć: netplan i /etc/network/interfaces', () => {
  it('YAML: listy map, tabulatory i złe wcięcia', () => {
    expect(parseYaml('a:\n  b: 1\n  c:\n    - to: default\n      via: 1.1.1.1\n')).toEqual({ a: { b: 1, c: [{ to: 'default', via: '1.1.1.1' }] } });
    expect(() => parseYaml('a:\n\tb: 1')).toThrow(/tabulacji/);
    expect(() => parseYaml('a:\n  b: 1\n   c: 2')).toThrow();
  });

  it('netplan apply ustawia adres, bramę i DNS; błąd składni nie zmienia konfiguracji', () => {
    const m = createMachine();
    writeFile(m, '/etc/netplan/50-cloud-init.yaml', 'network:\n  version: 2\n  ethernets:\n    enp0s3:\n      dhcp4: false\n      addresses: [192.168.5.10/24]\n      routes:\n        - to: default\n          via: 192.168.5.1\n      nameservers:\n        addresses: [1.1.1.1, 8.8.8.8]\n');
    expect(exec(m, 'netplan apply').code).toBe(0);
    expect(text(exec(m, 'ip a'))).toContain('inet 192.168.5.10/24');
    expect(text(exec(m, 'ip r'))).toContain('default via 192.168.5.1 dev enp0s3');
    expect(m.dns).toEqual(['1.1.1.1', '8.8.8.8']);
    writeFile(m, '/etc/netplan/50-cloud-init.yaml', 'network:\n  ethernets:\n    enp0s3:\n      addresses: [192.168.5.300/24]\n');
    const bad = exec(m, 'netplan apply');
    expect(bad.code).not.toBe(0);
    expect(text(bad)).toContain('nieprawidłowy adres');
    expect(m.ifaces[1].addrs).toEqual(['192.168.5.10/24']);
    expect(parseNetplan([{ path: 'x', content: 'network:\n  ethernets:\n    enp0s3:\n      adresses: [1.2.3.4/24]\n' }]).errors[0]).toContain('nieznany klucz');
  });

  it('Debian: interfaces + systemctl restart networking, ping przez bramę', () => {
    const m = createMachine({ distro: 'debian' });
    writeFile(m, '/etc/network/interfaces', 'auto enp0s3\niface enp0s3 inet static\n  address 10.10.0.5\n  netmask 255.255.255.0\n  gateway 10.10.0.1\n');
    expect(exec(m, 'systemctl restart networking').code).toBe(0);
    expect(m.ifaces[1].addrs).toEqual(['10.10.0.5/24']);
    expect(exec(m, 'ping -c 2 8.8.8.8').code).toBe(0);
    exec(m, 'ip route del default');
    expect(exec(m, 'ping 8.8.8.8').code).toBe(2);
    expect(exec(m, 'netplan apply').code).toBe(127);
  });
});

describe('isc-dhcp-server', () => {
  const conf = (extra = '') => `authoritative;\nsubnet 192.168.1.0 netmask 255.255.255.0 {\n  range 192.168.1.100 192.168.1.150;\n  option routers 192.168.1.1;\n  option domain-name-servers 1.1.1.1;\n${extra}}\n`;

  it('parser wykrywa brak średnika i zakres spoza podsieci', () => {
    expect(parseDhcpd(conf()).ok).toBe(true);
    expect(parseDhcpd('subnet 192.168.1.0 netmask 255.255.255.0 {\n range 192.168.1.10 192.168.1.20\n}\n').errors[0]).toContain('semicolon');
    expect(parseDhcpd('subnet 192.168.1.0 netmask 255.255.255.0 {\n range 192.168.2.10 192.168.2.20;\n}\n').errors[0]).toContain('wykracza');
  });

  it('start usługi wymaga instalacji, INTERFACESv4 i podsieci interfejsu', () => {
    const m = createMachine();
    expect(exec(m, 'systemctl start isc-dhcp-server').code).toBe(5);
    exec(m, 'apt install isc-dhcp-server');
    writeFile(m, '/etc/dhcp/dhcpd.conf', conf());
    expect(exec(m, 'systemctl restart isc-dhcp-server').code).toBe(1);
    writeFile(m, '/etc/default/isc-dhcp-server', 'INTERFACESv4="enp0s3"\n');
    // interfejs ma 10.0.2.15 — brak deklaracji dla tej sieci
    expect(exec(m, 'systemctl restart isc-dhcp-server').code).toBe(1);
    expect(text(exec(m, 'systemctl status isc-dhcp-server'))).toContain('No subnet declaration for enp0s3');
    run(m, 'ip addr flush dev enp0s3', 'ip addr add 192.168.1.2/24 dev enp0s3');
    expect(exec(m, 'systemctl restart isc-dhcp-server').code).toBe(0);
    expect(text(exec(m, 'systemctl is-active isc-dhcp-server'))).toBe('active');
  });
});

describe('dyski, tar, sprzęt', () => {
  it('mkfs + mount + df; tar -czvf / -tvf / -xvf', () => {
    const m = createMachine();
    expect(exec(m, 'mount /dev/sdb1 /mnt/dane').code).toBe(32);
    exec(m, 'mkdir /mnt/dane');
    expect(text(exec(m, 'mount /dev/sdb1 /mnt/dane'))).toContain('zły typ systemu plików');
    run(m, 'mkfs.ext4 /dev/sdb1', 'mount /dev/sdb1 /mnt/dane');
    expect(text(exec(m, 'df -h'))).toContain('/mnt/dane');
    expect(text(exec(m, 'lsblk'))).toContain('sdb1');
    run(m, 'mkdir -p /srv/p/q', 'echo x > /srv/p/q/f.txt', 'tar -czvf /root/k.tar.gz /srv/p');
    expect(readFile(m, '/root/k.tar.gz')!.startsWith('TAR+GZ')).toBe(true);
    expect(text(exec(m, 'tar -tvf /root/k.tar.gz'))).toContain('srv/p/q/f.txt');
    run(m, 'mkdir /tmp/r', 'tar -xvf /root/k.tar.gz -C /tmp/r');
    expect(readFile(m, '/tmp/r/srv/p/q/f.txt')).toBe('x\n');
  });

  it('lscpu, free -h, dmidecode odzwierciedlają specyfikację sprzętu', () => {
    const m = createMachine({ seed: 42 });
    expect(text(exec(m, 'lscpu'))).toContain(m.hw.cpu.model);
    expect(text(exec(m, 'lscpu'))).toContain(`Core(s) per socket:  ${m.hw.cpu.cores}`);
    expect(text(exec(m, 'dmidecode -t memory'))).toContain(`Type: ${m.hw.ram[0].type}`);
    expect(text(exec(m, 'free -h'))).toMatch(/Mem:/);
    expect(exec(m, 'ipconfig').lines.some((l) => l.text.includes('ip a'))).toBe(true);
  });
});

describe('zadania Linux', () => {
  it('tabela poleceń: wzorcowe odpowiedzi są poprawne, błędne — nie', () => {
    for (let s = 1; s <= 30; s++) {
      const t = generateCmdTable(rngFrom(s), 10);
      const good = gradeCmdTable(t, t.rows.map((r) => r.example));
      expect(good.filter((g) => !g.ok).map((g, i) => `${t.rows[i].id}: ${g.detail}`)).toEqual([]);
      const bad = gradeCmdTable(t, t.rows.map(() => 'ls'));
      expect(bad.every((b) => !b.ok)).toBe(true);
    }
  });

  it('tabela: useradd bez -m i chmod symboliczny zamiast liczbowego są odrzucane', () => {
    const t = generateCmdTable(rngFrom(3), 22);
    const ans = t.rows.map((r) => (r.id === 'useradd' ? `useradd -s /bin/bash ${t.ctx.user}` : r.id === 'chmod750' ? `chmod u=rwx,g=rx,o= ${t.ctx.dir}` : r.example));
    const g = gradeCmdTable(t, ans);
    expect(g[t.rows.findIndex((r) => r.id === 'useradd')].detail).toContain('-m');
    expect(g[t.rows.findIndex((r) => r.id === 'chmod750')].ok).toBe(false);
  });

  it('scenariusz serwera: rozwiązanie wzorcowe = 100%', () => {
    for (const seed of [1, 2, 5, 9]) {
      const sc = generateScenario(rngFrom(seed));
      const m = sc.machine;
      const net = `192.168.${sc.x}`;
      const grp = /grupę (\S+)/.exec(sc.steps[2])![1];
      const [u1, u2] = /konta (\S+) i (\S+)/.exec(sc.steps[2])!.slice(1);
      expect(sc.check(m).every((c) => c.ok)).toBe(false);
      exec(m, `hostnamectl set-hostname serwer${sc.x}`);
      if (sc.distro === 'ubuntu') {
        writeFile(m, '/etc/netplan/50-cloud-init.yaml', `network:\n  version: 2\n  ethernets:\n    enp0s3:\n      dhcp4: false\n      addresses:\n        - ${net}.10/24\n      routes:\n        - to: default\n          via: ${net}.1\n      nameservers:\n        addresses: [1.1.1.1]\n`);
        expect(exec(m, 'netplan apply').code).toBe(0);
      } else {
        writeFile(m, '/etc/network/interfaces', `auto lo\niface lo inet loopback\nauto enp0s3\niface enp0s3 inet static\n address ${net}.10/24\n gateway ${net}.1\n dns-nameservers 1.1.1.1\n`);
        expect(exec(m, 'systemctl restart networking').code).toBe(0);
      }
      run(m, `groupadd ${grp}`, `useradd -m -s /bin/bash -G ${grp} ${u1}`, `useradd -m -s /bin/bash -G ${grp} ${u2}`);
      exec(m, `echo "${u1}:Haslo1" | chpasswd`);
      run(m, `passwd ${u2}`, 'abc', 'abc');
      run(m, 'mkdir /srv/dane', `chown root:${grp} /srv/dane`, 'chmod 770 /srv/dane', 'apt install isc-dhcp-server');
      writeFile(m, '/etc/dhcp/dhcpd.conf', `authoritative;\nsubnet ${net}.0 netmask 255.255.255.0 {\n  range ${net}.100 ${net}.150;\n  option routers ${net}.1;\n  option domain-name-servers 1.1.1.1;\n}\n`);
      writeFile(m, '/etc/default/isc-dhcp-server', 'INTERFACESv4="enp0s3"\n');
      expect(exec(m, 'systemctl restart isc-dhcp-server').code).toBe(0);
      exec(m, 'tar -czf /root/konfig.tar.gz /etc/dhcp');
      expect(sc.check(m).filter((c) => !c.ok).map((c) => `${c.label}: ${c.detail}`)).toEqual([]);
    }
  });
});
