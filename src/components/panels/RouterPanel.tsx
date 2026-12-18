import { useState } from 'react';
import { ArrowRightLeft, Database, Plus, Route as RouteIcon, Trash2, Unplug } from 'lucide-react';
import { useNetwork, useStore } from '../../store/store';
import type { Device, SubInterface } from '../../engine/types';
import { emptyPool, uid } from '../../engine/factory';
import { ipToStr, maskToPrefix } from '../../engine/ip';
import { Badge, Button, Field, Hint, Section, Select, StatusDot, Tabs, TextInput, Toggle } from '../ui';

type Tab = 'ifaces' | 'routing' | 'dhcp' | 'nat';

export function RouterPanel({ device }: { device: Device }) {
  const [tab, setTab] = useState<Tab>('ifaces');
  return (
    <>
      <Tabs
        tabs={[
          { id: 'ifaces', label: 'Interfejsy', icon: <Unplug size={13} /> },
          { id: 'routing', label: 'Routing', icon: <RouteIcon size={13} /> },
          { id: 'dhcp', label: 'DHCP', icon: <Database size={13} /> },
          { id: 'nat', label: 'NAT', icon: <ArrowRightLeft size={13} /> },
        ]}
        value={tab}
        onChange={setTab}
      />
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {tab === 'ifaces' && <IfacesTab device={device} />}
        {tab === 'routing' && <RoutingTab device={device} />}
        {tab === 'dhcp' && <DhcpTab device={device} />}
        {tab === 'nat' && <NatTab device={device} />}
      </div>
    </>
  );
}

