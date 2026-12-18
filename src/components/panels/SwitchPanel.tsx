import { useState } from 'react';
import { Database, Layers, MonitorCog, Plus, Trash2, Unplug } from 'lucide-react';
import { useNetwork, useStore } from '../../store/store';
import type { Device } from '../../engine/types';
import { Badge, Button, Field, Hint, Section, Select, StatusDot, Tabs, TextInput } from '../ui';
import { cidr, ipToStr, maskToPrefix, parseMask } from '../../engine/ip';

type Tab = 'ports' | 'vlan' | 'mac' | 'mgmt';

export function SwitchPanel({ device }: { device: Device }) {
  const [tab, setTab] = useState<Tab>('ports');
  return (
    <>
      <Tabs
        tabs={[
          { id: 'ports', label: 'Porty', icon: <Unplug size={13} /> },
          { id: 'vlan', label: 'Baza VLAN', icon: <Layers size={13} /> },
          { id: 'mac', label: 'Tablica MAC', icon: <Database size={13} /> },
          { id: 'mgmt', label: 'Zarządzanie', icon: <MonitorCog size={13} /> },
        ]}
        value={tab}
        onChange={setTab}
      />
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {tab === 'ports' && <PortsTab device={device} />}
        {tab === 'vlan' && <VlanTab device={device} />}
        {tab === 'mac' && <MacTab device={device} />}
        {tab === 'mgmt' && <MgmtTab device={device} />}
      </div>
    </>
  );
}

function PortsTab({ device }: { device: Device }) {
  const net = useNetwork();
  const { updateDevice } = useStore.getState();
  const vlans = device.sw!.vlans;
  const upPort = (id: string, fn: (p: Device['ports'][number]) => void) =>
    updateDevice(device.id, (d) => {
      const p = d.ports.find((x) => x.id === id);
      if (p) fn(p);
    });
  return (
    <div className="space-y-1.5">
      {device.ports.map((p) => {
        const up = net.portUp(device.id, p.id) && !p.shutdown;
        const linked = (net.adj.get(`${device.id}|${p.id}`) ?? []).length > 0;
        const missingVlan = p.mode === 'access' && !vlans.some((v) => v.id === p.accessVlan);
        return (
          <div key={p.id} className="rounded-md border border-slate-800 bg-slate-900/60 p-2 space-y-1.5">
            <div className="flex items-center gap-2">
              <StatusDot up={up} title={up ? 'Łącze aktywne' : linked ? net.portDownReason(device.id, p.id) : 'Niepodłączony'} />
              <span className="mono text-sm font-semibold w-14">{p.name}</span>
              {p.medium === 'fiber' && <Badge color="amber">SFP</Badge>}
              <div className="flex-1" />
              <button
                type="button"
                onClick={() => upPort(p.id, (x) => void (x.shutdown = !x.shutdown))}
                className={`text-[11px] px-1.5 py-0.5 rounded border cursor-pointer ${p.shutdown ? 'border-rose-800 text-rose-300 bg-rose-950/50' : 'border-emerald-800 text-emerald-300 bg-emerald-950/40'}`}
                title="Kliknij, aby przełączyć shutdown / no shutdown"
              >
                {p.shutdown ? 'shutdown' : 'up'}
              </button>
            </div>
            <div className="grid grid-cols-[6rem_1fr] gap-1.5 items-center">
              <Select
                value={p.mode}
                onChange={(v) => upPort(p.id, (x) => void (x.mode = v))}
                options={[
                  { value: 'access', label: 'Access' },
                  { value: 'trunk', label: 'Trunk' },
                ]}
                className="py-1 text-xs"
              />
              {p.mode === 'access' ? (
                <Select
                  value={p.accessVlan}
                  onChange={(v) => upPort(p.id, (x) => void (x.accessVlan = v))}
                  options={[
                    ...vlans.map((v) => ({ value: v.id, label: `VLAN ${v.id} — ${v.name}` })),
                    ...(missingVlan ? [{ value: p.accessVlan, label: `VLAN ${p.accessVlan} (brak w bazie!)` }] : []),
                  ]}
                  className="py-1 text-xs"
                />
              ) : (
                <div className="grid grid-cols-[1fr_4.5rem] gap-1.5">
                  <TextInput value={p.allowedVlans} onChange={(v) => upPort(p.id, (x) => void (x.allowedVlans = v))} mono placeholder="all lub 10,20" className="py-1 text-xs" />
                  <TextInput
                    value={String(p.nativeVlan)}
                    onChange={(v) => upPort(p.id, (x) => void (x.nativeVlan = Math.max(1, Math.min(4094, Number(v) || 1))))}
                    mono
                    className="py-1 text-xs"
                  />
                </div>
              )}
            </div>
            {p.mode === 'trunk' && <div className="text-[10px] text-slate-500">Dozwolone VLAN-y (tagged) · native VLAN (untagged)</div>}
            {missingVlan && <Hint tone="warn">VLAN {p.accessVlan} nie istnieje w bazie — port nie przekazuje ruchu.</Hint>}
          </div>
        );
      })}
    </div>
  );
}

