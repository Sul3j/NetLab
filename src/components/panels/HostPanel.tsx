import { useState, type ReactNode } from 'react';
import { Eye, EyeOff, Globe, Network, Plus, Printer, Server, Settings, Shield, Terminal as TermIcon, Trash2, Wifi } from 'lucide-react';
import { useNetwork, useStore } from '../../store/store';
import type { Device, HostNet } from '../../engine/types';
import type { L3Iface } from '../../engine/network';
import { cidr, ipToStr, maskToPrefix, parseMask } from '../../engine/ip';
import { makePort, uid } from '../../engine/factory';
import { Badge, Button, Field, Hint, Section, StatusDot, Tabs, TextInput, Toggle } from '../ui';
import { Terminal } from '../Terminal';
import { Browser } from '../Browser';
import { ServicesTab } from './ServerServices';
import { PrintersTab } from './Printers';

type Tab = 'ip' | 'wifi' | 'services' | 'printers' | 'terminal' | 'browser';

export function HostPanel({ device }: { device: Device }) {
  const wireless = device.type === 'laptop' || device.type === 'smartphone';
  const [tab, setTab] = useState<Tab>('ip');
  const tabs: Array<{ id: Tab; label: string; icon: ReactNode }> = [
    { id: 'ip', label: 'Ustawienia IP', icon: <Settings size={13} /> },
    ...(wireless ? [{ id: 'wifi' as Tab, label: 'Wi-Fi', icon: <Wifi size={13} /> }] : []),
    ...(device.type === 'server' ? [{ id: 'services' as Tab, label: 'Usługi', icon: <Server size={13} /> }] : []),
    ...(device.type !== 'smartphone' ? [{ id: 'printers' as Tab, label: 'Drukarki', icon: <Printer size={13} /> }] : []),
    { id: 'terminal', label: 'Terminal', icon: <TermIcon size={13} /> },
    { id: 'browser', label: 'Przeglądarka', icon: <Globe size={13} /> },
  ];
  return (
    <>
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {tab === 'ip' && <IpTab device={device} />}
        {tab === 'wifi' && <WifiTab device={device} />}
        {tab === 'services' && <ServicesTab device={device} />}
        {tab === 'printers' && <PrintersTab device={device} />}
        {tab === 'terminal' && <Terminal device={device} />}
        {tab === 'browser' && <Browser device={device} />}
      </div>
    </>
  );
}

function IpTab({ device }: { device: Device }) {
  const net = useNetwork();
  const { updateDevice, mutate } = useStore.getState();
  const prim = net.hostIface.get(device.id);
  const conflicts = net.warnings.filter((w) => w.includes(device.name));
  const nics = device.nics ?? [];

  const addNic = () =>
    updateDevice(device.id, (d) => {
      let n = 1;
      while (d.ports.some((p) => p.name === `eth${n}`)) n++;
      const port = makePort(`eth${n}`);
      d.ports.push(port);
      d.nics = [...(d.nics ?? []), { portId: port.id, mode: 'static', ip: '', mask: '', gateway: '', dns: '', dns2: '', connName: `Ethernet ${n + 1}`, enabled: true }];
    });
  const removeNic = (portId: string) =>
    mutate((p) => {
      const d = p.devices.find((x) => x.id === device.id)!;
      d.ports = d.ports.filter((x) => x.id !== portId);
      d.nics = (d.nics ?? []).filter((x) => x.portId !== portId);
      p.links = p.links.filter((l) => !((l.a.deviceId === d.id && l.a.portId === portId) || (l.b.deviceId === d.id && l.b.portId === portId)));
    });

  return (
    <>
      <div className="text-[11px] text-slate-500">
        Panel sterowania → Sieć i Internet → <b className="text-slate-300">Połączenia sieciowe</b>. Każda karta ma własną nazwę połączenia i konfigurację IPv4.
      </div>
      <NicEditor
        device={device}
        cfg={device.net!}
        iface={prim}
        title={prim ? `${prim.name}${device.type === 'laptop' ? ' (aktywna karta)' : ''}` : 'karta główna'}
        update={(fn) => updateDevice(device.id, (d) => fn(d.net!))}
      />
      {nics.map((nic, k) => {
        const port = device.ports.find((p) => p.id === nic.portId);
        const iface = net.hostIfacesOf(device.id).find((i) => i.portId === nic.portId);
        return (
          <NicEditor
            key={nic.portId}
            device={device}
            cfg={nic}
            iface={iface}
            title={port?.name ?? '?'}
            update={(fn) => updateDevice(device.id, (d) => fn(d.nics![k]))}
            onRemove={() => removeNic(nic.portId)}
          />
        );
      })}
      {device.type === 'server' && (
        <Button size="sm" onClick={addNic}>
          <Plus size={14} /> Dodaj kartę sieciową
        </Button>
      )}
      {conflicts.map((c) => (
        <Hint key={c} tone="warn">
          {c}
        </Hint>
      ))}
      {device.firewall && <FirewallSection device={device} />}
    </>
  );
}

