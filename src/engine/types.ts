// ===== Model danych projektu (serializowany do JSON) =====

export type DeviceType = 'pc' | 'laptop' | 'server' | 'smartphone' | 'printer' | 'switch' | 'router' | 'soho' | 'ap' | 'cloud';
export type CableType = 'straight' | 'crossover' | 'fiber' | 'wireless';
export type PortMedium = 'copper' | 'fiber' | 'wireless';

export interface Port {
  id: string;
  name: string;
  medium: PortMedium;
  mac: string;
  shutdown: boolean;
  // L2 (switch)
  mode: 'access' | 'trunk';
  accessVlan: number;
  /** "all" albo lista np. "10,20,30-40" */
  allowedVlans: string;
  nativeVlan: number;
  // L3 (router / internet)
  ip: string;
  mask: string;
  description: string;
}

export interface HostNet {
  mode: 'static' | 'dhcp';
  ip: string;
  mask: string;
  gateway: string;
  dns: string;
  /** Zapasowy serwer DNS */
  dns2?: string;
  /** Nazwa połączenia sieciowego (np. „Ethernet”, „LAN1”) */
  connName?: string;
  /** false = karta wyłączona w „Połączeniach sieciowych” */
  enabled?: boolean;
  /** Dzierżawa DHCP zwolniona poleceniem ipconfig /release (do czasu /renew) */
  released?: boolean;
}

/** Dodatkowa karta sieciowa (serwer) */
export interface HostNic extends HostNet {
  portId: string;
}

export interface FirewallCfg {
  /** Reguła „Udostępnianie plików i drukarek (żądanie echa – ICMPv4-In)” */
  icmpEcho: boolean;
}

export interface WifiClientCfg {
  ssid: string;
  password: string;
}

export interface DhcpPool {
  id: string;
  name: string;
  /** Tylko router: nazwa interfejsu, na którym działa pula (np. Gi0/1 lub Gi0/0.10) */
  iface: string;
  enabled: boolean;
  start: string;
  end: string;
  mask: string;
  gateway: string;
  dns: string;
  /** np. "192.168.1.1-192.168.1.20, 192.168.1.50" */
  excluded: string;
  /** Rezerwacje: adres MAC klienta → stały adres IP (serwer) */
  reservations?: DhcpReservation[];
  /** Opcja 015 – nazwa domeny DNS (serwer) */
  domain?: string;
  /** Czas dzierżawy w minutach (serwer) */
  leaseMinutes?: number;
}

export interface DhcpReservation {
  id: string;
  name: string;
  mac: string;
  ip: string;
}

export interface DnsRecord {
  id: string;
  name: string;
  ip: string;
}

/** Rekord strefy DNS: nazwa względna („www”, „@” = sama strefa) */
export interface ZoneRecord {
  id: string;
  name: string;
  type: 'A' | 'CNAME';
  /** A: adres IPv4; CNAME: nazwa docelowa (pełna lub względna) */
  value: string;
}

/** Strefa wyszukiwania do przodu, np. egzamin.local */
export interface DnsZone {
  id: string;
  name: string;
  records: ZoneRecord[];
}

/** Witryna IIS */
export interface WebSite {
  id: string;
  name: string;
  /** Ścieżka fizyczna, np. C:\inetpub\wwwroot */
  path: string;
  /** Powiązanie: adres IP lub „*” (wszystkie nieprzypisane) */
  ip: string;
  port: number;
  /** Nazwa hosta w powiązaniu (pusta = dowolna) */
  host: string;
  /** Dokument domyślny, np. index.html; pusty = brak (błąd 403.14) */
  defaultDoc: string;
  enabled: boolean;
  title: string;
  body: string;
}

/** Drukarka zainstalowana na hoście (port standardowy TCP/IP) */
export interface HostPrinter {
  id: string;
  name: string;
  /** Adres IP lub nazwa hosta drukarki */
  address: string;
  /** Nazwa portu, np. IP_192.168.0.50 */
  portName: string;
  isDefault: boolean;
}

export interface PrintJob {
  id: string;
  from: string;
  title: string;
  time: string;
}

export interface PrinterCfg {
  model: string;
  jobs: PrintJob[];
}

export interface ServerServices {
  dhcp: { enabled: boolean; pool: DhcpPool };
  dns: { enabled: boolean; records: DnsRecord[]; zones?: DnsZone[] };
  /** enabled = rola serwera WWW (IIS); sites – witryny (brak = jedna „Default Web Site” z title/body/port) */
  http: { enabled: boolean; title: string; body: string; port?: number; sites?: WebSite[] };
}

export interface SubInterface {
  id: string;
  parent: string; // nazwa portu fizycznego
  vlan: number;
  ip: string;
  mask: string;
  shutdown: boolean;
}

export interface StaticRoute {
  id: string;
  network: string;
  mask: string;
  nextHop: string;
}

export interface RouterCfg {
  subifs: SubInterface[];
  routes: StaticRoute[];
  dhcpPools: DhcpPool[];
  nat: { enabled: boolean; outside: string };
}

export interface VlanDef {
  id: number;
  name: string;
}

export interface MacEntry {
  mac: string;
  port: string;
  vlan: number;
}

export interface SwitchMgmt {
  vlan: number;
  ip: string;
  mask: string;
  gateway: string;
}

export interface SwitchCfg {
  vlans: VlanDef[];
  macTable: MacEntry[];
  /** Interfejs zarządzający (SVI) */
  mgmt?: SwitchMgmt;
}

// ----- Ruter SOHO (konfiguracja jak w webowym GUI) -----
export type SohoPortMode = 'U' | 'T' | '-';
export const SOHO_LAN_PORTS = ['LAN1', 'LAN2', 'LAN3', 'LAN4'] as const;

