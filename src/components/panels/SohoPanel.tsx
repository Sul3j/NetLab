import { useState, type ReactNode } from 'react';
import { Lock, LogOut, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useNetwork, useStore } from '../../store/store';
import { SOHO_LAN_PORTS, type Device, type PortForward, type SohoCfg, type SohoPortMode, type SohoVlan } from '../../engine/types';
import { ipToStr, maskToPrefix, parseIp, parseMask } from '../../engine/ip';
import { sohoVlan, uid } from '../../engine/factory';
import type { PingResult } from '../../engine/network';
import { cx } from '../ui';

/* Panel rutera SOHO stylizowany na interfejs WWW domowego rutera (jak na egzaminie INF.02). */

type Tab = 'status' | 'wan' | 'lan' | 'dhcp' | 'vlan' | 'wifi' | 'fwd' | 'system';
const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'status', label: 'Status' },
  { id: 'wan', label: 'Sieć / WAN' },
  { id: 'lan', label: 'LAN' },
  { id: 'dhcp', label: 'DHCP' },
  { id: 'vlan', label: 'VLAN 802.1Q' },
  { id: 'wifi', label: 'Wi-Fi' },
  { id: 'fwd', label: 'Przekierowania' },
  { id: 'system', label: 'System' },
];

/** Zalogowane sesje (per urządzenie) — żyją do przeładowania strony */
const sessions = new Set<string>();

export function SohoPanel({ device }: { device: Device }) {
  const [logged, setLogged] = useState(sessions.has(device.id));
  const [tab, setTab] = useState<Tab>('status');
  const lanIp = device.soho?.vlans[0]?.ip || '192.168.0.1';
  return (
    <div className="flex-1 min-h-0 flex flex-col bg-slate-200 text-slate-800">
      {/* pasek przeglądarki */}
      <div className="flex items-center gap-2 px-2 py-1.5 bg-slate-300 border-b border-slate-400">
        <span className="flex gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-rose-400" />
          <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
        </span>
        <div className="flex-1 flex items-center gap-1.5 rounded bg-white px-2 py-0.5 text-xs mono text-slate-600">
          <Lock size={11} className="text-slate-400" /> http://{lanIp}/{logged ? tab : 'login'}.html
        </div>
      </div>
      {!logged ? (
        <Login
          device={device}
          onOk={() => {
            sessions.add(device.id);
            setLogged(true);
          }}
        />
      ) : (
        <>
          <div className="flex items-center justify-between px-3 py-2 bg-gradient-to-r from-orange-600 to-orange-500 text-white">
            <div>
              <div className="font-bold tracking-wide text-sm">NetLab Router N300</div>
              <div className="text-[10px] opacity-80">Panel administracyjny — {device.name}</div>
            </div>
            <button
              type="button"
              className="flex items-center gap-1 text-xs opacity-90 hover:opacity-100 cursor-pointer"
              onClick={() => {
                sessions.delete(device.id);
                setLogged(false);
              }}
            >
              <LogOut size={13} /> Wyloguj
            </button>
          </div>
          <div className="flex min-h-0 flex-1">
            <nav className="w-32 shrink-0 bg-slate-700 text-slate-200 text-xs py-1">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={cx('block w-full text-left px-3 py-2 cursor-pointer', tab === t.id ? 'bg-orange-500 text-white font-semibold' : 'hover:bg-slate-600')}
                >
                  {t.label}
                </button>
              ))}
            </nav>
            <div className="flex-1 min-w-0 overflow-y-auto p-3 space-y-3 text-sm">
              {tab === 'status' && <StatusTab device={device} />}
              {tab === 'wan' && <WanTab device={device} />}
              {tab === 'lan' && <LanTab device={device} />}
              {tab === 'dhcp' && <DhcpTab device={device} />}
              {tab === 'vlan' && <VlanTab device={device} />}
              {tab === 'wifi' && <WifiTab device={device} />}
              {tab === 'fwd' && <FwdTab device={device} />}
              {tab === 'system' && <SystemTab device={device} />}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- elementy GUI

function Box({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="rounded border border-slate-300 bg-white shadow-sm">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 uppercase tracking-wide">
        <span>{title}</span>
        {right}
      </div>
      <div className="p-3 space-y-2">{children}</div>
    </div>
  );
}

function Row({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="grid grid-cols-[9.5rem_1fr] items-center gap-2">
      <span className="text-xs text-slate-600">{label}:</span>
      <span>
        {children}
        {hint && <span className="block text-[10px] text-slate-500 mt-0.5">{hint}</span>}
      </span>
    </label>
  );
}

function In({
  value,
  onChange,
  check,
  placeholder,
  type = 'text',
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  check?: 'ip' | 'mask' | 'num';
  placeholder?: string;
  type?: string;
  className?: string;
}) {
  const bad =
    value.trim() !== '' &&
    ((check === 'ip' && parseIp(value) === null) || (check === 'mask' && parseMask(value) === null) || (check === 'num' && !/^\d+$/.test(value.trim())));
  return (
    <input
      type={type}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className={cx(
        'w-full rounded-sm border px-2 py-1 text-sm outline-none bg-white placeholder:text-slate-400',
        check && 'mono',
        bad ? 'border-rose-500 bg-rose-50' : 'border-slate-400 focus:border-orange-500',
        className,
      )}
    />
  );
}

function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <label className="inline-flex items-center gap-2 text-sm cursor-pointer select-none">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-orange-500 w-4 h-4" />
      {label}
    </label>
  );
}

