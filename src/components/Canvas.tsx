import { useEffect, useRef, useState } from 'react';
import { Maximize, ZoomIn, ZoomOut } from 'lucide-react';
import { useNetwork, useStore } from '../store/store';
import type { Device, DeviceType, LinkEnd } from '../engine/types';
import { CABLE_LABEL } from '../engine/types';
import { ipToStr } from '../engine/ip';
import { DEVICE_COLOR, DEVICE_ICON } from './icons';
import { cx } from './ui';

const SVG_OFF = 20000;
const SEG_MS = 320;

type Drag =
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | { kind: 'dev'; id: string; ox: number; oy: number }
  | null;

export function Canvas() {
  const project = useStore((s) => s.project);
  const view = useStore((s) => s.view);
  const tool = useStore((s) => s.tool);
  const pending = useStore((s) => s.pending);
  const pduSrc = useStore((s) => s.pduSrc);
  const selection = useStore((s) => s.selection);
  const { setView, select, updateDevice, setPending, addLink, setPduSrc, sendPdu, addDevice, log } = useStore.getState();
  const net = useNetwork();
  const wrap = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag>(null);
  const [mouse, setMouse] = useState<{ x: number; y: number } | null>(null);
  const [picker, setPicker] = useState<{ deviceId: string; sx: number; sy: number } | null>(null);

  const toWorld = (cx_: number, cy: number) => {
    const r = wrap.current!.getBoundingClientRect();
    const v = useStore.getState().view;
    return { x: (cx_ - r.left - v.x) / v.zoom, y: (cy - r.top - v.y) / v.zoom };
  };

  // Zoom kółkiem względem kursora (listener nie-pasywny)
  useEffect(() => {
    const el = wrap.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = useStore.getState().view;
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      const nz = Math.min(2.5, Math.max(0.3, v.zoom * Math.exp(-e.deltaY * 0.0015)));
      setView({ zoom: nz, x: mx - ((mx - v.x) * nz) / v.zoom, y: my - ((my - v.y) * nz) / v.zoom });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setView]);

  useEffect(() => {
    setPicker(null);
  }, [tool]);

  const fitRequest = useStore((s) => s.fitRequest);
  useEffect(() => {
    if (!fitRequest) return;
    const t = setTimeout(() => fitRef.current(), 30);
    return () => clearTimeout(t);
  }, [fitRequest]);

  const zoomBy = (f: number) => {
    const r = wrap.current!.getBoundingClientRect();
    const mx = r.width / 2, my = r.height / 2;
    const nz = Math.min(2.5, Math.max(0.3, view.zoom * f));
    setView({ zoom: nz, x: mx - ((mx - view.x) * nz) / view.zoom, y: my - ((my - view.y) * nz) / view.zoom });
  };

  const fit = () => {
    if (!project.devices.length) return setView({ x: 40, y: 40, zoom: 1 });
    const r = wrap.current!.getBoundingClientRect();
    const xs = project.devices.map((d) => d.x), ys = project.devices.map((d) => d.y);
    const minX = Math.min(...xs) - 80, maxX = Math.max(...xs) + 80, minY = Math.min(...ys) - 80, maxY = Math.max(...ys) + 90;
    const z = Math.min(1.15, Math.max(0.3, Math.min(r.width / (maxX - minX), r.height / (maxY - minY))));
    setView({ zoom: z, x: (r.width - (maxX - minX) * z) / 2 - minX * z, y: (r.height - (maxY - minY) * z) / 2 - minY * z });
  };

  const fitRef = useRef(fit);
  fitRef.current = fit;

  const onBgDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    setPicker(null);
    if (tool.kind === 'cable' && pending) {
      setPending(null);
      return;
    }
    if (tool.kind === 'select') select(null);
    drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
    wrap.current!.setPointerCapture(e.pointerId);
  };

  const onDevDown = (e: React.PointerEvent, d: Device) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const r = wrap.current!.getBoundingClientRect();
    if (tool.kind === 'cable') {
      setPicker({ deviceId: d.id, sx: e.clientX - r.left, sy: e.clientY - r.top });
      return;
    }
    if (tool.kind === 'pdu') {
      if (!pduSrc) {
        setPduSrc(d.id);
        log('info', `PDU: źródło ${d.name} — kliknij urządzenie docelowe`);
      } else if (pduSrc === d.id) setPduSrc(null);
      else {
        sendPdu(pduSrc, d.id);
        setPduSrc(null);
      }
      return;
    }
    select({ kind: 'device', id: d.id });
    const w = toWorld(e.clientX, e.clientY);
    drag.current = { kind: 'dev', id: d.id, ox: w.x - d.x, oy: w.y - d.y };
    wrap.current!.setPointerCapture(e.pointerId);
  };

  const onMove = (e: React.PointerEvent) => {
    const g = drag.current;
    if (pending) setMouse(toWorld(e.clientX, e.clientY));
    if (!g) return;
    if (g.kind === 'pan') setView({ x: g.vx + e.clientX - g.sx, y: g.vy + e.clientY - g.sy });
    else {
      const w = toWorld(e.clientX, e.clientY);
      const nx = Math.round(w.x - g.ox), ny = Math.round(w.y - g.oy);
      updateDevice(g.id, (d) => {
        d.x = nx;
        d.y = ny;
      });
    }
  };

  const onUp = () => {
    drag.current = null;
  };

  const pickPort = (deviceId: string, portId: string) => {
    setPicker(null);
    const end: LinkEnd = { deviceId, portId };
    if (tool.kind !== 'cable') return;
    if (!pending) {
      setPending(end);
      return;
    }
    const err = addLink(tool.cable, pending, end);
    if (err) log('error', err);
    setPending(null);
    setMouse(null);
  };

  const onDrop = (e: React.DragEvent) => {
    const t = e.dataTransfer.getData('application/x-netlab-device') as DeviceType;
    if (!t) return;
    e.preventDefault();
    const w = toWorld(e.clientX, e.clientY);
    addDevice(t, w.x, w.y);
  };

  const devById = (id: string) => project.devices.find((d) => d.id === id);
  const usedPorts = new Set(project.links.flatMap((l) => [`${l.a.deviceId}|${l.a.portId}`, `${l.b.deviceId}|${l.b.portId}`]));

  const cursor = tool.kind === 'cable' ? 'cursor-crosshair' : tool.kind === 'pdu' ? 'cursor-pointer' : 'cursor-grab';
  const gridSize = 24 * view.zoom;

  return (
    <div
      ref={wrap}
      data-tour="canvas"
      className={cx('relative flex-1 overflow-hidden select-none', cursor)}
      style={{
        backgroundColor: '#0b1120',
        backgroundImage: 'radial-gradient(circle, #1e293b 1px, transparent 1px)',
        backgroundSize: `${gridSize}px ${gridSize}px`,
        backgroundPosition: `${view.x}px ${view.y}px`,
      }}
      onPointerDown={onBgDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <div className="absolute left-0 top-0" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`, transformOrigin: '0 0' }}>
        {/* Warstwa kabli */}
        <svg className="absolute overflow-visible" style={{ left: -SVG_OFF, top: -SVG_OFF, width: SVG_OFF * 2, height: SVG_OFF * 2, pointerEvents: 'none' }}>
          <g transform={`translate(${SVG_OFF},${SVG_OFF})`}>
            {net.links.map((l) => {
              const A = devById(l.a.deviceId), B = devById(l.b.deviceId);
              if (!A || !B) return null;
              const st = net.linkState.get(l.id);
              const up = !!st?.up;
              const dx = B.x - A.x, dy = B.y - A.y;
              const len = Math.hypot(dx, dy) || 1;
              const ux = dx / len, uy = dy / len;
              const off = Math.min(44, len / 3);
              const pa = { x: A.x + ux * off, y: A.y + uy * off }, pb = { x: B.x - ux * off, y: B.y - uy * off };
              const sel = selection?.kind === 'link' && selection.id === l.id;
              const stroke = l.type === 'fiber' ? '#f97316' : l.type === 'wireless' ? '#22d3ee' : '#94a3b8';
              const dash = l.type === 'crossover' ? '9 5' : l.type === 'wireless' ? '3 6' : undefined;
              const nx = -uy, ny = ux;
              const portA = net.port(l.a)?.name, portB = net.port(l.b)?.name;
              return (
                <g key={l.id}>
                  {sel && <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke="#38bdf8" strokeWidth={7} strokeOpacity={0.35} />}
                  <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke={stroke} strokeWidth={l.type === 'wireless' ? 1.6 : 2.2} strokeDasharray={dash} strokeOpacity={up ? 1 : 0.55} />
                  {!l.virtual && (
                    <line
                      x1={A.x}
                      y1={A.y}
                      x2={B.x}
                      y2={B.y}
                      stroke="transparent"
                      strokeWidth={14}
                      style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        if (tool.kind === 'select') select({ kind: 'link', id: l.id });
                      }}
                    >
                      <title>{`${CABLE_LABEL[l.type]}: ${net.endLabel(l.a)} ↔ ${net.endLabel(l.b)}${st?.reason ? `\n✖ ${st.reason}` : ''}`}</title>
                    </line>
                  )}
                  {l.type !== 'wireless' && (
                    <>
                      <circle cx={pa.x} cy={pa.y} r={4.5} fill={up ? '#22c55e' : '#ef4444'} stroke="#0b1120" strokeWidth={1.5} />
                      <circle cx={pb.x} cy={pb.y} r={4.5} fill={up ? '#22c55e' : '#ef4444'} stroke="#0b1120" strokeWidth={1.5} />
                      <text x={pa.x + nx * 11} y={pa.y + ny * 11 + 3} fontSize={9.5} fill="#94a3b8" textAnchor="middle" className="mono">
                        {portA}
                      </text>
                      <text x={pb.x + nx * 11} y={pb.y + ny * 11 + 3} fontSize={9.5} fill="#94a3b8" textAnchor="middle" className="mono">
                        {portB}
                      </text>
                    </>
                  )}
                </g>
              );
            })}
            {pending && mouse && devById(pending.deviceId) && (
              <line x1={devById(pending.deviceId)!.x} y1={devById(pending.deviceId)!.y} x2={mouse.x} y2={mouse.y} stroke="#38bdf8" strokeWidth={2} strokeDasharray="4 4" />
            )}
          </g>
        </svg>

        {/* Urządzenia */}
        {project.devices.map((d) => {
          const Icon = DEVICE_ICON[d.type];
          const sel = selection?.kind === 'device' && selection.id === d.id;
          const ip = net.primaryIp(d.id);
          const hostI = net.hostIface.get(d.id);
          const isPduSrc = pduSrc === d.id;
          const isPending = pending?.deviceId === d.id;
          return (
            <div key={d.id} className="absolute flex flex-col items-center" style={{ left: d.x - 45, top: d.y - 28, width: 90 }} onPointerDown={(e) => onDevDown(e, d)}>
              <div
                className={cx(
                  'w-14 h-14 rounded-xl border-2 flex items-center justify-center shadow-lg shadow-black/50 transition-shadow',
                  DEVICE_COLOR[d.type],
                  sel && 'ring-2 ring-sky-400 ring-offset-2 ring-offset-[#0b1120]',
                  isPduSrc && 'ring-2 ring-amber-400 ring-offset-2 ring-offset-[#0b1120]',
                  isPending && 'ring-2 ring-sky-300 animate-pulse',
                )}
              >
                <Icon size={28} strokeWidth={1.7} />
              </div>
              <div className="mt-1 text-xs font-semibold text-slate-100 whitespace-nowrap px-1 rounded bg-[#0b1120]/70">{d.name}</div>
              {ip !== null && (
                <div className={cx('text-[10px] mono whitespace-nowrap px-1 rounded bg-[#0b1120]/70', hostI?.source === 'apipa' ? 'text-amber-400' : hostI?.source === 'dhcp' ? 'text-emerald-300' : 'text-slate-400')}>
                  {ipToStr(ip)}
                </div>
              )}
              {d.type === 'ap' && d.ap?.ssid && <div className="text-[10px] text-cyan-400 whitespace-nowrap">“{d.ap.ssid}”</div>}
              {d.type === 'soho' && d.soho?.wifi.enabled && d.soho.wifi.ssid && <div className="text-[10px] text-orange-300 whitespace-nowrap">“{d.soho.wifi.ssid}” {d.soho.wifi.band} GHz</div>}
            </div>
          );
        })}

        <PacketAnimation />
      </div>

      {/* Wybór portu przy rysowaniu kabla */}
      {picker && (() => {
        const d = devById(picker.deviceId);
        if (!d) return null;
        const ports = d.ports.filter((p) => p.medium !== 'wireless');
        return (
          <div
            className="absolute z-20 min-w-44 rounded-lg border border-slate-700 bg-slate-900/95 shadow-2xl p-1.5 backdrop-blur"
            style={{ left: picker.sx + 12, top: picker.sy - 10 }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="px-2 py-1 text-[11px] uppercase tracking-wide text-slate-400">
              {d.name} — {pending ? 'port docelowy' : 'port początkowy'}
            </div>
            {!ports.length && <div className="px-2 py-1 text-xs text-slate-400">Brak portów przewodowych (połącz przez Wi-Fi)</div>}
            {ports.map((p) => {
              const used = usedPorts.has(`${d.id}|${p.id}`);
              const mismatch = tool.kind === 'cable' && ((tool.cable === 'fiber') !== (p.medium === 'fiber'));
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={used}
                  onClick={() => pickPort(d.id, p.id)}
                  className={cx('w-full flex items-center justify-between gap-3 px-2 py-1 rounded text-sm mono text-left', used ? 'text-slate-600 cursor-not-allowed' : 'hover:bg-slate-800 text-slate-200 cursor-pointer')}
                >
                  <span>{p.name}</span>
                  <span className="text-[10px] font-sans">
                    {used ? 'zajęty' : (
                      <span className={mismatch ? 'text-amber-400' : 'text-slate-500'}>{p.medium === 'fiber' ? 'SFP' : 'RJ-45'}{p.shutdown ? ' · shutdown' : ''}</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        );
      })()}

      {/* Pasek stanu narzędzia */}
      {tool.kind !== 'select' && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-slate-900/90 border border-slate-700 px-4 py-1.5 text-xs text-slate-200 shadow-lg pointer-events-none">
          {tool.kind === 'cable' && (pending ? `${CABLE_LABEL[tool.cable]}: kliknij urządzenie docelowe (Esc — anuluj)` : `${CABLE_LABEL[tool.cable]}: kliknij pierwsze urządzenie i wybierz port`)}
          {tool.kind === 'pdu' && (pduSrc ? `PDU: wybierz urządzenie docelowe` : 'PDU (ICMP): kliknij urządzenie źródłowe')}
        </div>
      )}

      {!project.devices.length && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="text-center text-slate-500 max-w-sm">
            <div className="text-lg font-semibold text-slate-400 mb-1">Pusta przestrzeń robocza</div>
            <div className="text-sm">Przeciągnij urządzenia z lewego panelu. Jeśli zaczynasz — otwórz „Nauka” lub „Samouczek” na górnym pasku.</div>
          </div>
        </div>
      )}

      <div className="absolute bottom-3 right-3 flex flex-col gap-1" onPointerDown={(e) => e.stopPropagation()}>
        {[
          { i: <ZoomIn size={16} />, f: () => zoomBy(1.2), t: 'Przybliż' },
          { i: <ZoomOut size={16} />, f: () => zoomBy(1 / 1.2), t: 'Oddal' },
          { i: <Maximize size={16} />, f: fit, t: 'Dopasuj widok' },
        ].map((b) => (
          <button key={b.t} title={b.t} onClick={b.f} className="w-8 h-8 rounded-md bg-slate-900/90 border border-slate-700 flex items-center justify-center text-slate-300 hover:bg-slate-800 cursor-pointer">
            {b.i}
          </button>
        ))}
        <div className="text-[10px] text-center text-slate-500 mono">{Math.round(view.zoom * 100)}%</div>
      </div>
    </div>
  );
}

/** Animacja pakietu wzdłuż kolejnych segmentów ścieżki. */
function PacketAnimation() {
  const anim = useStore((s) => s.anim);
  const project = useStore((s) => s.project);
  const [t, setT] = useState(0);

  useEffect(() => {
    if (!anim) return;
    const start = performance.now();
    let raf = 0;
    setT(0);
    const total = anim.segs.length * SEG_MS + 1200;
    const tick = (now: number) => {
      const el = Math.max(0, now - start);
      setT(el);
      if (el < total) raf = requestAnimationFrame(tick);
      else useStore.setState((s) => (s.anim?.id === anim.id ? { anim: null } : {}));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [anim]);

  if (!anim) return null;
  const pos = (id: string) => {
    const d = project.devices.find((x) => x.id === id);
    return d ? { x: d.x, y: d.y } : null;
  };
  const idx = Math.max(0, Math.floor(t / SEG_MS));
  let dot: { x: number; y: number } | null = null;
  let finished = idx >= anim.segs.length;
  if (!finished) {
    const s = anim.segs[Math.max(0, idx)];
    const a = s ? pos(s.from) : null, b = s ? pos(s.to) : null;
    if (a && b) {
      const k = (t % SEG_MS) / SEG_MS;
      dot = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
  }
  const failPos = !anim.ok && finished ? pos(anim.failAt ?? anim.segs[anim.segs.length - 1]?.to ?? '') : null;
  const okPos = anim.ok && finished && anim.segs.length ? pos(anim.segs[anim.segs.length - 1].to) : null;
  return (
    <svg className="absolute overflow-visible pointer-events-none" style={{ left: -SVG_OFF, top: -SVG_OFF, width: SVG_OFF * 2, height: SVG_OFF * 2 }}>
      <g transform={`translate(${SVG_OFF},${SVG_OFF})`}>
        {dot && (
          <g transform={`translate(${dot.x},${dot.y})`}>
            <circle r={11} fill={anim.ok ? '#22c55e' : '#ef4444'} opacity={0.25} />
            <rect x={-7} y={-5} width={14} height={10} rx={2} fill={anim.ok ? '#22c55e' : idx === anim.segs.length - 1 ? '#ef4444' : '#eab308'} stroke="#052e16" />
            <path d="M-7 -5 L0 1 L7 -5" fill="none" stroke="#052e16" strokeWidth={1.2} />
          </g>
        )}
        {failPos && (
          <g transform={`translate(${failPos.x + 30},${failPos.y - 30})`}>
            <circle r={13} fill="#ef4444" />
            <path d="M-5 -5 L5 5 M5 -5 L-5 5" stroke="white" strokeWidth={2.5} strokeLinecap="round" />
          </g>
        )}
        {okPos && (
          <g transform={`translate(${okPos.x + 30},${okPos.y - 30})`}>
            <circle r={13} fill="#22c55e" />
            <path d="M-5 0 L-1 4 L6 -4" stroke="white" strokeWidth={2.5} fill="none" strokeLinecap="round" />
          </g>
        )}
      </g>
    </svg>
  );
}
