// ===== Moduł 16 — symulator Windows Server: role, AD DS, użytkownicy, udziały/NTFS, GPO, przydziały =====
import { int, norm, pick, shuffle, type ModuleCheck, type Rng } from './common';

// ---------------------------------------------------------------- model
export type RoleId = 'ADDS' | 'DNS' | 'DHCP' | 'IIS' | 'PRINT' | 'FSRM';
export const ROLES: Array<{ id: RoleId; name: string; desc: string }> = [
  { id: 'ADDS', name: 'Usługi domenowe w usłudze Active Directory', desc: 'Przechowuje informacje o użytkownikach, komputerach i zasobach domeny.' },
  { id: 'DNS', name: 'Serwer DNS', desc: 'Rozpoznawanie nazw — wymagany przez kontroler domeny.' },
  { id: 'DHCP', name: 'Serwer DHCP', desc: 'Automatyczne przydzielanie adresów IP.' },
  { id: 'IIS', name: 'Serwer sieci Web (IIS)', desc: 'Udostępnianie stron WWW.' },
  { id: 'PRINT', name: 'Usługi drukowania i zarządzania dokumentami', desc: 'Udostępnianie drukarek i zarządzanie nimi.' },
  { id: 'FSRM', name: 'Menedżer zasobów serwera plików', desc: 'Przydziały (quota), ekranowanie plików, raporty magazynu.' },
];

export interface AdUser {
  login: string;
  first: string;
  last: string;
  /** nazwa jednostki organizacyjnej lub „Users” (kontener domyślny) */
  ou: string;
  password: string;
  mustChange: boolean;
  neverExpires: boolean;
  disabled: boolean;
  profilePath: string;
  homeDrive: string;
  homePath: string;
}

export type GroupScope = 'local' | 'global' | 'universal';
export interface AdGroup {
  name: string;
  ou: string;
  scope: GroupScope;
  type: 'security' | 'distribution';
  members: string[];
  builtin?: boolean;
}

export type NtfsLevel = 'full' | 'modify' | 'rx' | 'read' | 'write';
export const NTFS_LABEL: Record<NtfsLevel, string> = { full: 'Pełna kontrola', modify: 'Modyfikacja', rx: 'Odczyt i wykonanie', read: 'Odczyt', write: 'Zapis' };
export interface Ace {
  principal: string;
  level: NtfsLevel;
  deny: boolean;
  inherited: boolean;
}

export type ShareLevel = 'read' | 'change' | 'full';
export const SHARE_LABEL: Record<ShareLevel, string> = { read: 'Odczyt', change: 'Zmiana', full: 'Pełna kontrola' };
export interface Folder {
  path: string;
  share: { name: string; perms: Array<{ principal: string; level: ShareLevel; deny: boolean }> } | null;
  acl: Ace[];
  inherit: boolean;
}

export type GpoState = 'nc' | 'enabled' | 'disabled';
export interface GpoValue {
  state: GpoState;
  value?: string;
}
export interface Gpo {
  id: string;
  name: string;
  /** OU lub nazwa domeny (połączenie z domeną) */
  links: string[];
  settings: Record<string, GpoValue>;
}

export interface Quota {
  path: string;
  limitMB: number;
  hard: boolean;
}

export interface Station {
  name: string;
  dns: string;
  domain: string | null;
  workgroup: string;
}

export interface WinServer {
  hostname: string;
  ip: string;
  roles: Record<RoleId, boolean>;
  domain: string | null;
  netbios: string;
  ous: string[];
  users: AdUser[];
  groups: AdGroup[];
  folders: Folder[];
  gpos: Gpo[];
  quotas: Quota[];
  station: Station;
  computers: string[];
}

// ---------------------------------------------------------------- GPO — katalog ustawień
export interface GpoSettingDef {
  id: string;
  scope: 'computer' | 'user';
  path: string;
  name: string;
  kind: 'toggle' | 'text' | 'number';
  unit?: string;
}

