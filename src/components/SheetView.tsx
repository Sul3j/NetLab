import { Cloud, HouseWifi, Laptop, Monitor, Network, Server, X, type LucideIcon } from 'lucide-react';
import type { SheetSpec } from '../engine/types';
import { renderSheet } from '../tasks/sheets';
import { useStore } from '../store/store';

/* Arkusz egzaminacyjny w stylu CKE – kartka z numerowanymi poleceniami i rysunkiem schematu */

export function SheetModal() {
  const open = useStore((s) => s.sheetOpen);
  const spec = useStore((s) => s.project.sheet);
  const exam = useStore((s) => s.exam);
  const { setSheetOpen } = useStore.getState();
  if (!open || !spec) return null;
  const t = renderSheet(spec);
  return (
    <div className="fixed inset-0 z-40 bg-black/60 flex items-center justify-center p-4" onPointerDown={() => setSheetOpen(false)}>
      <div className="relative w-[860px] max-h-full overflow-y-auto rounded-md bg-[#fdfcf8] text-slate-900 shadow-2xl" onPointerDown={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-300 bg-[#f4f1e8] px-6 py-2 text-xs text-slate-600">
          <span>
            Część praktyczna · Kwalifikacja INF.02 {exam && <b className="text-rose-700"> · EGZAMIN W TOKU</b>}
          </span>
          <span className="flex items-center gap-3">
            <button type="button" className="cursor-pointer hover:text-slate-900" onClick={() => setSheetOpen(false)} title="Zamknij (arkusz otworzysz ponownie z panelu zadań)">
              <X size={16} />
            </button>
          </span>
        </div>
        <div className="px-10 py-6 font-serif text-[15px] leading-relaxed">
          <div className="text-center mb-4">
            <div className="text-xs tracking-widest text-slate-500 uppercase">Zadanie egzaminacyjne</div>
            <div className="text-lg font-bold">{spec.title}</div>
          </div>
          {t.intro.map((p) => (
            <p key={p} className="mb-2 text-justify">
              {p}
            </p>
          ))}
          <p className="mb-3 text-justify">Wykonaj czynności związane z połączeniem i konfiguracją urządzeń sieciowych, serwera i stacji roboczej.</p>
          <ol className="list-decimal pl-6 space-y-3">
            {t.sections.map((sec) => (
              <li key={sec.title}>
                <div>{sec.title}</div>
                <ul className="mt-1 space-y-0.5">
                  {sec.items.map((it) => (
                    <li key={it} className="flex gap-2">
                      <span>–</span>
                      <span>{it}</span>
                    </li>
                  ))}
                </ul>
                {sec.note && <p className="mt-1.5 text-[13px] font-bold">{sec.note}</p>}
              </li>
            ))}
          </ol>
          <figure className="mt-6">
            <SheetDiagram spec={spec} />
            <figcaption className="text-center text-sm mt-1 italic">Rysunek 1. Schemat połączenia urządzeń</figcaption>
          </figure>
          <p className="mt-4 text-sm text-slate-600">
            Czas przeznaczony na wykonanie zadania wynosi 150 minut. Zadanie uznaje się za zaliczone po uzyskaniu co najmniej 75% punktów.
          </p>
        </div>
      </div>
    </div>
  );
}

type Node = { id: string; label: string; icon: LucideIcon; x: number; y: number };

export function SheetDiagram({ spec }: { spec: SheetSpec }) {
  const nodes: Node[] = [
    { id: 'isp', label: 'Internet', icon: Cloud, x: 480, y: 45 },
    { id: 'r', label: 'Ruter', icon: HouseWifi, x: 300, y: 100 },
    { id: 'sw', label: 'Przełącznik', icon: Network, x: 300, y: 215 },
    { id: 'srv', label: 'Serwer', icon: Server, x: 130, y: 315 },
    { id: 'st', label: 'Stacja robocza', icon: Monitor, x: 470, y: 315 },
    ...(spec.laptop ? [{ id: 'lap', label: 'Laptop', icon: Laptop, x: 520, y: 170 }] : []),
  ];
  const N = (id: string) => nodes.find((n) => n.id === id)!;
  const edges: Array<[string, string, string, string, boolean?]> = [
    ['isp', 'eth0', 'r', 'WAN'],
    ['r', spec.ports.routerLan, 'sw', spec.ports.swUplink],
    ['sw', spec.ports.swServer, 'srv', 'eth0'],
    ['sw', spec.ports.swStation, 'st', 'eth0'],
    ...(spec.laptop ? [['r', 'Wi-Fi', 'lap', '', true] as [string, string, string, string, boolean]] : []),
  ];
  const lbl = (a: Node, b: Node, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  return (
    <div className="relative mx-auto border border-slate-300 bg-white" style={{ width: 620, height: 370 }}>
      <svg className="absolute inset-0" width={620} height={370}>
        {edges.map(([a, ap, b, bp, wifi]) => {
          const A = N(a), B = N(b);
          const la = lbl(A, B, 0.3), lb = lbl(B, A, 0.3);
          return (
            <g key={a + b}>
              <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke="#334155" strokeWidth={2} strokeDasharray={wifi ? '6 5' : undefined} />
              {ap && (
                <text x={la.x + 6} y={la.y - 4} fontSize={12} fontFamily="Arial" fill="#0f172a" fontWeight={600}>
                  {ap}
                </text>
              )}
              {bp && (
                <text x={lb.x + 6} y={lb.y - 4} fontSize={12} fontFamily="Arial" fill="#0f172a" fontWeight={600}>
                  {bp}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {nodes.map((n) => (
        <div key={n.id} className="absolute flex flex-col items-center" style={{ left: n.x - 50, top: n.y - 22, width: 100 }}>
          <div className="w-11 h-11 rounded-md border-2 border-slate-700 bg-slate-50 flex items-center justify-center">
            <n.icon size={24} className="text-slate-800" strokeWidth={1.6} />
          </div>
          <div className="text-xs font-semibold font-sans text-slate-800 bg-white/90 px-1">{n.label}</div>
        </div>
      ))}
    </div>
  );
}
