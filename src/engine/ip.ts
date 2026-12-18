// ===== Arytmetyka IPv4 (operacje bitowe na liczbach 32-bit bez znaku) =====

export function parseIp(s: string | undefined | null): number | null {
  if (!s) return null;
  const parts = s.trim().split('.');
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n >>> 0;
}

export function ipToStr(n: number): string {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

export function prefixToMask(prefix: number): number {
  if (prefix <= 0) return 0;
  if (prefix >= 32) return 0xffffffff;
  return (0xffffffff << (32 - prefix)) >>> 0;
}

/** Zwraca długość prefiksu, jeśli maska jest poprawna (ciągła), w przeciwnym razie null. */
export function maskToPrefix(mask: number): number | null {
  const inv = ~mask >>> 0;
  // poprawna maska: inv+1 jest potęgą dwójki
  if (((inv + 1) & inv) >>> 0 !== 0) return null;
  let p = 0;
  for (let i = 31; i >= 0; i--) {
    if ((mask >>> i) & 1) p++;
    else break;
  }
  return p;
}

/** Akceptuje "255.255.255.0", "/24" lub "24". */
export function parseMask(s: string | undefined | null): number | null {
  if (!s) return null;
  const t = s.trim();
  const m = /^\/?(\d{1,2})$/.exec(t);
  if (m) {
    const p = Number(m[1]);
    return p <= 32 ? prefixToMask(p) : null;
  }
  const n = parseIp(t);
  if (n === null) return null;
  return maskToPrefix(n) === null ? null : n;
}

export const networkOf = (ip: number, mask: number) => (ip & mask) >>> 0;
export const broadcastOf = (ip: number, mask: number) => ((ip & mask) | (~mask >>> 0)) >>> 0;
export const sameSubnet = (a: number, b: number, mask: number) => networkOf(a, mask) === networkOf(b, mask);

export function cidr(ip: number, mask: number): string {
  return `${ipToStr(networkOf(ip, mask))}/${maskToPrefix(mask)}`;
}

export function isPrivate(ip: number): boolean {
  const a = ip >>> 24;
  const b = (ip >>> 16) & 255;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export const isApipa = (ip: number) => ip >>> 16 === ((169 << 8) | 254);
export const isLoopback = (ip: number) => ip >>> 24 === 127;

/** Sprawdza czy adres może być adresem hosta w danej podsieci (nie sieć, nie broadcast). */
export function hostAddressProblem(ip: number, mask: number): string | null {
  const prefix = maskToPrefix(mask);
  if (prefix === null) return 'nieprawidłowa maska';
  if (prefix >= 31) return null;
  if (ip === networkOf(ip, mask)) return `${ipToStr(ip)} to adres sieci — nie może być przypisany hostowi`;
  if (ip === broadcastOf(ip, mask)) return `${ipToStr(ip)} to adres rozgłoszeniowy (broadcast)`;
  const a = ip >>> 24;
  if (a === 0 || a >= 224) return `${ipToStr(ip)} nie jest adresem unicast hosta`;
  if (isLoopback(ip)) return 'adres pętli zwrotnej (127.x) nie może być przypisany do karty';
  return null;
}

/** Parsuje listę VLAN-ów "10,20,30-35" lub "all". Zwraca null dla "all". */
export function parseVlanList(s: string): Set<number> | null {
  const t = (s || '').trim().toLowerCase();
  if (t === '' || t === 'all' || t === 'wszystkie') return null;
  const set = new Set<number>();
  for (const part of t.split(/[,\s]+/)) {
    if (!part) continue;
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m) continue;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let v = Math.min(a, b); v <= Math.max(a, b) && v <= 4094; v++) set.add(v);
  }
  return set;
}

/** Parsuje listę adresów/zakresów "192.168.1.1-192.168.1.10, 192.168.1.50" do listy przedziałów. */
export function parseIpRanges(s: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const part of (s || '').split(/[,;\s]+/)) {
    if (!part) continue;
    const [a, b] = part.split('-');
    const na = parseIp(a);
    if (na === null) continue;
    const nb = b ? parseIp(b) : na;
    if (nb === null) continue;
    out.push([Math.min(na, nb), Math.max(na, nb)]);
  }
  return out;
}

export function toBinary(n: number): string {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
    .map((o) => o.toString(2).padStart(8, '0'))
    .join('.');
}

export function ipClass(ip: number): string {
  const a = ip >>> 24;
  if (a < 128) return 'A';
  if (a < 192) return 'B';
  if (a < 224) return 'C';
  if (a < 240) return 'D (multicast)';
  return 'E (zarezerwowana)';
}
