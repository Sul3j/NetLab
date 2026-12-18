import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ScrollText, Trash2, TriangleAlert } from 'lucide-react';
import { useNetwork, useStore } from '../store/store';
import { cx } from './ui';

export function LogPanel() {
  const logs = useStore((s) => s.logs);
  const { clearLogs } = useStore.getState();
  const net = useNetwork();
  const [open, setOpen] = useState(true);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [logs, open]);

  const color = { info: 'text-slate-300', ok: 'text-emerald-300', error: 'text-rose-300', hint: 'text-amber-200' };
  const prefix = { info: '•', ok: '✔', error: '✖', hint: '💡' };

  return (
    <div data-tour="log" className={cx('shrink-0 border-t border-slate-800 bg-slate-950 flex flex-col', open ? 'h-44' : 'h-8')}>
      <div className="h-8 shrink-0 flex items-center gap-2 px-3 text-xs text-slate-400">
        <button type="button" onClick={() => setOpen(!open)} className="flex items-center gap-1.5 hover:text-slate-200 cursor-pointer">
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <ScrollText size={14} /> Dziennik zdarzeń
        </button>
        {net.warnings.length > 0 && (
          <span className="flex items-center gap-1 text-amber-300" title={net.warnings.join('\n')}>
            <TriangleAlert size={13} /> {net.warnings[0]}
            {net.warnings.length > 1 && ` (+${net.warnings.length - 1})`}
          </span>
        )}
        <div className="flex-1" />
        <button type="button" onClick={clearLogs} className="flex items-center gap-1 hover:text-slate-200 cursor-pointer">
          <Trash2 size={13} /> Wyczyść
        </button>
      </div>
      {open && (
        <div className="flex-1 overflow-y-auto px-3 pb-2 mono text-[12px] leading-relaxed">
          {!logs.length && <div className="text-slate-600">Brak zdarzeń. Połącz urządzenia, wyślij PDU lub użyj terminala.</div>}
          {logs.map((l) => (
            <div key={l.id} className={cx('flex gap-2', color[l.level], l.level === 'hint' && 'pl-4')}>
              <span className="text-slate-600 shrink-0">{l.time}</span>
              <span className="shrink-0">{prefix[l.level]}</span>
              <span>{l.text}</span>
            </div>
          ))}
          <div ref={end} />
        </div>
      )}
    </div>
  );
}