const SEC = 'Zasady > Ustawienia systemu Windows > Ustawienia zabezpieczeń';
const ADMU = 'Zasady > Szablony administracyjne';
export const GPO_SETTINGS: GpoSettingDef[] = [
  { id: 'pwd-min', scope: 'computer', path: `${SEC} > Zasady konta > Zasady haseł`, name: 'Minimalna długość hasła', kind: 'number', unit: 'znaków' },
  { id: 'pwd-complex', scope: 'computer', path: `${SEC} > Zasady konta > Zasady haseł`, name: 'Hasło musi spełniać wymagania co do złożoności', kind: 'toggle' },
  { id: 'pwd-maxage', scope: 'computer', path: `${SEC} > Zasady konta > Zasady haseł`, name: 'Maksymalny okres ważności hasła', kind: 'number', unit: 'dni' },
  { id: 'pwd-history', scope: 'computer', path: `${SEC} > Zasady konta > Zasady haseł`, name: 'Wymuszaj tworzenie historii haseł', kind: 'number', unit: 'haseł' },
  { id: 'lockout', scope: 'computer', path: `${SEC} > Zasady konta > Zasady blokady konta`, name: 'Próg blokady konta', kind: 'number', unit: 'nieudanych prób' },
  { id: 'no-cad', scope: 'computer', path: `${SEC} > Zasady lokalne > Opcje zabezpieczeń`, name: 'Logowanie interakcyjne: nie wymagaj naciśnięcia klawiszy CTRL+ALT+DEL', kind: 'toggle' },
  { id: 'msg-title', scope: 'computer', path: `${SEC} > Zasady lokalne > Opcje zabezpieczeń`, name: 'Logowanie interakcyjne: tytuł komunikatu dla użytkowników próbujących się zalogować', kind: 'text' },
  { id: 'msg-text', scope: 'computer', path: `${SEC} > Zasady lokalne > Opcje zabezpieczeń`, name: 'Logowanie interakcyjne: tekst komunikatu dla użytkowników próbujących się zalogować', kind: 'text' },
  { id: 'no-last-user', scope: 'computer', path: `${SEC} > Zasady lokalne > Opcje zabezpieczeń`, name: 'Logowanie interakcyjne: nie wyświetlaj ostatniej nazwy użytkownika', kind: 'toggle' },
  { id: 'usb-deny', scope: 'computer', path: `${ADMU} > System > Dostęp do magazynu wymiennego`, name: 'Wszystkie klasy magazynu wymiennego: odmowa dostępu', kind: 'toggle' },
  { id: 'wallpaper', scope: 'user', path: `${ADMU} > Pulpit > Pulpit`, name: 'Tapeta pulpitu', kind: 'text' },
  { id: 'no-wallpaper-change', scope: 'user', path: `${ADMU} > Panel sterowania > Personalizacja`, name: 'Uniemożliwiaj zmienianie tła pulpitu', kind: 'toggle' },
  { id: 'no-cpl', scope: 'user', path: `${ADMU} > Panel sterowania`, name: 'Zabroń dostępu do Panelu sterowania i ustawień komputera', kind: 'toggle' },
  { id: 'no-run', scope: 'user', path: `${ADMU} > Menu Start i pasek zadań`, name: 'Usuń menu Uruchom z menu Start', kind: 'toggle' },
  { id: 'no-cmd', scope: 'user', path: `${ADMU} > System`, name: 'Zapobiegaj dostępowi do wiersza polecenia', kind: 'toggle' },
  { id: 'no-taskmgr', scope: 'user', path: `${ADMU} > System > Opcje Ctrl+Alt+Del`, name: 'Usuń Menedżera zadań', kind: 'toggle' },
  { id: 'no-regedit', scope: 'user', path: `${ADMU} > System`, name: 'Zapobiegaj dostępowi do narzędzi edycji rejestru', kind: 'toggle' },
];
export const gpoDef = (id: string) => GPO_SETTINGS.find((s) => s.id === id)!;

// ---------------------------------------------------------------- tworzenie
export const BUILTIN = {
  everyone: 'Wszyscy',
  users: 'Użytkownicy',
  admins: 'Administratorzy',
  system: 'SYSTEM',
  creator: 'TWÓRCA-WŁAŚCICIEL',
  domainUsers: 'Użytkownicy domeny',
  domainAdmins: 'Administratorzy domeny',
  authUsers: 'Użytkownicy uwierzytelnieni',
};

const defaultAcl = (): Ace[] => [
  { principal: BUILTIN.admins, level: 'full', deny: false, inherited: true },
  { principal: BUILTIN.system, level: 'full', deny: false, inherited: true },
  { principal: BUILTIN.creator, level: 'full', deny: false, inherited: true },
  { principal: BUILTIN.users, level: 'rx', deny: false, inherited: true },
];

export function createServer(hostname: string, ip: string, station: string): WinServer {
  return {
    hostname,
    ip,
    roles: { ADDS: false, DNS: false, DHCP: false, IIS: false, PRINT: false, FSRM: false },
    domain: null,
    netbios: '',
    ous: [],
    users: [],
    groups: [],
    folders: [],
    gpos: [],
    quotas: [],
    station: { name: station, dns: '8.8.8.8', domain: null, workgroup: 'WORKGROUP' },
    computers: [],
  };
}

const eq = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const normPath = (p: string) => p.trim().replace(/\//g, '\\').replace(/\\+$/, '').replace(/^([a-z]):/, (m) => m.toUpperCase());

// ---------------------------------------------------------------- operacje (zwracają komunikat błędu lub null)
export function setRole(s: WinServer, id: RoleId, on: boolean): string | null {
  if (!on && id === 'ADDS' && s.domain) return 'Nie można usunąć roli AD DS z kontrolera domeny — najpierw obniż jego poziom.';
  if (!on && id === 'DNS' && s.domain) return 'Serwer DNS jest wymagany przez kontroler domeny.';
  s.roles[id] = on;
  return null;
}

export function validDomainName(d: string): string | null {
  const v = d.trim().toLowerCase();
  if (!v) return 'Podaj nazwę domeny głównej.';
  if (!v.includes('.')) return 'Nazwa domeny głównej musi być pełną nazwą DNS (np. firma.local), a nie nazwą jednoczłonową.';
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(v)) return 'Nazwa domeny zawiera niedozwolone znaki (dozwolone: litery bez polskich znaków, cyfry, łącznik, kropki).';
  return null;
}

export function passwordPolicy(s: WinServer): { min: number; complex: boolean } {
  const linked = s.gpos.filter((g) => s.domain && g.links.some((l) => eq(l, s.domain!)));
  let min = 7;
  let complex = true;
  for (const g of linked) {
    const m = g.settings['pwd-min'];
    if (m?.state === 'enabled' && m.value !== undefined) min = Number(m.value) || 0;
    const c = g.settings['pwd-complex'];
    if (c?.state === 'enabled') complex = true;
    if (c?.state === 'disabled') complex = false;
  }
  return { min, complex };
}

