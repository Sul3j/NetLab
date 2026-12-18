// ===== Tryb nauki: lekcje krok po kroku z automatyczną weryfikacją =====
import { emptyProject } from '../engine/factory';
import { parseIp, parseMask, sameSubnet } from '../engine/ip';
import type { NetworkModel } from '../engine/network';
import type { CableType, Device, Project } from '../engine/types';
import { dev, link } from '../tasks/tasks';

export interface LearnCtx {
  p: Project;
  m: NetworkModel;
  ev: Record<string, number>;
}

export interface LessonStep {
  title: string;
  /** Akapity teorii; **pogrubienie** i `kod` są formatowane */
  theory: string[];
  /** Co dokładnie należy zrobić */
  goal: string;
  hint: string;
  check: (c: LearnCtx) => boolean;
}

export interface Lesson {
  id: string;
  title: string;
  icon: 'mouse' | 'cable' | 'hash' | 'search' | 'server' | 'layers' | 'route' | 'wifi' | 'grad';
  minutes: number;
  summary: string;
  setup: () => Project;
  steps: LessonStep[];
}

// ------------------------------------------------------------------ helpery
const D = (p: Project, id: string): Device | undefined => p.devices.find((d) => d.id === id);
const count = (p: Project, t: Device['type']) => p.devices.filter((d) => d.type === t).length;
const linkOf = (p: Project, a: string, b: string) =>
  p.links.find((l) => (l.a.deviceId === a && l.b.deviceId === b) || (l.a.deviceId === b && l.b.deviceId === a));
const linkIs = (c: LearnCtx, a: string, b: string, type?: CableType, up?: boolean) => {
  const l = linkOf(c.p, a, b);
  if (!l) return false;
  if (type && l.type !== type) return false;
  if (up !== undefined && !!c.m.linkState.get(l.id)?.up !== up) return false;
  return true;
};
const hostIs = (c: LearnCtx, id: string, ip: string, mask = '255.255.255.0') => {
  const i = c.m.hostIface.get(id);
  return !!i && i.ip === parseIp(ip) && i.mask === parseMask(mask);
};
const pingOk = (c: LearnCtx, from: string, to: string) => {
  const ip = parseIp(to);
  return ip !== null && c.m.ping(from, ip).ok;
};
const ev = (c: LearnCtx, name: string) => (c.ev[name] ?? 0) > 0;
const port = (d: Device | undefined, name: string) => d?.ports.find((x) => x.name === name);
const staticIp = (d: Device, ip: string, gw = '') => {
  d.net = { mode: 'static', ip, mask: '255.255.255.0', gateway: gw, dns: '' };
};

