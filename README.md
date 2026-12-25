# NetLab — symulator sieci komputerowych

Interaktywny symulator urządzeń sieciowych z zadaniami egzaminacyjnymi INF.02 i automatycznym sprawdzaniem.

## Uruchomienie

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # sprawdzenie typów + build produkcyjny do dist/
```

## Architektura

```
src/
  engine/
    types.ts      model danych projektu (serializowany do JSON)
    ip.ts         arytmetyka IPv4 na operacjach bitowych (maski, sieci, zakresy)
    factory.ts    tworzenie urządzeń z domyślnymi portami, import/normalizacja JSON
    network.ts    silnik symulacji: L1 (kable, MDI/MDI-X, shutdown) → Wi-Fi (SSID/WPA2)
                  → L2 (BFS po przełącznikach, VLAN access/trunk, 802.1Q) → DHCP
                  → L3 (ARP, brama, routing LPM, trasy statyczne, NAT/PAT) → DNS/HTTP
                  + Inspektor: wyjaśnia przyczynę każdego niepowodzenia
    cli.ts        terminal hosta: ipconfig, ifconfig/ip a, ping, tracert, nslookup, arp -a, route print
  tasks/tasks.ts  6 scenariuszy INF.02: topologia startowa + punktowana checklista
  store/store.ts  Zustand + immer, autozapis w localStorage, eksport/import JSON
  components/     Canvas (pan/zoom/drag, kable, animacja PDU), Palette, Toolbar,
                  panels/* (host, serwer, switch, router, AP, ISP, kabel),
                  Terminal, Browser, TaskPanel, SubnetCalculator, LogPanel
```

Model sieci jest wyliczany deterministycznie z projektu przy każdej zmianie, więc
każde polecenie (`ping`, PDU, „Sprawdź zadanie”) widzi aktualny stan topologii.

## Zasady symulacji (skrót)

- **Okablowanie (Auto-MDIX wyłączony):** MDI = PC, laptop, serwer, router, AP; MDI-X = switch, modem ISP.
  Różne typy → skrętka prosta, ten sam typ → skrosowana. Światłowód tylko między portami SFP (Gi0/1–Gi0/2 switcha).
- **Router:** interfejsy domyślnie `shutdown` (jak Cisco IOS); trasy Connected pojawiają się tylko dla aktywnych interfejsów.
- **Internet (ISP):** odrzuca pakiety z prywatnym adresem źródłowym — router brzegowy potrzebuje NAT.
- **DHCP:** klient bez serwera w swojej domenie rozgłoszeniowej dostaje adres APIPA 169.254.x.x.
- **Tablica MAC** przełącznika uczy się z ruchu (ping, PDU).

## Rozbudowa pod INF.02 — Etap 1

- **Przełącznik — adres zarządzający (SVI)**: zakładka *Zarządzanie* (VLAN, IP, maska, brama). Przełącznik odpowiada na ping (TTL 255), interfejs jest *down*, gdy żaden aktywny port nie należy do VLAN-u zarządzającego.
- **Ruter SOHO** (`soho`): porty WAN, LAN1–LAN4, wbudowane Wi-Fi. Panel w stylu WWW rutera (logowanie admin/admin): WAN statyczny + 2 DNS, LAN, DHCP z czasem dzierżawy, VLAN 802.1Q (porty U/T/–) z przełącznikiem routingu między VLAN, Wi-Fi (SSID, WPA2-PSK, pasmo, VLAN), przekierowania portów + DMZ z testem „z Internetu”, zmiana hasła. NAT (PAT) na WAN zawsze włączony, ruter przekazuje zapytania DNS.
- **Zapora Windows**: `firewall.icmpEcho` — domyślnie wyłączona na nowych stacjach i serwerach (ping blokowany, ARP/HTTP/DNS działają). Projekty sprzed tej zmiany wczytują się z regułą włączoną.
- **Karty sieciowe**: nazwa połączenia (`connName`, widoczna w `ipconfig`), włącz/wyłącz kartę, dodatkowe karty serwera (`nics`), drugi serwer DNS.
- Nowe helpery checklist w `tasks.ts`: `mgmtIpCheck`, `connNameCheck`, `icmpAllowedCheck`, `sohoWanCheck`, `sohoLanCheck`, `sohoDhcpCheck`, `sohoVlanCheck`, `sohoWifiCheck`, `portForwardCheck`, `adminPasswordCheck`; zadanie 7 wykorzystuje je.
- Testy: `npm test` (Vitest, `src/tests/`).

### Etap 1, punkty 5–9 — drukarka, usługi serwera, numer stanowiska

- **Drukarka sieciowa** (`printer`): statyczny adres IP, odpowiada na ping, nasłuchuje na 9100 (RAW) i 631 (IPP), strona stanu pod `http://<IP>`. Panel: *Ustawienia IP* oraz *Stan i wydruki* (strona konfiguracji, lista wydruków). Na hoście zakładka **Drukarki**: dodanie drukarki przez standardowy port TCP/IP (`IP_<adres>`), drukarka domyślna, **strona testowa** (połączenie TCP 9100 z animacją; błąd ma przyczynę i podpowiedź w Inspektorze).
- **DHCP na serwerze** (`components/panels/ServerServices.tsx`): zakres, wykluczenia, **rezerwacje MAC → IP**, opcje **003/006/015**, czas dzierżawy, lista dzierżaw. Terminal: `ipconfig /release`, `ipconfig /renew`, `ipconfig /all` (nazwa połączenia, MAC, serwer DHCP, dzierżawa, sufiks DNS).
- **DNS na serwerze**: strefy wyszukiwania do przodu (np. `egzamin.local`) z rekordami **A / CNAME** (`@` = wierzchołek strefy), `nslookup` pokazuje nazwę kanoniczną i aliasy. Serwer z DNS `127.0.0.1` odpytuje sam siebie, a nazwy spoza własnych stref przekazuje dalej. Nazwy jednoczłonowe są uzupełniane sufiksem z opcji 015.
- **IIS**: witryny z nazwą, ścieżką, powiązaniem IP + port (np. 8080), nagłówkiem hosta i dokumentem domyślnym. Odpowiedzi 200 / 400 / 403.14 / 404. Działa z przekierowaniem portów z WAN (np. 80 → 8080). Stare projekty mają jedną witrynę „Default Web Site”.
- **Numer stanowiska X**: każde uruchomienie zadania 1–8 losuje X (1–20). X jest podstawiany w treści i w checklistach (np. `192.168.0.200+X`, SSID `egzamin_XX`) i pokazywany w panelu zadań. Zadania zapisane bez `stationX` są oceniane według pierwotnych adresów.
- Nowe helpery checklist: `printerInstalledCheck`, `testPageCheck`, `serverDhcpCheck`, `dhcpReservationCheck`, `dnsZoneCheck`, `iisSiteCheck`, `hostDnsCheck`. Korzysta z nich nowe **zadanie 8** (drukarka + DHCP z rezerwacją + strefa DNS + witryna 8080). Arkusze CKE akceptują rekord DNS zarówno w strefie, jak i jako prosty rekord.
- Testy: `src/tests/services.test.ts` oraz nowe przypadki w `tasks.test.ts` (X, T8).

## Etap 2 — arkusze CKE i tryb egzaminu

- `src/tasks/sheets.ts` — **generator arkuszy** (ziarno → zawsze ten sam arkusz): szkielet ruter SOHO → przełącznik → połączenie wg schematu → serwer → stacja → testy; losowa adresacja LAN /24–/28 i WAN /29–/30, numer stanowiska X (adresy jako szablony `192.168.X.1`), opcjonalnie VLAN-y z trunkiem i routingiem między VLAN, DHCP na ruterze / serwerze / brak, Wi-Fi z laptopem, DNS `egzamin.local`, WWW, przekierowanie portu, zmiana hasła rutera, Auto-MDIX wł./wył.
- Treść w stylu CKE (`renderSheet`) i rysunek schematu (`components/SheetView.tsx`); arkusz jest zapisywany w projekcie (`project.sheet`) i w eksporcie JSON.
- Karta oceny podzielona na rezultaty: połączenie urządzeń / urządzenia sieciowe / serwer / stacja robocza / testy komunikacji.
- **10 scenariuszy** wzorowanych na arkuszach (`SHEET_PRESETS`, A1–A10) — każdy losuje nowe X przy uruchomieniu.
- **Tryb egzaminu** (150 min): licznik, Inspektor/lekcje/kalkulator wyłączone, ocena po zakończeniu lub po upływie czasu, próg 75%, historia podejść w `localStorage` (`netlab-exam-history`); trwający egzamin przetrwa odświeżenie strony.
- **„Znajdź błąd”**: poprawnie skonfigurowana sieć z 1–3 wstrzykniętymi błędami (zła brama, access zamiast trunk, dwa serwery DHCP, zapora, zły kabel bez Auto-MDIX, przełącznik bez IP, zła brama WAN, zły DNS stacji).

## Etap 3 — moduły poza symulatorem sieci

Przycisk **„Moduły”** na górnym pasku otwiera ekran z ośmioma trenerami (`src/modules/ModulesHub.tsx`, nawigacja w `useNav` w `modules/common.ts`). Każdy moduł ładuje się osobno (lazy). W trakcie egzaminu przycisk jest ukryty. Wyniki trafiają do wspólnej historii (`localStorage` → `netlab-trainers`).

| # | Moduł | Logika | Interfejs |
|---|---|---|---|
| 14 | Okablowanie T568A/B: wtyk, Keystone, panel, tryb na czas, tester | `cabling.ts` | `CablingTrainer.tsx` |
| 15 | Adresacja /24–/30, podsieci, adres+X, statystyka słabych tematów | `addressing.ts` | `AddressingTrainer.tsx` |
| 16 | Windows Server: role, promowanie do DC, OU, użytkownicy (złożoność hasła wg Default Domain Policy), grupy, profil mobilny, folder macierzysty, udziały + NTFS (dziedziczenie, dostęp efektywny), GPO, przydziały FSRM, dołączanie stacji (DNS → DC) | `winserver.ts` | `WinServerTrainer.tsx` |
| 17 | Terminal Linux: netplan/interfaces, użytkownicy, chmod, isc-dhcp-server, tabela poleceń | `linux/*` | `LinuxTrainer.tsx` |
| 18 | Skrypty bash i .cmd z parametrami; ocena na czystym systemie + test ukrytymi parametrami | `scripts.ts` | `ScriptsTrainer.tsx` |
| 19 | Identyfikacja podzespołów: msinfo32, Menedżer urządzeń, dxdiag, CPU-Z, CrystalDiskInfo, lscpu/dmidecode; tabela + ocena wymagań | `hardware.ts` | `HardwareTrainer.tsx` |
| 20 | Montaż: CPU (gniazdo), RAM dwukanałowo (A2+B2), M.2, PCIe x16, zasilanie 24/8-pin, PCIe, SATA; quiz doboru części | `assembly.ts` | `AssemblyTrainer.tsx` |
| 21 | Kosztorys: arkusz z formułami (polski zapis: `SUMA`, `ZAOKR`, `;`, przecinek dziesiętny, `$J$1`), format walutowy, „Wypełnij w dół”; ocena odróżnia formuły od wpisanych liczb | `costing.ts` | `CostTrainer.tsx` |

- **Praca w toku** każdego zadania (Windows Server, Linux, skrypty, podzespoły, montaż, kosztorys) jest zapisywana w `localStorage` (`netlab-draft:<moduł>`, `restoreDraft` / `autosaveDraft` w `common.ts`) i przetrwa odświeżenie strony. Zapis opiera się na ziarnie zadania — po zmianie generatora zwiększ `DRAFT_VERSION`.
- **Historia**: ponowne sprawdzenie tego samego zadania aktualizuje jeden wpis (najlepszy wynik, liczba sprawdzeń). Tam, gdzie sprawdzenie ujawnia odpowiedzi (tabela poleceń, podzespoły), liczy się pierwszy wynik; po użyciu „Rozwiązanie” (skrypty, kosztorys) wynik nie jest zapisywany. Próg zaliczenia modułu: 75%.

Testy: `src/tests/modules.test.ts` (kosztorys, montaż, Windows Server), `scripts.test.ts`, `linux.test.ts`, `modules-tools.test.ts` (adresacja, historia, wersje robocze, Tab, edycja formuł), `modules-render.test.tsx` (render każdego modułu).

## Konto ucznia (opcjonalne)

Bez konta wszystko działa jak dotąd, a wyniki są tylko w przeglądarce. Po zalogowaniu na szybkie-kursiki.pl wyniki lekcji, zadań, arkuszy, egzaminów i modułów zapisują się na koncie.

- `src/konto/sk-konto.js` i `public/sk-wyloguj.html` to kopie z repo `szybkie-kursiki` (`students/client/`). Poprawki rób tam.
- `src/konto/index.ts`: id zadań i postępy bez konta. `src/konto/storage.ts`: pamięć przeglądarki osobna dla konta; **dane ucznia zapisuj przez `storage`, nie przez `localStorage`**.
- `main.tsx` najpierw ustala konto, potem ładuje aplikację. Zmiana konta przeładowuje stronę.
- Po dodaniu zadania: `node scripts/lista-zadan.mjs > ~/szybkie-kursiki/students/catalog/net-lab.json`. Id istniejących zadań nie zmieniaj.