export function passwordError(s: WinServer, pw: string, login = ''): string | null {
  const { min, complex } = passwordPolicy(s);
  if (pw.length < min) return `Hasło nie spełnia wymagań zasad haseł: minimalna długość to ${min} znaków.`;
  if (complex) {
    const cats = [/[A-ZĄĆĘŁŃÓŚŹŻ]/, /[a-ząćęłńóśźż]/, /\d/, /[^\p{L}\d]/u].filter((r) => r.test(pw)).length;
    if (pw.length < 6 || cats < 3) return 'Hasło nie spełnia wymagań co do złożoności: musi zawierać znaki z co najmniej 3 kategorii (wielkie litery, małe litery, cyfry, znaki specjalne).';
    if (login && login.length >= 3 && pw.toLowerCase().includes(login.toLowerCase())) return 'Hasło nie może zawierać nazwy konta użytkownika.';
  }
  return null;
}

export function promote(s: WinServer, domain: string, dsrm: string): string | null {
  if (!s.roles.ADDS) return 'Najpierw zainstaluj rolę „Usługi domenowe w usłudze Active Directory”.';
  if (s.domain) return `Serwer jest już kontrolerem domeny ${s.domain}.`;
  const e = validDomainName(domain);
  if (e) return e;
  const pe = passwordError({ ...s, gpos: [] }, dsrm);
  if (pe) return `Hasło trybu przywracania usług katalogowych (DSRM): ${pe}`;
  const d = domain.trim().toLowerCase();
  s.domain = d;
  s.netbios = d.split('.')[0].toUpperCase().slice(0, 15);
  s.roles.DNS = true;
  s.groups.push(
    { name: BUILTIN.domainUsers, ou: 'Users', scope: 'global', type: 'security', members: [], builtin: true },
    { name: BUILTIN.domainAdmins, ou: 'Users', scope: 'global', type: 'security', members: ['Administrator'], builtin: true },
  );
  s.gpos.push({
    id: 'ddp',
    name: 'Default Domain Policy',
    links: [d],
    settings: { 'pwd-min': { state: 'enabled', value: '7' }, 'pwd-complex': { state: 'enabled' }, 'pwd-maxage': { state: 'enabled', value: '42' }, 'pwd-history': { state: 'enabled', value: '24' } },
  });
  return null;
}

const needDomain = (s: WinServer) => (s.domain ? null : 'Serwer nie jest kontrolerem domeny — najpierw promuj go do roli kontrolera domeny.');

export function addOu(s: WinServer, name: string): string | null {
  const nd = needDomain(s);
  if (nd) return nd;
  const n = name.trim();
  if (!n) return 'Podaj nazwę jednostki organizacyjnej.';
  if (s.ous.some((o) => eq(o, n)) || eq(n, 'Users') || eq(n, 'Computers')) return `Obiekt o nazwie „${n}” już istnieje.`;
  s.ous.push(n);
  return null;
}

export function removeOu(s: WinServer, name: string): string | null {
  if (s.users.some((u) => eq(u.ou, name)) || s.groups.some((g) => eq(g.ou, name))) return 'Jednostka zawiera obiekty — najpierw je przenieś lub usuń.';
  s.ous = s.ous.filter((o) => !eq(o, name));
  for (const g of s.gpos) g.links = g.links.filter((l) => !eq(l, name));
  return null;
}

export const principalExists = (s: WinServer, p: string) =>
  Object.values(BUILTIN).some((b) => eq(b, p)) || s.users.some((u) => eq(u.login, p)) || s.groups.some((g) => eq(g.name, p)) || eq(p, 'Administrator');

