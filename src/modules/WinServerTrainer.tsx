// ===== Moduł 16 — symulator Windows Server (kreatory i konsole administracyjne) =====
import { useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { ClipboardCheck, Dices, FolderOpen, Monitor, Plus, Server, Shield, Trash2, TriangleAlert, User, Users, X } from 'lucide-react';
import { Badge, Button, cx, Section, Tabs } from '../components/ui';
import { autosaveDraft, restoreDraft, newSeed, rngFrom, scoreOf, useStats, type ModuleCheck } from './common';
import {
  addFolder,
  addGpo,
  addGroup,
  addMember,
  addOu,
  addUser,
  BUILTIN,
  effectiveAccess,
  folderOf,
  generateWinTask,
  GPO_SETTINGS,
  gradeWin,
  joinDomain,
  linkGpo,
  NTFS_LABEL,
  passwordPolicy,
  promote,
  RANK_LABEL,
  removeMember,
  removeOu,
  removeUser,
  resetPassword,
  ROLES,
  serverForTask,
  setAce,
  setGpoSetting,
  setInherit,
  setQuota,
  setRole,
  setShare,
  setSharePerm,
  setStationDns,
  SHARE_LABEL,
  updateUser,
  type AdUser,
  type GpoState,
  type GroupScope,
  type NtfsLevel,
  type RoleId,
  type ShareLevel,
  type WinServer,
  type WinTask,
} from './winserver';
import { CheckList } from './LinuxTrainer';

// ---------------------------------------------------------------- stan modułu
interface WinState {
  seed: number;
  task: WinTask;
  server: WinServer;
  result: ModuleCheck[] | null;
  error: string | null;
  log: string[];
  set: (p: Partial<WinState>) => void;
}
const freshWin = (seed = newSeed()) => {
  const task = generateWinTask(rngFrom(seed));
  return { seed, task, server: serverForTask(task), result: null, error: null, log: [] as string[] };
};
type WinDraft = Pick<WinState, 'seed' | 'server' | 'log'>;
const useWin = create<WinState>((set) => ({
  ...restoreDraft(
    'winserver',
    (d: WinDraft) => {
      if (!d.server.folders || !d.server.gpos) throw new Error('niepełny zapis');
      return { ...freshWin(d.seed), server: d.server, log: d.log };
    },
    () => freshWin(),
  ),
  set: (p) => set(p),
}));
autosaveDraft('winserver', useWin, ({ seed, server, log }): WinDraft => ({ seed, server, log }));

/** Wykonuje operację na kopii stanu serwera; błąd pokazuje jako okno dialogowe */
function act(fn: (s: WinServer) => string | null, ok?: string): boolean {
  const st = useWin.getState();
  const s = structuredClone(st.server);
  const err = fn(s);
  if (err) {
    st.set({ error: err });
    return false;
  }
  st.set({ server: s, result: null, error: null, log: ok ? [ok, ...st.log].slice(0, 60) : st.log });
  return true;
}

// ---------------------------------------------------------------- elementy UI
function Pane({ title, icon, children, right }: { title: string; icon: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="rounded-md border border-slate-600 bg-slate-100 text-slate-900 h-full flex flex-col overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-1.5 bg-white border-b border-slate-300 text-xs shrink-0">
        {icon}
        <span className="flex-1 font-medium">{title}</span>
        {right}
      </div>
      <div className="flex-1 min-h-0 overflow-auto text-[12.5px]">{children}</div>
    </div>
  );
}

function WBtn({ children, onClick, disabled, primary }: { children: ReactNode; onClick: () => void; disabled?: boolean; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cx('px-3 py-1 rounded-sm border text-xs cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed', primary ? 'bg-sky-600 border-sky-700 text-white hover:bg-sky-500' : 'bg-white border-slate-400 hover:bg-slate-100')}
    >
      {children}
    </button>
  );
}

function WInput({ value, onChange, placeholder, type = 'text', className }: { value: string; onChange: (v: string) => void; placeholder?: string; type?: string; className?: string }) {
  return (
    <input
      type={type}
      value={value}
      placeholder={placeholder}
      spellCheck={false}
      onChange={(e) => onChange(e.target.value)}
      className={cx('border border-slate-400 bg-white px-1.5 py-0.5 rounded-sm outline-none focus:border-sky-600 text-slate-900 placeholder:text-slate-400', className)}
    />
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex items-center gap-2">
      <span className="w-40 shrink-0 text-slate-600">{label}</span>
      {children}
    </label>
  );
}

function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-1.5 cursor-pointer">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

const principalsOf = (s: WinServer) => [...Object.values(BUILTIN), ...s.groups.filter((g) => !g.builtin).map((g) => g.name), ...s.users.map((u) => u.login)];