function IfacesTab({ device }: { device: Device }) {
  const net = useNetwork();
  const { updateDevice } = useStore.getState();
  const r = device.router!;
  const upPort = (id: string, fn: (p: Device['ports'][number]) => void) =>
    updateDevice(device.id, (d) => {
      const p = d.ports.find((x) => x.id === id);
      if (p) fn(p);
    });
  const upSub = (id: string, fn: (s: SubInterface) => void) =>
    updateDevice(device.id, (d) => {
      const s = d.router!.subifs.find((x) => x.id === id);
      if (s) fn(s);
    });

  return (
    <>
      <Hint>Interfejsy routera są domyślnie wyłączone (shutdown) — jak w Cisco IOS. Użyj przełącznika „no shutdown”.</Hint>
      {device.ports.map((p) => {
        const i = net.findIface(device.id, p.name);
        return (
          <Section
            key={p.id}
            title={
              <span className="flex items-center gap-2">
                <StatusDot up={!!i?.up} title={i?.downReason} />
                <span className="mono">{p.name}</span>
                {p.name === 'WAN' && <Badge color="amber">WAN</Badge>}
                {r.nat.enabled && r.nat.outside === p.name && <Badge color="sky">NAT outside</Badge>}
              </span>
            }
            right={<Toggle checked={!p.shutdown} onChange={(v) => upPort(p.id, (x) => void (x.shutdown = !v))} label={<span className="text-xs text-slate-400">{p.shutdown ? 'shutdown' : 'no shutdown'}</span>} />}
          >
            <div className="grid grid-cols-2 gap-2">
              <Field label="Adres IP">
                <TextInput value={p.ip} onChange={(v) => upPort(p.id, (x) => void (x.ip = v))} validate="ip" placeholder={p.name === 'WAN' ? '203.0.113.2' : '192.168.1.1'} />
              </Field>
              <Field label="Maska">
                <TextInput value={p.mask} onChange={(v) => upPort(p.id, (x) => void (x.mask = v))} validate="mask" placeholder="255.255.255.0" />
              </Field>
            </div>
            {i && !i.up && !p.shutdown && <div className="text-[11px] text-rose-300">{i.downReason}</div>}
          </Section>
        );
      })}

      <Section
        title="Subinterfejsy 802.1Q (Router-on-a-Stick)"
        right={
          <Button
            size="sm"
            onClick={() =>
              updateDevice(device.id, (d) => {
                const used = new Set(d.router!.subifs.map((s) => s.vlan));
                let v = 10;
                while (used.has(v)) v += 10;
                d.router!.subifs.push({ id: uid('sub'), parent: 'Gi0/0', vlan: v, ip: '', mask: '255.255.255.0', shutdown: false });
              })
            }
          >
            <Plus size={14} /> Dodaj
          </Button>
        }
      >
        {!r.subifs.length && <div className="text-xs text-slate-500">Brak subinterfejsów. Przykład: Gi0/0.10 → encapsulation dot1Q 10.</div>}
        {r.subifs.map((s) => {
          const i = net.findIface(device.id, `${s.parent}.${s.vlan}`);
          return (
            <div key={s.id} className="rounded-md border border-slate-800 p-2 space-y-1.5">
              <div className="flex items-center gap-2">
                <StatusDot up={!!i?.up} title={i?.downReason} />
                <span className="mono text-sm font-semibold">
                  {s.parent}.{s.vlan}
                </span>
                <div className="flex-1" />
                <Toggle checked={!s.shutdown} onChange={(v) => upSub(s.id, (x) => void (x.shutdown = !v))} />
                <Button size="sm" variant="ghost" onClick={() => updateDevice(device.id, (d) => void (d.router!.subifs = d.router!.subifs.filter((x) => x.id !== s.id)))}>
                  <Trash2 size={14} />
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Field label="Port fizyczny">
                  <Select value={s.parent} onChange={(v) => upSub(s.id, (x) => void (x.parent = v))} options={device.ports.map((p) => ({ value: p.name, label: p.name }))} className="py-1 text-xs" />
                </Field>
                <Field label="VLAN (dot1Q)">
                  <TextInput value={String(s.vlan)} onChange={(v) => upSub(s.id, (x) => void (x.vlan = Math.max(1, Math.min(4094, Number(v) || 1))))} mono className="py-1 text-xs" />
                </Field>
                <Field label="Adres IP">
                  <TextInput value={s.ip} onChange={(v) => upSub(s.id, (x) => void (x.ip = v))} validate="ip" className="py-1 text-xs" />
                </Field>
                <Field label="Maska">
                  <TextInput value={s.mask} onChange={(v) => upSub(s.id, (x) => void (x.mask = v))} validate="mask" className="py-1 text-xs" />
                </Field>
              </div>
              {i && !i.up && <div className="text-[11px] text-rose-300">{i.downReason}</div>}
            </div>
          );
        })}
      </Section>
    </>
  );
}