function Note({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'ok' | 'warn' | 'error' }) {
  const c = {
    info: 'border-sky-300 bg-sky-50 text-sky-900',
    ok: 'border-emerald-300 bg-emerald-50 text-emerald-900',
    warn: 'border-amber-300 bg-amber-50 text-amber-900',
    error: 'border-rose-300 bg-rose-50 text-rose-900',
  }[tone];
  return <div className={cx('rounded border px-2 py-1.5 text-xs', c)}>{children}</div>;
}

function Btn({ children, onClick, variant = 'primary' }: { children: ReactNode; onClick: () => void; variant?: 'primary' | 'plain' | 'danger' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'inline-flex items-center gap-1 rounded-sm px-2.5 py-1 text-xs font-semibold cursor-pointer border',
        variant === 'primary' && 'bg-orange-500 border-orange-600 text-white hover:bg-orange-600',
        variant === 'plain' && 'bg-slate-100 border-slate-400 text-slate-700 hover:bg-slate-200',
        variant === 'danger' && 'bg-white border-rose-300 text-rose-600 hover:bg-rose-50',
      )}
    >
      {children}
    </button>
  );
}

function useSoho(device: Device) {
  const { updateDevice } = useStore.getState();
  return (fn: (s: SohoCfg) => void) => updateDevice(device.id, (d) => fn(d.soho!));
}

// ---------------------------------------------------------------- logowanie

