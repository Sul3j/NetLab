// ===== Dopełnianie klawiszem Tab: polecenia, podpolecenia, usługi i ścieżki =====
import { getNode, normPath, type LinuxMachine } from './machine';
import { MAN } from './shell';

/** polecenia obsługiwane przez shell.ts, także te bez wpisu w man */
const EXTRA =
  'adduser apt apt-get cat chgrp chpasswd clear date df dmidecode echo fdisk free getent gpasswd grep groupadd groupdel groups head help history hostname hostnamectl id ifconfig ip journalctl less ls lsblk lscpu lshw man mkfs.ext4 more mount mv cp nano netplan passwd ping pwd rm rmdir service sort stat sudo systemctl tail tar touch tree umount uname userdel vim wc whoami'.split(' ');
const SUB: Record<string, string[]> = {
  systemctl: ['start', 'stop', 'restart', 'reload', 'status', 'enable', 'disable', 'is-active', 'is-enabled'],
  netplan: ['apply', 'try'],
  hostnamectl: ['set-hostname', 'status'],
  apt: ['install', 'update', 'upgrade', 'remove'],
  'apt-get': ['install', 'update', 'upgrade', 'remove'],
  ip: ['addr', 'link', 'route'],
};

export interface Completion {
  /** wiersz po dopełnieniu */
  line: string;
  /** kandydaci do wypisania, gdy dopełnienie jest niejednoznaczne */
  options: string[];
}

function commonPrefix(a: string[]): string {
  let p = a[0] ?? '';
  for (const s of a) while (!s.startsWith(p)) p = p.slice(0, -1);
  return p;
}

export function complete(m: LinuxMachine, line: string): Completion {
  const cut = line.lastIndexOf(' ') + 1;
  const head = line.slice(0, cut);
  const last = line.slice(cut);
  const words = head.trim().split(/\s+/).filter((w) => w && w !== 'sudo');
  let base = last;
  let keep = '';
  let hits: string[];

  if (!words.length && !last.includes('/')) {
    hits = [...new Set([...Object.keys(MAN), ...EXTRA])].filter((c) => /^[a-z]/.test(c) && !c.includes(' '));
  } else if (words.length === 1 && SUB[words[0]] && !last.includes('/')) {
    hits = SUB[words[0]];
  } else if (words[0] === 'systemctl' && words.length === 2) {
    hits = Object.entries(m.services).filter(([, s]) => s.installed).map(([n]) => n);
  } else {
    keep = last.slice(0, last.lastIndexOf('/') + 1);
    base = last.slice(keep.length);
    const kids = getNode(m, normPath(m.cwd, keep || '.'))?.kids ?? {};
    hits = Object.entries(kids)
      .filter(([k]) => base.startsWith('.') || !k.startsWith('.'))
      .map(([k, n]) => (n.t === 'd' ? `${k}/` : k));
  }

  hits = hits.filter((h) => h.startsWith(base)).sort();
  if (!hits.length) return { line, options: [] };
  if (hits.length === 1) return { line: head + keep + hits[0] + (hits[0].endsWith('/') ? '' : ' '), options: [] };
  const p = commonPrefix(hits);
  return p.length > base.length ? { line: head + keep + p, options: [] } : { line, options: hits };
}
