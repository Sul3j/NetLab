import { Trash2, X } from 'lucide-react';
import { useStore } from '../../store/store';
import { DEVICE_LABEL } from '../../engine/types';
import { DEVICE_COLOR, DEVICE_ICON } from '../icons';
import { cx } from '../ui';
import { HostPanel } from './HostPanel';
import { SwitchPanel } from './SwitchPanel';
import { RouterPanel } from './RouterPanel';
import { SohoPanel } from './SohoPanel';
import { PrinterPanel } from './Printers';
import { ApPanel, CloudPanel, LinkPanel } from './OtherPanels';
import { Cable } from 'lucide-react';

export function SidePanel() {
  const selection = useStore((s) => s.selection);
  const project = useStore((s) => s.project);
  const { select, updateDevice, removeDevice } = useStore.getState();
  if (!selection) return null;

  if (selection.kind === 'link') {
    return (
      <aside className="w-[400px] shrink-0 border-l border-slate-800 bg-slate-950 flex flex-col">
        <div className="flex items-center gap-2 p-3 border-b border-slate-800">
          <Cable size={18} className="text-slate-400" />
          <span className="font-semibold text-sm flex-1">Kabel</span>
          <button type="button" onClick={() => select(null)} className="text-slate-400 hover:text-slate-200 cursor-pointer">
            <X size={18} />
          </button>
        </div>
        <LinkPanel linkId={selection.id} />
      </aside>
    );
  }

  const d = project.devices.find((x) => x.id === selection.id);
  if (!d) return null;
  const Icon = DEVICE_ICON[d.type];
  return (
    <aside className={cx(d.type === 'soho' ? 'w-[580px]' : 'w-[420px]', 'shrink-0 border-l border-slate-800 bg-slate-950 flex flex-col min-h-0')}>
      <div className="flex items-center gap-2.5 p-3 border-b border-slate-800">
        <span className={cx('w-9 h-9 rounded-lg border flex items-center justify-center shrink-0', DEVICE_COLOR[d.type])}>
          <Icon size={19} />
        </span>
        <div className="flex-1 min-w-0">
          <input
            value={d.name}
            onChange={(e) => updateDevice(d.id, (x) => void (x.name = e.target.value))}
            className="w-full bg-transparent font-semibold text-slate-100 outline-none border-b border-transparent focus:border-sky-600"
          />
          <div className="text-[11px] text-slate-500">{DEVICE_LABEL[d.type]}</div>
        </div>
        <button type="button" title="Usuń urządzenie" onClick={() => confirm(`Usunąć ${d.name}?`) && removeDevice(d.id)} className="text-slate-500 hover:text-rose-400 cursor-pointer p-1">
          <Trash2 size={17} />
        </button>
        <button type="button" onClick={() => select(null)} className="text-slate-400 hover:text-slate-200 cursor-pointer p-1">
          <X size={18} />
        </button>
      </div>
      {(d.type === 'pc' || d.type === 'laptop' || d.type === 'server' || d.type === 'smartphone') && <HostPanel key={d.id} device={d} />}
      {d.type === 'switch' && <SwitchPanel key={d.id} device={d} />}
      {d.type === 'router' && <RouterPanel key={d.id} device={d} />}
      {d.type === 'ap' && <ApPanel key={d.id} device={d} />}
      {d.type === 'printer' && <PrinterPanel key={d.id} device={d} />}
      {d.type === 'soho' && <SohoPanel key={d.id} device={d} />}
      {d.type === 'cloud' && <CloudPanel key={d.id} device={d} />}
    </aside>
  );
}