export interface SohoDhcp {
  enabled: boolean;
  start: string;
  end: string;
  leaseMinutes: number;
  gateway: string;
  dns1: string;
  dns2: string;
}

export interface SohoVlan {
  id: string;
  vlan: number;
  name: string;
  ip: string;
  mask: string;
  /** Członkostwo portów LAN: U = untagged (PVID), T = tagged, - = brak */
  ports: Record<string, SohoPortMode>;
  dhcp: SohoDhcp;
}

export interface PortForward {
  id: string;
  name: string;
  proto: 'TCP' | 'UDP' | 'TCP/UDP';
  extPort: number;
  intIp: string;
  intPort: number;
  enabled: boolean;
}

export interface SohoCfg {
  adminPassword: string;
  wan: { ip: string; mask: string; gateway: string; dns1: string; dns2: string };
  vlans: SohoVlan[];
  interVlanRouting: boolean;
  forwards: PortForward[];
  dmz: { enabled: boolean; ip: string };
  wifi: { enabled: boolean; ssid: string; security: 'open' | 'wpa2'; password: string; band: '2.4' | '5'; vlan: number };
}

export interface ApCfg {
  ssid: string;
  security: 'open' | 'wpa2';
  password: string;
  mode: 'ap' | 'bridge';
  channel: number;
}

export interface HostedService {
  id: string;
  ip: string;
  name: string;
  dns: boolean;
  http: boolean;
}

export interface CloudCfg {
  hosted: HostedService[];
  dnsRecords: DnsRecord[];
}

export interface Device {
  id: string;
  type: DeviceType;
  name: string;
  x: number;
  y: number;
  ports: Port[];
  net?: HostNet;
  nics?: HostNic[];
  firewall?: FirewallCfg;
  wifi?: WifiClientCfg;
  services?: ServerServices;
  /** Drukarki zainstalowane na hoście */
  printers?: HostPrinter[];
  /** Konfiguracja drukarki sieciowej */
  printer?: PrinterCfg;
  sw?: SwitchCfg;
  router?: RouterCfg;
  ap?: ApCfg;
  soho?: SohoCfg;
  cloud?: CloudCfg;
}

export interface LinkEnd {
  deviceId: string;
  portId: string;
}

export interface Link {
  id: string;
  type: CableType;
  a: LinkEnd;
  b: LinkEnd;
}

export interface ProjectSettings {
  autoMdix: boolean;
}

export interface Project {
  version: 1;
  name: string;
  devices: Device[];
  links: Link[];
  settings: ProjectSettings;
  taskId: string | null;
  /** Numer stanowiska X wylosowany dla zadania (brak = wartości z pierwotnej wersji zadania) */
  stationX?: number;
  /** Arkusz egzaminacyjny (generator / scenariusze CKE) – jeśli projekt z niego powstał */
  sheet?: SheetSpec;
}

// ===== Arkusz egzaminacyjny w stylu CKE (Etap 2) =====
/** Adres-szablon, np. "192.168.X.1" lub "172.16.X+100.1" – X to numer stanowiska */
export type AddrTpl = string;

export type SheetFault = 'gateway' | 'trunk' | 'dhcp-dup' | 'firewall' | 'cable' | 'switch-ip' | 'wan-gw' | 'station-dns';

export interface SheetSpec {
  version: 1;
  seed: number;
  title: string;
  preset?: string;
  x: number;
  autoMdix: boolean;
  maskStyle: 'prefix' | 'dotted';
  wan: { ip: string; prefix: number; gateway: string; dns1: string; dns2: string };
  ports: { routerLan: string; swUplink: string; swServer: string; swStation: string };
  vlan: null | { a: number; b: number; nameA: string; nameB: string };
  /** Sieć A: serwer + zarządzanie przełącznikiem (bez VLAN: jedyna sieć LAN); sieć B: stacja (tylko z VLAN) */
  prefixA: number;
  prefixB: number;
  router: {
    ipA: AddrTpl;
    ipB?: AddrTpl;
    adminPassword?: string;
    wifi?: { ssid: string; password: string; band: '2.4' | '5' };
    forward?: { ext: number; int: number };
  };
  dhcp: 'router' | 'server' | 'none';
  dhcpRange?: { start: AddrTpl; end: AddrTpl; lease: number };
  sw: { ip: AddrTpl };
  server: { ip: AddrTpl; connName: string; dns: boolean; http: boolean; domain: string; httpPort?: number; site?: string };
  station: { ip?: AddrTpl; connName: string };
  laptop: boolean;
  /** Tryb „Znajdź błąd” – błędy wstrzyknięte do poprawnej konfiguracji */
  faults?: SheetFault[];
}

export const HOST_TYPES: DeviceType[] = ['pc', 'laptop', 'server', 'smartphone', 'printer'];
export const isHost = (t: DeviceType) => HOST_TYPES.includes(t);
export const isWirelessClient = (t: DeviceType) => t === 'laptop' || t === 'smartphone';

export const DEVICE_LABEL: Record<DeviceType, string> = {
  pc: 'Komputer PC',
  laptop: 'Laptop',
  server: 'Serwer',
  smartphone: 'Smartfon',
  printer: 'Drukarka sieciowa',
  switch: 'Switch L2',
  router: 'Router',
  soho: 'Ruter SOHO (Wi-Fi)',
  ap: 'Access Point',
  cloud: 'Internet (ISP)',
};

export const CABLE_LABEL: Record<CableType, string> = {
  straight: 'Skrętka prosta',
  crossover: 'Skrętka skrosowana',
  fiber: 'Światłowód',
  wireless: 'Wi-Fi',
};
