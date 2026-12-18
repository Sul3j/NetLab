import { useEffect, useLayoutEffect, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Compass, GraduationCap, Network, Sparkles, X } from 'lucide-react';
import { useStore } from '../store/store';
import { Rich } from './LearnPanel';
import { Button } from './ui';

interface TourStep {
  target: string | null;
  title: string;
  body: string[];
}

const STEPS: TourStep[] = [
  {
    target: null,
    title: 'Witaj w NetLab!',
    body: [
      'NetLab to symulator sieci komputerowych. Zbudujesz w nim sieć z komputerów, przełączników, routerów i punktów Wi-Fi, skonfigurujesz je i sprawdzisz, czy wszystko działa — dokładnie jak w praktycznej części egzaminu.',
      'Ten samouczek pokaże wszystkie elementy platformy. Zajmie około 2 minut. Możesz go przerwać w każdej chwili klawiszem **Esc**.',
    ],
  },
  {
    target: 'palette-tools',
    title: 'Narzędzia',
    body: [
      '**Zaznacz** (klawisz V) — klikanie, przeciąganie i konfiguracja urządzeń.',
      '**PDU (ICMP)** (klawisz P) — szybki test łączności: kliknij urządzenie źródłowe, potem docelowe, a zobaczysz animację pakietu.',
    ],
  },
  {
    target: 'palette-devices',
    title: 'Urządzenia',
    body: [
      'Kliknij kafelek, aby dodać urządzenie na środek planszy, albo **przeciągnij** je w wybrane miejsce.',
      'Masz do dyspozycji: komputer, laptop, serwer (DHCP/DNS/HTTP), smartfon, switch zarządzalny z VLAN-ami, router z NAT i DHCP, Access Point Wi-Fi oraz symulowany Internet.',
    ],
  },
  {
    target: 'palette-cables',
    title: 'Okablowanie',
    body: [
      'Wybierz typ kabla, kliknij pierwsze urządzenie i wybierz port, potem drugie urządzenie i jego port.',
      'Gdy kabel jest źle dobrany, kropki na jego końcach będą **czerwone**. Ściąga z zasadami doboru skrętki jest na dole panelu. Wi-Fi łączy się samo po wpisaniu SSID i hasła.',
    ],
  },
  {
    target: 'canvas',
    title: 'Plansza robocza',
    body: [
      'Tu budujesz sieć. **Przeciągnij urządzenie**, aby je przesunąć, **przeciągnij tło**, aby przesunąć widok, **kółko myszy** — zoom.',
      'Kliknięcie urządzenia otwiera po prawej **panel konfiguracji** (adres IP, terminal, przeglądarka, porty, VLAN-y, routing…). Kliknięcie kabla pozwala zmienić jego typ. **Delete** usuwa zaznaczony element.',
    ],
  },
  {
    target: 'log',
    title: 'Dziennik zdarzeń',
    body: [
      'Każda akcja trafia do dziennika: podłączenie kabla, wynik PDU, ping, sprawdzenie zadania. Wpisy z 💡 to wyjaśnienia Inspektora. Tu pojawiają się też ostrzeżenia, np. o konflikcie adresów IP.',
    ],
  },
  {
    target: 'automdix',
    title: 'Auto-MDIX',
    body: [
      'Gdy jest **wyłączony**, obowiązuje klasyczna zasada: różne typy urządzeń łączysz skrętką prostą, takie same — skrosowaną. Gdy jest włączony, typ skrętki nie ma znaczenia (jak w nowoczesnym sprzęcie).',
    ],
  },
  {
    target: 'inspector',
    title: 'Inspektor',
    body: [
      'Inspektor wyjaśnia, **dlaczego** coś nie działa — np. „Brak bramy domyślnej”, „Niezgodny VLAN na porcie Fa0/2” albo „Brak NAT”. Wyłącz go, gdy chcesz ćwiczyć diagnozowanie jak na egzaminie.',
    ],
  },
  {
    target: 'project',
    title: 'Projekt',
    body: [
      'Nazwa projektu, **Sandbox** (nowa pusta sieć), **Import** i **Eksport** do pliku JSON. Praca zapisuje się też automatycznie w przeglądarce.',
    ],
  },
  {
    target: 'calc',
    title: 'Kalkulator podsieci',
    body: ['Wpisz adres z prefiksem (np. 192.168.1.10/26), a zobaczysz adres sieci, broadcast, zakres hostów, maskę dziesiętną i binarną.'],
  },
  {
    target: 'learn',
    title: 'Tryb nauki',
    body: [
      '**9 lekcji** od podstaw: okablowanie, adresacja, diagnostyka, DHCP/DNS/HTTP, VLAN, routing, Wi-Fi i NAT. Każda lekcja przygotowuje sieć, objaśnia teorię i prowadzi krok po kroku — kroki zaliczają się automatycznie.',
    ],
  },
  {
    target: 'tasks',
    title: 'Zadania egzaminacyjne',
    body: ['Scenariusze w stylu egzaminu INF.02. Przycisk **„Sprawdź zadanie”** ocenia rozwiązanie w procentach i pokazuje, które wymagania nie są jeszcze spełnione.'],
  },
  {
    target: 'help',
    title: 'Pomoc zawsze pod ręką',
    body: ['Tym przyciskiem w każdej chwili wrócisz do samouczka. Na start polecamy **Tryb nauki → Lekcja 1**. Powodzenia!'],
  },
];