// ---------------------------------------------------------------- Menedżer serwera
function ServerManager() {
  const s = useWin((x) => x.server);
  const [roles, setRoles] = useState<Record<RoleId, boolean>>(s.roles);
  const [dom, setDom] = useState('');
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  return (
    <Pane title="Menedżer serwera — Pulpit nawigacyjny" icon={<Server size={13} className="text-sky-700" />}>
      <div className="p-3 space-y-4">
        <div className="grid grid-cols-3 gap-2 text-xs">
          <div className="bg-white border border-slate-300 p-2">
            <div className="text-slate-500">Nazwa komputera</div>
            <div className="font-semibold">{s.hostname}</div>
          </div>
          <div className="bg-white border border-slate-300 p-2">
            <div className="text-slate-500">Ethernet</div>
            <div className="font-semibold">{s.ip} (statyczny)</div>
          </div>
          <div className="bg-white border border-slate-300 p-2">
            <div className="text-slate-500">Domena / grupa robocza</div>
            <div className="font-semibold">{s.domain ?? 'WORKGROUP'}</div>
          </div>
        </div>
        <div className="bg-white border border-slate-300">
          <div className="px-3 py-1.5 border-b border-slate-200 font-semibold">Kreator dodawania ról i funkcji — Role serwera</div>
          <div className="p-3 space-y-1.5">
            {ROLES.map((r) => (
              <label key={r.id} className="flex items-start gap-2 cursor-pointer">
                <input type="checkbox" className="mt-0.5" checked={roles[r.id]} onChange={(e) => setRoles({ ...roles, [r.id]: e.target.checked })} />
                <span>
                  {r.name} {s.roles[r.id] && <span className="text-emerald-700 text-[11px]">(zainstalowano)</span>}
                  <span className="block text-[11px] text-slate-500">{r.desc}</span>
                </span>
              </label>
            ))}
            <div className="flex gap-2 pt-1">
              <WBtn
                primary
                onClick={() =>
                  act((x) => {
                    for (const r of ROLES) {
                      const e = setRole(x, r.id, roles[r.id]);
                      if (e) return e;
                    }
                    return null;
                  }, 'Menedżer serwera: zaktualizowano role serwera') || setRoles(useWin.getState().server.roles)
                }
              >
                Zainstaluj / usuń zaznaczone
              </WBtn>
            </div>
          </div>
        </div>
        <div className={cx('bg-white border border-slate-300', !s.roles.ADDS && 'opacity-60')}>
          <div className="px-3 py-1.5 border-b border-slate-200 font-semibold flex items-center gap-2">
            {s.roles.ADDS && !s.domain && <TriangleAlert size={13} className="text-amber-500" />}
            Kreator konfiguracji usług domenowych Active Directory
          </div>
          {s.domain ? (
            <div className="p-3 text-emerald-700">
              Serwer jest kontrolerem domeny <b>{s.domain}</b> (NetBIOS: {s.netbios}). Zasady haseł domeny: min. {passwordPolicy(s).min} znaków, złożoność {passwordPolicy(s).complex ? 'wymagana' : 'wyłączona'}.
            </div>
          ) : (
            <div className="p-3 space-y-2">
              <div className="text-slate-600">Operacja wdrażania: Dodaj nowy las</div>
              <Row label="Nazwa domeny głównej">
                <WInput value={dom} onChange={setDom} placeholder="np. firma.local" className="w-64" />
              </Row>
              <Row label="Hasło DSRM">
                <WInput type="password" value={p1} onChange={setP1} className="w-64" />
              </Row>
              <Row label="Potwierdź hasło">
                <WInput type="password" value={p2} onChange={setP2} className="w-64" />
              </Row>
              <WBtn primary disabled={!s.roles.ADDS} onClick={() => (p1 !== p2 ? useWin.getState().set({ error: 'Hasła DSRM są różne.' }) : act((x) => promote(x, dom, p1), `Promowano serwer do kontrolera domeny ${dom.trim().toLowerCase()} — serwer został uruchomiony ponownie`))}>
                Promuj ten serwer do roli kontrolera domeny
              </WBtn>
            </div>
          )}
        </div>
      </div>
    </Pane>
  );
}

// ---------------------------------------------------------------- Użytkownicy i komputery AD
type AdSel = { kind: 'container'; name: string } | { kind: 'user'; login: string } | { kind: 'group'; name: string };

const emptyUser = (ou: string): AdUser & { password2: string } => ({ login: '', first: '', last: '', ou, password: '', password2: '', mustChange: true, neverExpires: false, disabled: false, profilePath: '', homeDrive: '', homePath: '' });

