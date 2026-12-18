import { Cloud, HouseWifi, Laptop, Monitor, Network, Printer, Router, Server, Smartphone, Wifi, type LucideIcon } from 'lucide-react';
import type { DeviceType } from '../engine/types';

export const DEVICE_ICON: Record<DeviceType, LucideIcon> = {
  pc: Monitor,
  laptop: Laptop,
  server: Server,
  smartphone: Smartphone,
  printer: Printer,
  switch: Network,
  router: Router,
  ap: Wifi,
  soho: HouseWifi,
  cloud: Cloud,
};

/** Klasy kolorów dla kafelka urządzenia */
export const DEVICE_COLOR: Record<DeviceType, string> = {
  pc: 'text-sky-300 border-sky-700/70 bg-sky-950/70',
  laptop: 'text-sky-300 border-sky-700/70 bg-sky-950/70',
  server: 'text-violet-300 border-violet-700/70 bg-violet-950/70',
  printer: 'text-rose-300 border-rose-700/70 bg-rose-950/70',
  smartphone: 'text-sky-300 border-sky-700/70 bg-sky-950/70',
  switch: 'text-emerald-300 border-emerald-700/70 bg-emerald-950/70',
  router: 'text-amber-300 border-amber-700/70 bg-amber-950/70',
  soho: 'text-orange-300 border-orange-700/70 bg-orange-950/70',
  ap: 'text-cyan-300 border-cyan-700/70 bg-cyan-950/70',
  cloud: 'text-slate-200 border-slate-500/70 bg-slate-800/80',
};