// ------------------------------------------------------------------ lekcje
export const LESSONS: Lesson[] = [
  {
    id: 'l1',
    title: 'Pierwsze kroki z NetLab',
    icon: 'mouse',
    minutes: 3,
    summary: 'Dodawanie urządzeń, poruszanie się po planszy i panel konfiguracji.',
    setup: () => emptyProject('Lekcja 1 – Pierwsze kroki'),
    steps: [
      {
        title: 'Dodaj komputer',
        theory: [
          'Lewy panel to **paleta**. Znajdziesz w niej urządzenia sieciowe: komputery, serwery, przełączniki (switche), routery, punkty dostępowe Wi-Fi i chmurę Internetu.',
          'Urządzenie dodasz **kliknięciem** (pojawi się na środku planszy) albo **przeciągając** je w wybrane miejsce.',
        ],
        goal: 'Dodaj na planszę jeden „Komputer PC”.',
        hint: 'Kliknij kafelek „Komputer PC” w sekcji Urządzenia po lewej.',
        check: (c) => count(c.p, 'pc') >= 1,
      },
      {
        title: 'Dodaj przełącznik',
        theory: [
          '**Switch (przełącznik)** łączy urządzenia w jednej sieci lokalnej (LAN). Pracuje w warstwie 2 modelu OSI — przekazuje ramki na podstawie **adresów MAC**.',
        ],
        goal: 'Dodaj „Switch L2”.',
        hint: 'Kafelek z zieloną ikoną „Switch L2”.',
        check: (c) => count(c.p, 'switch') >= 1,
      },
      {
        title: 'Dodaj drugi komputer',
        theory: ['Do komunikacji potrzebujemy co najmniej dwóch hostów. Każde urządzenie dostaje automatycznie unikalną nazwę (PC1, PC2…).'],
        goal: 'Na planszy mają być co najmniej dwa komputery PC.',
        hint: 'Przeciągnij kafelek „Komputer PC” w puste miejsce planszy.',
        check: (c) => count(c.p, 'pc') >= 2,
      },
      {
        title: 'Otwórz panel konfiguracji',
        theory: [
          'Kliknięcie urządzenia **zaznacza** je i otwiera po prawej **panel konfiguracji**. Znajdziesz tam zakładki zależne od typu urządzenia: ustawienia IP, terminal, przeglądarkę, porty, VLAN-y…',
          'Urządzenie możesz też **przeciągnąć** myszką w inne miejsce.',
        ],
        goal: 'Kliknij dowolne urządzenie na planszy.',
        hint: 'Kliknij ikonę PC1.',
        check: (c) => ev(c, 'select-device'),
      },
      {
        title: 'Zmień nazwę urządzenia',
        theory: ['Nazwę zmienisz, klikając ją w nagłówku panelu konfiguracji. Czytelne nazwy (np. „PC-Biuro”, „SW-Parter”) ułatwiają pracę z większymi sieciami.'],
        goal: 'Zmień nazwę dowolnego urządzenia na własną.',
        hint: 'Kliknij pogrubioną nazwę w górnej części prawego panelu i wpisz nową.',
        check: (c) => c.p.devices.some((d) => !/^(PC|Switch|Router|Server|Laptop|Phone|AP|Internet)\d+$/.test(d.name)),
      },
      {
        title: 'Przybliż i przesuń widok',
        theory: [
          '**Kółko myszy** przybliża i oddala widok względem kursora. **Przeciągnięcie pustego tła** przesuwa planszę. Przyciski w prawym dolnym rogu pozwalają też dopasować widok do wszystkich urządzeń.',
          'Klawisz **Delete** usuwa zaznaczone urządzenie lub kabel, a **Esc** anuluje bieżące narzędzie.',
        ],
        goal: 'Użyj zoomu (kółko myszy lub przyciski +/−).',
        hint: 'Najedź kursorem na planszę i przekręć kółko myszy.',
        check: (c) => ev(c, 'zoom'),
      },
    ],
  },
  {
    id: 'l2',
    title: 'Okablowanie: skrętka prosta i skrosowana',
    icon: 'cable',
    minutes: 4,
    summary: 'Zasada MDI / MDI-X, Auto-MDIX i status łącza.',
    setup: () => {
      const p = emptyProject('Lekcja 2 – Okablowanie');
      dev(p, 'pc', 'l2-pc1', 'PC1', 200, 360);
      dev(p, 'pc', 'l2-pc2', 'PC2', 600, 360);
      dev(p, 'switch', 'l2-sw', 'Switch1', 400, 180);
      return p;
    },
    steps: [
      {
        title: 'Skrętka prosta',
        theory: [
          'Karty sieciowe komputerów, serwerów, routerów i AP to interfejsy **MDI** — nadają na parach 1-2, odbierają na 3-6. Porty przełącznika to **MDI-X** — mają pary zamienione.',
          'Gdy łączysz **różne** typy (MDI ↔ MDI-X, np. PC ↔ Switch), używasz **skrętki prostej** (straight-through, oba końce T568B).',
        ],
        goal: 'Połącz PC1 ze Switch1 skrętką prostą.',
        hint: 'Wybierz „Skrętka prosta” w sekcji Okablowanie, kliknij PC1 → port eth0, potem Switch1 → np. Fa0/1.',
        check: (c) => linkIs(c, 'l2-pc1', 'l2-sw', 'straight', true),
      },
      {
        title: 'Błędny kabel',
        theory: [
          '**Skrętka skrosowana** (crossover: T568A na jednym końcu, T568B na drugim) łączy urządzenia **tego samego** typu: PC ↔ PC, Switch ↔ Switch, PC ↔ Router.',
          'Zobacz, co się stanie, gdy użyjesz jej do połączenia PC ze switchem: kropki na końcach kabla będą **czerwone**, a dziennik wyjaśni przyczynę.',
        ],
        goal: 'Połącz PC2 ze Switch1 skrętką skrosowaną.',
        hint: 'Wybierz „Skrętka skrosowana”, kliknij PC2 → eth0, Switch1 → Fa0/2.',
        check: (c) => linkIs(c, 'l2-pc2', 'l2-sw', 'crossover') || linkIs(c, 'l2-pc2', 'l2-sw', 'straight', true),
      },
      {
        title: 'Napraw połączenie',
        theory: [
          'Kliknięcie kabla otwiera **panel kabla**: widać tam oba porty, status łącza, przyczynę awarii i można zmienić typ kabla.',
        ],
        goal: 'Zmień typ kabla PC2–Switch1 na skrętkę prostą, tak aby łącze było aktywne.',
        hint: 'Narzędzie „Zaznacz” (V) → kliknij linię kabla → wybierz „Skrętka prosta”.',
        check: (c) => linkIs(c, 'l2-pc2', 'l2-sw', 'straight', true),
      },
      {
        title: 'Auto-MDIX',
        theory: [
          'Nowoczesne karty i przełączniki obsługują **Auto-MDIX** — same wykrywają układ par, więc typ skrętki przestaje mieć znaczenie.',
          'Na egzaminie INF.02 nadal obowiązuje jednak znajomość klasycznej zasady, dlatego zadania zwykle mają Auto-MDIX **wyłączony**.',
        ],
        goal: 'Włącz przełącznik Auto-MDIX na górnym pasku.',
        hint: 'Przełącznik „Auto-MDIX” znajduje się obok przycisku Eksport.',
        check: (c) => c.p.settings.autoMdix,
      },
      {
        title: 'Światłowód',
        theory: [
          'Światłowód łączy porty **SFP** (tu: Gi0/1 i Gi0/2 przełącznika). Używa się go do łączy szkieletowych i na dłuższych dystansach — skrętka kat. 5e/6 ma limit **100 m**.',
        ],
        goal: 'Dodaj drugi switch i połącz go z Switch1 światłowodem (porty Gi0/x).',
        hint: 'Dodaj „Switch L2”, wybierz „Światłowód”, połącz Gi0/1 jednego switcha z Gi0/1 drugiego.',
        check: (c) => c.p.links.some((l) => l.type === 'fiber' && c.m.linkState.get(l.id)?.up),
      },
    ],
  },
  {
    id: 'l3',
    title: 'Adresacja IPv4 i pierwszy ping',
    icon: 'hash',
    minutes: 5,
    summary: 'Adres, maska, podsieć, kalkulator i polecenia ipconfig / ping.',
    setup: () => {
      const p = emptyProject('Lekcja 3 – Adresacja IPv4');
      p.settings.autoMdix = true;
      dev(p, 'pc', 'l3-pc1', 'PC1', 200, 360);
      dev(p, 'pc', 'l3-pc2', 'PC2', 600, 360);
      dev(p, 'switch', 'l3-sw', 'Switch1', 400, 180);
      link(p, 'straight', 'l3-pc1', 'eth0', 'l3-sw', 'Fa0/1');
      link(p, 'straight', 'l3-pc2', 'eth0', 'l3-sw', 'Fa0/2');
      return p;
    },
    steps: [
      {
        title: 'Maska podsieci',
        theory: [
          'Adres IPv4 ma 32 bity. **Maska** mówi, które bity oznaczają **sieć**, a które **hosta**. Zapis `/24` = `255.255.255.0` = 24 jedynki.',
          'Dwa hosty komunikują się bezpośrednio tylko wtedy, gdy po nałożeniu maski (AND) dają **ten sam adres sieci**.',
        ],
        goal: 'Otwórz Kalkulator podsieci i przeanalizuj dowolny adres.',
        hint: 'Przycisk „Kalkulator podsieci” w prawym górnym rogu.',
        check: (c) => ev(c, 'calc-open'),
      },
      {
        title: 'Adres PC1',
        theory: [
          'W sieci `192.168.1.0/24` adres sieci to `.0`, broadcast to `.255`, a hosty mogą mieć adresy `.1–.254`.',
        ],
        goal: 'Ustaw PC1: IP 192.168.1.10, maska 255.255.255.0 (tryb Statyczne IP).',
        hint: 'Kliknij PC1 → zakładka „Ustawienia IP”.',
        check: (c) => hostIs(c, 'l3-pc1', '192.168.1.10'),
      },
      {
        title: 'Adres PC2',
        theory: ['Drugi host musi być w **tej samej podsieci** i mieć **unikalny** adres — konflikt adresów IP uniemożliwia komunikację.'],
        goal: 'Ustaw PC2 dowolny wolny adres z sieci 192.168.1.0/24 z maską 255.255.255.0.',
        hint: 'Np. 192.168.1.20 / 255.255.255.0.',
        check: (c) => {
          const a = c.m.hostIface.get('l3-pc1'), b = c.m.hostIface.get('l3-pc2');
          return !!a?.ip && !!b?.ip && b.mask === parseMask('/24') && a.ip !== b.ip && sameSubnet(a.ip, b.ip, b.mask!) && !c.m.warnings.length;
        },
      },
      {
        title: 'ipconfig',
        theory: [
          'Każdy host ma **terminal**. Polecenie `ipconfig` pokazuje adres, maskę i bramę, a `ipconfig /all` również adres MAC, DHCP i DNS.',
        ],
        goal: 'W terminalu PC1 wykonaj polecenie ipconfig (lub ipconfig /all).',
        hint: 'Kliknij PC1 → zakładka „Terminal” → wpisz ipconfig i Enter.',
        check: (c) => ev(c, 'cmd:ipconfig'),
      },
      {
        title: 'ping',
        theory: [
          '`ping` wysyła pakiety ICMP Echo Request i czeka na Echo Reply. To podstawowe narzędzie do sprawdzania łączności w warstwie 3.',
          'Na planszy zobaczysz animację pakietu: zielony = sukces, czerwony = utrata.',
        ],
        goal: 'Z PC1 wykonaj udany ping do PC2.',
        hint: 'W terminalu PC1: ping 192.168.1.20 (lub adres nadany PC2).',
        check: (c) => ev(c, 'cmd-ok:ping'),
      },
    ],
  },
  {
    id: 'l4',
    title: 'Diagnostyka: PDU, Inspektor i tablica MAC',
    icon: 'search',
    minutes: 4,
    summary: 'Znajdowanie i naprawa błędów konfiguracji.',
    setup: () => {
      const p = emptyProject('Lekcja 4 – Diagnostyka');
      p.settings.autoMdix = true;
      dev(p, 'pc', 'l4-pc1', 'PC1', 200, 360, (d) => staticIp(d, '192.168.1.10'));
      dev(p, 'pc', 'l4-pc2', 'PC2', 600, 360, (d) => staticIp(d, '192.168.2.20'));
      dev(p, 'switch', 'l4-sw', 'Switch1', 400, 180);
      link(p, 'straight', 'l4-pc1', 'eth0', 'l4-sw', 'Fa0/1');
      link(p, 'straight', 'l4-pc2', 'eth0', 'l4-sw', 'Fa0/2');
      return p;
    },
    steps: [
      {
        title: 'Wyślij PDU',
        theory: [
          'Narzędzie **PDU** (klawisz P) wysyła pojedynczy pakiet ICMP między dwoma urządzeniami bez otwierania terminala. Wynik trafia do **dziennika zdarzeń** na dole.',
          'W tej sieci jest celowy błąd — sprawdź, co się stanie.',
        ],
        goal: 'Wyślij PDU z PC1 do PC2.',
        hint: 'Kliknij „PDU (ICMP)” w Narzędziach, potem PC1, potem PC2.',
        check: (c) => ev(c, 'pdu-fail') || ev(c, 'pdu-ok'),
      },
      {
        title: 'Przeczytaj podpowiedź Inspektora',
        theory: [
          '**Inspektor** (żółty przycisk na górze) wyjaśnia przyczynę błędu zamiast samego „Upłynął limit czasu żądania”. Podpowiedzi oznaczone 💡 pojawiają się w dzienniku i w terminalu.',
          'Tutaj PC2 ma adres z innej podsieci (192.168.2.0/24) — bez routera nie porozmawia z PC1.',
        ],
        goal: 'Popraw adres PC2 tak, aby był w sieci 192.168.1.0/24 i ping z PC1 działał.',
        hint: 'Zmień adres PC2 np. na 192.168.1.20.',
        check: (c) => pingOk(c, 'l4-pc1', c.p.devices.find((d) => d.id === 'l4-pc2')?.net?.ip ?? ''),
      },
      {
        title: 'PDU zakończony sukcesem',
        theory: ['Po naprawie pakiet przejdzie całą ścieżkę i wróci — animacja będzie zielona.'],
        goal: 'Ponownie wyślij PDU z PC1 do PC2 — tym razem z sukcesem.',
        hint: 'Narzędzie PDU → PC1 → PC2.',
        check: (c) => ev(c, 'pdu-ok'),
      },
      {
        title: 'Tablica MAC przełącznika',
        theory: [
          'Switch **uczy się** adresów MAC: zapamiętuje, z którego portu przyszła ramka o danym adresie źródłowym. Dzięki temu kolejne ramki wysyła tylko na właściwy port, zamiast zalewać (flooding) wszystkie.',
        ],
        goal: 'Otwórz Switch1 → zakładka „Tablica MAC” i sprawdź, czy są w niej dwa wpisy.',
        hint: 'Tablica wypełnia się po ruchu — jeśli jest pusta, wyślij jeszcze jeden ping.',
        check: (c) => (D(c.p, 'l4-sw')?.sw?.macTable.length ?? 0) >= 2 && ev(c, 'select-device'),
      },
      {
        title: 'Sąsiedzi ARP',
        theory: [
          'Zanim host wyśle pakiet IP w sieci lokalnej, protokół **ARP** ustala adres MAC odbiorcy. Polecenie `arp -a` pokazuje znane pary IP ↔ MAC.',
        ],
        goal: 'W terminalu PC1 wykonaj arp -a.',
        hint: 'PC1 → Terminal → arp -a.',
        check: (c) => ev(c, 'cmd:arp'),
      },
    ],
  },
  {
    id: 'l5',
    title: 'Usługi serwera: DHCP, DNS, HTTP',
    icon: 'server',
    minutes: 6,
    summary: 'Automatyczna adresacja, nazwy domenowe i strona WWW.',
    setup: () => {
      const p = emptyProject('Lekcja 5 – Usługi serwera');
      p.settings.autoMdix = true;
      dev(p, 'server', 'l5-srv', 'Server1', 400, 60, (d) => staticIp(d, '192.168.10.5'));
      dev(p, 'switch', 'l5-sw', 'Switch1', 400, 220);
      dev(p, 'pc', 'l5-pc1', 'PC1', 220, 400);
      dev(p, 'pc', 'l5-pc2', 'PC2', 580, 400);
      link(p, 'straight', 'l5-srv', 'eth0', 'l5-sw', 'Fa0/8');
      link(p, 'straight', 'l5-pc1', 'eth0', 'l5-sw', 'Fa0/1');
      link(p, 'straight', 'l5-pc2', 'eth0', 'l5-sw', 'Fa0/2');
      return p;
    },
    steps: [
      {
        title: 'Włącz serwer DHCP',
        theory: [
          '**DHCP** automatycznie przydziela hostom adres IP, maskę, bramę i DNS. Klient wysyła rozgłoszeniowe **DHCPDISCOVER**, serwer odpowiada **OFFER**, potem **REQUEST** i **ACK** (DORA).',
          'Pula musi należeć do tej samej podsieci co serwer (192.168.10.0/24).',
        ],
        goal: 'Na Server1 włącz DHCP z pulą np. 192.168.10.100 – 192.168.10.150, maska 255.255.255.0.',
        hint: 'Server1 → zakładka „Usługi” → Serwer DHCP: przełącznik + pola początku/końca puli.',
        check: (c) => {
          const s = D(c.p, 'l5-srv')?.services?.dhcp;
          const a = parseIp(s?.pool.start), b = parseIp(s?.pool.end), srv = parseIp('192.168.10.5')!;
          return !!s?.enabled && a !== null && b !== null && a <= b && sameSubnet(a, srv, 0xffffff00) && sameSubnet(b, srv, 0xffffff00);
        },
      },
      {
        title: 'Klienci DHCP',
        theory: ['Gdy klient nie znajdzie serwera DHCP, Windows nada mu adres **APIPA** z zakresu `169.254.0.0/16` — to sygnał problemu z DHCP.'],
        goal: 'Ustaw PC1 i PC2 w tryb DHCP i sprawdź, że dostały adresy z puli.',
        hint: 'PC → Ustawienia IP → „DHCP (automatycznie)”.',
        check: (c) => ['l5-pc1', 'l5-pc2'].every((id) => c.m.dhcp.get(id)?.ok),
      },
      {
        title: 'Serwer DNS',
        theory: [
          '**DNS** zamienia nazwy (np. `www.szkola.local`) na adresy IP. Rekord typu **A** wiąże nazwę z adresem IPv4.',
          'Klient musi znać adres serwera DNS — możesz go przekazać przez DHCP (pole „Serwer DNS” w puli).',
        ],
        goal: 'Włącz DNS na Server1, dodaj rekord A www.szkola.local → 192.168.10.5 i wpisz 192.168.10.5 jako DNS w puli DHCP.',
        hint: 'Usługi → Serwer DNS → „Dodaj rekord A”. Pole DNS jest też w sekcji DHCP.',
        check: (c) => {
          const s = D(c.p, 'l5-srv')?.services;
          return !!s?.dns.enabled && s.dns.records.some((r) => r.name.trim().toLowerCase() === 'www.szkola.local' && r.ip.trim() === '192.168.10.5') && s.dhcp.pool.dns.trim() === '192.168.10.5';
        },
      },
      {
        title: 'nslookup',
        theory: ['`nslookup nazwa` wysyła zapytanie do serwera DNS i pokazuje zwrócony adres.'],
        goal: 'Z PC1 wykonaj nslookup www.szkola.local z poprawną odpowiedzią.',
        hint: 'PC1 → Terminal → nslookup www.szkola.local.',
        check: (c) => ev(c, 'cmd-ok:nslookup'),
      },
      {
        title: 'Strona WWW',
        theory: ['Usługa **HTTP** (port 80) udostępnia strony WWW. Mini-przeglądarka na hoście rozwiązuje nazwę przez DNS i łączy się z serwerem.'],
        goal: 'Włącz HTTP na Server1 i otwórz http://www.szkola.local w przeglądarce PC2.',
        hint: 'Usługi → Serwer HTTP (przełącznik). Następnie PC2 → zakładka „Przeglądarka”.',
        check: (c) => ev(c, 'browser-ok'),
      },
    ],
  },
  {
    id: 'l6',
    title: 'Sieci wirtualne VLAN',
    icon: 'layers',
    minutes: 5,
    summary: 'Tworzenie VLAN-ów, porty access i izolacja ruchu.',
    setup: () => {
      const p = emptyProject('Lekcja 6 – VLAN');
      p.settings.autoMdix = true;
      dev(p, 'switch', 'l6-sw', 'Switch1', 450, 160);
      ['192.168.1.11', '192.168.1.12', '192.168.1.21', '192.168.1.22'].forEach((ip, k) => dev(p, 'pc', `l6-pc${k + 1}`, `PC${k + 1}`, 180 + k * 180, 380, (d) => staticIp(d, ip)));
      for (let k = 1; k <= 4; k++) link(p, 'straight', `l6-pc${k}`, 'eth0', 'l6-sw', `Fa0/${k}`);
      return p;
    },
    steps: [
      {
        title: 'Utwórz VLAN-y',
        theory: [
          '**VLAN** dzieli jeden fizyczny przełącznik na kilka logicznych sieci (osobnych domen rozgłoszeniowych). Domyślnie wszystkie porty są w **VLAN 1**.',
          'Najpierw VLAN trzeba utworzyć w **bazie VLAN** przełącznika.',
        ],
        goal: 'Na Switch1 utwórz VLAN 10 i VLAN 20 (dowolne nazwy).',
        hint: 'Switch1 → zakładka „Baza VLAN” → wpisz ID i nazwę → +.',
        check: (c) => [10, 20].every((v) => D(c.p, 'l6-sw')?.sw?.vlans.some((x) => x.id === v)),
      },
      {
        title: 'Porty access',
        theory: [
          'Port **access** należy do jednego VLAN-u i przesyła ramki bez znaczników (untagged) — tak podłącza się komputery.',
        ],
        goal: 'Fa0/1 i Fa0/2 → VLAN 10; Fa0/3 i Fa0/4 → VLAN 20.',
        hint: 'Switch1 → zakładka „Porty” → wybierz VLAN z listy dla każdego portu.',
        check: (c) => {
          const sw = D(c.p, 'l6-sw');
          const v = (n: string) => port(sw, n)?.mode === 'access' ? port(sw, n)?.accessVlan : -1;
          return v('Fa0/1') === 10 && v('Fa0/2') === 10 && v('Fa0/3') === 20 && v('Fa0/4') === 20;
        },
      },
      {
        title: 'Komunikacja w VLAN-ie',
        theory: ['Hosty w tym samym VLAN-ie i tej samej podsieci nadal się komunikują.'],
        goal: 'Wykonaj udany ping z PC1 do PC2 (192.168.1.12).',
        hint: 'PC1 → Terminal → ping 192.168.1.12.',
        check: (c) => ev(c, 'cmd-ok:ping') && pingOk(c, 'l6-pc1', '192.168.1.12'),
      },
      {
        title: 'Izolacja VLAN-ów',
        theory: [
          'Mimo że PC1 i PC3 mają adresy z jednej podsieci, są w **różnych VLAN-ach** — switch nie przekaże między nimi ramek. Do komunikacji między VLAN-ami potrzebny jest **router** (lekcja 7) lub przełącznik L3.',
        ],
        goal: 'Wyślij PDU z PC1 do PC3 i zobacz, że nie dociera (przeczytaj podpowiedź Inspektora).',
        hint: 'Narzędzie PDU → PC1 → PC3.',
        check: (c) => ev(c, 'pdu-fail') && !pingOk(c, 'l6-pc1', '192.168.1.21'),
      },
    ],
  },
  {
    id: 'l7',
    title: 'Routing między sieciami',
    icon: 'route',
    minutes: 6,
    summary: 'Interfejsy routera, brama domyślna, tablica routingu, tracert.',
    setup: () => {
      const p = emptyProject('Lekcja 7 – Routing');
      p.settings.autoMdix = true;
      dev(p, 'router', 'l7-r', 'Router1', 420, 80);
      dev(p, 'switch', 'l7-sw1', 'Switch1', 220, 240);
      dev(p, 'switch', 'l7-sw2', 'Switch2', 620, 240);
      dev(p, 'pc', 'l7-pc1', 'PC1', 220, 420, (d) => staticIp(d, '192.168.1.10'));
      dev(p, 'pc', 'l7-pc2', 'PC2', 620, 420, (d) => staticIp(d, '192.168.2.10'));
      link(p, 'straight', 'l7-r', 'Gi0/0', 'l7-sw1', 'Fa0/8');
      link(p, 'straight', 'l7-r', 'Gi0/1', 'l7-sw2', 'Fa0/8');
      link(p, 'straight', 'l7-pc1', 'eth0', 'l7-sw1', 'Fa0/1');
      link(p, 'straight', 'l7-pc2', 'eth0', 'l7-sw2', 'Fa0/1');
      return p;
    },
    steps: [
      {
        title: 'Włącz interfejs Gi0/0',
        theory: [
          '**Router** łączy różne sieci (warstwa 3). Każdy jego interfejs należy do innej podsieci.',
          'Jak w Cisco IOS, interfejsy routera są domyślnie **wyłączone** (`shutdown`) — trzeba je włączyć (`no shutdown`).',
        ],
        goal: 'Router1 → Gi0/0: no shutdown, IP 192.168.1.1, maska 255.255.255.0.',
        hint: 'Router1 → zakładka „Interfejsy”, przełącznik przy Gi0/0 i pola adresu.',
        check: (c) => !!c.m.findIface('l7-r', 'Gi0/0')?.up && c.m.findIface('l7-r', 'Gi0/0')?.ip === parseIp('192.168.1.1') && c.m.findIface('l7-r', 'Gi0/0')?.mask === parseMask('/24'),
      },
      {
        title: 'Interfejs Gi0/1',
        theory: ['Drugi interfejs obsługuje sieć 192.168.2.0/24. Po skonfigurowaniu obu, w tablicy routingu pojawią się trasy **C** (connected).'],
        goal: 'Router1 → Gi0/1: no shutdown, IP 192.168.2.1 / 255.255.255.0.',
        hint: 'Tak samo jak Gi0/0.',
        check: (c) => !!c.m.findIface('l7-r', 'Gi0/1')?.up && c.m.findIface('l7-r', 'Gi0/1')?.ip === parseIp('192.168.2.1') && c.m.findIface('l7-r', 'Gi0/1')?.mask === parseMask('/24'),
      },
      {
        title: 'Brama domyślna',
        theory: [
          'Host wysyła pakiety do innych sieci przez **bramę domyślną** — adres interfejsu routera w jego własnej podsieci. Bez bramy ping do innej sieci kończy się „Błąd ogólny”.',
        ],
        goal: 'Ustaw bramy: PC1 → 192.168.1.1, PC2 → 192.168.2.1.',
        hint: 'PC → Ustawienia IP → Brama domyślna.',
        check: (c) => c.m.hostIface.get('l7-pc1')?.gateway === parseIp('192.168.1.1') && c.m.hostIface.get('l7-pc2')?.gateway === parseIp('192.168.2.1'),
      },
      {
        title: 'Tablica routingu',
        theory: [
          'Zakładka **Routing** pokazuje wynik `show ip route`. Tu możesz też dodać **trasy statyczne** (`ip route sieć maska next-hop`) oraz trasę domyślną `0.0.0.0/0`.',
        ],
        goal: 'Wykonaj udany ping z PC1 do PC2 (192.168.2.10).',
        hint: 'PC1 → Terminal → ping 192.168.2.10.',
        check: (c) => ev(c, 'cmd-ok:ping') && pingOk(c, 'l7-pc1', '192.168.2.10'),
      },
      {
        title: 'tracert',
        theory: ['`tracert` pokazuje kolejne routery (skoki) na drodze pakietu. Tu zobaczysz jeden skok — Router1.'],
        goal: 'Z PC1 wykonaj tracert 192.168.2.10.',
        hint: 'PC1 → Terminal → tracert 192.168.2.10.',
        check: (c) => ev(c, 'cmd-ok:tracert'),
      },
    ],
  },
  {
    id: 'l8',
    title: 'Wi-Fi, NAT i dostęp do Internetu',
    icon: 'wifi',
    minutes: 6,
    summary: 'Access Point WPA2, klient bezprzewodowy, trasa domyślna i NAT.',
    setup: () => {
      const p = emptyProject('Lekcja 8 – Wi-Fi i Internet');
      p.settings.autoMdix = true;
      dev(p, 'cloud', 'l8-isp', 'Internet', 760, 120);
      dev(p, 'router', 'l8-r', 'Router1', 480, 120, (d) => {
        const w = port(d, 'WAN')!, l = port(d, 'Gi0/0')!;
        Object.assign(w, { ip: '203.0.113.2', mask: '255.255.255.252', shutdown: false });
        Object.assign(l, { ip: '192.168.0.1', mask: '255.255.255.0', shutdown: false });
        d.router!.dhcpPools.push({ id: 'l8-pool', name: 'LAN', iface: 'Gi0/0', enabled: true, start: '192.168.0.100', end: '192.168.0.199', mask: '255.255.255.0', gateway: '192.168.0.1', dns: '8.8.8.8', excluded: '' });
      });
      dev(p, 'ap', 'l8-ap', 'AP1', 280, 300);
      dev(p, 'laptop', 'l8-lap', 'Laptop1', 120, 460);
      link(p, 'straight', 'l8-r', 'WAN', 'l8-isp', 'eth0');
      link(p, 'straight', 'l8-r', 'Gi0/0', 'l8-ap', 'eth0');
      return p;
    },
    steps: [
      {
        title: 'Skonfiguruj Access Point',
        theory: [
          '**Access Point** mostkuje sieć bezprzewodową z przewodową. **SSID** to nazwa sieci. Zabezpieczenie **WPA2-PSK** (AES) wymaga klucza o długości min. 8 znaków. Sieć otwarta nie szyfruje ruchu.',
        ],
        goal: 'AP1: ustaw SSID (dowolny), zabezpieczenie WPA2-PSK i hasło min. 8 znaków.',
        hint: 'Kliknij AP1 i uzupełnij pola.',
        check: (c) => {
          const a = D(c.p, 'l8-ap')?.ap;
          return !!a && a.ssid.trim().length > 0 && a.security === 'wpa2' && a.password.length >= 8 && a.mode === 'ap';
        },
      },
      {
        title: 'Połącz laptopa',
        theory: ['Klient łączy się, podając **identyczny** SSID (wielkość liter ma znaczenie) i klucz. Połączenie Wi-Fi pojawi się jako przerywana linia.'],
        goal: 'Połącz Laptop1 z siecią AP1 (zakładka Wi-Fi).',
        hint: 'Laptop1 → Wi-Fi → kliknij sieć na liście → wpisz hasło.',
        check: (c) => !!c.m.wifi.get('l8-lap')?.ok && !!c.m.dhcp.get('l8-lap')?.ok,
      },
      {
        title: 'Trasa domyślna',
        theory: [
          'Router zna tylko sieci podłączone bezpośrednio. Do całego Internetu prowadzi **trasa domyślna** `0.0.0.0/0` wskazująca bramę dostawcy (ISP) — tu `203.0.113.1`.',
        ],
        goal: 'Na Router1 dodaj trasę domyślną 0.0.0.0 / 0.0.0.0 przez 203.0.113.1.',
        hint: 'Router1 → Routing → „+ Domyślna” → next-hop 203.0.113.1.',
        check: (c) => c.m.routingTable('l8-r').routes.some((r) => r.code === 'S*' && r.nextHop === parseIp('203.0.113.1')),
      },
      {
        title: 'Spróbuj bez NAT',
        theory: [
          'Adresy **prywatne** (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16) nie są routowane w Internecie. Bez translacji odpowiedź nie wróci do laptopa.',
        ],
        goal: 'Z Laptop1 wykonaj ping 8.8.8.8 i przeczytaj podpowiedź Inspektora.',
        hint: 'Laptop1 → Terminal → ping 8.8.8.8.',
        check: (c) => ev(c, 'cmd:ping'),
      },
      {
        title: 'Włącz NAT',
        theory: [
          '**NAT/PAT** (maskarada) podmienia prywatny adres źródłowy na publiczny adres interfejsu WAN routera i zapamiętuje translację, aby odpowiedź trafiła do właściwego hosta.',
        ],
        goal: 'Włącz NAT na Router1 (interfejs zewnętrzny WAN) i wykonaj udany ping 8.8.8.8 z laptopa.',
        hint: 'Router1 → zakładka NAT → włącz. Potem ponów ping.',
        check: (c) => ev(c, 'cmd-ok:ping') && pingOk(c, 'l8-lap', '8.8.8.8'),
      },
    ],
  },
  {
    id: 'l9',
    title: 'Projekty i tryb egzaminu',
    icon: 'grad',
    minutes: 2,
    summary: 'Zapisywanie pracy i zadania z automatyczną oceną.',
    setup: () => emptyProject('Lekcja 9 – Projekty i egzamin'),
    steps: [
      {
        title: 'Eksport projektu',
        theory: [
          'Projekt zapisuje się automatycznie w przeglądarce, ale możesz go też **wyeksportować do pliku JSON** i później **zaimportować** (np. na innym komputerze lub aby oddać pracę nauczycielowi).',
          'Przycisk **Sandbox** tworzy pusty projekt do swobodnej pracy.',
        ],
        goal: 'Kliknij „Eksport” na górnym pasku.',
        hint: 'Przycisk ze strzałką w dół obok „Import”.',
        check: (c) => ev(c, 'export'),
      },
      {
        title: 'Inspektor',
        theory: ['Na egzaminie nie ma podpowiedzi. Gdy poczujesz się pewnie, wyłącz **Inspektora** i diagnozuj problemy samodzielnie, korzystając z ipconfig, ping i tracert.'],
        goal: 'Przełącz przycisk Inspektora (wyłącz lub włącz).',
        hint: 'Żółty przycisk „Inspektor” na górnym pasku.',
        check: (c) => ev(c, 'inspector-toggle'),
      },
      {
        title: 'Zadania egzaminacyjne',
        theory: [
          'Panel **Zadania INF.02** zawiera scenariusze w stylu części praktycznej egzaminu. Każde ma treść, topologię startową i przycisk **„Sprawdź zadanie”**, który ocenia rozwiązanie punktowo i pokazuje, co jest jeszcze źle.',
        ],
        goal: 'Otwórz panel „Zadania INF.02”.',
        hint: 'Niebieski przycisk w prawym górnym rogu. Panel nauki zostanie wtedy zamknięty — wrócisz do niego przyciskiem „Nauka”.',
        check: (c) => ev(c, 'tasks-open'),
      },
    ],
  },
];
