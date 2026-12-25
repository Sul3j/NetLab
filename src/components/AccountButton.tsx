import { useEffect, useRef } from 'react';
import { account } from '../konto';
import { DRAFT, storage, type Carry } from '../konto/storage';
import type { AccountElement } from '../konto/sk-konto.js';
import { useNav } from '../modules/common';
import { useStore } from '../store/store';

const currentWork = (): Carry => {
  const { project } = useStore.getState();
  const { module } = useNav.getState();
  return { project: project.devices.length ? project : undefined, module, draft: module && storage.getItem(DRAFT + module) };
};

export function AccountButton() {
  const host = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = document.createElement('sk-konto') as AccountElement;
    el.className = 'text-slate-300 whitespace-nowrap';
    host.current!.append(el);
    el.connect(account, currentWork);
    return () => {
      el.disconnect();
      el.remove();
    };
  }, []);
  return <span ref={host} className="shrink-0 inline-flex" />;
}
