import type { Device, DeviceType, DhcpPool, Port, PortMedium, Project, SohoVlan } from './types';
import { SOHO_LAN_PORTS } from './types';

let counter = 0;
export function uid(prefix = 'id'): string {
  counter = (counter + 1) % 1e6;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function randomMac(): string {
  const bytes = [0x00, 0x1a, 0x2b, 0, 0, 0].map((b, i) => (i < 3 ? b : Math.floor(Math.random() * 256)));
  return bytes.map((b) => b.toString(16).padStart(2, '0')).join(':').toUpperCase();
}

export function makePort(name: string, medium: PortMedium = 'copper', shutdown = false): Port {
  return {
    id: uid('p'),
    name,
    medium,
    mac: randomMac(),
    shutdown,
    mode: 'access',
    accessVlan: 1,
    allowedVlans: 'all',
    nativeVlan: 1,
    ip: '',
    mask: '',
    description: '',
  };
}

export function emptyPool(name = 'POOL', iface = ''): DhcpPool {
  return {
    id: uid('pool'),
    name,
    iface,
    enabled: true,
    start: '',
    end: '',
    mask: '255.255.255.0',
    gateway: '',
    dns: '',
    excluded: '',
  };
}

const NAME_PREFIX: Record<DeviceType, string> = {
  pc: 'PC',
  laptop: 'Laptop',
  server: 'Server',
  smartphone: 'Phone',
  printer: 'Drukarka',
  switch: 'Switch',
  router: 'Router',
  soho: 'Ruter',
  ap: 'AP',
  cloud: 'Internet',
};

export function nextName(project: Project, type: DeviceType): string {
  const prefix = NAME_PREFIX[type];
  let i = 1;
  const names = new Set(project.devices.map((d) => d.name));
  while (names.has(`${prefix}${i}`)) i++;
  return `${prefix}${i}`;
}

export function createDevice(type: DeviceType, name: string, x: number, y: number, id = uid('dev')): Device {
  const base: Device = { id, type, name, x, y, ports: [] };
  switch (type) {
    case 'pc':
    case 'server':
      base.ports = [makePort('eth0')];
      base.net = { mode: 'static', ip: '', mask: '', gateway: '', dns: '', dns2: '', connName: 'Ethernet', enabled: true };
      base.firewall = { icmpEcho: false };
      base.printers = [];
      if (type === 'server') {
        base.services = {
          dhcp: { enabled: false, pool: { ...emptyPool('serverPool'), reservations: [], domain: '', leaseMinutes: 480 } },
          dns: { enabled: false, records: [], zones: [] },
          http: {
            enabled: false,
            port: 80,
            title: 'Strona testowa',
            body: '<h1>Witaj!</h1>\n<p>Serwer WWW działa poprawnie.</p>',
          },
        };
      }
      break;
    case 'laptop':
      base.ports = [makePort('eth0'), makePort('wlan0', 'wireless')];
      base.net = { mode: 'dhcp', ip: '', mask: '', gateway: '', dns: '', dns2: '', connName: 'Ethernet', enabled: true };
      base.firewall = { icmpEcho: false };
      base.printers = [];
      base.wifi = { ssid: '', password: '' };
      break;
    case 'printer':
      base.ports = [makePort('eth0')];
      base.net = { mode: 'static', ip: '', mask: '', gateway: '', dns: '', dns2: '', connName: 'Ethernet', enabled: true };
      base.printer = { model: 'NetLab LaserJet M404n', jobs: [] };
      break;
    case 'smartphone':
      base.ports = [makePort('wlan0', 'wireless')];
      base.net = { mode: 'dhcp', ip: '', mask: '', gateway: '', dns: '', dns2: '', connName: 'Wi-Fi', enabled: true };
      base.wifi = { ssid: '', password: '' };
      break;
    case 'switch':
      for (let i = 1; i <= 8; i++) base.ports.push(makePort(`Fa0/${i}`));
      base.ports.push(makePort('Gi0/1', 'fiber'), makePort('Gi0/2', 'fiber'));
      base.sw = { vlans: [{ id: 1, name: 'default' }], macTable: [], mgmt: { vlan: 1, ip: '', mask: '', gateway: '' } };
      break;
    case 'router':
      base.ports = [makePort('Gi0/0', 'copper', true), makePort('Gi0/1', 'copper', true), makePort('Gi0/2', 'copper', true), makePort('WAN', 'copper', true)];
      base.router = { subifs: [], routes: [], dhcpPools: [], nat: { enabled: false, outside: 'WAN' } };
      break;
    case 'soho':
      base.ports = [...SOHO_LAN_PORTS.map((n) => makePort(n)), makePort('WAN'), makePort('wlan0', 'wireless')];
      base.soho = {
        adminPassword: 'admin',
        wan: { ip: '', mask: '', gateway: '', dns1: '', dns2: '' },
        vlans: [sohoVlan(1, 'LAN', '192.168.0.1', 'U')],
        interVlanRouting: false,
        forwards: [],
        dmz: { enabled: false, ip: '' },
        wifi: { enabled: true, ssid: `NetLab_${Math.random().toString(16).slice(2, 6).toUpperCase()}`, security: 'wpa2', password: 'netlab123', band: '2.4', vlan: 1 },
      };
      base.soho.vlans[0].dhcp = { enabled: true, start: '192.168.0.100', end: '192.168.0.199', leaseMinutes: 120, gateway: '192.168.0.1', dns1: '192.168.0.1', dns2: '' };
      break;
    case 'ap':
      base.ports = [makePort('eth0'), makePort('wlan0', 'wireless')];
      base.ap = { ssid: '', security: 'open', password: '', mode: 'ap', channel: 6 };
      break;
    case 'cloud': {
      const p = makePort('eth0');
      p.ip = '203.0.113.1';
      p.mask = '255.255.255.252';
      base.ports = [p];
      base.cloud = {
        hosted: [
          { id: uid('h'), ip: '8.8.8.8', name: 'dns.google', dns: true, http: false },
          { id: uid('h'), ip: '1.1.1.1', name: 'one.one.one.one', dns: true, http: false },
          { id: uid('h'), ip: '93.184.216.34', name: 'www.example.com', dns: false, http: true },
        ],
        dnsRecords: [
          { id: uid('r'), name: 'dns.google', ip: '8.8.8.8' },
          { id: uid('r'), name: 'one.one.one.one', ip: '1.1.1.1' },
          { id: uid('r'), name: 'www.example.com', ip: '93.184.216.34' },
          { id: uid('r'), name: 'example.com', ip: '93.184.216.34' },
        ],
      };
      break;
    }
  }
  return base;
}

export function sohoVlan(vlan: number, name: string, ip: string, mode: 'U' | 'T' | '-' = '-'): SohoVlan {
  return {
    id: uid('sv'),
    vlan,
    name,
    ip,
    mask: '255.255.255.0',
    ports: Object.fromEntries(SOHO_LAN_PORTS.map((n) => [n, mode])),
    dhcp: { enabled: false, start: '', end: '', leaseMinutes: 120, gateway: ip, dns1: ip, dns2: '' },
  };
}

export function emptyProject(name = 'Nowy projekt (Sandbox)'): Project {
  return { version: 1, name, devices: [], links: [], settings: { autoMdix: false }, taskId: null };
}

/** Uzupełnia brakujące pola po imporcie starszego/obcego JSON-a. */
export function normalizeProject(raw: unknown): Project {
  const p = raw as Project;
  if (!p || typeof p !== 'object' || !Array.isArray(p.devices) || !Array.isArray(p.links)) {
    throw new Error('Plik nie zawiera poprawnego projektu (brak devices/links).');
  }
  const out: Project = {
    version: 1,
    name: p.name || 'Zaimportowany projekt',
    devices: [],
    links: [],
    settings: { autoMdix: !!p.settings?.autoMdix },
    taskId: p.taskId ?? null,
    ...(p.sheet ? { sheet: p.sheet } : {}),
    ...(p.stationX !== undefined ? { stationX: p.stationX } : {}),
  };
  for (const d of p.devices) {
    const def = createDevice(d.type, d.name, d.x, d.y, d.id);
    const merged: Device = { ...def, ...d };
    // Starsze projekty nie miały zapory – zachowują dotychczasowe działanie (ping dozwolony)
    if (!d.firewall && def.firewall) merged.firewall = { icmpEcho: true };
    if (merged.net) merged.net = { ...def.net!, ...merged.net, enabled: merged.net.enabled ?? true, connName: merged.net.connName ?? def.net?.connName };
    if (merged.sw && def.sw) merged.sw = { ...def.sw, ...merged.sw, mgmt: merged.sw.mgmt ?? def.sw.mgmt };
    if (merged.soho && def.soho) merged.soho = { ...def.soho, ...merged.soho };
    if (merged.services && def.services) {
      const sv = merged.services;
      sv.dhcp = { ...def.services.dhcp, ...sv.dhcp, pool: { ...def.services.dhcp.pool, ...sv.dhcp.pool } };
      sv.dns = { ...def.services.dns, ...sv.dns, zones: sv.dns.zones ?? [] };
    }
    if (def.printers && !merged.printers) merged.printers = [];
    merged.ports = (d.ports || def.ports).map((port) => ({ ...makePort(port.name, port.medium), ...port }));
    out.devices.push(merged);
  }
  const ids = new Set(out.devices.map((d) => d.id));
  out.links = p.links.filter((l) => ids.has(l.a.deviceId) && ids.has(l.b.deviceId));
  return out;
}