function VlanTab({ device }: { device: Device }) {
  const { updateDevice } = useStore.getState();
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  const vlans = device.sw!.vlans;
  const add = () => {
    const n = Number(id);
    if (!Number.isInteger(n) || n < 2 || n > 4094) return setErr('VLAN ID musi być liczbą 2–4094');
    if (vlans.some((v) => v.id === n)) return setErr(`VLAN ${n} już istnieje`);
    updateDevice(device.id, (d) => {
      d.sw!.vlans.push({ id: n, name: name.trim() || `VLAN${String(n).padStart(4, '0')}` });
      d.sw!.vlans.sort((a, b) => a.id - b.id);
    });
    setId('');
    setName('');
    setErr('');
  };
  return (
    <>
      <Section title="Dodaj VLAN">
        <div className="grid grid-cols-[5rem_1fr_auto] gap-1.5">
          <TextInput value={id} onChange={setId} placeholder="ID" mono />
          <TextInput value={name} onChange={setName} placeholder="Nazwa, np. Biuro" />
          <Button size="sm" variant="primary" onClick={add}>
            <Plus size={14} />
          </Button>
        </div>
        {err && <Hint tone="error">{err}</Hint>}
      </Section>
      <Section title={`Baza VLAN (${vlans.length})`}>
        <div className="space-y-1.5">
          {vlans.map((v, k) => {
            const ports = device.ports.filter((p) => p.mode === 'access' && p.accessVlan === v.id).map((p) => p.name);
            return (
              <div key={v.id} className="rounded-md border border-slate-800 p-2">
                <div className="flex items-center gap-2">
                  <Badge color="violet">VLAN {v.id}</Badge>
                  <TextInput
                    value={v.name}
                    disabled={v.id === 1}
                    onChange={(val) =>
                      updateDevice(device.id, (d) => {
                        d.sw!.vlans[k].name = val;
                      })
                    }
                    className="py-1 text-xs"
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={v.id === 1}
                    title={v.id === 1 ? 'VLAN 1 nie może zostać usunięty' : 'Usuń VLAN'}
                    onClick={() =>
                      updateDevice(device.id, (d) => {
                        d.sw!.vlans = d.sw!.vlans.filter((x) => x.id !== v.id);
                      })
                    }
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
                <div className="text-[11px] text-slate-500 mt-1 mono">{ports.length ? ports.join(', ') : 'brak portów access'}</div>
              </div>
            );
          })}
        </div>
      </Section>
    </>
  );
}

