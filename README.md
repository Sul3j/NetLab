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
