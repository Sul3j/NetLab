import { useState } from 'react';
import { FileText, Plus, Printer, Settings, Star, Trash2 } from 'lucide-react';
import { getModel, useNetwork, useStore } from '../../store/store';
import type { Device } from '../../engine/types';
import { ipToStr, parseIp } from '../../engine/ip';
import type { NetworkModel, PingResult } from '../../engine/network';
import { uid } from '../../engine/factory';
import { Badge, Button, Field, Hint, Section, StatusDot, Tabs, TextInput } from '../ui';
import { NicEditor } from './HostPanel';

/** Połączenie hosta z drukarką (port RAW 9100) */
export function printerProbe(m: NetworkModel, hostId: string, address: string): { ok: boolean; printerId?: string; message: string; hints: string[]; conn?: PingResult } {
  let ip = parseIp(address);
  if (ip === null) {
    const r = m.resolveName(hostId, address);
    if (!r.ok) return { ok: false, message: `Nie można rozpoznać nazwy „${address}”: ${r.error}`, hints: r.hints };
    ip = r.ip!;
  }
  const conn = m.tcpConnect(hostId, ip, 9100);
  if (!conn.ok) return { ok: false, message: conn.failure?.kind === 'refused' ? `Urządzenie ${ipToStr(ip)} nie jest drukarką (port 9100 zamknięty)` : `Drukarka ${ipToStr(ip)} nie odpowiada`, hints: [conn.failure?.message ?? '', ...(conn.failure?.hints ?? [])].filter(Boolean), conn };
  return { ok: true, printerId: conn.deliveredTo, message: `Gotowa (${m.dev(conn.deliveredTo!)?.name})`, hints: [], conn };
}