function MacTab({ device }: { device: Device }) {
  const { updateDevice } = useStore.getState();
  const t = device.sw!.macTable;
  return (
    <Section
      title="Tablica adresów MAC (CAM)"
      right={
        <Button size="sm" variant="ghost" onClick={() => updateDevice(device.id, (d) => void (d.sw!.macTable = []))}>
          <Trash2 size={13} /> Wyczyść
        </Button>
      }
    >
      <Hint>Przełącznik uczy się adresów MAC z ramek przechodzących przez porty — wykonaj ping lub wyślij PDU.</Hint>
      <table className="w-full text-xs mono">
        <thead>
          <tr className="text-slate-500 text-left">
            <th className="font-normal pb-1">VLAN</th>
            <th className="font-normal pb-1">Adres MAC</th>
            <th className="font-normal pb-1">Typ</th>
            <th className="font-normal pb-1">Port</th>
          </tr>
        </thead>
        <tbody>
          {[...t]
            .sort((a, b) => a.vlan - b.vlan || a.port.localeCompare(b.port))
            .map((e) => (
              <tr key={`${e.mac}-${e.vlan}`} className="text-slate-300">
                <td>{e.vlan}</td>
                <td>{e.mac.toLowerCase().replace(/:/g, '').replace(/(.{4})(?=.)/g, '$1.')}</td>
                <td>DYNAMIC</td>
                <td>{e.port}</td>
              </tr>
            ))}
        </tbody>
      </table>
      {!t.length && <div className="text-xs text-slate-500">Tablica jest pusta.</div>}
    </Section>
  );
}

function MgmtTab({ device }: { device: Device }) {
  const net = useNetwork();
  const { updateDevice } = useStore.getState();
  const mg = device.sw!.mgmt ?? { vlan: 1, ip: '', mask: '', gateway: '' };
  const set = (fn: (m: NonNullable<NonNullable<Device['sw']>['mgmt']>) => void) =>
    updateDevice(device.id, (d) => {
      d.sw!.mgmt ??= { vlan: 1, ip: '', mask: '', gateway: '' };
      fn(d.sw!.mgmt);
    });
  const svi = net.ifacesOf(device.id).find((i) => i.kind === 'svi');
  const m = parseMask(mg.mask);
  return (
    <>
      <Section title={<span>Interfejs zarządzający <span className="mono">Vlan{mg.vlan}</span> (SVI)</span>} right={svi && <StatusDot up={svi.up} title={svi.downReason} />}>
        <div className="text-[11px] text-slate-400">
          Przełącznik zarządzalny L2 dostaje adres IP tylko do zarządzania (ping, WWW/Telnet/SSH). Nie routuje ruchu między VLAN-ami. Odpowiednik IOS:{' '}
          <span className="mono text-slate-300">interface vlan {mg.vlan} / ip address … / ip default-gateway …</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="VLAN zarządzający">
            <Select value={mg.vlan} onChange={(v) => set((x) => void (x.vlan = v))} options={device.sw!.vlans.map((v) => ({ value: v.id, label: `VLAN ${v.id} — ${v.name}` }))} />
          </Field>
          <div />
          <Field label="Adres IP">
            <TextInput value={mg.ip} onChange={(v) => set((x) => void (x.ip = v))} validate="ip" placeholder="192.168.1.2" />
          </Field>
          <Field label="Maska podsieci" hint={m !== null ? `/${maskToPrefix(m)}` : undefined}>
            <TextInput value={mg.mask} onChange={(v) => set((x) => void (x.mask = v))} validate="mask" placeholder="255.255.255.0" />
          </Field>
          <Field label="Brama domyślna">
            <TextInput value={mg.gateway} onChange={(v) => set((x) => void (x.gateway = v))} validate="ip" placeholder="192.168.1.1" />
          </Field>
        </div>
        {!mg.ip.trim() && <Hint>Brak adresu — przełącznik nie odpowiada na ping (działa tylko jako urządzenie L2).</Hint>}
        {svi && !svi.up && <Hint tone="error">Interfejs nieaktywny: {svi.downReason}</Hint>}
        {svi?.up && svi.ip !== null && svi.mask !== null && (
          <Hint tone="ok">
            Vlan{mg.vlan} up — {ipToStr(svi.ip)}/{maskToPrefix(svi.mask)} (sieć {cidr(svi.ip, svi.mask)}). Przełącznik odpowiada na ping z VLAN {mg.vlan}
            {svi.gateway !== null ? ` i — przez bramę ${ipToStr(svi.gateway)} — z innych sieci.` : '. Bez bramy domyślnej nie odpowie hostom z innych sieci.'}
          </Hint>
        )}
      </Section>
    </>
  );
}
