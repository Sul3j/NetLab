import { useState } from 'react';
import { Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { useNetwork, useStore } from '../../store/store';
import type { Device } from '../../engine/types';
import { CABLE_LABEL } from '../../engine/types';
import { uid } from '../../engine/factory';
import { Badge, Button, Field, Hint, Section, Select, StatusDot, TextInput, Toggle } from '../ui';

export function ApPanel({ device }: { device: Device }) {
  const net = useNetwork();
  const project = useStore((s) => s.project);
  const { updateDevice } = useStore.getState();
  const [show, setShow] = useState(false);
  const ap = device.ap!;
  const set = <K extends keyof typeof ap>(k: K, v: (typeof ap)[K]) => updateDevice(device.id, (d) => void (d.ap![k] = v));
  const eth = device.ports.find((p) => p.name === 'eth0')!;
  const ethUp = net.portUp(device.id, eth.id);
  const clients = project.devices.filter((d) => net.wifi.get(d.id)?.apId === device.id);
  const bridged = net.links.filter((l) => l.virtual && (l.a.deviceId === device.id || l.b.deviceId === device.id) && project.devices.find((d) => d.id === (l.a.deviceId === device.id ? l.b.deviceId : l.a.deviceId))?.type === 'ap');
  const weak = ap.security === 'wpa2' && ap.password.length < 8;

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3">
      <Section title="Uplink Ethernet (eth0)" right={<StatusDot up={ethUp} />}>
        <div className="text-xs text-slate-400">{ethUp ? 'Połączony z siecią przewodową — AP mostkuje ruch Wi-Fi do LAN.' : net.portDownReason(device.id, eth.id)}</div>
      </Section>
      <Section title="Sieć bezprzewodowa">
        <Field label="SSID (nazwa sieci)">
          <TextInput value={ap.ssid} onChange={(v) => set('ssid', v)} placeholder="np. Biuro-WiFi" />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Zabezpieczenia">
            <Select
              value={ap.security}
              onChange={(v) => set('security', v)}
              options={[
                { value: 'open', label: 'Brak (sieć otwarta)' },
                { value: 'wpa2', label: 'WPA2-PSK (AES)' },
              ]}
            />
          </Field>
          <Field label="Tryb pracy">
            <Select
              value={ap.mode}
              onChange={(v) => set('mode', v)}
              options={[
                { value: 'ap', label: 'Punkt dostępowy (AP)' },
                { value: 'bridge', label: 'Most (WDS)' },
              ]}
            />
          </Field>
        </div>
        {ap.security === 'wpa2' && (
          <Field label="Klucz WPA2-PSK (min. 8 znaków)">
            <div className="flex gap-1">
              <TextInput type={show ? 'text' : 'password'} value={ap.password} onChange={(v) => set('password', v)} />
              <Button size="sm" variant="ghost" onClick={() => setShow(!show)}>
                {show ? <EyeOff size={14} /> : <Eye size={14} />}
              </Button>
            </div>
          </Field>
        )}
        <Field label="Kanał">
          <Select value={ap.channel} onChange={(v) => set('channel', v)} options={[1, 6, 11, 36, 40, 44, 48].map((c) => ({ value: c, label: `${c} (${c < 14 ? '2,4 GHz' : '5 GHz'})` }))} />
        </Field>
        {weak && <Hint tone="error">Klucz WPA2-PSK jest za krótki — klienci nie mogą się uwierzytelnić.</Hint>}
        {ap.security === 'open' && ap.ssid && <Hint tone="warn">Sieć otwarta — brak szyfrowania. Na egzaminie zwykle wymagane jest WPA2.</Hint>}
        {ap.mode === 'bridge' && <Hint>Tryb Most: AP łączy się bezprzewodowo z innym AP w trybie Most o tym samym SSID i kluczu (połączenie punkt-punkt). Nie obsługuje klientów.</Hint>}
      </Section>
      <Section title={`Klienci bezprzewodowi (${clients.length})`}>
        {!clients.length && <div className="text-xs text-slate-500">Brak połączonych klientów.</div>}
        {clients.map((c) => (
          <div key={c.id} className="flex items-center justify-between text-xs">
            <span className="text-slate-300">{c.name}</span>
            <Badge color="green">połączony</Badge>
          </div>
        ))}
        {bridged.length > 0 && <div className="text-xs text-cyan-300">Aktywne łącze mostu WDS: {bridged.length}</div>}
      </Section>
    </div>
  );
}