function FirewallSection({ device }: { device: Device }) {
  const { updateDevice } = useStore.getState();
  const fw = device.firewall!;
  return (
    <Section title={<span className="flex items-center gap-1.5"><Shield size={14} className="text-sky-400" /> Zapora Windows Defender</span>}>
      <div className="text-[11px] text-slate-400">Reguły przychodzące → Udostępnianie plików i drukarek (żądanie echa – ICMPv4-Przychodzące)</div>
      <Toggle
        checked={fw.icmpEcho}
        onChange={(v) => updateDevice(device.id, (d) => void (d.firewall!.icmpEcho = v))}
        label={<span className="text-slate-300">Zezwalaj na ICMP Echo (odpowiadaj na ping)</span>}
      />
      <Hint tone={fw.icmpEcho ? 'ok' : 'warn'}>
        {fw.icmpEcho
          ? 'Reguła włączona — host odpowiada na polecenie ping.'
          : 'Reguła wyłączona (domyślnie w Windows) — host odpowiada na ARP, ale nie na ping. Ruch HTTP/DNS nie jest blokowany.'}
      </Hint>
    </Section>
  );
}

export function NicEditor({
  device,
  cfg,
  iface: i,
  title,
  update,
  onRemove,
}: {
  device: Device;
  cfg: HostNet;
  iface: L3Iface | undefined;
  title: string;
  update: (fn: (c: HostNet) => void) => void;
  onRemove?: () => void;
}) {
  const net = useNetwork();
  const dh = i ? net.dhcpByIface.get(i.key) : undefined;
  const set = (k: 'mode' | 'ip' | 'mask' | 'gateway' | 'dns' | 'dns2' | 'connName', v: string) =>
    update((c) => {
      (c as unknown as Record<string, string>)[k] = v;
      if (k === 'mode') c.released = false;
    });
  const m = parseMask(cfg.mask);
  const enabled = cfg.enabled !== false;
  const defName = i?.connName ?? 'Ethernet';

  return (
    <Section
      title={
        <span className="flex items-center gap-1.5">
          <Network size={14} className={enabled ? 'text-sky-400' : 'text-slate-600'} /> {cfg.connName || defName}
          <span className="mono text-[11px] font-normal text-slate-500">({title})</span>
        </span>
      }
      right={
        <span className="flex items-center gap-2">
          {i && <StatusDot up={i.up} title={i.downReason} />}
          {onRemove && (
            <button type="button" title="Usuń kartę" onClick={onRemove} className="text-slate-500 hover:text-rose-400 cursor-pointer">
              <Trash2 size={14} />
            </button>
          )}
        </span>
      }
    >
      <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
        <Field label="Nazwa połączenia" hint={`np. LAN1, LAN_WWW — widoczna w ipconfig (MAC ${i?.mac ?? '—'})`}>
          <TextInput value={cfg.connName ?? ''} onChange={(v) => set('connName', v)} placeholder={defName} />
        </Field>
        <div className="pb-5">
          <Toggle checked={enabled} onChange={(v) => update((c) => void (c.enabled = v))} label={<span className="text-xs text-slate-300">{enabled ? 'Włączona' : 'Wyłączona'}</span>} />
        </div>
      </div>
      {i && !i.up && <Hint tone={enabled ? 'error' : 'warn'}>{enabled ? `Brak łącza: ${i.downReason}` : 'Karta wyłączona — nie wysyła ani nie odbiera ramek.'}</Hint>}
      <div className="flex gap-2">
        {(['static', 'dhcp'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => set('mode', mode)}
            className={`flex-1 rounded-md border px-2 py-1.5 text-sm cursor-pointer ${cfg.mode === mode ? 'border-sky-500 bg-sky-950/60 text-sky-200' : 'border-slate-700 text-slate-400 hover:bg-slate-800'}`}
          >
            {mode === 'static' ? 'Użyj następującego adresu IP' : 'Uzyskaj adres automatycznie (DHCP)'}
          </button>
        ))}
      </div>
      {cfg.mode === 'static' ? (
        <div className="grid grid-cols-2 gap-2">
          <Field label="Adres IPv4">
            <TextInput value={cfg.ip} onChange={(v) => set('ip', v)} validate="ip" placeholder="192.168.1.10" />
          </Field>
          <Field label="Maska podsieci" hint={m !== null ? `/${maskToPrefix(m)} = ${ipToStr(m)}` : 'np. 255.255.255.0 lub /24'}>
            <TextInput value={cfg.mask} onChange={(v) => set('mask', v)} validate="mask" placeholder="255.255.255.0" />
          </Field>
          <Field label="Brama domyślna">
            <TextInput value={cfg.gateway} onChange={(v) => set('gateway', v)} validate="ip" placeholder="192.168.1.1" />
          </Field>
          <div />
          <Field label="Preferowany serwer DNS">
            <TextInput value={cfg.dns} onChange={(v) => set('dns', v)} validate="ip" placeholder="8.8.8.8" />
          </Field>
          <Field label="Alternatywny serwer DNS">
            <TextInput value={cfg.dns2 ?? ''} onChange={(v) => set('dns2', v)} validate="ip" placeholder="8.8.4.4" />
          </Field>
        </div>
      ) : (
        <div className="space-y-2">
          <Hint tone={dh?.ok ? 'ok' : 'warn'}>{dh?.message ?? (enabled ? 'Oczekiwanie na łącze…' : 'Karta wyłączona')}</Hint>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs mono">
            <span className="text-slate-500">Adres IP</span>
            <span>{i?.ip != null ? ipToStr(i.ip) : '—'}</span>
            <span className="text-slate-500">Maska</span>
            <span>{i?.mask != null ? ipToStr(i.mask) : '—'}</span>
            <span className="text-slate-500">Brama</span>
            <span>{i?.gateway != null ? ipToStr(i.gateway) : '—'}</span>
            <span className="text-slate-500">DNS</span>
            <span>
              {i?.dns != null ? ipToStr(i.dns) : '—'}
              {i?.dns2 != null ? `, ${ipToStr(i.dns2)}` : ''}
            </span>
            {dh?.ok && dh.leaseMinutes ? (
              <>
                <span className="text-slate-500">Dzierżawa</span>
                <span>{dh.leaseMinutes} min</span>
              </>
            ) : null}
          </div>
        </div>
      )}
      {i?.configError && <Hint tone="error">{i.configError}</Hint>}
      {i?.ip != null && i.mask != null && !i.configError && (
        <div className="text-[11px] text-slate-500">
          Sieć: <span className="mono text-slate-300">{cidr(i.ip, i.mask)}</span>
          {device.type === 'laptop' && <span> · karta: {i.name}</span>}
        </div>
      )}
    </Section>
  );
}