// ---------------------------------------------------------------- host: Urządzenia i drukarki
export function PrintersTab({ device }: { device: Device }) {
  const net = useNetwork();
  const { updateDevice, log, animate, applyLearns, track } = useStore.getState();
  const [addr, setAddr] = useState('');
  const [name, setName] = useState('');
  const list = device.printers ?? [];

  const add = () => {
    const a = addr.trim();
    if (!a) return;
    updateDevice(device.id, (d) => {
      d.printers ??= [];
      d.printers.push({ id: uid('prn'), name: name.trim() || `Drukarka (${a})`, address: a, portName: `IP_${a}`, isDefault: !d.printers.length });
    });
    log('info', `${device.name}: zainstalowano drukarkę na porcie standardowym TCP/IP IP_${a}`);
    setAddr('');
    setName('');
  };

  const testPage = (address: string, prnName: string) => {
    const st = useStore.getState();
    const r = printerProbe(getModel(st.project), device.id, address);
    if (r.conn) {
      applyLearns(r.conn.learns);
      animate({ segs: r.conn.segs, ok: r.ok, failAt: r.conn.failure?.atDevice });
    }
    if (!r.ok) {
      log('error', `${device.name}: nie można wydrukować strony testowej na „${prnName}” — ${r.message}`);
      if (st.inspector) r.hints.forEach((h) => log('hint', h));
      return;
    }
    updateDevice(r.printerId!, (d) => {
      d.printer?.jobs.push({ id: uid('job'), from: device.name, title: 'Strona testowa systemu Windows', time: new Date().toLocaleTimeString('pl-PL') });
    });
    track('print-ok');
    log('ok', `${device.name}: strona testowa wysłana do „${prnName}” (${address}:9100)`);
  };

  return (
    <>
      <Section title="Urządzenia i drukarki">
        {!list.length && <div className="text-xs text-slate-500">Brak zainstalowanych drukarek.</div>}
        {list.map((pr, k) => {
          const st = printerProbe(net, device.id, pr.address);
          return (
            <div key={pr.id} className="rounded-md border border-slate-800 p-2 space-y-1.5">
              <div className="flex items-center gap-2">
                <Printer size={15} className="text-rose-300" />
                <span className="flex-1 text-sm text-slate-100 truncate">{pr.name}</span>
                {pr.isDefault && <Badge color="green">domyślna</Badge>}
                <StatusDot up={st.ok} title={st.message} />
              </div>
              <div className="text-[11px] text-slate-400 mono">
                Port: {pr.portName} · {pr.address}:9100 (RAW)
              </div>
              <div className={st.ok ? 'text-[11px] text-emerald-300' : 'text-[11px] text-amber-300'}>{st.ok ? st.message : `Offline — ${st.message}`}</div>
              <div className="flex gap-1.5">
                <Button size="sm" onClick={() => testPage(pr.address, pr.name)}>
                  <FileText size={13} /> Drukuj stronę testową
                </Button>
                {!pr.isDefault && (
                  <Button size="sm" variant="ghost" onClick={() => updateDevice(device.id, (d) => d.printers!.forEach((x, j) => (x.isDefault = j === k)))}>
                    <Star size={13} /> Ustaw jako domyślną
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => updateDevice(device.id, (d) => void d.printers!.splice(k, 1))}>
                  <Trash2 size={13} />
                </Button>
              </div>
            </div>
          );
        })}
      </Section>
      <Section title="Dodaj drukarkę — standardowy port TCP/IP">
        <div className="text-[11px] text-slate-400">Panel sterowania → Urządzenia i drukarki → Dodaj drukarkę → „Dodaj drukarkę przy użyciu adresu TCP/IP lub nazwy hosta”.</div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Nazwa hosta lub adres IP">
            <TextInput value={addr} onChange={setAddr} mono placeholder="192.168.1.50" />
          </Field>
          <Field label="Nazwa portu" hint="tworzona automatycznie">
            <TextInput value={addr.trim() ? `IP_${addr.trim()}` : ''} onChange={() => undefined} mono placeholder="IP_…" />
          </Field>
        </div>
        <Field label="Nazwa drukarki">
          <TextInput value={name} onChange={setName} placeholder="np. Drukarka_Sala12" />
        </Field>
        <Button size="sm" variant="primary" onClick={add}>
          <Plus size={14} /> Dodaj drukarkę
        </Button>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- panel drukarki sieciowej
export function PrinterPanel({ device }: { device: Device }) {
  const [tab, setTab] = useState<'ip' | 'jobs'>('ip');
  const net = useNetwork();
  const { updateDevice } = useStore.getState();
  const i = net.hostIface.get(device.id);
  const pr = device.printer!;
  return (
    <>
      <Tabs
        tabs={[
          { id: 'ip', label: 'Ustawienia IP', icon: <Settings size={13} /> },
          { id: 'jobs', label: 'Stan i wydruki', icon: <Printer size={13} /> },
        ]}
        value={tab}
        onChange={setTab}
      />
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {tab === 'ip' && (
          <>
            <div className="text-[11px] text-slate-500">Panel operatora drukarki → Sieć → TCP/IPv4. Na egzaminie drukarka zwykle dostaje stały adres IP.</div>
            <NicEditor device={device} cfg={device.net!} iface={i} title="eth0" update={(fn) => updateDevice(device.id, (d) => fn(d.net!))} />
            <Hint>Drukarka odpowiada na ping, przyjmuje wydruki na porcie 9100 (RAW) i 631 (IPP), a stronę stanu pokazuje pod http://{i?.ip != null ? ipToStr(i.ip) : 'adres-drukarki'}.</Hint>
          </>
        )}
        {tab === 'jobs' && (
          <>
            <Section title="Drukarka">
              <Field label="Model">
                <TextInput value={pr.model} onChange={(v) => updateDevice(device.id, (d) => void (d.printer!.model = v))} />
              </Field>
              <div className="text-xs text-slate-400">
                Stan: <span className={i?.up ? 'text-emerald-300' : 'text-amber-300'}>{i?.up ? (i.ip !== null ? 'Gotowa' : 'Brak adresu IP') : `Offline — ${i?.downReason ?? ''}`}</span>
              </div>
              <Button
                size="sm"
                onClick={() =>
                  updateDevice(device.id, (d) => void d.printer!.jobs.push({ id: uid('job'), from: 'panel drukarki', title: 'Strona konfiguracji', time: new Date().toLocaleTimeString('pl-PL') }))
                }
              >
                <FileText size={13} /> Drukuj stronę konfiguracji
              </Button>
            </Section>
            <Section title={`Wydrukowane zadania (${pr.jobs.length})`} right={pr.jobs.length ? <Button size="sm" variant="ghost" onClick={() => updateDevice(device.id, (d) => void (d.printer!.jobs = []))}>Wyczyść</Button> : undefined}>
              {!pr.jobs.length && <div className="text-xs text-slate-500">Brak wydruków.</div>}
              {pr.jobs.map((j) => (
                <div key={j.id} className="flex justify-between gap-2 text-xs">
                  <span className="text-slate-200">{j.title}</span>
                  <span className="text-slate-500">
                    {j.from} · {j.time}
                  </span>
                </div>
              ))}
            </Section>
          </>
        )}
      </div>
    </>
  );
}
