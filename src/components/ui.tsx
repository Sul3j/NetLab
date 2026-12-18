import type { ReactNode } from 'react';
import { parseIp, parseMask } from '../engine/ip';

export function cx(...c: Array<string | false | null | undefined>) {
  return c.filter(Boolean).join(' ');
}

export function Button({
  children,
  onClick,
  variant = 'default',
  size = 'md',
  title,
  disabled,
  className,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'default' | 'primary' | 'danger' | 'ghost' | 'success';
  size?: 'sm' | 'md';
  title?: string;
  disabled?: boolean;
  className?: string;
}) {
  const v = {
    default: 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200',
    primary: 'bg-sky-600 hover:bg-sky-500 border-sky-500 text-white',
    success: 'bg-emerald-600 hover:bg-emerald-500 border-emerald-500 text-white',
    danger: 'bg-rose-900/60 hover:bg-rose-800 border-rose-800 text-rose-100',
    ghost: 'bg-transparent hover:bg-slate-800 border-transparent text-slate-300',
  }[variant];
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'inline-flex items-center gap-1.5 rounded-md border font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer',
        size === 'sm' ? 'px-2 py-1 text-xs' : 'px-3 py-1.5 text-sm',
        v,
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="block text-[11px] uppercase tracking-wide text-slate-400 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-slate-500 mt-0.5">{hint}</span>}
    </label>
  );
}

type Validate = 'ip' | 'mask' | 'none';

export function TextInput({
  value,
  onChange,
  placeholder,
  validate = 'none',
  mono,
  type = 'text',
  className,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  validate?: Validate;
  mono?: boolean;
  type?: string;
  className?: string;
  disabled?: boolean;
}) {
  const invalid = value.trim() !== '' && ((validate === 'ip' && parseIp(value) === null) || (validate === 'mask' && parseMask(value) === null));
  return (
    <input
      type={type}
      value={value}
      disabled={disabled}
      placeholder={placeholder}
      spellCheck={false}
      onChange={(e) => onChange(e.target.value)}
      className={cx(
        'w-full rounded-md bg-slate-900 border px-2 py-1.5 text-sm outline-none focus:ring-1 disabled:opacity-50 placeholder:text-slate-600',
        invalid ? 'border-rose-600 focus:ring-rose-500' : 'border-slate-700 focus:border-sky-500 focus:ring-sky-500',
        (mono || validate !== 'none') && 'mono',
        className,
      )}
    />
  );
}

export function Select<T extends string | number>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: string }>;
  className?: string;
}) {
  return (
    <select
      value={String(value)}
      onChange={(e) => {
        const o = options.find((x) => String(x.value) === e.target.value);
        if (o) onChange(o.value);
      }}
      className={cx('w-full rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-sm outline-none focus:border-sky-500', className)}
    >
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="inline-flex items-center gap-2 text-sm cursor-pointer select-none">
      <span className={cx('relative w-9 h-5 rounded-full transition-colors', checked ? 'bg-emerald-500' : 'bg-slate-600')}>
        <span className={cx('absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
      </span>
      {label}
    </button>
  );
}

export function Section({ title, children, right }: { title: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-slate-200">{title}</h4>
        {right}
      </div>
      {children}
    </div>
  );
}

export function StatusDot({ up, title }: { up: boolean; title?: string }) {
  return <span title={title} className={cx('inline-block w-2.5 h-2.5 rounded-full shrink-0', up ? 'bg-emerald-400 shadow-[0_0_6px] shadow-emerald-400/70' : 'bg-rose-500')} />;
}

export function Badge({ children, color = 'slate' }: { children: ReactNode; color?: 'slate' | 'green' | 'red' | 'amber' | 'sky' | 'violet' }) {
  const c = {
    slate: 'bg-slate-800 text-slate-300 border-slate-700',
    green: 'bg-emerald-900/50 text-emerald-300 border-emerald-800',
    red: 'bg-rose-900/50 text-rose-300 border-rose-800',
    amber: 'bg-amber-900/40 text-amber-300 border-amber-800',
    sky: 'bg-sky-900/50 text-sky-300 border-sky-800',
    violet: 'bg-violet-900/50 text-violet-300 border-violet-800',
  }[color];
  return <span className={cx('inline-flex items-center rounded px-1.5 py-0.5 text-[11px] border font-medium', c)}>{children}</span>;
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: Array<{ id: T; label: string; icon?: ReactNode }>; value: T; onChange: (t: T) => void }) {
  return (
    <div className="flex gap-1 border-b border-slate-800 px-3 overflow-x-auto">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => onChange(t.id)}
          className={cx(
            'flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium border-b-2 -mb-px whitespace-nowrap cursor-pointer',
            value === t.id ? 'border-sky-500 text-sky-300' : 'border-transparent text-slate-400 hover:text-slate-200',
          )}
        >
          {t.icon}
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Hint({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' | 'error' | 'ok' }) {
  const c = {
    info: 'border-sky-900 bg-sky-950/40 text-sky-200',
    warn: 'border-amber-900 bg-amber-950/40 text-amber-200',
    error: 'border-rose-900 bg-rose-950/40 text-rose-200',
    ok: 'border-emerald-900 bg-emerald-950/40 text-emerald-200',
  }[tone];
  return <div className={cx('rounded-md border px-2.5 py-2 text-xs leading-relaxed', c)}>{children}</div>;
}