function WifiTab({ device }: { device: Device }) {
  const net = useNetwork();
  const project = useStore((s) => s.project);
  const { updateDevice } = useStore.getState();
  const [show, setShow] = useState(false);
  const w = device.wifi!;
  const info = net.wifi.get(device.id);
  const visible: Array<{ id: string; ssid: string; security: 'open' | 'wpa2'; band: string }> = [];
  for (const d of project.devices) {
    if (d.type === 'ap' && d.ap?.mode === 'ap' && d.ap.ssid) visible.push({ id: d.id, ssid: d.ap.ssid, security: d.ap.security, band: '2.4' });
    if (d.type === 'soho' && d.soho?.wifi.enabled && d.soho.wifi.ssid) visible.push({ id: d.id, ssid: d.soho.wifi.ssid, security: d.soho.wifi.security, band: d.soho.wifi.band });
  }
  return (
    <>
      <Section title="Dostępne sieci">
        {!visible.length && <div className="text-xs text-slate-500">Brak sieci w zasięgu (skonfiguruj SSID na punkcie dostępowym lub ruterze SOHO).</div>}
        <div className="space-y-1">
          {visible.map((ap) => (
            <button
              key={ap.id}
              type="button"
              onClick={() =>
                updateDevice(device.id, (d) => {
                  d.wifi!.ssid = ap.ssid;
                })
              }
              className="w-full flex items-center gap-2 rounded-md border border-slate-800 hover:border-slate-600 px-2 py-1.5 text-sm cursor-pointer"
            >
              <Wifi size={14} className="text-cyan-400" />
              <span className="flex-1 text-left">{ap.ssid}</span>
              <span className="text-[10px] text-slate-500">{ap.band} GHz</span>
              <Badge color={ap.security === 'wpa2' ? 'green' : 'amber'}>{ap.security === 'wpa2' ? 'WPA2-PSK' : 'Otwarta'}</Badge>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Połączenie">
        <Field label="SSID">
          <TextInput value={w.ssid} onChange={(v) => updateDevice(device.id, (d) => void (d.wifi!.ssid = v))} placeholder="Nazwa sieci" />
        </Field>
        <Field label="Hasło (klucz WPA2-PSK)">
          <div className="flex gap-1">
            <TextInput type={show ? 'text' : 'password'} value={w.password} onChange={(v) => updateDevice(device.id, (d) => void (d.wifi!.password = v))} />
            <Button size="sm" variant="ghost" onClick={() => setShow(!show)}>
              {show ? <EyeOff size={14} /> : <Eye size={14} />}
            </Button>
          </div>
        </Field>
        {info && <Hint tone={info.ok ? 'ok' : 'warn'}>{info.message}</Hint>}
      </Section>
    </>
  );
}