function AdUsers() {
  const s = useWin((x) => x.server);
  const [sel, setSel] = useState<AdSel>({ kind: 'container', name: 'Users' });
  const [dlg, setDlg] = useState<null | 'ou' | 'user' | 'group'>(null);
  const [ouName, setOuName] = useState('');
  const [nu, setNu] = useState(emptyUser('Users'));
  const [ng, setNg] = useState<{ name: string; scope: GroupScope; type: 'security' | 'distribution' }>({ name: '', scope: 'global', type: 'security' });
  if (!s.domain) return <Pane title="Użytkownicy i komputery usługi Active Directory" icon={<Users size={13} className="text-sky-700" />}><div className="p-4 text-slate-600">Nie można odnaleźć domeny. Serwer nie jest kontrolerem domeny — najpierw zainstaluj rolę AD DS i promuj serwer.</div></Pane>;
  const container = sel.kind === 'container' ? sel.name : sel.kind === 'user' ? s.users.find((u) => u.login === sel.login)?.ou ?? 'Users' : s.groups.find((g) => g.name === sel.name)?.ou ?? 'Users';
  const containers = ['Users', 'Computers', ...s.ous];
  const objs = [
    ...s.users.filter((u) => u.ou === container).map((u) => ({ type: 'Użytkownik', name: `${u.first} ${u.last}`.trim() || u.login, id: { kind: 'user', login: u.login } as AdSel, desc: u.login })),
    ...s.groups.filter((g) => g.ou === container).map((g) => ({ type: `Grupa zabezpieczeń — ${g.scope === 'global' ? 'Globalna' : g.scope === 'local' ? 'Lokalna domeny' : 'Uniwersalna'}`, name: g.name, id: { kind: 'group', name: g.name } as AdSel, desc: g.type === 'distribution' ? 'dystrybucyjna' : '' })),
    ...(container === 'Computers' ? s.computers.map((c) => ({ type: 'Komputer', name: c, id: { kind: 'container', name: 'Computers' } as AdSel, desc: '' })) : []),
  ];
  return (
    <Pane title="Użytkownicy i komputery usługi Active Directory" icon={<Users size={13} className="text-sky-700" />}>
      <div className="flex h-full">
        <div className="w-48 shrink-0 border-r border-slate-300 bg-white p-2 space-y-0.5">
          <div className="font-semibold">🌐 {s.domain}</div>
          {containers.map((c) => (
            <button key={c} type="button" onClick={() => setSel({ kind: 'container', name: c })} className={cx('block w-full text-left pl-4 pr-1 rounded cursor-pointer', container === c ? 'bg-sky-100' : 'hover:bg-slate-100')}>
              {s.ous.includes(c) ? '📂' : '📁'} {c}
            </button>
          ))}
          <div className="pt-2 space-y-1">
            <WBtn onClick={() => (setDlg('ou'), setOuName(''))}>
              <Plus size={11} className="inline" /> Jednostka organizacyjna
            </WBtn>
            {s.ous.includes(container) && (
              <WBtn onClick={() => confirm(`Usunąć jednostkę ${container}?`) && act((x) => removeOu(x, container), `Usunięto OU ${container}`) && setSel({ kind: 'container', name: 'Users' })}>
                <Trash2 size={11} className="inline" /> Usuń OU
              </WBtn>
            )}
          </div>
        </div>
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="flex gap-1 p-2 border-b border-slate-300 bg-slate-50">
            <WBtn onClick={() => (setDlg('user'), setNu(emptyUser(container)))} disabled={container === 'Computers'}>
              <User size={11} className="inline" /> Nowy użytkownik
            </WBtn>
            <WBtn onClick={() => (setDlg('group'), setNg({ name: '', scope: 'global', type: 'security' }))} disabled={container === 'Computers'}>
              <Users size={11} className="inline" /> Nowa grupa
            </WBtn>
            <span className="flex-1" />
            <span className="text-slate-500 self-center">Kontener: {container}</span>
          </div>
          <table className="w-full bg-white">
            <thead>
              <tr className="text-left bg-slate-200 text-xs">
                <th className="px-2 py-1">Nazwa</th>
                <th className="px-2 py-1">Typ</th>
                <th className="px-2 py-1">Opis</th>
              </tr>
            </thead>
            <tbody>
              {objs.map((o, i) => (
                <tr
                  key={i}
                  onClick={() => setSel(o.id)}
                  className={cx('border-t border-slate-200 cursor-pointer', (sel.kind === 'user' && o.id.kind === 'user' && sel.login === o.id.login) || (sel.kind === 'group' && o.id.kind === 'group' && sel.name === o.id.name) ? 'bg-sky-100' : 'hover:bg-slate-50')}
                >
                  <td className="px-2 py-0.5">{o.name}</td>
                  <td className="px-2 py-0.5">{o.type}</td>
                  <td className="px-2 py-0.5 text-slate-500">{o.desc}</td>
                </tr>
              ))}
              {!objs.length && (
                <tr>
                  <td colSpan={3} className="px-2 py-2 text-slate-500">
                    Brak obiektów w tym kontenerze.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <div className="flex-1 overflow-auto p-2">
            {sel.kind === 'user' && <UserProps key={sel.login} login={sel.login} onRemoved={() => setSel({ kind: 'container', name: container })} />}
            {sel.kind === 'group' && <GroupProps key={sel.name} name={sel.name} />}
          </div>
        </div>
      </div>
      {dlg && (
        <Dialog title={dlg === 'ou' ? 'Nowy obiekt — Jednostka organizacyjna' : dlg === 'user' ? `Nowy obiekt — Użytkownik (w: ${s.domain}/${container})` : `Nowy obiekt — Grupa (w: ${s.domain}/${container})`} onClose={() => setDlg(null)}>
          {dlg === 'ou' && (
            <div className="space-y-2">
              <Row label="Nazwa">
                <WInput value={ouName} onChange={setOuName} className="w-56" />
              </Row>
              <WBtn primary onClick={() => act((x) => addOu(x, ouName), `Utworzono OU ${ouName.trim()}`) && (setDlg(null), setSel({ kind: 'container', name: ouName.trim() }))}>
                OK
              </WBtn>
            </div>
          )}
          {dlg === 'user' && (
            <div className="space-y-1.5">
              <Row label="Imię">
                <WInput value={nu.first} onChange={(v) => setNu({ ...nu, first: v })} className="w-56" />
              </Row>
              <Row label="Nazwisko">
                <WInput value={nu.last} onChange={(v) => setNu({ ...nu, last: v })} className="w-56" />
              </Row>
              <Row label="Nazwa logowania">
                <WInput value={nu.login} onChange={(v) => setNu({ ...nu, login: v })} className="w-40" />
                <span className="text-slate-500">@{s.domain}</span>
              </Row>
              <Row label="Hasło">
                <WInput type="password" value={nu.password} onChange={(v) => setNu({ ...nu, password: v })} className="w-56" />
              </Row>
              <Row label="Potwierdź hasło">
                <WInput type="password" value={nu.password2} onChange={(v) => setNu({ ...nu, password2: v })} className="w-56" />
              </Row>
              <div className="pl-[168px] space-y-0.5">
                <Check checked={nu.mustChange} onChange={(v) => setNu({ ...nu, mustChange: v })} label="Użytkownik musi zmienić hasło przy następnym logowaniu" />
                <Check checked={nu.neverExpires} onChange={(v) => setNu({ ...nu, neverExpires: v })} label="Hasło nigdy nie wygasa" />
                <Check checked={nu.disabled} onChange={(v) => setNu({ ...nu, disabled: v })} label="Konto jest wyłączone" />
              </div>
              <WBtn primary onClick={() => act((x) => addUser(x, nu, nu.password2), `Utworzono użytkownika ${nu.login.trim()} w ${container}`) && (setDlg(null), setSel({ kind: 'user', login: nu.login.trim() }))}>
                Zakończ
              </WBtn>
            </div>
          )}
          {dlg === 'group' && (
            <div className="space-y-2">
              <Row label="Nazwa grupy">
                <WInput value={ng.name} onChange={(v) => setNg({ ...ng, name: v })} className="w-56" />
              </Row>
              <div className="flex gap-8 pl-2">
                <fieldset className="space-y-0.5">
                  <legend className="text-slate-600">Zakres grupy</legend>
                  {(
                    [
                      ['local', 'Lokalna domeny'],
                      ['global', 'Globalna'],
                      ['universal', 'Uniwersalna'],
                    ] as const
                  ).map(([v, l]) => (
                    <label key={v} className="flex items-center gap-1.5">
                      <input type="radio" checked={ng.scope === v} onChange={() => setNg({ ...ng, scope: v })} /> {l}
                    </label>
                  ))}
                </fieldset>
                <fieldset className="space-y-0.5">
                  <legend className="text-slate-600">Typ grupy</legend>
                  {(
                    [
                      ['security', 'Zabezpieczenia'],
                      ['distribution', 'Dystrybucyjna'],
                    ] as const
                  ).map(([v, l]) => (
                    <label key={v} className="flex items-center gap-1.5">
                      <input type="radio" checked={ng.type === v} onChange={() => setNg({ ...ng, type: v })} /> {l}
                    </label>
                  ))}
                </fieldset>
              </div>
              <WBtn primary onClick={() => act((x) => addGroup(x, { ...ng, ou: container }), `Utworzono grupę ${ng.name.trim()}`) && (setDlg(null), setSel({ kind: 'group', name: ng.name.trim() }))}>
                OK
              </WBtn>
            </div>
          )}
        </Dialog>
      )}
    </Pane>
  );
}

function UserProps({ login, onRemoved }: { login: string; onRemoved: () => void }) {
  const s = useWin((x) => x.server);
  const u = s.users.find((x) => x.login === login);
  const [tab, setTab] = useState<'konto' | 'profil' | 'grupy'>('konto');
  const [prof, setProf] = useState({ profilePath: u?.profilePath ?? '', homeDrive: u?.homeDrive ?? 'Z:', homePath: u?.homePath ?? '', connect: !!u?.homePath });
  const [pw, setPw] = useState({ a: '', b: '', must: true });
  const [grp, setGrp] = useState('');
  if (!u) return null;
  const member = s.groups.filter((g) => g.members.includes(u.login));
  return (
    <div className="bg-white border border-slate-300">
      <div className="px-3 py-1.5 border-b border-slate-200 font-semibold flex items-center gap-2">
        Właściwości: {u.first} {u.last} ({u.login}@{s.domain})
        <span className="flex-1" />
        <button type="button" className="text-rose-600 text-xs cursor-pointer" onClick={() => confirm(`Usunąć konto ${u.login}?`) && act((x) => (removeUser(x, u.login), null), `Usunięto konto ${u.login}`) && onRemoved()}>
          Usuń konto
        </button>
      </div>
      <div className="flex gap-1 px-2 pt-2 border-b border-slate-200">
        {(
          [
            ['konto', 'Konto'],
            ['profil', 'Profil'],
            ['grupy', 'Członek grupy'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={cx('px-3 py-1 text-xs border border-b-0 rounded-t cursor-pointer', tab === k ? 'bg-white border-slate-300' : 'border-transparent text-slate-500')}>
            {l}
          </button>
        ))}
      </div>
      <div className="p-3 space-y-2">
        {tab === 'konto' && (
          <>
            <div className="space-y-0.5">
              <Check checked={u.mustChange} onChange={(v) => act((x) => updateUser(x, u.login, { mustChange: v }), `${u.login}: zmiana hasła przy logowaniu = ${v ? 'tak' : 'nie'}`)} label="Użytkownik musi zmienić hasło przy następnym logowaniu" />
              <Check checked={u.neverExpires} onChange={(v) => act((x) => updateUser(x, u.login, { neverExpires: v, ...(v ? { mustChange: false } : {}) }))} label="Hasło nigdy nie wygasa" />
              <Check checked={u.disabled} onChange={(v) => act((x) => updateUser(x, u.login, { disabled: v }), `${u.login}: konto ${v ? 'wyłączone' : 'włączone'}`)} label="Konto jest wyłączone" />
            </div>
            <div className="border-t border-slate-200 pt-2 space-y-1">
              <div className="font-medium">Resetuj hasło</div>
              <Row label="Nowe hasło">
                <WInput type="password" value={pw.a} onChange={(v) => setPw({ ...pw, a: v })} className="w-48" />
              </Row>
              <Row label="Potwierdź hasło">
                <WInput type="password" value={pw.b} onChange={(v) => setPw({ ...pw, b: v })} className="w-48" />
              </Row>
              <Check checked={pw.must} onChange={(v) => setPw({ ...pw, must: v })} label="Użytkownik musi zmienić hasło przy następnym logowaniu" />
              <WBtn onClick={() => act((x) => resetPassword(x, u.login, pw.a, pw.b, pw.must), `${u.login}: zresetowano hasło`) && setPw({ a: '', b: '', must: true })}>Resetuj</WBtn>
            </div>
          </>
        )}
        {tab === 'profil' && (
          <>
            <div className="font-medium">Profil użytkownika</div>
            <Row label="Ścieżka profilu">
              <WInput value={prof.profilePath} onChange={(v) => setProf({ ...prof, profilePath: v })} placeholder="\\SERWER\profile\%username%" className="w-80" />
            </Row>
            <div className="font-medium pt-2">Folder macierzysty</div>
            <label className="flex items-center gap-1.5">
              <input type="radio" checked={!prof.connect} onChange={() => setProf({ ...prof, connect: false })} /> Ścieżka lokalna (brak)
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" checked={prof.connect} onChange={() => setProf({ ...prof, connect: true })} /> Podłącz
              <select value={prof.homeDrive} onChange={(e) => setProf({ ...prof, homeDrive: e.target.value })} disabled={!prof.connect} className="border border-slate-400 bg-white px-1">
                {'DEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => (
                  <option key={l}>{l}:</option>
                ))}
              </select>
              do:
              <WInput value={prof.homePath} onChange={(v) => setProf({ ...prof, homePath: v })} placeholder="\\SERWER\domowe\%username%" className="w-72" />
            </label>
            <WBtn
              primary
              onClick={() =>
                act(
                  (x) => updateUser(x, u.login, { profilePath: prof.profilePath.trim(), homeDrive: prof.connect ? prof.homeDrive : '', homePath: prof.connect ? prof.homePath.trim() : '' }),
                  `${u.login}: zapisano profil i folder macierzysty`,
                )
              }
            >
              Zastosuj
            </WBtn>
            <div className="text-[11px] text-slate-500">%username% zostanie zastąpione nazwą logowania. Folder udziału musi istnieć i być udostępniony.</div>
          </>
        )}
        {tab === 'grupy' && (
          <>
            <ul className="list-disc pl-5">
              {member.map((g) => (
                <li key={g.name}>
                  {g.name}{' '}
                  {!g.builtin && (
                    <button type="button" className="text-rose-600 text-[11px] cursor-pointer" onClick={() => act((x) => (removeMember(x, g.name, u.login), null), `${u.login} usunięty z ${g.name}`)}>
                      usuń
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <div className="flex items-center gap-2">
              <WInput value={grp} onChange={setGrp} placeholder="nazwa grupy" className="w-48" />
              <WBtn onClick={() => act((x) => addMember(x, grp.trim(), u.login), `${u.login} dodany do ${grp.trim()}`) && setGrp('')}>Dodaj…</WBtn>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function GroupProps({ name }: { name: string }) {
  const s = useWin((x) => x.server);
  const g = s.groups.find((x) => x.name === name);
  const [m, setM] = useState('');
  if (!g) return null;
  return (
    <div className="bg-white border border-slate-300 p-3 space-y-2">
      <div className="font-semibold">
        Właściwości grupy {g.name} — {g.scope === 'global' ? 'globalna' : g.scope === 'local' ? 'lokalna domeny' : 'uniwersalna'}, {g.type === 'security' ? 'zabezpieczeń' : 'dystrybucyjna'}
      </div>
      <div className="font-medium">Członkowie</div>
      <ul className="list-disc pl-5">
        {g.members.map((x) => (
          <li key={x}>
            {x}{' '}
            <button type="button" className="text-rose-600 text-[11px] cursor-pointer" onClick={() => act((st) => (removeMember(st, g.name, x), null), `${x} usunięty z ${g.name}`)}>
              usuń
            </button>
          </li>
        ))}
        {!g.members.length && <li className="list-none text-slate-500">brak członków</li>}
      </ul>
      <div className="flex items-center gap-2">
        <WInput value={m} onChange={setM} placeholder="login użytkownika lub nazwa grupy" className="w-64" />
        <WBtn onClick={() => act((st) => addMember(st, g.name, m.trim()), `${m.trim()} dodany do ${g.name}`) && setM('')}>Dodaj</WBtn>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Eksplorator: udziały i NTFS
function Files() {
  const s = useWin((x) => x.server);
  const [path, setPath] = useState<string | null>(s.folders[0]?.path ?? null);
  const [np, setNp] = useState('C:\\');
  const [tab, setTab] = useState<'share' | 'sec' | 'eff'>('share');
  const f = path ? folderOf(s, path) : undefined;
  return (
    <Pane title="Eksplorator plików — Ten komputer" icon={<FolderOpen size={13} className="text-amber-600" />}>
      <div className="flex h-full">
        <div className="w-56 shrink-0 border-r border-slate-300 bg-white p-2 space-y-1">
          <div className="flex gap-1">
            <WInput value={np} onChange={setNp} className="w-36" />
            <WBtn onClick={() => act((x) => addFolder(x, np), `Utworzono folder ${np}`) && (setPath(np.replace(/\\+$/, '')), setNp('C:\\'))}>Nowy</WBtn>
          </div>
          {s.folders.map((x) => (
            <button key={x.path} type="button" onClick={() => setPath(x.path)} className={cx('block w-full text-left px-1 rounded cursor-pointer', f?.path === x.path ? 'bg-sky-100' : 'hover:bg-slate-100')}>
              📁 {x.path} {x.share && <span className="text-sky-700 text-[11px]">⇄ {x.share.name}</span>}
            </button>
          ))}
          {!s.folders.length && <div className="text-slate-500 text-xs">Wpisz ścieżkę (np. C:\Dane) i kliknij „Nowy”.</div>}
        </div>
        <div className="flex-1 min-w-0">
          {f ? (
            <div className="h-full flex flex-col">
              <div className="px-3 py-1.5 font-semibold border-b border-slate-300 bg-white">Właściwości: {f.path}</div>
              <div className="flex gap-1 px-2 pt-2 bg-slate-50 border-b border-slate-200">
                {(
                  [
                    ['share', 'Udostępnianie'],
                    ['sec', 'Zabezpieczenia'],
                    ['eff', 'Dostęp efektywny'],
                  ] as const
                ).map(([k, l]) => (
                  <button key={k} type="button" onClick={() => setTab(k)} className={cx('px-3 py-1 text-xs border border-b-0 rounded-t cursor-pointer', tab === k ? 'bg-white border-slate-300' : 'border-transparent text-slate-500')}>
                    {l}
                  </button>
                ))}
              </div>
              <div className="p-3 flex-1 overflow-auto bg-white">
                {tab === 'share' && <ShareTab key={f.path} path={f.path} />}
                {tab === 'sec' && <SecTab key={f.path} path={f.path} />}
                {tab === 'eff' && <EffTab key={f.path} path={f.path} />}
              </div>
            </div>
          ) : (
            <div className="p-4 text-slate-500">Wybierz lub utwórz folder.</div>
          )}
        </div>
      </div>
    </Pane>
  );
}

function PrincipalPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const s = useWin((x) => x.server);
  return (
    <>
      <input list="principals" value={value} onChange={(e) => onChange(e.target.value)} placeholder="użytkownik lub grupa" className="border border-slate-400 bg-white px-1.5 py-0.5 rounded-sm w-48 text-slate-900" />
      <datalist id="principals">
        {principalsOf(s).map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
    </>
  );
}

function ShareTab({ path }: { path: string }) {
  const s = useWin((x) => x.server);
  const f = folderOf(s, path)!;
  const [name, setName] = useState(f.share?.name ?? path.split('\\').pop() ?? '');
  const [pr, setPr] = useState('');
  const [lvl, setLvl] = useState<ShareLevel>('change');
  const [deny, setDeny] = useState(false);
  return (
    <div className="space-y-3">
      <div className="font-medium">Udostępnianie zaawansowane</div>
      <Check
        checked={!!f.share}
        onChange={(v) => act((x) => setShare(x, path, v ? name : null), v ? `Udostępniono ${path} jako ${name.trim()}` : `Wyłączono udostępnianie ${path}`)}
        label="Udostępnij ten folder"
      />
      <Row label="Nazwa udziału">
        <WInput value={name} onChange={setName} className="w-48" />
        {f.share && name.trim() !== f.share.name && <WBtn onClick={() => act((x) => setShare(x, path, name), `Zmieniono nazwę udziału na ${name.trim()}`)}>Zmień</WBtn>}
      </Row>
      {f.share && (
        <>
          <div className="text-slate-600">
            Ścieżka sieciowa: <span className="mono">\\{s.hostname}\{f.share.name}</span>
          </div>
          <div className="font-medium pt-1">Uprawnienia udziału</div>
          <table className="w-full border border-slate-300">
            <thead>
              <tr className="bg-slate-100 text-left text-xs">
                <th className="px-2">Nazwa grupy lub użytkownika</th>
                <th className="px-2">Uprawnienie</th>
                <th className="px-2" />
              </tr>
            </thead>
            <tbody>
              {f.share.perms.map((p) => (
                <tr key={p.principal} className="border-t border-slate-200">
                  <td className="px-2">{p.principal}</td>
                  <td className="px-2">
                    {p.deny ? 'Odmów: ' : 'Zezwalaj: '}
                    {SHARE_LABEL[p.level]}
                  </td>
                  <td className="px-2 text-right">
                    <button type="button" className="text-rose-600 text-[11px] cursor-pointer" onClick={() => act((x) => setSharePerm(x, path, p.principal, null), `Udział ${f.share!.name}: usunięto ${p.principal}`)}>
                      usuń
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-center gap-2 flex-wrap">
            <PrincipalPicker value={pr} onChange={setPr} />
            <select value={lvl} onChange={(e) => setLvl(e.target.value as ShareLevel)} className="border border-slate-400 bg-white px-1 text-slate-900">
              {(Object.keys(SHARE_LABEL) as ShareLevel[]).map((k) => (
                <option key={k} value={k}>
                  {SHARE_LABEL[k]}
                </option>
              ))}
            </select>
            <Check checked={deny} onChange={setDeny} label="Odmów" />
            <WBtn onClick={() => act((x) => setSharePerm(x, path, pr.trim(), lvl, deny), `Udział ${f.share!.name}: ${pr.trim()} — ${SHARE_LABEL[lvl]}`) && setPr('')}>Dodaj / zmień</WBtn>
          </div>
        </>
      )}
    </div>
  );
}

function SecTab({ path }: { path: string }) {
  const s = useWin((x) => x.server);
  const f = folderOf(s, path)!;
  const [pr, setPr] = useState('');
  const [lvl, setLvl] = useState<NtfsLevel>('modify');
  const [deny, setDeny] = useState(false);
  return (
    <div className="space-y-3">
      <div className="font-medium">Uprawnienia NTFS — {f.path}</div>
      <table className="w-full border border-slate-300">
        <thead>
          <tr className="bg-slate-100 text-left text-xs">
            <th className="px-2">Podmiot zabezpieczeń</th>
            <th className="px-2">Typ</th>
            <th className="px-2">Dostęp</th>
            <th className="px-2">Dziedziczone z</th>
            <th className="px-2" />
          </tr>
        </thead>
        <tbody>
          {f.acl.map((a, i) => (
            <tr key={i} className="border-t border-slate-200">
              <td className="px-2">{a.principal}</td>
              <td className="px-2">{a.deny ? 'Odmów' : 'Zezwalaj'}</td>
              <td className="px-2">{NTFS_LABEL[a.level]}</td>
              <td className="px-2 text-slate-500">{a.inherited ? `${f.path.slice(0, 3)}` : 'Brak'}</td>
              <td className="px-2 text-right">
                <button type="button" className="text-rose-600 text-[11px] cursor-pointer" onClick={() => act((x) => setAce(x, path, a.principal, null), `NTFS ${path}: usunięto ${a.principal}`)}>
                  usuń
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center gap-2 flex-wrap">
        <PrincipalPicker value={pr} onChange={setPr} />
        <select value={lvl} onChange={(e) => setLvl(e.target.value as NtfsLevel)} className="border border-slate-400 bg-white px-1 text-slate-900">
          {(Object.keys(NTFS_LABEL) as NtfsLevel[]).map((k) => (
            <option key={k} value={k}>
              {NTFS_LABEL[k]}
            </option>
          ))}
        </select>
        <Check checked={deny} onChange={setDeny} label="Odmów" />
        <WBtn onClick={() => act((x) => setAce(x, path, pr.trim(), lvl, deny), `NTFS ${path}: ${pr.trim()} — ${deny ? 'odmowa ' : ''}${NTFS_LABEL[lvl]}`) && setPr('')}>Dodaj / zmień</WBtn>
      </div>
      <div className="border-t border-slate-200 pt-2 space-y-1">
        <div className="font-medium">Zaawansowane ustawienia zabezpieczeń</div>
        <div>Dziedziczenie: {f.inherit ? <b className="text-emerald-700">włączone</b> : <b className="text-amber-700">wyłączone</b>}</div>
        {f.inherit ? (
          <div className="flex gap-2 flex-wrap">
            <WBtn onClick={() => act((x) => setInherit(x, path, false, true), `NTFS ${path}: wyłączono dziedziczenie (uprawnienia skonwertowane na jawne)`)}>Wyłącz dziedziczenie → Konwertuj na jawne</WBtn>
            <WBtn onClick={() => confirm('Usunąć wszystkie uprawnienia dziedziczone? Administratorzy mogą utracić dostęp.') && act((x) => setInherit(x, path, false, false), `NTFS ${path}: wyłączono dziedziczenie i usunięto uprawnienia dziedziczone`)}>
              Wyłącz dziedziczenie → Usuń
            </WBtn>
          </div>
        ) : (
          <WBtn onClick={() => act((x) => setInherit(x, path, true, true), `NTFS ${path}: włączono dziedziczenie`)}>Włącz dziedziczenie</WBtn>
        )}
      </div>
    </div>
  );
}

function EffTab({ path }: { path: string }) {
  const s = useWin((x) => x.server);
  const [who, setWho] = useState(s.users[0]?.login ?? '');
  const e = who ? effectiveAccess(s, path, who) : null;
  return (
    <div className="space-y-2">
      <div className="text-slate-600">Dostęp przez sieć to mniejsze z uprawnień udziału i NTFS; odmowa ma pierwszeństwo przed zezwoleniem.</div>
      <Row label="Użytkownik">
        <select value={who} onChange={(ev) => setWho(ev.target.value)} className="border border-slate-400 bg-white px-1 text-slate-900">
          {s.users.map((u) => (
            <option key={u.login}>{u.login}</option>
          ))}
        </select>
      </Row>
      {e ? (
        <table className="border border-slate-300">
          <tbody>
            <tr>
              <td className="px-2 text-slate-600">NTFS</td>
              <td className="px-2 font-medium">{RANK_LABEL[e.ntfs]}</td>
            </tr>
            <tr className="border-t border-slate-200">
              <td className="px-2 text-slate-600">Udział</td>
              <td className="px-2 font-medium">{folderOf(s, path)?.share ? RANK_LABEL[e.share] : 'folder nieudostępniony'}</td>
            </tr>
            <tr className="border-t border-slate-200 bg-sky-50">
              <td className="px-2 text-slate-600">Przez sieć</td>
              <td className="px-2 font-semibold">{RANK_LABEL[e.net]}</td>
            </tr>
          </tbody>
        </table>
      ) : (
        <div className="text-slate-500">Brak użytkowników domeny.</div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- GPMC
function Gpmc() {
  const s = useWin((x) => x.server);
  const [sel, setSel] = useState<string | null>(null);
  const [nn, setNn] = useState('');
  const [target, setTarget] = useState('');
  if (!s.domain) return <Pane title="Zarządzanie zasadami grupy" icon={<Shield size={13} className="text-sky-700" />}><div className="p-4 text-slate-600">Zarządzanie zasadami grupy wymaga domeny Active Directory.</div></Pane>;
  const targets = [s.domain, ...s.ous];
  const g = s.gpos.find((x) => x.name === sel);
  return (
    <Pane title="Zarządzanie zasadami grupy" icon={<Shield size={13} className="text-sky-700" />}>
      <div className="flex h-full">
        <div className="w-64 shrink-0 border-r border-slate-300 bg-white p-2 space-y-1 overflow-auto">
          {targets.map((t) => (
            <div key={t}>
              <div className="font-medium">{t === s.domain ? `🌐 ${t}` : `📂 ${t}`}</div>
              {s.gpos
                .filter((x) => x.links.includes(t))
                .map((x) => (
                  <button key={x.name} type="button" onClick={() => setSel(x.name)} className={cx('block w-full text-left pl-5 rounded cursor-pointer', sel === x.name ? 'bg-sky-100' : 'hover:bg-slate-100')}>
                    📜 {x.name}
                  </button>
                ))}
            </div>
          ))}
          <div className="font-medium pt-2">📁 Obiekty zasad grupy</div>
          {s.gpos.map((x) => (
            <button key={x.id} type="button" onClick={() => setSel(x.name)} className={cx('block w-full text-left pl-5 rounded cursor-pointer', sel === x.name ? 'bg-sky-100' : 'hover:bg-slate-100')}>
              {x.name}
            </button>
          ))}
          <div className="border-t border-slate-200 pt-2 space-y-1">
            <div className="text-xs text-slate-600">Utwórz GPO i połącz je tutaj:</div>
            <WInput value={nn} onChange={setNn} placeholder="nazwa GPO" className="w-full" />
            <select value={target} onChange={(e) => setTarget(e.target.value)} className="border border-slate-400 bg-white px-1 w-full text-slate-900">
              <option value="">(bez połączenia)</option>
              {targets.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <WBtn onClick={() => act((x) => addGpo(x, nn, target || null), `Utworzono GPO ${nn.trim()}${target ? ` połączone z ${target}` : ''}`) && (setSel(nn.trim()), setNn(''))}>Utwórz</WBtn>
          </div>
        </div>
        <div className="flex-1 min-w-0 overflow-auto p-2">
          {g ? (
            <div className="space-y-2">
              <div className="bg-white border border-slate-300 p-2">
                <div className="font-semibold">{g.name}</div>
                <div className="text-xs text-slate-600 mt-1">Połączenia:</div>
                <div className="flex flex-wrap gap-3">
                  {targets.map((t) => (
                    <Check key={t} checked={g.links.includes(t)} onChange={(v) => act((x) => linkGpo(x, g.name, t, v), `GPO ${g.name}: ${v ? 'połączono z' : 'odłączono od'} ${t}`)} label={t} />
                  ))}
                </div>
              </div>
              <div className="bg-white border border-slate-300">
                <div className="px-2 py-1 font-semibold border-b border-slate-200">Edytor zarządzania zasadami grupy</div>
                {(['computer', 'user'] as const).map((scope) => (
                  <div key={scope} className="p-2">
                    <div className="font-medium">{scope === 'computer' ? '🖥 Konfiguracja komputera' : '👤 Konfiguracja użytkownika'}</div>
                    {[...new Set(GPO_SETTINGS.filter((d) => d.scope === scope).map((d) => d.path))].map((p) => (
                      <div key={p} className="pl-3 pt-1">
                        <div className="text-[11px] text-slate-500">{p}</div>
                        {GPO_SETTINGS.filter((d) => d.scope === scope && d.path === p).map((d) => (
                          <GpoRow key={d.id} gpo={g.name} id={d.id} />
                        ))}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="p-4 text-slate-500">Wybierz lub utwórz obiekt zasad grupy.</div>
          )}
        </div>
      </div>
    </Pane>
  );
}

function GpoRow({ gpo, id }: { gpo: string; id: string }) {
  const s = useWin((x) => x.server);
  const d = GPO_SETTINGS.find((x) => x.id === id)!;
  const cur = s.gpos.find((x) => x.name === gpo)?.settings[id];
  const [val, setVal] = useState(cur?.value ?? '');
  const apply = (state: GpoState, value = val) => act((x) => setGpoSetting(x, gpo, id, { state, value }), `GPO ${gpo}: „${d.name}” = ${state === 'nc' ? 'Nie skonfigurowano' : state === 'enabled' ? `Włączone${value ? ` (${value})` : ''}` : 'Wyłączone'}`);
  return (
    <div className="flex items-center gap-2 py-0.5 pl-2 hover:bg-slate-50">
      <span className="flex-1">{d.name}</span>
      {d.kind !== 'toggle' && <WInput value={val} onChange={setVal} placeholder={d.unit ?? 'wartość'} className={d.kind === 'number' ? 'w-20' : 'w-52'} />}
      <select
        value={cur?.state ?? 'nc'}
        onChange={(e) => apply(e.target.value as GpoState)}
        className={cx('border border-slate-400 bg-white px-1 text-xs text-slate-900', cur?.state === 'enabled' && 'border-emerald-600', cur?.state === 'disabled' && 'border-rose-500')}
      >
        <option value="nc">Nie skonfigurowano</option>
        <option value="enabled">{d.kind === 'toggle' ? 'Włączone' : 'Zdefiniuj / Włączone'}</option>
        <option value="disabled">Wyłączone</option>
      </select>
      {d.kind !== 'toggle' && cur?.state === 'enabled' && cur.value !== val.trim() && <WBtn onClick={() => apply('enabled')}>Zastosuj</WBtn>}
    </div>
  );
}

// ---------------------------------------------------------------- FSRM i stacja
function Quotas() {
  const s = useWin((x) => x.server);
  const [path, setPath] = useState(s.folders[0]?.path ?? '');
  const [mb, setMb] = useState('100');
  const [hard, setHard] = useState(true);
  return (
    <Pane title="Menedżer zasobów serwera plików — Przydziały" icon={<FolderOpen size={13} className="text-sky-700" />}>
      <div className="p-3 space-y-3">
        {!s.roles.FSRM && <div className="text-amber-700">Rola „Menedżer zasobów serwera plików” nie jest zainstalowana (Menedżer serwera → Dodaj role).</div>}
        <div className="bg-white border border-slate-300 p-3 space-y-2">
          <div className="font-medium">Utwórz przydział</div>
          <Row label="Ścieżka przydziału">
            <select value={path} onChange={(e) => setPath(e.target.value)} className="border border-slate-400 bg-white px-1 text-slate-900">
              <option value="">(wybierz folder)</option>
              {s.folders.map((f) => (
                <option key={f.path}>{f.path}</option>
              ))}
            </select>
          </Row>
          <Row label="Limit">
            <WInput value={mb} onChange={setMb} className="w-24" /> MB
          </Row>
          <div className="pl-[168px] space-y-0.5">
            <label className="flex items-center gap-1.5">
              <input type="radio" checked={hard} onChange={() => setHard(true)} /> Przydział twardy: nie zezwalaj użytkownikom na przekroczenie limitu
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" checked={!hard} onChange={() => setHard(false)} /> Przydział miękki: zezwalaj na przekroczenie limitu (monitorowanie)
            </label>
          </div>
          <WBtn primary onClick={() => act((x) => setQuota(x, path, Number(mb.replace(',', '.')), hard), `Przydział ${hard ? 'twardy' : 'miękki'} ${mb} MB na ${path}`)}>
            Utwórz
          </WBtn>
        </div>
        <table className="w-full bg-white border border-slate-300">
          <thead>
            <tr className="bg-slate-100 text-left text-xs">
              <th className="px-2">Ścieżka</th>
              <th className="px-2">Limit</th>
              <th className="px-2">Typ</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {s.quotas.map((q) => (
              <tr key={q.path} className="border-t border-slate-200">
                <td className="px-2">{q.path}</td>
                <td className="px-2">{q.limitMB} MB</td>
                <td className="px-2">{q.hard ? 'Twardy' : 'Miękki'}</td>
                <td className="px-2 text-right">
                  <button type="button" className="text-rose-600 text-[11px] cursor-pointer" onClick={() => act((x) => setQuota(x, q.path, null, false), `Usunięto przydział z ${q.path}`)}>
                    usuń
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Pane>
  );
}

function StationView() {
  const s = useWin((x) => x.server);
  const [dns, setDns] = useState(s.station.dns);
  const [mode, setMode] = useState<'domain' | 'wg'>(s.station.domain ? 'domain' : 'wg');
  const [dom, setDom] = useState(s.station.domain ?? '');
  const [cred, setCred] = useState('');
  return (
    <Pane title={`Stacja robocza ${s.station.name} (Windows 11 Pro)`} icon={<Monitor size={13} className="text-sky-700" />}>
      <div className="p-3 space-y-3">
        <div className="bg-white border border-slate-300 p-3 space-y-2">
          <div className="font-medium">Właściwości: Protokół internetowy w wersji 4 (TCP/IPv4)</div>
          <Row label="Adres IP">
            <span className="mono">192.168.{s.ip.split('.')[2]}.100 / 255.255.255.0 (statyczny)</span>
          </Row>
          <Row label="Preferowany serwer DNS">
            <WInput value={dns} onChange={setDns} className="w-40" />
            <WBtn onClick={() => act((x) => setStationDns(x, dns), `Stacja: serwer DNS ${dns.trim()}`)}>OK</WBtn>
          </Row>
        </div>
        <div className="bg-white border border-slate-300 p-3 space-y-2">
          <div className="font-medium">Właściwości systemu → Nazwa komputera → Zmień…</div>
          <Row label="Nazwa komputera">
            <span className="mono">{s.station.name}</span>
          </Row>
          <div className="pl-2 space-y-1">
            <label className="flex items-center gap-1.5">
              <input type="radio" checked={mode === 'domain'} onChange={() => setMode('domain')} /> Domeny:
              <WInput value={dom} onChange={setDom} className="w-48" />
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" checked={mode === 'wg'} onChange={() => setMode('wg')} /> Grupy roboczej: {s.station.workgroup}
            </label>
          </div>
          {mode === 'domain' && (
            <Row label="Konto z uprawnieniami">
              <WInput value={cred} onChange={setCred} placeholder="Administrator" className="w-40" />
            </Row>
          )}
          <WBtn
            primary
            onClick={() =>
              mode === 'domain'
                ? act((x) => joinDomain(x, dom, cred), `Stacja ${s.station.name}: witamy w domenie ${dom.trim()} — wymagane ponowne uruchomienie`)
                : act((x) => ((x.station.domain = null), null), `Stacja ${s.station.name}: przeniesiono do grupy roboczej`)
            }
          >
            OK
          </WBtn>
          <div>
            Stan: {s.station.domain ? <b className="text-emerald-700">członek domeny {s.station.domain}</b> : <b className="text-slate-600">grupa robocza {s.station.workgroup}</b>}
          </div>
        </div>
      </div>
    </Pane>
  );
}

function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return (
    <div className="absolute inset-0 z-30 bg-black/30 flex items-start justify-center pt-16" onClick={onClose}>
      <div className="bg-slate-100 border border-slate-500 shadow-2xl min-w-[460px] max-w-[640px] text-slate-900 text-[12.5px]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center px-3 py-1.5 bg-white border-b border-slate-300">
          <span className="flex-1">{title}</span>
          <button type="button" onClick={onClose} className="cursor-pointer text-slate-500 hover:text-rose-600">
            <X size={14} />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- moduł
type Win = 'sm' | 'ad' | 'files' | 'gpo' | 'fsrm' | 'station';

export function WinServerTrainer() {
  const { seed, task, result, error, log, set } = useWin();
  const addRun = useStats((x) => x.addRun);
  const [win, setWin] = useState<Win>('sm');
  const sc = result ? scoreOf(result) : null;
  return (
    <div className="mod-grid grid grid-cols-[320px_1fr] 2xl:grid-cols-[380px_1fr] gap-4 h-full min-h-0 p-4">
      <div className="overflow-auto min-h-0 space-y-3">
        <Section
          title={
            <span className="flex items-center gap-2">
              Zadanie <Badge color="amber">X = {task.x}</Badge>
            </span>
          }
          right={
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                if (!confirm('Wylosować nowe zadanie? Konfiguracja serwera zostanie utracona.')) return;
                set(freshWin());
                setWin('sm');
              }}
            >
              <Dices size={13} /> Nowe
            </Button>
          }
        >
          <ol className="list-decimal pl-5 space-y-1.5 text-xs text-slate-300">
            {task.steps.map((st) => (
              <li key={st}>{st}</li>
            ))}
          </ol>
          <Button
            variant="success"
            onClick={() => {
              const r = gradeWin(task, useWin.getState().server);
              set({ result: r });
              addRun({ module: 'win', key: `win:${seed}`, title: `Windows Server: ${task.domain} (X=${task.x})`, percent: scoreOf(r).percent });
            }}
          >
            <ClipboardCheck size={15} /> Sprawdź
          </Button>
        </Section>
        {result && sc && (
          <Section title={`Wynik: ${sc.score}/${sc.max} pkt (${sc.percent}%)`}>
            <CheckList checks={result} />
          </Section>
        )}
        <Section title="Dziennik zdarzeń">
          {!log.length && <div className="text-xs text-slate-500">Brak zdarzeń.</div>}
          <ul className="text-[11px] text-slate-400 space-y-0.5">
            {log.map((l, i) => (
              <li key={i}>• {l}</li>
            ))}
          </ul>
        </Section>
      </div>

      <div className="mod-work relative flex flex-col min-h-0 rounded-lg border border-slate-700 bg-[#0b3a63]">
        <Tabs<Win>
          value={win}
          onChange={setWin}
          tabs={[
            { id: 'sm', label: 'Menedżer serwera' },
            { id: 'ad', label: 'Użytkownicy i komputery AD' },
            { id: 'files', label: 'Eksplorator (udziały, NTFS)' },
            { id: 'gpo', label: 'Zarządzanie zasadami grupy' },
            { id: 'fsrm', label: 'Przydziały (FSRM)' },
            { id: 'station', label: 'Stacja robocza' },
          ]}
        />
        <div className="flex-1 min-h-0 p-3">
          {win === 'sm' && <ServerManager />}
          {win === 'ad' && <AdUsers />}
          {win === 'files' && <Files />}
          {win === 'gpo' && <Gpmc />}
          {win === 'fsrm' && <Quotas />}
          {win === 'station' && <StationView />}
        </div>
        {error && (
          <Dialog title="Błąd" onClose={() => set({ error: null })}>
            <div className="flex gap-3">
              <TriangleAlert size={28} className="text-amber-500 shrink-0" />
              <div className="space-y-3">
                <div>{error}</div>
                <WBtn primary onClick={() => set({ error: null })}>
                  OK
                </WBtn>
              </div>
            </div>
          </Dialog>
        )}
      </div>
    </div>
  );
}
