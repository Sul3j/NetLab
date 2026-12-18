import { useState } from 'react';
import { Globe, Plus, Trash2 } from 'lucide-react';
import { useNetwork, useStore } from '../../store/store';
import type { Device, DnsZone, ServerServices, WebSite } from '../../engine/types';
import { ipToStr } from '../../engine/ip';
import { uid } from '../../engine/factory';
import { sitesOf } from '../../engine/network';
import { Badge, Button, Field, Hint, Section, Select, TextInput, Toggle } from '../ui';

/* Usługi serwera Windows: DHCP (zakres, wykluczenia, rezerwacje, opcje 003/006/015, dzierżawa),
   DNS (strefy wyszukiwania do przodu z rekordami A/CNAME) i IIS (witryny z powiązaniami). */

type Up = (fn: (x: ServerServices) => void) => void;

export function ServicesTab({ device }: { device: Device }) {
  const { updateDevice } = useStore.getState();
  const up: Up = (fn) => updateDevice(device.id, (d) => fn(d.services!));
  return (
    <>
      <DhcpSection device={device} up={up} />
      <DnsSection device={device} up={up} />
      <IisSection device={device} up={up} />
    </>
  );
}

const Label = ({ children }: { children: React.ReactNode }) => <div className="text-[11px] uppercase tracking-wide text-slate-400">{children}</div>;