function RoutingTab({ device }: { device: Device }) {
  const net = useNetwork();
  const { updateDevice } = useStore.getState();
  const { routes, inactive } = net.routingTable(device.id);
  const r = device.router!;
  const sorted = [...routes].sort((a, b) => a.network - b.network || b.prefix - a.prefix);
  const hasDefault = routes.some((x) => x.code === 'S*');
  return (
    <>
      <Section title="show ip route">
        <pre className="text-[11px] mono text-slate-300 bg-black/60 rounded p-2 overflow-x-auto leading-relaxed">
          {`Codes: L - local, C - connected, S - static, * - candidate default\n\n`}
          {`Gateway of last resort is ${hasDefault ? `${ipToStr(routes.find((x) => x.code === 'S*')!.nextHop!)} to network 0.0.0.0` : 'not set'}\n\n`}
          {sorted.length === 0 && '(tablica routingu jest pusta — włącz i zaadresuj interfejsy)\n'}
          {sorted
            .map((x) =>
              x.code === 'C' || x.code === 'L'
                ? `${x.code.padEnd(4)}${ipToStr(x.network)}/${x.prefix} is directly connected, ${x.iface.name}`
                : `${x.code.padEnd(4)}${ipToStr(x.network)}/${x.prefix} [1/0] via ${ipToStr(x.nextHop!)}`,
            )
            .join('\n')}
        </pre>
        {inactive.map((x) => (
          <Hint key={x.text} tone="warn">
            Trasa <span className="mono">{x.text}</span> nieaktywna: {x.reason}
          </Hint>
        ))}
      </Section>
      <Section
        title="Trasy statyczne (ip route)"
        right={
          <div className="flex gap-1">
            <Button size="sm" onClick={() => updateDevice(device.id, (d) => void d.router!.routes.push({ id: uid('rt'), network: '0.0.0.0', mask: '0.0.0.0', nextHop: '' }))}>
              <Plus size={13} /> Domyślna
            </Button>
            <Button size="sm" onClick={() => updateDevice(device.id, (d) => void d.router!.routes.push({ id: uid('rt'), network: '', mask: '255.255.255.0', nextHop: '' }))}>
              <Plus size={13} /> Trasa
            </Button>
          </div>
        }
      >
        {!r.routes.length && <div className="text-xs text-slate-500">Brak tras statycznych.</div>}
        <div className="space-y-1.5">
          {r.routes.length > 0 && (
            <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-1 text-[10px] uppercase tracking-wide text-slate-500">
              <span>Sieć</span>
              <span>Maska</span>
              <span>Next-hop</span>
              <span className="w-7" />
            </div>
          )}
          {r.routes.map((x, k) => (
            <div key={x.id} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-1">
              <TextInput value={x.network} onChange={(v) => updateDevice(device.id, (d) => void (d.router!.routes[k].network = v))} validate="ip" className="py-1 text-xs" />
              <TextInput value={x.mask} onChange={(v) => updateDevice(device.id, (d) => void (d.router!.routes[k].mask = v))} validate="mask" className="py-1 text-xs" />
              <TextInput value={x.nextHop} onChange={(v) => updateDevice(device.id, (d) => void (d.router!.routes[k].nextHop = v))} validate="ip" className="py-1 text-xs" />
              <Button size="sm" variant="ghost" onClick={() => updateDevice(device.id, (d) => void d.router!.routes.splice(k, 1))}>
                <Trash2 size={13} />
              </Button>
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}

function DhcpTab({ device }: { device: Device }) {
  const net = useNetwork();
  const project = useStore((s) => s.project);
  const { updateDevice } = useStore.getState();
  const pools = device.router!.dhcpPools;
  const ifaceNames = net.ifacesOf(device.id).map((i) => i.name);
  const up = (k: number, key: keyof (typeof pools)[number], v: string | boolean) =>
    updateDevice(device.id, (d) => {
      (d.router!.dhcpPools[k] as unknown as Record<string, string | boolean>)[key] = v;
    });
  const leases = project.devices.filter((d) => net.dhcp.get(d.id)?.ok && net.dhcp.get(d.id)?.serverName === device.name);
  return (
    <>
      <Hint>Pula DHCP działa na wybranym interfejsie (fizycznym lub subinterfejsie) i musi należeć do jego podsieci.</Hint>
      {pools.map((p, k) => {
        const iface = net.findIface(device.id, p.iface);
        return (
          <Section
            key={p.id}
            title={
              <span className="flex items-center gap-2">
                Pula <span className="mono">{p.name}</span>
              </span>
            }
            right={
              <div className="flex items-center gap-1">
                <Toggle checked={p.enabled} onChange={(v) => up(k, 'enabled', v)} />
                <Button size="sm" variant="ghost" onClick={() => updateDevice(device.id, (d) => void d.router!.dhcpPools.splice(k, 1))}>
                  <Trash2 size={13} />
                </Button>
              </div>
            }
          >
            <div className="grid grid-cols-2 gap-2">
              <Field label="Nazwa puli">
                <TextInput value={p.name} onChange={(v) => up(k, 'name', v)} mono />
              </Field>
              <Field label="Interfejs">
                <Select value={p.iface} onChange={(v) => up(k, 'iface', v)} options={[{ value: '', label: '— wybierz —' }, ...ifaceNames.map((n) => ({ value: n, label: n }))]} />
              </Field>
              <Field label="Początek zakresu">
                <TextInput value={p.start} onChange={(v) => up(k, 'start', v)} validate="ip" />
              </Field>
              <Field label="Koniec zakresu">
                <TextInput value={p.end} onChange={(v) => up(k, 'end', v)} validate="ip" />
              </Field>
              <Field label="Maska">
                <TextInput value={p.mask} onChange={(v) => up(k, 'mask', v)} validate="mask" />
              </Field>
              <Field label="Brama (default-router)">
                <TextInput value={p.gateway} onChange={(v) => up(k, 'gateway', v)} validate="ip" />
              </Field>
              <Field label="DNS (dns-server)">
                <TextInput value={p.dns} onChange={(v) => up(k, 'dns', v)} validate="ip" />
              </Field>
              <Field label="Wykluczenia">
                <TextInput value={p.excluded} onChange={(v) => up(k, 'excluded', v)} mono placeholder="a.b.c.d-a.b.c.e" />
              </Field>
            </div>
            {p.iface && iface?.ip != null && iface.mask != null && (
              <div className="text-[11px] text-slate-500">
                Interfejs {p.iface}: {ipToStr(iface.ip)}/{maskToPrefix(iface.mask)} {iface.up ? '' : '(nieaktywny!)'}
              </div>
            )}
          </Section>
        );
      })}
      <Button
        onClick={() =>
          updateDevice(device.id, (d) => {
            const first = net.ifacesOf(device.id).find((i) => i.ip !== null && i.name !== d.router!.nat.outside);
            const pool = emptyPool(`LAN${d.router!.dhcpPools.length + 1}`, first?.name ?? '');
            if (first?.ip != null && first.mask != null) {
              const base = (first.ip & first.mask) >>> 0;
              pool.start = ipToStr(base + 100);
              pool.end = ipToStr(base + 199);
              pool.mask = ipToStr(first.mask);
              pool.gateway = ipToStr(first.ip);
            }
            d.router!.dhcpPools.push(pool);
          })
        }
      >
        <Plus size={14} /> Dodaj pulę DHCP
      </Button>
      <Section title={`Dzierżawy (${leases.length})`}>
        {!leases.length && <div className="text-xs text-slate-500">Brak przydzielonych adresów.</div>}
        {leases.map((d) => (
          <div key={d.id} className="flex justify-between text-xs mono text-slate-300">
            <span>{d.name}</span>
            <span>
              {ipToStr(net.hostIface.get(d.id)!.ip!)} <span className="text-slate-500">({net.dhcp.get(d.id)?.poolName})</span>
            </span>
          </div>
        ))}
      </Section>
    </>
  );
}

function NatTab({ device }: { device: Device }) {
  const { updateDevice } = useStore.getState();
  const nat = device.router!.nat;
  return (
    <Section title="NAT / PAT (maskarada)" right={<Toggle checked={nat.enabled} onChange={(v) => updateDevice(device.id, (d) => void (d.router!.nat.enabled = v))} />}>
      <Field label="Interfejs zewnętrzny (ip nat outside)">
        <Select value={nat.outside} onChange={(v) => updateDevice(device.id, (d) => void (d.router!.nat.outside = v))} options={device.ports.map((p) => ({ value: p.name, label: p.name }))} />
      </Field>
      <Hint>
        Wszystkie pozostałe interfejsy są traktowane jako <b>inside</b>. Pakiety wychodzące przez <span className="mono">{nat.outside}</span> otrzymują adres źródłowy interfejsu zewnętrznego
        (PAT / overload), dzięki czemu hosty z adresami prywatnymi (RFC 1918) mogą komunikować się z Internetem.
      </Hint>
    </Section>
  );
}