type Rect = { x: number; y: number; w: number; h: number } | null;

export function Tour() {
  const open = useStore((s) => s.tourOpen);
  const { setTour, setLearnPanel } = useStore.getState();
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<Rect>(null);
  const step = STEPS[i];

  useEffect(() => {
    if (open) setI(0);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const el = step.target ? document.querySelector(`[data-tour="${step.target}"]`) : null;
      if (!el) return setRect(null);
      const r = el.getBoundingClientRect();
      setRect({ x: r.x, y: r.y, w: r.width, h: r.height });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open, step]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTour(false);
      if (e.key === 'ArrowRight') setI((x) => Math.min(STEPS.length - 1, x + 1));
      if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, setTour]);

  if (!open) return null;

  const W = 360;
  const pad = 8;
  let pos: React.CSSProperties;
  if (!rect) pos = { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' };
  else {
    const vw = window.innerWidth, vh = window.innerHeight;
    let left: number, top: number;
    if (rect.x + rect.w + W + 24 < vw && rect.w < vw * 0.5) {
      left = rect.x + rect.w + 16;
      top = rect.y;
    } else if (rect.x - W - 16 > 0 && rect.w < vw * 0.5) {
      left = rect.x - W - 16;
      top = rect.y;
    } else {
      left = Math.min(Math.max(12, rect.x + rect.w / 2 - W / 2), vw - W - 12);
      top = rect.y + rect.h + 16 + 260 < vh ? rect.y + rect.h + 16 : Math.max(12, rect.y + rect.h / 2 - 130);
    }
    top = Math.min(Math.max(12, top), vh - 300);
    pos = { left, top };
  }
  const last = i === STEPS.length - 1;

  return (
    <div className="fixed inset-0 z-[60]">
      {rect ? (
        <div
          className="absolute rounded-lg ring-2 ring-sky-400 transition-all duration-300 pointer-events-none"
          style={{ left: rect.x - pad, top: rect.y - pad, width: rect.w + pad * 2, height: rect.h + pad * 2, boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.78)' }}
        />
      ) : (
        <div className="absolute inset-0 bg-slate-950/80" />
      )}
      <div className="absolute rounded-xl border border-slate-700 bg-slate-900 shadow-2xl p-4 space-y-3 transition-all duration-300" style={{ ...pos, width: W }}>
        <div className="flex items-start gap-2">
          <Compass size={18} className="text-sky-400 mt-0.5 shrink-0" />
          <div className="flex-1 font-semibold text-slate-100">{step.title}</div>
          <button type="button" onClick={() => setTour(false)} className="text-slate-500 hover:text-slate-200 cursor-pointer" title="Zamknij (Esc)">
            <X size={16} />
          </button>
        </div>
        <div className="space-y-2 text-[13px] leading-relaxed text-slate-300">
          {step.body.map((b, k) => (
            <p key={k}>
              <Rich text={b} />
            </p>
          ))}
        </div>
        <div className="flex items-center gap-2 pt-1">
          <div className="flex gap-1 flex-1">
            {STEPS.map((_, k) => (
              <button key={k} type="button" onClick={() => setI(k)} className={`h-1.5 rounded-full cursor-pointer transition-all ${k === i ? 'w-5 bg-sky-400' : 'w-1.5 bg-slate-600'}`} />
            ))}
          </div>
          {i > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setI(i - 1)}>
              <ChevronLeft size={14} />
            </Button>
          )}
          {last ? (
            <Button
              size="sm"
              variant="success"
              onClick={() => {
                setTour(false);
                setLearnPanel(true);
              }}
            >
              <BookOpen size={14} /> Przejdź do nauki
            </Button>
          ) : (
            <Button size="sm" variant="primary" onClick={() => setI(i + 1)}>
              Dalej <ChevronRight size={14} />
            </Button>
          )}
        </div>
        <div className="text-[10px] text-slate-500">
          Krok {i + 1} z {STEPS.length} · strzałki ← → przełączają kroki
        </div>
      </div>
    </div>
  );
}