// ---------------------------------------------------------------- DHCP
function DhcpSection({ device, up }: { device: Device; up: Up }) {
  const net = useNetwork();
  const project = useStore((s) => s.project);
  const s = device.services!;
  const pool = s.dhcp.pool;
  const leases = project.devices.flatMap((d) =>
    net.hostIfacesOf(d.id).flatMap((i) => {
      const dh = net.dhcpByIface.get(i.key);
      return dh?.ok && dh.serverName === device.name && i.ip !== null ? [{ name: d.name, ip: ipToStr(i.ip), mac: i.mac, reserved: !!dh.reserved }] : [];
    }),
  );
  // klienci DHCP w projekcie – do szybkiego wyboru adresu MAC przy rezerwacji
  const clients = project.devices.flatMap((d) => net.hostIfacesOf(d.id).filter((i) => i.cfg?.mode === 'dhcp').map((i) => ({ value: i.mac, label: `${d.name} (${i.connName}) — ${i.mac}` })));
  const [pickMac, setPickMac] = useState('');

  return (
    <Section title="Serwer DHCP" right={<Toggle checked={s.dhcp.enabled} onChange={(v) => up((x) => void (x.dhcp.enabled = v))} />}>
      <Label>Zakres (scope)</Label>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Początkowy adres IP">
          <TextInput value={pool.start} onChange={(v) => up((x) => void (x.dhcp.pool.start = v))} validate="ip" placeholder="192.168.1.100" />
        </Field>
        <Field label="Końcowy adres IP">
          <TextInput value={pool.end} onChange={(v) => up((x) => void (x.dhcp.pool.end = v))} validate="ip" placeholder="192.168.1.150" />
        </Field>
        <Field label="Maska podsieci">
          <TextInput value={pool.mask} onChange={(v) => up((x) => void (x.dhcp.pool.mask = v))} validate="mask" />
        </Field>
        <Field label="Czas dzierżawy (min)" hint="np. 480 = 8 h, 1440 = 1 dzień">
          <TextInput value={String(pool.leaseMinutes ?? 480)} onChange={(v) => up((x) => void (x.dhcp.pool.leaseMinutes = Number(v.replace(/\D/g, '')) || 0))} mono />
        </Field>
        <Field label="Wykluczenia" hint="np. 192.168.1.100-192.168.1.105">
          <TextInput value={pool.excluded} onChange={(v) => up((x) => void (x.dhcp.pool.excluded = v))} mono />
        </Field>
      </div>
      <Label>Opcje zakresu</Label>
      <div className="grid grid-cols-2 gap-2">
        <Field label="003 Router (brama)">
          <TextInput value={pool.gateway} onChange={(v) => up((x) => void (x.dhcp.pool.gateway = v))} validate="ip" />
        </Field>
        <Field label="006 Serwery DNS">
          <TextInput value={pool.dns} onChange={(v) => up((x) => void (x.dhcp.pool.dns = v))} validate="ip" />
        </Field>
        <Field label="015 Nazwa domeny DNS">
          <TextInput value={pool.domain ?? ''} onChange={(v) => up((x) => void (x.dhcp.pool.domain = v))} mono placeholder="egzamin.local" />
        </Field>
      </div>

      <Label>Rezerwacje (adres MAC → stały adres IP)</Label>
      <div className="space-y-1.5">
        {(pool.reservations ?? []).map((r, k) => (
          <div key={r.id} className="grid grid-cols-[1fr_1.4fr_1.1fr_auto] gap-1.5">
            <TextInput value={r.name} onChange={(v) => up((x) => void (x.dhcp.pool.reservations![k].name = v))} placeholder="Nazwa" />
            <TextInput value={r.mac} onChange={(v) => up((x) => void (x.dhcp.pool.reservations![k].mac = v))} mono placeholder="00-1A-2B-…" />
            <TextInput value={r.ip} onChange={(v) => up((x) => void (x.dhcp.pool.reservations![k].ip = v))} validate="ip" />
            <Button size="sm" variant="ghost" onClick={() => up((x) => void x.dhcp.pool.reservations!.splice(k, 1))}>
              <Trash2 size={14} />
            </Button>
          </div>
        ))}
        <div className="flex gap-1.5">
          <Select value={pickMac} onChange={setPickMac} options={[{ value: '', label: '— wybierz klienta DHCP (wypełni MAC) —' }, ...clients]} className="text-xs" />
          <Button
            size="sm"
            onClick={() => {
              const c = clients.find((q) => q.value === pickMac);
              up((x) => void (x.dhcp.pool.reservations ??= []).push({ id: uid('rs'), name: c ? c.label.split(' (')[0] : '', mac: pickMac.replace(/:/g, '-'), ip: '' }));
              setPickMac('');
            }}
          >
            <Plus size={14} /> Rezerwacja
          </Button>
        </div>
      </div>

      {s.dhcp.enabled && (
        <div>
          <Label>Dzierżawy adresów ({leases.length})</Label>
          {leases.map((l) => (
            <div key={l.mac} className="flex justify-between gap-2 text-xs mono text-slate-300">
              <span className="truncate">{l.name}</span>
              <span>
                {l.ip} {l.reserved && <Badge color="violet">rezerwacja</Badge>}
              </span>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------- DNS
function DnsSection({ device, up }: { device: Device; up: Up }) {
  const s = device.services!;
  const zones = s.dns.zones ?? [];
  const [zoneName, setZoneName] = useState('');
  const setZone = (k: number, fn: (z: DnsZone) => void) => up((x) => fn(x.dns.zones![k]));
  return (
    <Section title="Serwer DNS" right={<Toggle checked={s.dns.enabled} onChange={(v) => up((x) => void (x.dns.enabled = v))} />}>
      <Label>Strefy wyszukiwania do przodu</Label>
      {zones.map((z, k) => (
        <div key={z.id} className="rounded-md border border-slate-800 p-2 space-y-1.5">
          <div className="flex items-center gap-2">
            <Globe size={14} className="text-sky-400" />
            <span className="mono text-sm text-slate-100 flex-1">{z.name}</span>
            <Button size="sm" variant="ghost" onClick={() => confirm(`Usunąć strefę ${z.name}?`) && up((x) => void x.dns.zones!.splice(k, 1))}>
              <Trash2 size={14} />
            </Button>
          </div>
          <div className="grid grid-cols-[1fr_5rem_1.3fr_auto] gap-1.5 text-[10px] uppercase tracking-wide text-slate-500">
            <span>Nazwa</span>
            <span>Typ</span>
            <span>Dane</span>
            <span />
          </div>
          {z.records.map((r, j) => (
            <div key={r.id} className="grid grid-cols-[1fr_5rem_1.3fr_auto] gap-1.5">
              <TextInput value={r.name} onChange={(v) => setZone(k, (q) => void (q.records[j].name = v))} mono placeholder="www lub @" />
              <Select value={r.type} onChange={(v) => setZone(k, (q) => void (q.records[j].type = v))} options={[{ value: 'A', label: 'A' }, { value: 'CNAME', label: 'CNAME' }]} className="text-xs" />
              <TextInput
                value={r.value}
                onChange={(v) => setZone(k, (q) => void (q.records[j].value = v))}
                validate={r.type === 'A' ? 'ip' : undefined}
                mono
                placeholder={r.type === 'A' ? '192.168.1.10' : 'serwer.egzamin.local'}
              />
              <Button size="sm" variant="ghost" onClick={() => setZone(k, (q) => void q.records.splice(j, 1))}>
                <Trash2 size={14} />
              </Button>
            </div>
          ))}
          <div className="flex gap-1.5">
            <Button size="sm" onClick={() => setZone(k, (q) => void q.records.push({ id: uid('zr'), name: '', type: 'A', value: '' }))}>
              <Plus size={13} /> Host (A)
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setZone(k, (q) => void q.records.push({ id: uid('zr'), name: '', type: 'CNAME', value: '' }))}>
              <Plus size={13} /> Alias (CNAME)
            </Button>
          </div>
          <div className="text-[11px] text-slate-500">
            Rekord „www” tworzy nazwę www.{z.name}; „@” oznacza samą nazwę strefy. CNAME wskazuje inną nazwę (np. www → serwer).
          </div>
        </div>
      ))}
      <div className="flex gap-1.5">
        <TextInput value={zoneName} onChange={setZoneName} mono placeholder="egzamin.local" />
        <Button
          size="sm"
          onClick={() => {
            const n = zoneName.trim().toLowerCase().replace(/\.$/, '');
            if (!n || zones.some((z) => z.name === n)) return;
            up((x) => void (x.dns.zones ??= []).push({ id: uid('zone'), name: n, records: [] }));
            setZoneName('');
          }}
        >
          <Plus size={14} /> Nowa strefa
        </Button>
      </div>
      {s.dns.records.length > 0 && (
        <>
          <Label>Rekordy A z pełną nazwą (starszy format)</Label>
          {s.dns.records.map((r, k) => (
            <div key={r.id} className="grid grid-cols-[1fr_8rem_auto] gap-1.5">
              <TextInput value={r.name} onChange={(v) => up((x) => void (x.dns.records[k].name = v))} mono placeholder="www.firma.local" />
              <TextInput value={r.ip} onChange={(v) => up((x) => void (x.dns.records[k].ip = v))} validate="ip" />
              <Button size="sm" variant="ghost" onClick={() => up((x) => void x.dns.records.splice(k, 1))}>
                <Trash2 size={14} />
              </Button>
            </div>
          ))}
        </>
      )}
      <Button size="sm" variant="ghost" onClick={() => up((x) => void x.dns.records.push({ id: uid('r'), name: '', ip: '' }))}>
        <Plus size={14} /> Rekord A z pełną nazwą
      </Button>
      <Hint>Serwer może używać sam siebie jako DNS: w ustawieniach IP wpisz 127.0.0.1 (localhost) lub własny adres. Nazwy spoza stref są przekazywane do alternatywnego serwera DNS karty.</Hint>
    </Section>
  );
}

// ---------------------------------------------------------------- IIS
function IisSection({ device, up }: { device: Device; up: Up }) {
  const net = useNetwork();
  const h = device.services!.http;
  const sites = sitesOf(device);
  const ips = net
    .hostIfacesOf(device.id)
    .filter((i) => i.ip !== null)
    .map((i) => ipToStr(i.ip!));
  // pierwsza edycja zamienia „Default Web Site” ze starego formatu na listę witryn
  const setSite = (k: number, fn: (w: WebSite) => void) =>
    up((x) => {
      x.http.sites ??= structuredClone(sitesOf(device));
      fn(x.http.sites[k]);
    });
  return (
    <Section title="Serwer WWW (IIS)" right={<Toggle checked={h.enabled} onChange={(v) => up((x) => void (x.http.enabled = v))} />}>
      {!h.enabled && <Hint tone="warn">Rola serwera WWW (IIS) jest wyłączona — witryny nie odpowiadają.</Hint>}
      {sites.map((w, k) => (
        <div key={w.id} className="rounded-md border border-slate-800 p-2 space-y-2">
          <div className="flex items-center gap-2">
            <Toggle checked={w.enabled} onChange={(v) => setSite(k, (q) => void (q.enabled = v))} />
            <TextInput value={w.name} onChange={(v) => setSite(k, (q) => void (q.name = v))} placeholder="Nazwa witryny" />
            <Button size="sm" variant="ghost" onClick={() => up((x) => void (x.http.sites ??= structuredClone(sitesOf(device))).splice(k, 1))}>
              <Trash2 size={14} />
            </Button>
          </div>
          <Field label="Ścieżka fizyczna">
            <TextInput value={w.path} onChange={(v) => setSite(k, (q) => void (q.path = v))} mono placeholder="C:\inetpub\wwwroot" />
          </Field>
          <div className="grid grid-cols-[1.4fr_5rem] gap-2">
            <Field label="Powiązanie: adres IP">
              <Select value={w.ip} onChange={(v) => setSite(k, (q) => void (q.ip = v))} options={[{ value: '*', label: 'Wszystkie nieprzypisane (*)' }, ...ips.map((a) => ({ value: a, label: a })), ...(w.ip !== '*' && !ips.includes(w.ip) ? [{ value: w.ip, label: `${w.ip} (brak na karcie)` }] : [])]} />
            </Field>
            <Field label="Port">
              <TextInput value={String(w.port || '')} onChange={(v) => setSite(k, (q) => void (q.port = Number(v.replace(/\D/g, '')) || 0))} mono />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Nazwa hosta (opcjonalnie)">
              <TextInput value={w.host} onChange={(v) => setSite(k, (q) => void (q.host = v))} mono placeholder="www.egzamin.local" />
            </Field>
            <Field label="Dokument domyślny">
              <TextInput value={w.defaultDoc} onChange={(v) => setSite(k, (q) => void (q.defaultDoc = v))} mono placeholder="index.html" />
            </Field>
          </div>
          <Field label="Tytuł strony">
            <TextInput value={w.title} onChange={(v) => setSite(k, (q) => void (q.title = v))} />
          </Field>
          <Field label="Treść dokumentu (HTML)">
            <textarea
              value={w.body}
              onChange={(e) => setSite(k, (q) => void (q.body = e.target.value))}
              rows={3}
              className="w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs mono outline-none focus:border-sky-500"
            />
          </Field>
          <div className="text-[11px] text-slate-500 mono">
            http://{w.host || (w.ip === '*' ? ips[0] ?? 'adres-serwera' : w.ip)}
            {w.port !== 80 ? `:${w.port}` : ''}/
          </div>
        </div>
      ))}
      <Button
        size="sm"
        onClick={() =>
          up((x) => {
            x.http.sites ??= structuredClone(sitesOf(device));
            x.http.sites.push({ id: uid('site'), name: `Witryna${x.http.sites.length + 1}`, path: 'C:\\inetpub\\nowa', ip: '*', port: 8080, host: '', defaultDoc: 'index.html', enabled: true, title: 'Nowa witryna', body: '<h1>Nowa witryna</h1>' });
          })
        }
      >
        <Plus size={14} /> Dodaj witrynę
      </Button>
    </Section>
  );
}
