import type { ReactElement } from 'react';
import { MousePointer2, Send } from 'lucide-react';
import { useStore } from '../store/store';
import type { CableType, DeviceType } from '../engine/types';
import { CABLE_LABEL, DEVICE_LABEL } from '../engine/types';
import { DEVICE_COLOR, DEVICE_ICON } from './icons';
import { cx } from './ui';

const DEVICES: DeviceType[] = ['pc', 'laptop', 'server', 'smartphone', 'printer', 'switch', 'router', 'soho', 'ap', 'cloud'];

const CABLES: Array<{ type: CableType; desc: string; preview: ReactElement }> = [
  {
    type: 'straight',
    desc: 'PC/Router/AP ↔ Switch',
    preview: <line x1="2" y1="6" x2="38" y2="6" stroke="#94a3b8" strokeWidth="2.5" />,
  },
  {
    type: 'crossover',
    desc: 'PC ↔ PC, Switch ↔ Switch, PC ↔ Router',
    preview: <line x1="2" y1="6" x2="38" y2="6" stroke="#94a3b8" strokeWidth="2.5" strokeDasharray="6 4" />,
  },
  {
    type: 'fiber',
    desc: 'Porty SFP (Gi0/1–Gi0/2 switcha)',
    preview: <line x1="2" y1="6" x2="38" y2="6" stroke="#f97316" strokeWidth="2.5" />,
  },
];

export function Palette() {
  const tool = useStore((s) => s.tool);
  const view = useStore((s) => s.view);
  const { setTool, addDevice } = useStore.getState();

  const addAtCenter = (t: DeviceType) => {
    const el = document.querySelector('[data-canvas-host]') as HTMLElement | null;
    const w = el?.clientWidth ?? 800, h = el?.clientHeight ?? 600;
    const jitter = () => Math.round((Math.random() - 0.5) * 80);
    addDevice(t, (w / 2 - view.x) / view.zoom + jitter(), (h / 2 - view.y) / view.zoom + jitter());
  };

  return (
    <aside className="w-60 shrink-0 border-r border-slate-800 bg-slate-950 flex flex-col overflow-y-auto">
      <div className="p-3" data-tour="palette-tools">
        <h3 className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-2">Narzędzia</h3>
        <div className="grid grid-cols-2 gap-1.5">
          <ToolBtn active={tool.kind === 'select'} onClick={() => setTool({ kind: 'select' })} icon={<MousePointer2 size={15} />} label="Zaznacz" kbd="V" />
          <ToolBtn active={tool.kind === 'pdu'} onClick={() => setTool({ kind: 'pdu' })} icon={<Send size={15} />} label="PDU (ICMP)" kbd="P" />
        </div>
      </div>

      <div className="p-3 pt-1" data-tour="palette-devices">
        <h3 className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-2">Urządzenia</h3>
        <div className="grid grid-cols-2 gap-1.5">
          {DEVICES.map((t) => {
            const Icon = DEVICE_ICON[t];
            return (
              <button
                key={t}
                type="button"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-netlab-device', t);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() => addAtCenter(t)}
                title="Kliknij lub przeciągnij na planszę"
                className="flex flex-col items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 hover:border-slate-600 hover:bg-slate-800 p-2 cursor-grab active:cursor-grabbing"
              >
                <span className={cx('w-9 h-9 rounded-lg border flex items-center justify-center', DEVICE_COLOR[t])}>
                  <Icon size={19} strokeWidth={1.8} />
                </span>
                <span className="text-[11px] text-slate-300 text-center leading-tight">{DEVICE_LABEL[t]}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-3 pt-1" data-tour="palette-cables">
        <h3 className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-2">Okablowanie</h3>
        <div className="space-y-1.5">
          {CABLES.map((c) => {
            const active = tool.kind === 'cable' && tool.cable === c.type;
            return (
              <button
                key={c.type}
                type="button"
                onClick={() => setTool(active ? { kind: 'select' } : { kind: 'cable', cable: c.type })}
                className={cx(
                  'w-full text-left rounded-lg border p-2 cursor-pointer transition-colors',
                  active ? 'border-sky-500 bg-sky-950/60' : 'border-slate-800 bg-slate-900 hover:border-slate-600',
                )}
              >
                <div className="flex items-center gap-2">
                  <svg width="40" height="12">{c.preview}</svg>
                  <span className="text-sm text-slate-200">{CABLE_LABEL[c.type]}</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">{c.desc}</div>
              </button>
            );
          })}
          <div className="rounded-lg border border-dashed border-slate-800 p-2">
            <div className="flex items-center gap-2">
              <svg width="40" height="12">
                <line x1="2" y1="6" x2="38" y2="6" stroke="#22d3ee" strokeWidth="2" strokeDasharray="3 5" />
              </svg>
              <span className="text-sm text-slate-300">Wi-Fi</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Łączy się automatycznie po wpisaniu SSID i hasła w ustawieniach laptopa/smartfona.</div>
          </div>
        </div>
      </div>

      <div className="p-3 pt-1 mt-auto">
        <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5 text-[11px] text-slate-400 space-y-1 leading-relaxed">
          <div className="font-semibold text-slate-300">Ściąga: dobór skrętki (bez Auto-MDIX)</div>
          <div>
            <b className="text-slate-300">MDI</b>: PC, laptop, serwer, router, AP
          </div>
          <div>
            <b className="text-slate-300">MDI-X</b>: switch (oraz modem ISP)
          </div>
          <div>Różne typy → kabel <b className="text-slate-300">prosty</b>; ten sam typ → <b className="text-slate-300">skrosowany</b>.</div>
          <div className="pt-1 text-slate-500">Skróty: Del — usuń, Esc — anuluj, kółko — zoom, przeciąganie tła — przesuwanie.</div>
        </div>
      </div>
    </aside>
  );
}

function ToolBtn({ active, onClick, icon, label, kbd }: { active: boolean; onClick: () => void; icon: ReactElement; label: string; kbd: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs cursor-pointer',
        active ? 'border-sky-500 bg-sky-950/60 text-sky-200' : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600',
      )}
    >
      {icon}
      <span className="flex-1 text-left">{label}</span>
      <kbd className="text-[10px] text-slate-500">{kbd}</kbd>
    </button>
  );
}