export function Welcome() {
  const open = useStore((s) => s.welcomeOpen);
  const { setWelcome, setTour, setLearnPanel, setTaskPanel } = useStore.getState();
  if (!open) return null;
  const choices = [
    { icon: <Compass size={22} />, title: 'Samouczek interfejsu', desc: 'Krótka wycieczka po wszystkich elementach platformy (2 min).', color: 'text-sky-300 border-sky-800 bg-sky-950/40', act: () => setTour(true) },
    { icon: <BookOpen size={22} />, title: 'Tryb nauki', desc: '9 lekcji krok po kroku z teorią i automatycznym sprawdzaniem.', color: 'text-emerald-300 border-emerald-800 bg-emerald-950/40', act: () => setLearnPanel(true) },
    { icon: <GraduationCap size={22} />, title: 'Zadania egzaminacyjne', desc: 'Sprawdź się w scenariuszach w stylu INF.02 z oceną punktową.', color: 'text-amber-300 border-amber-800 bg-amber-950/30', act: () => setTaskPanel(true) },
    { icon: <Sparkles size={22} />, title: 'Tryb swobodny', desc: 'Pusta plansza — buduj własną sieć bez ograniczeń.', color: 'text-violet-300 border-violet-800 bg-violet-950/30', act: () => {} },
  ];
  return (
    <div className="fixed inset-0 z-[55] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-[640px] max-w-full rounded-2xl border border-slate-700 bg-slate-950 shadow-2xl p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-sky-500 to-emerald-500 flex items-center justify-center">
            <Network size={26} className="text-white" />
          </div>
          <div>
            <div className="text-2xl font-bold text-slate-100">Witaj w NetLab</div>
            <div className="text-sm text-slate-400">Interaktywny symulator sieci komputerowych LAN/WAN</div>
          </div>
        </div>
        <p className="text-sm text-slate-300 leading-relaxed">
          Buduj sieci, konfiguruj urządzenia i sprawdzaj łączność w realistycznej symulacji. Jeśli jesteś tu pierwszy raz, zacznij od samouczka, a potem przejdź do trybu nauki.
        </p>
        <div className="grid grid-cols-2 gap-3">
          {choices.map((c) => (
            <button
              key={c.title}
              type="button"
              onClick={() => {
                setWelcome(false);
                c.act();
              }}
              className={`text-left rounded-xl border p-4 hover:brightness-125 transition cursor-pointer ${c.color}`}
            >
              {c.icon}
              <div className="font-semibold text-slate-100 mt-2">{c.title}</div>
              <div className="text-xs text-slate-400 mt-1">{c.desc}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