export function CloudPanel({ device }: { device: Device }) {
  const net = useNetwork();
  const { updateDevice } = useStore.getState();
  const p = device.ports[0];
  const c = device.cloud!;
  const i = net.findIface(device.id, p.name);
  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3">
      <Hint>Symulowany Internet / router dostawcy (ISP). Odrzuca pakiety ze źródłowym adresem prywatnym — router klienta musi stosować NAT.</Hint>
      <Section title={<span className="flex items-center gap-2"><StatusDot up={!!i?.up} title={i?.downReason} /> Interfejs ISP {p.name}</span>}>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Adres IP (brama dla klienta)">
            <TextInput value={p.ip} onChange={(v) => updateDevice(device.id, (d) => void (d.ports[0].ip = v))} validate="ip" />
          </Field>
          <Field label="Maska">
            <TextInput value={p.mask} onChange={(v) => updateDevice(device.id, (d) => void (d.ports[0].mask = v))} validate="mask" />
          </Field>
        </div>
      </Section>
      <Section
        title="Hosty w Internecie"
        right={
          <Button size="sm" onClick={() => updateDevice(device.id, (d) => void d.cloud!.hosted.push({ id: uid('h'), ip: '', name: '', dns: false, http: true }))}>
            <Plus size={13} />
          </Button>
        }
      >
        {c.hosted.map((h, k) => (
          <div key={h.id} className="grid grid-cols-[7.5rem_1fr_auto] gap-1 items-center">
            <TextInput value={h.ip} onChange={(v) => updateDevice(device.id, (d) => void (d.cloud!.hosted[k].ip = v))} validate="ip" className="py-1 text-xs" />
            <TextInput value={h.name} onChange={(v) => updateDevice(device.id, (d) => void (d.cloud!.hosted[k].name = v))} className="py-1 text-xs" />
            <Button size="sm" variant="ghost" onClick={() => updateDevice(device.id, (d) => void d.cloud!.hosted.splice(k, 1))}>
              <Trash2 size={13} />
            </Button>
            <div className="col-span-3 flex gap-4 pb-1">
              <Toggle checked={h.dns} onChange={(v) => updateDevice(device.id, (d) => void (d.cloud!.hosted[k].dns = v))} label={<span className="text-[11px] text-slate-400">DNS</span>} />
              <Toggle checked={h.http} onChange={(v) => updateDevice(device.id, (d) => void (d.cloud!.hosted[k].http = v))} label={<span className="text-[11px] text-slate-400">HTTP</span>} />
            </div>
          </div>
        ))}
      </Section>
      <Section
        title="Publiczne rekordy DNS"
        right={
          <Button size="sm" onClick={() => updateDevice(device.id, (d) => void d.cloud!.dnsRecords.push({ id: uid('r'), name: '', ip: '' }))}>
            <Plus size={13} />
          </Button>
        }
      >
        {c.dnsRecords.map((r, k) => (
          <div key={r.id} className="grid grid-cols-[1fr_7.5rem_auto] gap-1">
            <TextInput value={r.name} onChange={(v) => updateDevice(device.id, (d) => void (d.cloud!.dnsRecords[k].name = v))} mono className="py-1 text-xs" />
            <TextInput value={r.ip} onChange={(v) => updateDevice(device.id, (d) => void (d.cloud!.dnsRecords[k].ip = v))} validate="ip" className="py-1 text-xs" />
            <Button size="sm" variant="ghost" onClick={() => updateDevice(device.id, (d) => void d.cloud!.dnsRecords.splice(k, 1))}>
              <Trash2 size={13} />
            </Button>
          </div>
        ))}
      </Section>
    </div>
  );
}

export function LinkPanel({ linkId }: { linkId: string }) {
  const net = useNetwork();
  const project = useStore((s) => s.project);
  const { mutate, removeLink, select } = useStore.getState();
  const link = project.links.find((l) => l.id === linkId);
  if (!link) return null;
  const st = net.linkState.get(link.id);
  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3">
      <Section title="Połączenie" right={<StatusDot up={!!st?.up} />}>
        <div className="text-sm mono text-slate-200">
          {net.endLabel(link.a)} ↔ {net.endLabel(link.b)}
        </div>
        <Field label="Typ kabla">
          <Select
            value={link.type}
            onChange={(v) =>
              mutate((p) => {
                const l = p.links.find((x) => x.id === link.id);
                if (l) l.type = v;
              })
            }
            options={(['straight', 'crossover', 'fiber'] as const).map((t) => ({ value: t, label: CABLE_LABEL[t] }))}
          />
        </Field>
        {st?.up ? <Hint tone="ok">Łącze aktywne{project.settings.autoMdix ? ' (Auto-MDIX)' : ''}.</Hint> : <Hint tone="error">{st?.reason}</Hint>}
      </Section>
      <Button
        variant="danger"
        onClick={() => {
          removeLink(link.id);
          select(null);
        }}
      >
        <Trash2 size={14} /> Odłącz kabel
      </Button>
    </div>
  );
}