export function addUser(s: WinServer, u: AdUser, password2: string): string | null {
  const nd = needDomain(s);
  if (nd) return nd;
  const login = u.login.trim();
  if (!login) return 'Podaj nazwę logowania użytkownika.';
  if (!/^[^"/\\[\]:;|=,+*?<>@ ]{1,20}$/.test(login)) return 'Nazwa logowania (sprzed Windows 2000) może mieć do 20 znaków i nie może zawierać znaków " / \\ [ ] : ; | = , + * ? < > @ ani spacji.';
  if (principalExists(s, login)) return `Użytkownik, grupa lub komputer o nazwie „${login}” już istnieje.`;
  if (u.password !== password2) return 'Wpisane hasła są różne.';
  const pe = passwordError(s, u.password, login);
  if (pe) return pe;
  if (u.mustChange && u.neverExpires) return 'Zaznaczono „Hasło nigdy nie wygasa” — użytkownik nie będzie musiał zmieniać hasła przy następnym logowaniu.';
  s.users.push({ ...u, login });
  const du = s.groups.find((g) => g.name === BUILTIN.domainUsers);
  du?.members.push(login);
  return null;
}

export function updateUser(s: WinServer, login: string, patch: Partial<AdUser>): string | null {
  const u = s.users.find((x) => eq(x.login, login));
  if (!u) return 'Nie znaleziono użytkownika.';
  if (patch.mustChange && (patch.neverExpires ?? u.neverExpires)) return 'Nie można jednocześnie wymusić zmiany hasła i ustawić „Hasło nigdy nie wygasa”.';
  if (patch.homeDrive !== undefined && patch.homeDrive && !/^[D-Z]:$/i.test(patch.homeDrive)) return 'Wybierz literę dysku D:–Z:.';
  if (patch.homePath && !/^\\\\[^\\]+\\[^\\]+/.test(patch.homePath)) return 'Folder macierzysty na dysku sieciowym musi być ścieżką UNC: \\\\serwer\\udział\\%username%.';
  if (patch.profilePath && !/^\\\\[^\\]+\\[^\\]+/.test(patch.profilePath)) return 'Ścieżka profilu mobilnego musi być ścieżką UNC: \\\\serwer\\udział\\%username%.';
  Object.assign(u, patch);
  return null;
}

export function resetPassword(s: WinServer, login: string, pw: string, pw2: string, mustChange: boolean): string | null {
  const u = s.users.find((x) => eq(x.login, login));
  if (!u) return 'Nie znaleziono użytkownika.';
  if (pw !== pw2) return 'Wpisane hasła są różne.';
  const pe = passwordError(s, pw, login);
  if (pe) return pe;
  u.password = pw;
  u.mustChange = mustChange;
  return null;
}

export function removeUser(s: WinServer, login: string) {
  s.users = s.users.filter((u) => !eq(u.login, login));
  for (const g of s.groups) g.members = g.members.filter((m) => !eq(m, login));
}

export function addGroup(s: WinServer, g: Omit<AdGroup, 'members'>): string | null {
  const nd = needDomain(s);
  if (nd) return nd;
  const n = g.name.trim();
  if (!n) return 'Podaj nazwę grupy.';
  if (principalExists(s, n)) return `Obiekt o nazwie „${n}” już istnieje.`;
  s.groups.push({ ...g, name: n, members: [] });
  return null;
}

export function addMember(s: WinServer, group: string, member: string): string | null {
  const g = s.groups.find((x) => eq(x.name, group));
  if (!g) return 'Nie znaleziono grupy.';
  const m = s.users.find((u) => eq(u.login, member))?.login ?? s.groups.find((x) => eq(x.name, member))?.name;
  if (!m) return `Nie znaleziono obiektu „${member}”.`;
  if (eq(m, g.name)) return 'Grupa nie może być członkiem samej siebie.';
  if (g.members.some((x) => eq(x, m))) return `${m} jest już członkiem grupy ${g.name}.`;
  g.members.push(m);
  return null;
}

export function removeMember(s: WinServer, group: string, member: string) {
  const g = s.groups.find((x) => eq(x.name, group));
  if (g) g.members = g.members.filter((m) => !eq(m, member));
}

/** Grupy (bezpośrednie i zagnieżdżone) użytkownika */
export function groupsOf(s: WinServer, login: string): string[] {
  const out = new Set<string>([BUILTIN.everyone, BUILTIN.authUsers, BUILTIN.users]);
  const queue = [login];
  while (queue.length) {
    const x = queue.shift()!;
    for (const g of s.groups) if (g.members.some((m) => eq(m, x)) && !out.has(g.name)) (out.add(g.name), queue.push(g.name));
  }
  return [...out];
}

// ---------------------------------------------------------------- foldery, udziały, NTFS
export function addFolder(s: WinServer, path: string): string | null {
  const p = normPath(path);
  if (!/^[C-Z]:\\[^<>:"/|?*]+$/i.test(p)) return 'Podaj pełną ścieżkę folderu, np. C:\\Dane.';
  if (s.folders.some((f) => eq(f.path, p))) return `Folder ${p} już istnieje.`;
  s.folders.push({ path: p, share: null, acl: defaultAcl(), inherit: true });
  return null;
}

export const folderOf = (s: WinServer, path: string) => s.folders.find((f) => eq(f.path, normPath(path)));

export function setShare(s: WinServer, path: string, name: string | null): string | null {
  const f = folderOf(s, path);
  if (!f) return 'Nie znaleziono folderu.';
  if (name === null) {
    f.share = null;
    return null;
  }
  const n = name.trim();
  if (!n) return 'Podaj nazwę udziału.';
  if (s.folders.some((x) => x !== f && x.share && eq(x.share.name, n))) return `Udział o nazwie „${n}” już istnieje.`;
  f.share = { name: n, perms: f.share?.perms ?? [{ principal: BUILTIN.everyone, level: 'read', deny: false }] };
  return null;
}

export function setSharePerm(s: WinServer, path: string, principal: string, level: ShareLevel | null, deny = false): string | null {
  const f = folderOf(s, path);
  if (!f?.share) return 'Folder nie jest udostępniony.';
  if (level && !principalExists(s, principal)) return `Nie znaleziono obiektu „${principal}”. Sprawdź nazwę.`;
  f.share.perms = f.share.perms.filter((p) => !eq(p.principal, principal));
  if (level) f.share.perms.push({ principal: s.users.find((u) => eq(u.login, principal))?.login ?? s.groups.find((g) => eq(g.name, principal))?.name ?? principal, level, deny });
  return null;
}

export function setInherit(s: WinServer, path: string, inherit: boolean, keep: boolean): string | null {
  const f = folderOf(s, path);
  if (!f) return 'Nie znaleziono folderu.';
  if (inherit) {
    f.acl = [...f.acl.filter((a) => !a.inherited), ...defaultAcl().filter((d) => !f.acl.some((a) => !a.inherited && eq(a.principal, d.principal)))];
  } else {
    f.acl = keep ? f.acl.map((a) => ({ ...a, inherited: false })) : f.acl.filter((a) => !a.inherited);
  }
  f.inherit = inherit;
  return null;
}

export function setAce(s: WinServer, path: string, principal: string, level: NtfsLevel | null, deny = false): string | null {
  const f = folderOf(s, path);
  if (!f) return 'Nie znaleziono folderu.';
  const cur = f.acl.filter((a) => eq(a.principal, principal));
  if (!level) {
    if (cur.some((a) => a.inherited)) return `Uprawnienia grupy „${principal}” są dziedziczone z folderu nadrzędnego — aby je usunąć, wyłącz dziedziczenie (Zaawansowane → Wyłącz dziedziczenie).`;
    f.acl = f.acl.filter((a) => !eq(a.principal, principal));
    return null;
  }
  if (!principalExists(s, principal)) return `Nie znaleziono obiektu „${principal}”. Sprawdź nazwę.`;
  const name = s.users.find((u) => eq(u.login, principal))?.login ?? s.groups.find((g) => eq(g.name, principal))?.name ?? Object.values(BUILTIN).find((b) => eq(b, principal)) ?? principal;
  f.acl = f.acl.filter((a) => !(eq(a.principal, principal) && !a.inherited));
  f.acl.push({ principal: name, level, deny, inherited: false });
  return null;
}

const NTFS_RANK: Record<NtfsLevel, number> = { read: 1, write: 1, rx: 2, modify: 3, full: 4 };
const SHARE_RANK: Record<ShareLevel, number> = { read: 2, change: 3, full: 4 };
export const RANK_LABEL = ['Brak dostępu', 'Odczyt', 'Odczyt', 'Modyfikacja / Zmiana', 'Pełna kontrola'];

/** Efektywny dostęp przez sieć = minimum z uprawnień udziału i NTFS (odmowa wygrywa) */
export function effectiveAccess(s: WinServer, path: string, login: string): { ntfs: number; share: number; net: number } {
  const f = folderOf(s, path);
  if (!f) return { ntfs: 0, share: 0, net: 0 };
  const who = new Set([login, ...groupsOf(s, login)].map((x) => x.toLowerCase()));
  const aces = f.acl.filter((a) => who.has(a.principal.toLowerCase()));
  const ntfs = aces.some((a) => a.deny) ? 0 : Math.max(0, ...aces.map((a) => NTFS_RANK[a.level]));
  const sp = f.share?.perms.filter((p) => who.has(p.principal.toLowerCase())) ?? [];
  const share = sp.some((p) => p.deny) ? 0 : Math.max(0, ...sp.map((p) => SHARE_RANK[p.level]));
  return { ntfs, share, net: f.share ? Math.min(ntfs, share) : 0 };
}

// ---------------------------------------------------------------- GPO, przydziały, stacja
export function addGpo(s: WinServer, name: string, link: string | null): string | null {
  const nd = needDomain(s);
  if (nd) return nd;
  const n = name.trim();
  if (!n) return 'Podaj nazwę obiektu zasad grupy.';
  if (s.gpos.some((g) => eq(g.name, n))) return `Obiekt GPO „${n}” już istnieje.`;
  s.gpos.push({ id: `gpo${s.gpos.length + 1}-${Date.now() % 100000}`, name: n, links: link ? [link] : [], settings: {} });
  return null;
}

export function linkGpo(s: WinServer, gpo: string, target: string, on: boolean): string | null {
  const g = s.gpos.find((x) => eq(x.name, gpo));
  if (!g) return 'Nie znaleziono GPO.';
  if (on && !s.ous.some((o) => eq(o, target)) && !eq(target, s.domain ?? '')) return `Nie znaleziono kontenera „${target}”. GPO łączy się z domeną lub jednostką organizacyjną (nie z kontenerem Users).`;
  g.links = g.links.filter((l) => !eq(l, target));
  if (on) g.links.push(target);
  return null;
}

export function setGpoSetting(s: WinServer, gpo: string, id: string, v: GpoValue): string | null {
  const g = s.gpos.find((x) => eq(x.name, gpo));
  if (!g) return 'Nie znaleziono GPO.';
  const def = gpoDef(id);
  if (v.state === 'enabled' && def.kind === 'number' && !/^\d+$/.test((v.value ?? '').trim())) return `Wartość „${def.name}” musi być liczbą.`;
  if (v.state === 'enabled' && def.kind === 'text' && !(v.value ?? '').trim()) return `Podaj wartość ustawienia „${def.name}”.`;
  if (v.state === 'nc') delete g.settings[id];
  else g.settings[id] = { state: v.state, value: v.value?.trim() };
  return null;
}

/** Wartość ustawienia działająca na obiekt w danej OU (OU wygrywa z domeną) */
export function effectiveGpo(s: WinServer, ou: string, id: string): GpoValue | undefined {
  const fromDomain = s.gpos.filter((g) => s.domain && g.links.some((l) => eq(l, s.domain!)));
  const fromOu = s.gpos.filter((g) => g.links.some((l) => eq(l, ou)));
  let v: GpoValue | undefined;
  for (const g of [...fromDomain, ...fromOu]) if (g.settings[id]) v = g.settings[id];
  return v;
}

export function setQuota(s: WinServer, path: string, limitMB: number | null, hard: boolean): string | null {
  if (limitMB !== null && !s.roles.FSRM) return 'Zainstaluj rolę „Menedżer zasobów serwera plików” (Usługi plików i magazynowania).';
  if (!folderOf(s, path)) return 'Nie znaleziono folderu.';
  s.quotas = s.quotas.filter((q) => !eq(q.path, normPath(path)));
  if (limitMB !== null) {
    if (!(limitMB > 0)) return 'Limit przydziału musi być większy od zera.';
    s.quotas.push({ path: normPath(path), limitMB, hard });
  }
  return null;
}

export function setStationDns(s: WinServer, dns: string): string | null {
  if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(dns.trim())) return 'Nieprawidłowy adres IP serwera DNS.';
  s.station.dns = dns.trim();
  return null;
}

export function joinDomain(s: WinServer, domain: string, adminPass: string): string | null {
  const d = domain.trim().toLowerCase();
  if (!d) return 'Podaj nazwę domeny.';
  if (!s.domain || (d !== s.domain && d !== s.netbios.toLowerCase()))
    return `Nie można skontaktować się z kontrolerem domeny Active Directory (AD DC) dla domeny „${domain}”. Upewnij się, że nazwa domeny jest wpisana poprawnie.`;
  if (s.station.dns !== s.ip)
    return `Nie można skontaktować się z kontrolerem domeny dla domeny „${domain}”. Zapytanie DNS o rekord SRV _ldap._tcp.dc._msdcs.${s.domain} nie powiodło się — stacja używa serwera DNS ${s.station.dns}, który nie zna domeny. Ustaw na stacji DNS = adres kontrolera domeny (${s.ip}).`;
  if (!adminPass) return 'Podaj nazwę i hasło konta z uprawnieniami do dołączania komputerów do domeny.';
  s.station.domain = s.domain;
  if (!s.computers.some((c) => eq(c, s.station.name))) s.computers.push(s.station.name);
  return null;
}

// ---------------------------------------------------------------- zadanie egzaminacyjne
const NAMES: Array<[string, string]> = [
  ['Jan', 'Kowalski'],
  ['Anna', 'Nowak'],
  ['Piotr', 'Wiśniewski'],
  ['Maria', 'Wójcik'],
  ['Tomasz', 'Kamiński'],
  ['Katarzyna', 'Lewandowska'],
  ['Michał', 'Zieliński'],
  ['Agnieszka', 'Szymańska'],
  ['Paweł', 'Woźniak'],
  ['Magdalena', 'Dąbrowska'],
];
const ascii = (s: string) => norm(s).replace(/[^a-z0-9]/g, '');

export interface WinTask {
  x: number;
  host: string;
  ip: string;
  domain: string;
  ou: string;
  group: string;
  users: Array<{ first: string; last: string; login: string }>;
  password: string;
  share: { path: string; name: string };
  profiles: { path: string; name: string } | null;
  home: { drive: string; path: string; name: string } | null;
  gpo: { name: string; settings: string[]; msg?: { title: string; text: string } };
  quotaMB: number | null;
  removeUsers: boolean;
  steps: string[];
}

export function generateWinTask(r: Rng): WinTask {
  const x = int(r, 1, 20);
  const host = `SERWER${x}`;
  const ip = `192.168.${x}.10`;
  const domain = pick(r, [`egzamin${x}.local`, `firma${x}.local`, 'egzamin.local', `szkola${x}.local`]);
  const ou = pick(r, ['Uczniowie', 'Pracownicy', 'Ksiegowosc', 'Sprzedaz', 'Kadry']);
  const group = pick(r, [`g_${ou.toLowerCase()}`, `${ou.toLowerCase()}_grupa`, `G${ou}`]);
  const users = shuffle(r, NAMES)
    .slice(0, int(r, 2, 3))
    .map(([first, last]) => {
      const dot = `${ascii(first)}.${ascii(last)}`;
      // nazwa logowania sprzed Windows 2000 ma limit 20 znaków
      return { first, last, login: pick(r, ['ini', 'dot'] as const) === 'dot' && dot.length <= 20 ? dot : `${ascii(first)[0]}${ascii(last)}` };
    });
  const password = pick(r, ['Zaq1@wsx', 'Egzamin2025!', 'Qwerty1!', `Haslo#${x}${x}`]);
  const sharePath = pick(r, ['C:\\Dane', 'C:\\Dokumenty', `C:\\${ou}`, 'D:\\Wspolne']);
  const shareName = sharePath.split('\\').pop()!;
  const profiles = r() < 0.6 ? { path: 'C:\\Profile', name: 'profile' } : null;
  const home = r() < 0.5 ? { drive: pick(r, ['H:', 'P:', 'Z:']), path: 'C:\\Domowe', name: 'domowe' } : null;
  const userGpo = shuffle(r, ['no-cpl', 'no-run', 'no-wallpaper-change', 'no-cmd', 'no-taskmgr', 'no-regedit']).slice(0, 2);
  const withMsg = r() < 0.5;
  const gpo = {
    name: pick(r, ['Blokady', `Zasady_${ou}`, 'Ograniczenia']),
    settings: withMsg ? [...userGpo, 'msg-title', 'msg-text'] : userGpo,
    msg: withMsg ? { title: 'Uwaga', text: `Witaj w domenie ${domain}` } : undefined,
  };
  const quotaMB = r() < 0.6 ? pick(r, [50, 100, 200, 500]) : null;
  const removeUsers = r() < 0.5;
  const steps = [
    `Serwer ${host} ma adres ${ip}/24. Zainstaluj rolę „Usługi domenowe w usłudze Active Directory” i promuj serwer do roli kontrolera domeny w nowym lesie: ${domain}.`,
    `Utwórz jednostkę organizacyjną ${ou}, a w niej grupę globalną zabezpieczeń ${group}.`,
    `W jednostce ${ou} utwórz konta: ${users.map((u) => `${u.first} ${u.last} (login: ${u.login})`).join(', ')}. Hasło: ${password}. Użytkownicy muszą zmienić hasło przy pierwszym logowaniu. Dodaj konta do grupy ${group}.`,
    `Utwórz folder ${sharePath} i udostępnij go pod nazwą ${shareName}. Uprawnienia udziału: grupa ${group} — Zmiana. Uprawnienia NTFS: grupa ${group} — Modyfikacja${removeUsers ? '; usuń dostęp grupy Użytkownicy (wyłącz dziedziczenie, zachowując pozostałe uprawnienia)' : ''}.`,
    ...(profiles ? [`Utwórz folder ${profiles.path} udostępniony jako ${profiles.name} (grupa ${group}: Pełna kontrola w udziale) i skonfiguruj dla utworzonych kont profil mobilny \\\\${host}\\${profiles.name}\\%username%.`] : []),
    ...(home ? [`Utwórz folder ${home.path} udostępniony jako ${home.name} i ustaw dla kont folder macierzysty: dysk ${home.drive} → \\\\${host}\\${home.name}\\%username%.`] : []),
    `Utwórz obiekt zasad grupy ${gpo.name} połączony z jednostką ${ou}, który: ${userGpo.map((id) => `„${gpoDef(id).name}” — Włączone`).join('; ')}${gpo.msg ? `; komunikat przy logowaniu — tytuł „${gpo.msg.title}”, tekst „${gpo.msg.text}”` : ''}.`,
    ...(quotaMB ? [`Zainstaluj „Menedżer zasobów serwera plików” i ustaw na folderze ${sharePath} przydział twardy ${quotaMB} MB.`] : []),
    `Na stacji roboczej ustaw serwer DNS ${ip} i dołącz ją do domeny ${domain}.`,
  ];
  return { x, host, ip, domain, ou, group, users, password, share: { path: sharePath, name: shareName }, profiles, home, gpo, quotaMB, removeUsers, steps };
}

export function serverForTask(t: WinTask): WinServer {
  return createServer(t.host, t.ip, `STACJA${t.x}`);
}

const uncEq = (a: string, b: string) => a.trim().toLowerCase().replace(/%username%$/i, '%username%') === b.toLowerCase();

export function gradeWin(t: WinTask, s: WinServer): ModuleCheck[] {
  const c: ModuleCheck[] = [];
  const ok = (label: string, cond: boolean, detail: string | undefined, points = 1) => c.push({ label, ok: cond, detail: cond ? undefined : detail, points });
  ok('Rola AD DS zainstalowana', s.roles.ADDS, 'Dodaj rolę w Menedżerze serwera');
  ok(`Kontroler domeny ${t.domain}`, s.domain === t.domain, s.domain ? `Domena: ${s.domain}` : 'Serwer nie został promowany do roli kontrolera domeny', 2);
  ok(`Jednostka organizacyjna ${t.ou}`, s.ous.some((o) => eq(o, t.ou)), `Jednostki: ${s.ous.join(', ') || '—'}`);
  const g = s.groups.find((x) => eq(x.name, t.group));
  ok(`Grupa ${t.group}: globalna, zabezpieczeń, w OU ${t.ou}`, !!g && g.scope === 'global' && g.type === 'security' && eq(g.ou, t.ou), g ? `Jest: ${g.scope === 'global' ? 'globalna' : g.scope === 'local' ? 'lokalna domeny' : 'uniwersalna'}, ${g.type === 'security' ? 'zabezpieczeń' : 'dystrybucyjna'}, w ${g.ou}` : 'Brak grupy');
  for (const want of t.users) {
    const u = s.users.find((x) => eq(x.login, want.login));
    const errs: string[] = [];
    if (!u) errs.push('brak konta');
    else {
      if (!eq(u.ou, t.ou)) errs.push(`konto w ${u.ou} zamiast w ${t.ou}`);
      if (!eq(u.first, want.first) || !eq(u.last, want.last)) errs.push(`imię i nazwisko: ${u.first} ${u.last}`);
      if (u.password !== t.password) errs.push('inne hasło');
      if (!u.mustChange) errs.push('brak wymuszenia zmiany hasła przy logowaniu');
      if (u.disabled) errs.push('konto wyłączone');
      if (!g?.members.some((m) => eq(m, u.login))) errs.push(`nie należy do grupy ${t.group}`);
    }
    ok(`Konto ${want.login} (${want.first} ${want.last})`, !errs.length, errs.join('; '), 2);
  }
  const f = folderOf(s, t.share.path);
  ok(`Folder ${t.share.path} udostępniony jako ${t.share.name}`, !!f?.share && eq(f.share.name, t.share.name), !f ? 'Brak folderu' : f.share ? `Nazwa udziału: ${f.share.name}` : 'Folder nie jest udostępniony');
  const sp = f?.share?.perms.find((p) => eq(p.principal, t.group));
  ok(`Udział ${t.share.name}: ${t.group} — Zmiana`, !!sp && sp.level === 'change' && !sp.deny, sp ? `Jest: ${SHARE_LABEL[sp.level]}${sp.deny ? ' (odmowa)' : ''}` : 'Brak wpisu dla grupy w uprawnieniach udziału');
  const ace = f?.acl.find((a) => eq(a.principal, t.group) && !a.deny);
  ok(`NTFS ${t.share.path}: ${t.group} — Modyfikacja`, ace?.level === 'modify', ace ? `Jest: ${NTFS_LABEL[ace.level]}` : 'Brak wpisu dla grupy na karcie Zabezpieczenia');
  if (t.removeUsers) {
    const still = f?.acl.some((a) => eq(a.principal, BUILTIN.users));
    ok('Grupa Użytkownicy usunięta z uprawnień NTFS (dziedziczenie wyłączone)', !!f && !f.inherit && !still, !f ? 'Brak folderu' : f.inherit ? 'Dziedziczenie jest nadal włączone' : 'Wpis „Użytkownicy” nadal istnieje', 2);
    ok('Administratorzy zachowali pełną kontrolę', !!f?.acl.some((a) => eq(a.principal, BUILTIN.admins) && a.level === 'full'), 'Usunięto uprawnienia Administratorów — przy wyłączaniu dziedziczenia wybierz „Konwertuj uprawnienia dziedziczone na jawne”');
  }
  const u0 = t.users.map((w) => s.users.find((x) => eq(x.login, w.login)));
  if (t.profiles) {
    const pf = folderOf(s, t.profiles.path);
    ok(`Udział ${t.profiles.name} dla profili mobilnych`, !!pf?.share && eq(pf.share.name, t.profiles.name), pf ? 'Folder nie jest udostępniony pod właściwą nazwą' : `Brak folderu ${t.profiles.path}`);
    const want = `\\\\${t.host}\\${t.profiles.name}\\%username%`.toLowerCase();
    const bad = u0.filter((u) => !u || !(uncEq(u.profilePath, want) || eq(u.profilePath, `\\\\${t.host}\\${t.profiles!.name}\\${u.login}`)));
    ok(`Profil mobilny \\\\${t.host}\\${t.profiles.name}\\%username%`, !bad.length, `Brak/zła ścieżka profilu: ${bad.map((u) => u?.login ?? '?').join(', ')}`, 2);
  }
  if (t.home) {
    const hf = folderOf(s, t.home.path);
    ok(`Udział ${t.home.name} dla folderów macierzystych`, !!hf?.share && eq(hf.share.name, t.home.name), hf ? 'Folder nie jest udostępniony pod właściwą nazwą' : `Brak folderu ${t.home.path}`);
    const want = `\\\\${t.host}\\${t.home.name}\\%username%`.toLowerCase();
    const bad = u0.filter((u) => !u || !eq(u.homeDrive, t.home!.drive) || !(uncEq(u.homePath, want) || eq(u.homePath, `\\\\${t.host}\\${t.home!.name}\\${u.login}`)));
    ok(`Folder macierzysty ${t.home.drive} → \\\\${t.host}\\${t.home.name}\\%username%`, !bad.length, `Źle ustawiony folder macierzysty: ${bad.map((u) => u?.login ?? '?').join(', ')}`, 2);
  }
  const gp = s.gpos.find((x) => eq(x.name, t.gpo.name));
  ok(`GPO ${t.gpo.name} połączony z ${t.ou}`, !!gp && gp.links.some((l) => eq(l, t.ou)), gp ? `Połączenia: ${gp.links.join(', ') || 'brak'}` : 'Brak obiektu GPO');
  for (const id of t.gpo.settings) {
    const v = gp?.settings[id];
    const def = gpoDef(id);
    const want = id === 'msg-title' ? t.gpo.msg?.title : id === 'msg-text' ? t.gpo.msg?.text : undefined;
    const good = v?.state === 'enabled' && (want === undefined || (v.value ?? '').trim() === want);
    ok(`GPO: ${def.name}${want ? ` = „${want}”` : ' — Włączone'}`, good, v ? `Jest: ${v.state === 'enabled' ? 'Włączone' : 'Wyłączone'}${v.value ? ` „${v.value}”` : ''}` : 'Nie skonfigurowano');
  }
  if (t.quotaMB) {
    const q = s.quotas.find((x) => eq(x.path, t.share.path));
    ok(`Przydział twardy ${t.quotaMB} MB na ${t.share.path}`, !!q && q.limitMB === t.quotaMB && q.hard, q ? `Jest: ${q.limitMB} MB, ${q.hard ? 'twardy' : 'miękki'}` : 'Brak przydziału');
  }
  ok(`Stacja: DNS ${t.ip}`, s.station.dns === t.ip, `Jest: ${s.station.dns}`);
  ok(`Stacja dołączona do domeny ${t.domain}`, s.station.domain === t.domain, 'Stacja jest w grupie roboczej', 2);
  return c;
}

/** Rozwiązanie wzorcowe (testy) */
export function solveWin(t: WinTask): WinServer {
  const s = serverForTask(t);
  const must = (e: string | null) => {
    if (e) throw new Error(e);
  };
  must(setRole(s, 'ADDS', true));
  must(promote(s, t.domain, 'Dsrm#2025'));
  must(addOu(s, t.ou));
  must(addGroup(s, { name: t.group, ou: t.ou, scope: 'global', type: 'security' }));
  for (const u of t.users) {
    must(addUser(s, { login: u.login, first: u.first, last: u.last, ou: t.ou, password: t.password, mustChange: true, neverExpires: false, disabled: false, profilePath: '', homeDrive: '', homePath: '' }, t.password));
    must(addMember(s, t.group, u.login));
  }
  must(addFolder(s, t.share.path));
  must(setShare(s, t.share.path, t.share.name));
  must(setSharePerm(s, t.share.path, t.group, 'change'));
  must(setAce(s, t.share.path, t.group, 'modify'));
  if (t.removeUsers) {
    must(setInherit(s, t.share.path, false, true));
    must(setAce(s, t.share.path, BUILTIN.users, null));
  }
  if (t.profiles) {
    must(addFolder(s, t.profiles.path));
    must(setShare(s, t.profiles.path, t.profiles.name));
    must(setSharePerm(s, t.profiles.path, t.group, 'full'));
    for (const u of t.users) must(updateUser(s, u.login, { profilePath: `\\\\${t.host}\\${t.profiles.name}\\%username%` }));
  }
  if (t.home) {
    must(addFolder(s, t.home.path));
    must(setShare(s, t.home.path, t.home.name));
    for (const u of t.users) must(updateUser(s, u.login, { homeDrive: t.home.drive, homePath: `\\\\${t.host}\\${t.home.name}\\%username%` }));
  }
  must(addGpo(s, t.gpo.name, t.ou));
  for (const id of t.gpo.settings) must(setGpoSetting(s, t.gpo.name, id, { state: 'enabled', value: id === 'msg-title' ? t.gpo.msg?.title : id === 'msg-text' ? t.gpo.msg?.text : undefined }));
  if (t.quotaMB) {
    must(setRole(s, 'FSRM', true));
    must(setQuota(s, t.share.path, t.quotaMB, true));
  }
  must(setStationDns(s, t.ip));
  must(joinDomain(s, t.domain, 'Administrator'));
  return s;
}