function Login({ device, onOk }: { device: Device; onOk: () => void }) {
  const [user, setUser] = useState('admin');
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const submit = () => {
    if (user === 'admin' && pass === device.soho!.adminPassword) onOk();
    else setErr('Nieprawidłowa nazwa użytkownika lub hasło.');
  };
  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <form
        className="w-72 rounded border border-slate-300 bg-white shadow p-4 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="text-center">
          <div className="font-bold text-orange-600">NetLab Router N300</div>
          <div className="text-xs text-slate-500">Zaloguj się do panelu administracyjnego</div>
        </div>
        <Row label="Użytkownik">
          <In value={user} onChange={setUser} />
        </Row>
        <Row label="Hasło">
          <In type="password" value={pass} onChange={setPass} />
        </Row>
        {err && <Note tone="error">{err}</Note>}
        <button type="submit" className="w-full rounded-sm bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold py-1.5 cursor-pointer">
          Zaloguj
        </button>
        <div className="text-[10px] text-slate-500 text-center">Domyślnie: admin / admin (zmień hasło w zakładce System)</div>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------- zakładki

function StatusTab({ device }: { device: Device }) {
  const net = useNetwork();
  const project = useStore((s) => s.project);
  const s = device.soho!;
  const wan = net.findIface(device.id, 'WAN');
  const clients: Array<{ name: string; ip: string; mac: string; lease: number }> = [];
  for (const d of project.devices)
    for (const i of net.hostIfacesOf(d.id)) {
      const dh = net.dhcpByIface.get(i.key);
      if (dh?.ok && dh.serverName === device.name && i.ip !== null) clients.push({ name: d.name, ip: ipToStr(i.ip), mac: i.mac, lease: dh.leaseMinutes ?? 0 });
    }
  const wifiClients = project.devices.filter((d) => net.wifi.get(d.id)?.ok && net.wifi.get(d.id)?.apId === device.id);
  return (
    <>
      <Box title="Internet (WAN)">
        <Row label="Stan łącza">
          {!wan?.up ? (
            <span className="text-rose-700 font-semibold">Rozłączono — {wan?.downReason ?? ''}</span>
          ) : wan.ip === null || wan.mask === null || !s.wan.gateway ? (
            <span className="text-amber-700 font-semibold">Kabel podłączony — brak konfiguracji IP (ustaw adres, maskę i bramę w zakładce Sieć / WAN)</span>
          ) : (
            <span className="text-emerald-700 font-semibold">Połączono</span>
          )}
        </Row>
        <Row label="Adres IP">
          <span className="mono">{s.wan.ip || '—'}</span> / <span className="mono">{s.wan.mask || '—'}</span>
        </Row>
        <Row label="Brama">
          <span className="mono">{s.wan.gateway || '—'}</span>
        </Row>
        <Row label="DNS">
          <span className="mono">{[s.wan.dns1, s.wan.dns2].filter(Boolean).join(', ') || '—'}</span>
        </Row>
      </Box>
      <Box title="Sieć lokalna (LAN)">
        {s.vlans.map((v) => (
          <Row key={v.id} label={`VLAN ${v.vlan} (${v.name})`}>
            <span className="mono">
              {v.ip}/{parseMask(v.mask) !== null ? maskToPrefix(parseMask(v.mask)!) : '?'}
            </span>
            <span className="text-xs text-slate-500"> · DHCP {v.dhcp.enabled ? 'włączony' : 'wyłączony'}</span>
          </Row>
        ))}
        <Row label="Routing między VLAN">{s.interVlanRouting ? 'włączony' : 'wyłączony'}</Row>
      </Box>
      <Box title="Sieć bezprzewodowa">
        <Row label="Stan">{s.wifi.enabled ? `Włączona — „${s.wifi.ssid}” (${s.wifi.band} GHz, ${s.wifi.security === 'wpa2' ? 'WPA2-PSK' : 'otwarta'})` : 'Wyłączona'}</Row>
        <Row label="Klienci Wi-Fi">{wifiClients.map((d) => d.name).join(', ') || 'brak'}</Row>
      </Box>
      <Box title={`Klienci DHCP (${clients.length})`}>
        {!clients.length && <div className="text-xs text-slate-500">Brak przydzielonych adresów.</div>}
        {clients.length > 0 && (
          <table className="w-full text-xs">
            <thead className="text-slate-500 text-left">
              <tr>
                <th className="font-normal">Nazwa</th>
                <th className="font-normal">Adres IP</th>
                <th className="font-normal">MAC</th>
                <th className="font-normal">Dzierżawa</th>
              </tr>
            </thead>
            <tbody>
              {clients.map((c) => (
                <tr key={c.mac} className="border-t border-slate-100">
                  <td>{c.name}</td>
                  <td className="mono">{c.ip}</td>
                  <td className="mono">{c.mac}</td>
                  <td>{c.lease} min</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Box>
    </>
  );
}

function WanTab({ device }: { device: Device }) {
  const net = useNetwork();
  const up = useSoho(device);
  const w = device.soho!.wan;
  const wan = net.findIface(device.id, 'WAN');
  const gw = parseIp(w.gateway);
  const outside = wan?.ip != null && wan.mask != null && gw !== null && (wan.ip & wan.mask) !== (gw & wan.mask);
  return (
    <Box title="Połączenie WAN — statyczny adres IP">
      <Row label="Adres IP">
        <In value={w.ip} onChange={(v) => up((s) => void (s.wan.ip = v))} check="ip" placeholder="np. 200.10.10.2" />
      </Row>
      <Row label="Maska podsieci">
        <In value={w.mask} onChange={(v) => up((s) => void (s.wan.mask = v))} check="mask" placeholder="255.255.255.252" />
      </Row>
      <Row label="Brama domyślna">
        <In value={w.gateway} onChange={(v) => up((s) => void (s.wan.gateway = v))} check="ip" placeholder="adres rutera dostawcy" />
      </Row>
      <Row label="Podstawowy DNS">
        <In value={w.dns1} onChange={(v) => up((s) => void (s.wan.dns1 = v))} check="ip" placeholder="8.8.8.8" />
      </Row>
      <Row label="Zapasowy DNS">
        <In value={w.dns2} onChange={(v) => up((s) => void (s.wan.dns2 = v))} check="ip" placeholder="8.8.4.4" />
      </Row>
      {outside && <Note tone="error">Brama {w.gateway} nie należy do sieci adresu WAN — ruter nie wyśle do niej ruchu.</Note>}
      {wan && !wan.up && <Note tone="warn">Port WAN nieaktywny: {wan.downReason}</Note>}
      <Note>Ruch z sieci LAN wychodzi do Internetu przez NAT (maskarada) z adresem WAN. Klienci używają rutera jako serwera DNS (przekazywanie zapytań do DNS z tej strony).</Note>
    </Box>
  );
}

function LanTab({ device }: { device: Device }) {
  const up = useSoho(device);
  const v = device.soho!.vlans[0];
  if (!v) return <Note tone="warn">Brak interfejsu LAN.</Note>;
  const setIp = (val: string) =>
    up((s) => {
      const x = s.vlans[0];
      // jak w prawdziwym ruterze: brama/DNS w DHCP podążają za adresem LAN
      if (x.dhcp.gateway === x.ip) x.dhcp.gateway = val;
      if (x.dhcp.dns1 === x.ip) x.dhcp.dns1 = val;
      x.ip = val;
    });
  return (
    <Box title="Interfejs LAN">
      <Row label="Adres MAC">
        <span className="mono text-xs">{device.ports.find((p) => p.name === 'LAN1')?.mac}</span>
      </Row>
      <Row label="Adres IP">
        <In value={v.ip} onChange={setIp} check="ip" />
      </Row>
      <Row label="Maska podsieci">
        <In value={v.mask} onChange={(val) => up((s) => void (s.vlans[0].mask = val))} check="mask" />
      </Row>
      <Note>
        To adres rutera w sieci lokalnej (VLAN {v.vlan}) — brama domyślna dla komputerów. Po zmianie panel będzie dostępny pod nowym adresem. Adresy kolejnych VLAN-ów ustawisz w zakładce VLAN 802.1Q.
      </Note>
    </Box>
  );
}

function DhcpTab({ device }: { device: Device }) {
  const up = useSoho(device);
  const s = device.soho!;
  return (
    <>
      {s.vlans.map((v, k) => {
        const set = (fn: (d: SohoVlan['dhcp']) => void) => up((x) => fn(x.vlans[k].dhcp));
        return (
          <Box key={v.id} title={`Serwer DHCP — VLAN ${v.vlan} (${v.name}, ${v.ip})`} right={<Check checked={v.dhcp.enabled} onChange={(b) => set((d) => void (d.enabled = b))} label={<span className="normal-case">Włącz</span>} />}>
            <Row label="Początkowy adres IP">
              <In value={v.dhcp.start} onChange={(val) => set((d) => void (d.start = val))} check="ip" />
            </Row>
            <Row label="Końcowy adres IP">
              <In value={v.dhcp.end} onChange={(val) => set((d) => void (d.end = val))} check="ip" />
            </Row>
            <Row label="Czas dzierżawy" hint="w minutach (np. 120 = 2 h, 1440 = 1 doba)">
              <In value={String(v.dhcp.leaseMinutes)} onChange={(val) => set((d) => void (d.leaseMinutes = Number(val.replace(/\D/g, '')) || 0))} check="num" />
            </Row>
            <Row label="Brama domyślna">
              <In value={v.dhcp.gateway} onChange={(val) => set((d) => void (d.gateway = val))} check="ip" />
            </Row>
            <Row label="Podstawowy DNS">
              <In value={v.dhcp.dns1} onChange={(val) => set((d) => void (d.dns1 = val))} check="ip" />
            </Row>
            <Row label="Zapasowy DNS">
              <In value={v.dhcp.dns2} onChange={(val) => set((d) => void (d.dns2 = val))} check="ip" />
            </Row>
          </Box>
        );
      })}
    </>
  );
}

function VlanTab({ device }: { device: Device }) {
  const up = useSoho(device);
  const s = device.soho!;
  const [nv, setNv] = useState('');
  const [nn, setNn] = useState('');
  const [nip, setNip] = useState('');
  const setMode = (k: number, port: string, mode: SohoPortMode) =>
    up((x) => {
      // port może mieć tylko jeden VLAN bez tagu (PVID)
      if (mode === 'U') x.vlans.forEach((v, j) => j !== k && v.ports[port] === 'U' && (v.ports[port] = '-'));
      x.vlans[k].ports[port] = mode;
    });
  const id = Number(nv);
  const addErr = !nv ? '' : !(id >= 2 && id <= 4094) ? 'ID VLAN: 2–4094' : s.vlans.some((v) => v.vlan === id) ? 'Taki VLAN już istnieje' : '';
  const untagged = (port: string) => s.vlans.filter((v) => v.ports[port] === 'U').length;
  return (
    <>
      <Box title="Interfejsy VLAN (802.1Q)">
        <table className="w-full text-xs">
          <thead className="text-slate-500 text-left">
            <tr>
              <th className="font-normal w-12">VLAN</th>
              <th className="font-normal">Nazwa</th>
              <th className="font-normal">Adres IP</th>
              <th className="font-normal">Maska</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {s.vlans.map((v, k) => (
              <tr key={v.id} className="border-t border-slate-100">
                <td className="mono font-semibold py-1">{v.vlan}</td>
                <td className="pr-1">
                  <In value={v.name} onChange={(val) => up((x) => void (x.vlans[k].name = val))} />
                </td>
                <td className="pr-1">
                  <In value={v.ip} onChange={(val) => up((x) => void (x.vlans[k].ip = val))} check="ip" />
                </td>
                <td className="pr-1">
                  <In value={v.mask} onChange={(val) => up((x) => void (x.vlans[k].mask = val))} check="mask" />
                </td>
                <td>
                  {k > 0 && (
                    <button type="button" title="Usuń VLAN" className="text-rose-500 hover:text-rose-700 cursor-pointer" onClick={() => up((x) => void x.vlans.splice(k, 1))}>
                      <Trash2 size={14} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="grid grid-cols-[4rem_1fr_1fr_auto] gap-1 items-center pt-1 border-t border-slate-200">
          <In value={nv} onChange={setNv} placeholder="ID" check="num" />
          <In value={nn} onChange={setNn} placeholder="Nazwa" />
          <In value={nip} onChange={setNip} placeholder="IP interfejsu" check="ip" />
          <Btn
            onClick={() => {
              if (!nv || addErr) return;
              up((x) => void x.vlans.push(sohoVlan(id, nn || `VLAN${id}`, nip, '-')));
              setNv('');
              setNn('');
              setNip('');
            }}
          >
            <Plus size={12} /> Dodaj
          </Btn>
        </div>
        {addErr && <Note tone="error">{addErr}</Note>}
      </Box>

      <Box title="Przypisanie portów LAN">
        <table className="w-full text-xs text-center">
          <thead className="text-slate-500">
            <tr>
              <th className="font-normal text-left">VLAN</th>
              {SOHO_LAN_PORTS.map((p) => (
                <th key={p} className="font-normal">
                  {p}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.vlans.map((v, k) => (
              <tr key={v.id} className="border-t border-slate-100">
                <td className="text-left mono py-1">
                  {v.vlan} <span className="text-slate-500">{v.name}</span>
                </td>
                {SOHO_LAN_PORTS.map((p) => (
                  <td key={p}>
                    <select
                      value={v.ports[p] ?? '-'}
                      onChange={(e) => setMode(k, p, e.target.value as SohoPortMode)}
                      className={cx(
                        'rounded-sm border border-slate-400 px-1 py-0.5 text-xs cursor-pointer',
                        v.ports[p] === 'U' && 'bg-emerald-100',
                        v.ports[p] === 'T' && 'bg-sky-100',
                      )}
                    >
                      <option value="U">U (bez tagu)</option>
                      <option value="T">T (tag)</option>
                      <option value="-">— (brak)</option>
                    </select>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {SOHO_LAN_PORTS.filter((p) => untagged(p) === 0 && !s.vlans.some((v) => v.ports[p] === 'T')).map((p) => (
          <Note key={p} tone="warn">
            Port {p} nie należy do żadnego VLAN-u — urządzenie podłączone do niego nie będzie miało łączności.
          </Note>
        ))}
        <Note>
          <b>U</b> (untagged) — port dostępowy dla komputera, ramki bez znacznika. <b>T</b> (tagged) — port trunk do przełącznika zarządzalnego, ramki ze znacznikiem 802.1Q.
        </Note>
      </Box>

      <Box title="Routing między VLAN-ami">
        <Check checked={s.interVlanRouting} onChange={(b) => up((x) => void (x.interVlanRouting = b))} label="Zezwalaj na komunikację (routing) między sieciami VLAN" />
        <Note tone={s.interVlanRouting ? 'ok' : 'info'}>
          {s.interVlanRouting ? 'Hosty z różnych VLAN-ów mogą się komunikować przez ruter.' : 'Wyłączony — VLAN-y są odizolowane (każdy ma tylko dostęp do Internetu).'}
        </Note>
      </Box>
    </>
  );
}

function WifiTab({ device }: { device: Device }) {
  const up = useSoho(device);
  const w = device.soho!.wifi;
  const [show, setShow] = useState(false);
  const short = w.security === 'wpa2' && w.password.length < 8;
  return (
    <Box title="Sieć bezprzewodowa" right={<Check checked={w.enabled} onChange={(b) => up((s) => void (s.wifi.enabled = b))} label={<span className="normal-case">Włącz radio</span>} />}>
      <Row label="Nazwa sieci (SSID)">
        <In value={w.ssid} onChange={(v) => up((s) => void (s.wifi.ssid = v))} />
      </Row>
      <Row label="Pasmo">
        <select value={w.band} onChange={(e) => up((s) => void (s.wifi.band = e.target.value as '2.4' | '5'))} className="rounded-sm border border-slate-400 px-2 py-1 text-sm bg-white">
          <option value="2.4">2,4 GHz (802.11b/g/n)</option>
          <option value="5">5 GHz (802.11a/n/ac)</option>
        </select>
      </Row>
      <Row label="Zabezpieczenia">
        <select value={w.security} onChange={(e) => up((s) => void (s.wifi.security = e.target.value as 'open' | 'wpa2'))} className="rounded-sm border border-slate-400 px-2 py-1 text-sm bg-white">
          <option value="wpa2">WPA2-PSK (AES)</option>
          <option value="open">Brak (sieć otwarta)</option>
        </select>
      </Row>
      {w.security === 'wpa2' && (
        <Row label="Hasło (klucz PSK)" hint="8–63 znaki">
          <span className="flex gap-1">
            <In type={show ? 'text' : 'password'} value={w.password} onChange={(v) => up((s) => void (s.wifi.password = v))} />
            <Btn variant="plain" onClick={() => setShow(!show)}>
              {show ? 'Ukryj' : 'Pokaż'}
            </Btn>
          </span>
        </Row>
      )}
      <Row label="VLAN sieci Wi-Fi">
        <select value={w.vlan} onChange={(e) => up((s) => void (s.wifi.vlan = Number(e.target.value)))} className="rounded-sm border border-slate-400 px-2 py-1 text-sm bg-white">
          {device.soho!.vlans.map((v) => (
            <option key={v.id} value={v.vlan}>
              VLAN {v.vlan} — {v.name}
            </option>
          ))}
        </select>
      </Row>
      {short && <Note tone="error">Hasło WPA2 musi mieć co najmniej 8 znaków — klienci nie połączą się.</Note>}
      {w.security === 'open' && <Note tone="warn">Sieć otwarta — każdy w zasięgu może się połączyć. Na egzaminie zwykle wymagane jest WPA2-PSK.</Note>}
    </Box>
  );
}

function FwdTab({ device }: { device: Device }) {
  const up = useSoho(device);
  const net = useNetwork();
  const project = useStore((s) => s.project);
  const s = device.soho!;
  const [test, setTest] = useState<{ port: number; r: PingResult | null; msg: string } | null>(null);
  const setF = (k: number, fn: (f: PortForward) => void) => up((x) => fn(x.forwards[k]));
  const cloud = project.devices.find((d) => d.type === 'cloud');
  const runTest = (port: number) => {
    const wanIp = parseIp(s.wan.ip);
    if (!cloud) return setTest({ port, r: null, msg: 'Dodaj do projektu urządzenie „Internet (ISP)” podłączone do portu WAN, aby przetestować przekierowanie.' });
    if (wanIp === null) return setTest({ port, r: null, msg: 'Najpierw ustaw adres IP portu WAN.' });
    const r = net.tcpConnect(cloud.id, wanIp, port);
    const who = r.deliveredTo ? project.devices.find((d) => d.id === r.deliveredTo)?.name : undefined;
    setTest({
      port,
      r,
      msg: r.ok
        ? `Połączenie z Internetu na ${s.wan.ip}:${port} dotarło do ${who}${r.finalDst != null ? ` (${ipToStr(r.finalDst)})` : ''} — usługa odpowiada.`
        : (r.failure?.message ?? 'Brak połączenia'),
    });
  };
  return (
    <>
      <Box title="Przekierowanie portów (serwery wirtualne)">
        <table className="w-full text-xs">
          <thead className="text-slate-500 text-left">
            <tr>
              <th className="font-normal">Wł.</th>
              <th className="font-normal">Nazwa</th>
              <th className="font-normal">Protokół</th>
              <th className="font-normal">Port zewn.</th>
              <th className="font-normal">IP wewnętrzne</th>
              <th className="font-normal">Port wewn.</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {s.forwards.map((f, k) => (
              <tr key={f.id} className="border-t border-slate-100">
                <td>
                  <input type="checkbox" className="accent-orange-500" checked={f.enabled} onChange={(e) => setF(k, (x) => void (x.enabled = e.target.checked))} />
                </td>
                <td className="pr-1">
                  <In value={f.name} onChange={(v) => setF(k, (x) => void (x.name = v))} />
                </td>
                <td className="pr-1">
                  <select value={f.proto} onChange={(e) => setF(k, (x) => void (x.proto = e.target.value as PortForward['proto']))} className="rounded-sm border border-slate-400 py-1 text-xs bg-white">
                    <option>TCP</option>
                    <option>UDP</option>
                    <option>TCP/UDP</option>
                  </select>
                </td>
                <td className="pr-1 w-16">
                  <In value={String(f.extPort || '')} onChange={(v) => setF(k, (x) => void (x.extPort = Number(v.replace(/\D/g, '')) || 0))} check="num" />
                </td>
                <td className="pr-1">
                  <In value={f.intIp} onChange={(v) => setF(k, (x) => void (x.intIp = v))} check="ip" />
                </td>
                <td className="pr-1 w-16">
                  <In value={String(f.intPort || '')} onChange={(v) => setF(k, (x) => void (x.intPort = Number(v.replace(/\D/g, '')) || 0))} check="num" />
                </td>
                <td className="whitespace-nowrap">
                  <button type="button" title="Testuj z Internetu" className="text-sky-600 hover:text-sky-800 cursor-pointer mr-1" onClick={() => runTest(f.extPort)}>
                    <RefreshCw size={13} />
                  </button>
                  <button type="button" title="Usuń regułę" className="text-rose-500 hover:text-rose-700 cursor-pointer" onClick={() => up((x) => void x.forwards.splice(k, 1))}>
                    <Trash2 size={13} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!s.forwards.length && <div className="text-xs text-slate-500">Brak reguł. Przykład: WWW, TCP, 80 → 192.168.0.10:80</div>}
        <Btn onClick={() => up((x) => void x.forwards.push({ id: uid('pf'), name: 'WWW', proto: 'TCP', extPort: 80, intIp: '', intPort: 80, enabled: true }))}>
          <Plus size={12} /> Dodaj regułę
        </Btn>
      </Box>

      <Box title="Host DMZ" right={<Check checked={s.dmz.enabled} onChange={(b) => up((x) => void (x.dmz.enabled = b))} label={<span className="normal-case">Włącz</span>} />}>
        <Row label="Adres IP hosta DMZ">
          <In value={s.dmz.ip} onChange={(v) => up((x) => void (x.dmz.ip = v))} check="ip" />
        </Row>
        <Note tone="warn">Host DMZ dostaje z Internetu cały ruch, który nie pasuje do żadnej reguły przekierowania — używaj ostrożnie.</Note>
      </Box>

      <Box title="Test z Internetu">
        <div className="flex gap-1 flex-wrap">
          {[80, 443, 21, 3389, ...s.forwards.map((f) => f.extPort)]
            .filter((p, i, a) => p && a.indexOf(p) === i)
            .map((p) => (
              <Btn key={p} variant="plain" onClick={() => runTest(p)}>
                TCP {p}
              </Btn>
            ))}
        </div>
        {test && (
          <div className="space-y-1">
            <Note tone={test.r?.ok ? 'ok' : 'error'}>
              <b>Port {test.port}:</b> {test.msg}
            </Note>
            {test.r?.failure?.hints.map((h) => (
              <Note key={h} tone="warn">
                {h}
              </Note>
            ))}
          </div>
        )}
      </Box>
    </>
  );
}

function SystemTab({ device }: { device: Device }) {
  const up = useSoho(device);
  const [oldP, setOldP] = useState('');
  const [n1, setN1] = useState('');
  const [n2, setN2] = useState('');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const save = () => {
    if (oldP !== device.soho!.adminPassword) return setMsg({ tone: 'error', text: 'Bieżące hasło jest nieprawidłowe.' });
    if (n1.length < 5) return setMsg({ tone: 'error', text: 'Nowe hasło musi mieć co najmniej 5 znaków.' });
    if (n1 !== n2) return setMsg({ tone: 'error', text: 'Hasła nie są identyczne.' });
    up((s) => void (s.adminPassword = n1));
    setOldP('');
    setN1('');
    setN2('');
    setMsg({ tone: 'ok', text: 'Hasło administratora zostało zmienione.' });
  };
  return (
    <Box title="Hasło administratora">
      <Row label="Użytkownik">
        <span className="mono">admin</span>
      </Row>
      <Row label="Bieżące hasło">
        <In type="password" value={oldP} onChange={setOldP} />
      </Row>
      <Row label="Nowe hasło">
        <In type="password" value={n1} onChange={setN1} />
      </Row>
      <Row label="Powtórz hasło">
        <In type="password" value={n2} onChange={setN2} />
      </Row>
      <Btn onClick={save}>Zapisz</Btn>
      {msg && <Note tone={msg.tone}>{msg.text}</Note>}
      {device.soho!.adminPassword === 'admin' && <Note tone="warn">Używasz domyślnego hasła „admin” — zmień je (typowe polecenie egzaminacyjne).</Note>}
    </Box>
  );
}
