// ===== Moduł 20 — montaż podzespołów (wnętrze obudowy w SVG) i dobór kompatybilnych części =====
import { useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import { CircleCheck, CircleX, ClipboardCheck, Dices, Power, RotateCcw, Zap } from 'lucide-react';
import { Badge, Button, cx, Section, Tabs } from '../components/ui';
import { autosaveDraft, newSeed, restoreDraft, rngFrom, scoreOf, useStats, type ModuleCheck } from './common';
import { generateBuild, generateCompatQuiz, gradeBuild, postResult, remove, SLOT_LABEL, tryPlace, visibleSlots, type Build, type CompatQ, type Part, type PartKind, type PostResult, type SlotId } from './assembly';
import { CheckList } from './LinuxTrainer';

// ---------------------------------------------------------------- stan
interface AsmState {
  seed: number;
  build: Build;
  log: Array<{ ok: boolean; msg: string }>;
  result: ModuleCheck[] | null;
  power: PostResult | null;
  set: (p: Partial<AsmState>) => void;
}
const freshBuild = (seed = newSeed()) => ({ seed, build: generateBuild(rngFrom(seed)), log: [] as AsmState['log'], result: null, power: null });
type AsmDraft = { seed: number; placed: Build['placed']; mistakes: Build['mistakes']; log: AsmState['log'] };
const useAsm = create<AsmState>((set) => ({
  ...restoreDraft(
    'assembly',
    (d: AsmDraft) => {
      const f = freshBuild(d.seed);
      return { ...f, build: { ...f.build, placed: d.placed, mistakes: d.mistakes }, log: d.log };
    },
    () => freshBuild(),
  ),
  set: (p) => set(p),
}));
autosaveDraft('assembly', useAsm, ({ seed, build, log }): AsmDraft => ({ seed, placed: build.placed, mistakes: build.mistakes, log }));

// ---------------------------------------------------------------- geometria sceny (viewBox 0 0 1180 940)
type R = { x: number; y: number; w: number; h: number };
const SLOT: Record<SlotId, R> = {
  EPS8: { x: 64, y: 44, w: 92, h: 30 },
  CPU: { x: 250, y: 140, w: 170, h: 180 },
  COOLER: { x: 222, y: 116, w: 226, h: 228 },
  DIMM_A1: { x: 480, y: 92, w: 18, h: 360 },
  DIMM_A2: { x: 507, y: 92, w: 18, h: 360 },
  DIMM_B1: { x: 534, y: 92, w: 18, h: 360 },
  DIMM_B2: { x: 561, y: 92, w: 18, h: 360 },
  ATX24: { x: 610, y: 170, w: 42, h: 200 },
  M2_1: { x: 232, y: 380, w: 290, h: 30 },
  PCIE_X16: { x: 80, y: 470, w: 480, h: 28 },
  GPU_PWR: { x: 500, y: 458, w: 70, h: 26 },
  PCIE_X1: { x: 80, y: 560, w: 120, h: 20 },
  SATA1: { x: 600, y: 598, w: 52, h: 24 },
  SATA_PWR: { x: 736, y: 462, w: 44, h: 62 },
};

const KIND_TARGETS: Record<PartKind, SlotId[]> = {
  cpu: ['CPU'],
  cooler: ['COOLER'],
  ram: ['DIMM_A1', 'DIMM_A2', 'DIMM_B1', 'DIMM_B2'],
  m2: ['M2_1'],
  sata: ['SATA1'],
  gpu: ['PCIE_X16', 'PCIE_X1'],
  'cable-atx24': ['ATX24'],
  'cable-eps8': ['EPS8'],
  'cable-pcie8': ['GPU_PWR'],
  'cable-satapwr': ['SATA_PWR'],
  'cable-molex': [],
};

/** Zalecana kolejność montażu (jak w instrukcjach płyt głównych) */
const ORDER: Array<{ label: string; done: (b: Build) => boolean }> = [
  { label: 'Procesor w gnieździe', done: (b) => !!b.placed.CPU },
  { label: 'Chłodzenie z pastą', done: (b) => !!b.placed.COOLER },
  { label: 'Pamięć RAM (2 moduły)', done: (b) => ['DIMM_A1', 'DIMM_A2', 'DIMM_B1', 'DIMM_B2'].filter((s) => b.placed[s as SlotId]).length >= 2 },
  { label: 'Dysk M.2 NVMe', done: (b) => !!b.placed.M2_1 },
  { label: 'Karta graficzna', done: (b) => !!b.placed.PCIE_X16 || !!b.placed.PCIE_X1 },
  { label: 'Dysk SATA w klatce', done: (b) => !!b.placed.SATA1 },
  { label: 'Zasilanie ATX 24-pin', done: (b) => !!b.placed.ATX24 },
  { label: 'Zasilanie CPU 8-pin', done: (b) => !!b.placed.EPS8 },
  { label: 'Zasilanie karty PCIe', done: (b) => !!b.placed.GPU_PWR },
  { label: 'Zasilanie dysku SATA', done: (b) => !!b.placed.SATA_PWR },
];

// ---------------------------------------------------------------- grafiki części
function Fan({ cx: x, cy: y, r, spin, tone = '#1f2937' }: { cx: number; cy: number; r: number; spin: boolean; tone?: string }) {
  const blades = Array.from({ length: 7 }, (_, i) => i * (360 / 7));
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill="#0b0f16" stroke="#374151" strokeWidth={2} />
      <g className={spin ? 'asm-spin' : undefined}>
        {blades.map((a) => (
          <path
            key={a}
            transform={`rotate(${a} ${x} ${y})`}
            d={`M ${x} ${y - r * 0.18} C ${x + r * 0.35} ${y - r * 0.35}, ${x + r * 0.55} ${y - r * 0.8}, ${x + r * 0.12} ${y - r * 0.92} C ${x - r * 0.05} ${y - r * 0.6}, ${x - r * 0.1} ${y - r * 0.35}, ${x} ${y - r * 0.18} Z`}
            fill={tone}
            stroke="#4b5563"
            strokeWidth={1}
          />
        ))}
      </g>
      <circle cx={x} cy={y} r={r * 0.2} fill="#111827" stroke="#6b7280" />
      <circle cx={x} cy={y} r={r * 0.08} fill="#9ca3af" />
    </g>
  );
}

function CpuArt({ r, part }: { r: R; part: Part }) {
  const intel = part.name.startsWith('Intel');
  const pad = 14;
  return (
    <g className="asm-pop">
      <rect x={r.x + pad - 4} y={r.y + pad - 4} width={r.w - 2 * pad + 8} height={r.h - 2 * pad + 8} rx={4} fill="#14532d" />
      <rect x={r.x + pad} y={r.y + pad} width={r.w - 2 * pad} height={r.h - 2 * pad} rx={6} fill="url(#ihs)" stroke="#64748b" />
      <text x={r.x + r.w / 2} y={r.y + r.h / 2 - 12} textAnchor="middle" fontSize={15} fontWeight={700} fill="#334155" letterSpacing={2}>
        {intel ? 'INTEL' : 'AMD'}
      </text>
      <text x={r.x + r.w / 2} y={r.y + r.h / 2 + 8} textAnchor="middle" fontSize={10} fill="#475569">
        {part.name.replace(/^(Intel|AMD)\s+/, '')}
      </text>
      <text x={r.x + r.w / 2} y={r.y + r.h / 2 + 24} textAnchor="middle" fontSize={8} fill="#64748b" className="mono">
        {part.socket}
      </text>
      <path d={`M ${r.x + pad + 4} ${r.y + r.h - pad - 4} l 12 0 l -12 -12 z`} fill="#eab308" />
    </g>
  );
}

function CoolerArt({ r, spin }: { r: R; spin: boolean }) {
  const cxm = r.x + r.w / 2, cym = r.y + r.h / 2;
  return (
    <g className="asm-pop">
      <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={14} fill="url(#fins)" stroke="#475569" strokeWidth={2} />
      {[0, 1, 2, 3].map((i) => (
        <circle key={i} cx={r.x + 40 + i * 48} cy={r.y + 12} r={7} fill="url(#copper)" stroke="#7c2d12" />
      ))}
      <Fan cx={cxm} cy={cym + 6} r={92} spin={spin} />
      <text x={cxm} y={cym + 10} textAnchor="middle" fontSize={8} fill="#9ca3af" letterSpacing={1}>
        120 mm PWM
      </text>
    </g>
  );
}

function DimmArt({ r, mem, rgb }: { r: R; mem?: string; rgb: boolean }) {
  return (
    <g className="asm-pop">
      <rect x={r.x - 3} y={r.y + 6} width={r.w + 6} height={r.h - 12} rx={3} fill="url(#dimm)" stroke="#0f172a" />
      <rect x={r.x - 3} y={r.y + 6} width={5} height={r.h - 12} className={rgb ? 'asm-rgb' : undefined} fill={rgb ? '#a855f7' : '#334155'} />
      {Array.from({ length: 8 }, (_, i) => (
        <rect key={i} x={r.x + 6} y={r.y + 24 + i * 40} width={r.w - 6} height={24} rx={1} fill="#020617" opacity={0.55} />
      ))}
      <text x={r.x + r.w / 2 + 1} y={r.y + r.h / 2} transform={`rotate(-90 ${r.x + r.w / 2 + 1} ${r.y + r.h / 2})`} textAnchor="middle" fontSize={9} fill="#e2e8f0" fontWeight={700} letterSpacing={2}>
        {mem}
      </text>
    </g>
  );
}

function M2Art({ r }: { r: R }) {
  return (
    <g className="asm-pop">
      <rect x={r.x} y={r.y + 3} width={r.w - 14} height={r.h - 6} rx={3} fill="#052e16" stroke="#166534" />
      <rect x={r.x + 30} y={r.y + 7} width={70} height={r.h - 14} rx={2} fill="#111827" />
      <rect x={r.x + 110} y={r.y + 7} width={70} height={r.h - 14} rx={2} fill="#111827" />
      <rect x={r.x + 190} y={r.y + 7} width={52} height={r.h - 14} rx={2} fill="#e5e7eb" />
      <text x={r.x + 216} y={r.y + r.h / 2 + 3} textAnchor="middle" fontSize={7} fill="#111827" fontWeight={700}>
        NVMe 1TB
      </text>
      {Array.from({ length: 12 }, (_, i) => (
        <rect key={i} x={r.x + 2 + i * 2} y={r.y + 6} width={1} height={r.h - 12} fill="#eab308" />
      ))}
    </g>
  );
}

function GpuArt({ spin }: { spin: boolean }) {
  const x = 62, y = 440, w = 520, h = 150;
  return (
    <g className="asm-pop">
      <rect x={x} y={y + 6} width={w} height={h} rx={12} fill="url(#gpu)" stroke="#475569" strokeWidth={2} />
      <path d={`M ${x + 14} ${y + 20} L ${x + w - 14} ${y + 20}`} stroke="#64748b" strokeWidth={2} />
      <path d={`M ${x + 14} ${y + h - 6} L ${x + w - 14} ${y + h - 6}`} stroke="#0ea5e9" strokeWidth={3} className={spin ? 'asm-pulse' : undefined} opacity={0.8} />
      <Fan cx={x + 145} cy={y + 82} r={58} spin={spin} tone="#27303f" />
      <Fan cx={x + 335} cy={y + 82} r={58} spin={spin} tone="#27303f" />
      <text x={x + w - 60} y={y + 88} textAnchor="middle" fontSize={11} fill="#cbd5e1" fontWeight={700} letterSpacing={2}>
        8 GB
      </text>
      <text x={x + w - 60} y={y + 104} textAnchor="middle" fontSize={7} fill="#94a3b8" letterSpacing={1}>
        PCIe 4.0 x16
      </text>
      <rect x={x - 10} y={y + 10} width={12} height={h - 6} fill="#94a3b8" />
    </g>
  );
}

function HddArt({ spin }: { spin: boolean }) {
  const x = 780, y = 440, w = 300, h = 170;
  return (
    <g className="asm-pop">
      <rect x={x} y={y} width={w} height={h} rx={8} fill="url(#hdd)" stroke="#64748b" strokeWidth={2} />
      <circle cx={x + 200} cy={y + 85} r={62} fill="none" stroke="#94a3b8" strokeOpacity={0.5} />
      <circle cx={x + 200} cy={y + 85} r={10} fill="#94a3b8" className={spin ? 'asm-spin-slow' : undefined} />
      <rect x={x + 20} y={y + 22} width={110} height={126} rx={4} fill="#f8fafc" />
      <text x={x + 75} y={y + 50} textAnchor="middle" fontSize={12} fill="#0f172a" fontWeight={700}>
        HDD 2 TB
      </text>
      <text x={x + 75} y={y + 68} textAnchor="middle" fontSize={8} fill="#334155">
        SATA III 6 Gb/s
      </text>
      <text x={x + 75} y={y + 82} textAnchor="middle" fontSize={8} fill="#334155">
        7200 RPM · 3,5"
      </text>
      <rect x={x + 30} y={y + 98} width={90} height={18} fill="#0f172a" />
      {Array.from({ length: 22 }, (_, i) => (
        <rect key={i} x={x + 32 + i * 4} y={y + 100} width={i % 3 ? 1 : 2} height={14} fill="#f8fafc" />
      ))}
      {/* złącza od strony płyty */}
      <rect x={x - 6} y={y + 26} width={8} height={52} rx={1} fill="#111827" />
      <rect x={x - 6} y={y + 96} width={8} height={22} rx={1} fill="#111827" />
    </g>
  );
}

/** Przewód zasilacza w oplocie */
function Cable({ d, w, color = '#111827' }: { d: string; w: number; color?: string }) {
  return (
    <g className="asm-pop" style={{ transformOrigin: 'center' }}>
      <path d={d} stroke="#000" strokeOpacity={0.45} strokeWidth={w + 6} fill="none" strokeLinecap="round" transform="translate(3 4)" />
      <path d={d} stroke={color} strokeWidth={w} fill="none" strokeLinecap="round" />
      <path d={d} stroke="#475569" strokeWidth={w} fill="none" strokeLinecap="round" strokeDasharray="2 5" opacity={0.7} />
    </g>
  );
}

// ---------------------------------------------------------------- miniatury do zasobnika
function Thumb({ kind }: { kind: PartKind }) {
  const common = { width: 56, height: 40, viewBox: '0 0 56 40' };
  switch (kind) {
    case 'cpu':
      return (
        <svg {...common}>
          <rect x={10} y={2} width={36} height={36} rx={3} fill="#14532d" />
          <rect x={14} y={6} width={28} height={28} rx={3} fill="url(#ihs-t)" />
          <path d="M 15 33 l 6 0 l -6 -6 z" fill="#eab308" />
          <defs>
            <linearGradient id="ihs-t" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#e2e8f0" />
              <stop offset="1" stopColor="#94a3b8" />
            </linearGradient>
          </defs>
        </svg>
      );
    case 'cooler':
      return (
        <svg {...common}>
          <rect x={8} y={1} width={40} height={38} rx={5} fill="#334155" />
          <circle cx={28} cy={21} r={15} fill="#0b0f16" />
          {[0, 72, 144, 216, 288].map((a) => (
            <path key={a} transform={`rotate(${a} 28 21)`} d="M 28 18 C 33 14, 34 9, 30 7 C 28 11, 27 14, 28 18 Z" fill="#475569" />
          ))}
        </svg>
      );
    case 'ram':
      return (
        <svg {...common}>
          <rect x={2} y={12} width={52} height={16} rx={2} fill="#1e293b" stroke="#0f172a" />
          <rect x={2} y={12} width={52} height={3} fill="#a855f7" />
          {[6, 18, 30, 42].map((x) => (
            <rect key={x} x={x} y={18} width={8} height={7} fill="#020617" />
          ))}
          <rect x={26} y={26} width={2} height={3} fill="#0f172a" />
        </svg>
      );
    case 'm2':
      return (
        <svg {...common}>
          <rect x={2} y={14} width={52} height={12} rx={2} fill="#052e16" />
          <rect x={10} y={16} width={14} height={8} fill="#111827" />
          <rect x={28} y={16} width={16} height={8} fill="#e5e7eb" />
        </svg>
      );
    case 'sata':
      return (
        <svg {...common}>
          <rect x={6} y={4} width={44} height={32} rx={3} fill="#cbd5e1" />
          <circle cx={36} cy={20} r={10} fill="none" stroke="#64748b" />
          <rect x={10} y={8} width={16} height={24} rx={1} fill="#f8fafc" />
        </svg>
      );
    case 'gpu':
      return (
        <svg {...common}>
          <rect x={2} y={8} width={52} height={24} rx={3} fill="#1f2937" stroke="#475569" />
          <circle cx={17} cy={20} r={9} fill="#0b0f16" stroke="#475569" />
          <circle cx={37} cy={20} r={9} fill="#0b0f16" stroke="#475569" />
          <rect x={6} y={30} width={44} height={2} fill="#0ea5e9" />
        </svg>
      );
    default: {
      const pins = kind === 'cable-atx24' ? 12 : kind === 'cable-satapwr' ? 1 : kind === 'cable-molex' ? 2 : 4;
      const rows = kind === 'cable-satapwr' || kind === 'cable-molex' ? 1 : 2;
      return (
        <svg {...common}>
          <path d="M 2 20 C 14 6, 22 34, 30 20" stroke="#111827" strokeWidth={6} fill="none" strokeLinecap="round" />
          <rect x={28} y={10} width={26} height={20} rx={2} fill={kind === 'cable-molex' ? '#f8fafc' : '#0f172a'} stroke="#475569" />
          {kind === 'cable-satapwr' ? (
            <rect x={31} y={17} width={20} height={4} fill="#475569" />
          ) : (
            Array.from({ length: pins * rows }, (_, i) => <rect key={i} x={30 + (i % pins) * (22 / pins)} y={rows === 2 ? (i < pins ? 13 : 21) : 17} width={Math.max(1.5, 22 / pins - 1.5)} height={5} fill="#facc15" opacity={0.75} />)
          )}
        </svg>
      );
    }
  }
}

// ---------------------------------------------------------------- płyta główna (statyczny rysunek)
function BoardArt({ build, led }: { build: Build; led: PostResult['led'] | undefined }) {
  const b = build.board;
  return (
    <g>
      {/* PCB */}
      <rect x={50} y={40} width={620} height={780} rx={10} fill="url(#pcb)" stroke="#1e293b" strokeWidth={2} />
      <g opacity={0.18} stroke="#38bdf8" strokeWidth={1} fill="none">
        {Array.from({ length: 14 }, (_, i) => (
          <path key={i} d={`M ${80 + i * 38} 820 L ${80 + i * 38} ${700 - (i % 4) * 30} L ${110 + i * 34} ${640 - (i % 3) * 40}`} />
        ))}
        {Array.from({ length: 8 }, (_, i) => (
          <path key={`h${i}`} d={`M 440 ${120 + i * 40} L 470 ${110 + i * 40} L 600 ${110 + i * 40}`} />
        ))}
      </g>
      {/* otwory montażowe */}
      {[
        [66, 56],
        [654, 56],
        [66, 400],
        [654, 400],
        [66, 804],
        [654, 804],
        [400, 56],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={6} fill="#0b1220" stroke="#a3a3a3" strokeWidth={2} />
      ))}
      {/* osłona I/O i radiatory VRM */}
      <rect x={52} y={80} width={86} height={260} rx={6} fill="url(#plastic)" stroke="#334155" />
      {Array.from({ length: 10 }, (_, i) => (
        <rect key={i} x={62} y={96 + i * 23} width={66} height={4} rx={2} fill="#0b1220" />
      ))}
      <text x={95} y={330} transform="rotate(-90 95 330)" fontSize={12} fill="#64748b" letterSpacing={4} fontWeight={700}>
        {b.vendor.toUpperCase()}
      </text>
      <rect x={160} y={70} width={300} height={44} rx={6} fill="url(#alu)" stroke="#475569" />
      {Array.from({ length: 18 }, (_, i) => (
        <rect key={i} x={168 + i * 16} y={76} width={6} height={32} rx={1} fill="#334155" opacity={0.6} />
      ))}
      <rect x={150} y={124} width={46} height={210} rx={6} fill="url(#alu)" stroke="#475569" />
      {Array.from({ length: 12 }, (_, i) => (
        <rect key={i} x={156} y={130 + i * 17} width={34} height={6} rx={1} fill="#334155" opacity={0.6} />
      ))}
      {/* EPS 8-pin */}
      <rect x={SLOT.EPS8.x + 8} y={SLOT.EPS8.y + 4} width={76} height={22} rx={2} fill="#0b0f16" stroke="#334155" />
      {Array.from({ length: 8 }, (_, i) => (
        <rect key={i} x={SLOT.EPS8.x + 13 + (i % 4) * 18} y={SLOT.EPS8.y + 7 + Math.floor(i / 4) * 9} width={12} height={7} rx={1} fill="#1f2937" />
      ))}
      <text x={SLOT.EPS8.x + 46} y={SLOT.EPS8.y + 40} textAnchor="middle" fontSize={8} fill="#94a3b8">
        CPU_PWR1
      </text>
      {/* gniazdo procesora */}
      <rect x={SLOT.CPU.x} y={SLOT.CPU.y} width={SLOT.CPU.w} height={SLOT.CPU.h} rx={6} fill="#cbd5e1" stroke="#94a3b8" strokeWidth={2} />
      <rect x={SLOT.CPU.x + 12} y={SLOT.CPU.y + 12} width={SLOT.CPU.w - 24} height={SLOT.CPU.h - 24} rx={3} fill="#1f2937" />
      <rect x={SLOT.CPU.x + 18} y={SLOT.CPU.y + 18} width={SLOT.CPU.w - 36} height={SLOT.CPU.h - 36} fill="url(#pins)" />
      <path d={`M ${SLOT.CPU.x + SLOT.CPU.w + 4} ${SLOT.CPU.y + 10} l 0 ${SLOT.CPU.h - 20} l 10 0`} stroke="#e2e8f0" strokeWidth={4} fill="none" strokeLinecap="round" />
      <text x={SLOT.CPU.x + SLOT.CPU.w / 2} y={SLOT.CPU.y + SLOT.CPU.h + 16} textAnchor="middle" fontSize={9} fill="#94a3b8" letterSpacing={1}>
        SOCKET {b.socket}
      </text>
      {/* sloty DIMM */}
      {(['DIMM_A1', 'DIMM_A2', 'DIMM_B1', 'DIMM_B2'] as SlotId[]).map((s, i) => {
        const r = SLOT[s];
        return (
          <g key={s}>
            <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={3} fill={i % 2 ? '#1e293b' : '#334155'} stroke="#0f172a" />
            <rect x={r.x + 6} y={r.y + 14} width={r.w - 12} height={r.h - 28} rx={1} fill="#0b0f16" />
            <rect x={r.x - 2} y={r.y - 8} width={r.w + 4} height={10} rx={2} fill="#64748b" />
            <rect x={r.x - 2} y={r.y + r.h - 2} width={r.w + 4} height={10} rx={2} fill="#64748b" />
            <text x={r.x + r.w / 2} y={r.y + r.h + 22} textAnchor="middle" fontSize={8} fill="#94a3b8">
              {s.replace('DIMM_', '')}
            </text>
          </g>
        );
      })}
      <text x={530} y={84} textAnchor="middle" fontSize={9} fill="#94a3b8" letterSpacing={1}>
        {b.mem} DIMM
      </text>
      {/* ATX 24-pin */}
      <rect x={SLOT.ATX24.x + 6} y={SLOT.ATX24.y} width={30} height={SLOT.ATX24.h} rx={3} fill="#0b0f16" stroke="#334155" />
      {Array.from({ length: 24 }, (_, i) => (
        <rect key={i} x={SLOT.ATX24.x + 9 + (i % 2) * 13} y={SLOT.ATX24.y + 5 + Math.floor(i / 2) * 16} width={11} height={12} rx={1} fill="#1f2937" />
      ))}
      <text x={SLOT.ATX24.x + 21} y={SLOT.ATX24.y + SLOT.ATX24.h + 14} textAnchor="middle" fontSize={8} fill="#94a3b8">
        ATX_PWR
      </text>
      {/* diody diagnostyczne */}
      {(['CPU', 'DRAM', 'VGA', 'BOOT'] as const).map((l, i) => (
        <g key={l}>
          <circle cx={600} cy={402 + i * 14} r={4} fill={led === l ? '#ef4444' : '#3f1d1d'} className={led === l ? 'asm-pulse' : undefined} />
          <text x={610} y={405 + i * 14} fontSize={8} fill="#94a3b8">
            {l}
          </text>
        </g>
      ))}
      {/* M.2 */}
      <rect x={SLOT.M2_1.x} y={SLOT.M2_1.y + 6} width={20} height={SLOT.M2_1.h - 12} rx={2} fill="#0b0f16" />
      <circle cx={SLOT.M2_1.x + SLOT.M2_1.w - 6} cy={SLOT.M2_1.y + SLOT.M2_1.h / 2} r={6} fill="#a3a3a3" stroke="#525252" />
      <path d={`M ${SLOT.M2_1.x + 24} ${SLOT.M2_1.y + SLOT.M2_1.h / 2} L ${SLOT.M2_1.x + SLOT.M2_1.w - 16} ${SLOT.M2_1.y + SLOT.M2_1.h / 2}`} stroke="#475569" strokeDasharray="4 4" />
      <text x={SLOT.M2_1.x + SLOT.M2_1.w / 2} y={SLOT.M2_1.y - 4} textAnchor="middle" fontSize={8} fill="#94a3b8">
        M2_1 (PCIe 4.0 x4) · 2242/2260/2280
      </text>
      {/* PCIe */}
      <rect x={SLOT.PCIE_X16.x} y={SLOT.PCIE_X16.y} width={SLOT.PCIE_X16.w} height={SLOT.PCIE_X16.h} rx={3} fill="url(#steel)" stroke="#94a3b8" />
      <rect x={SLOT.PCIE_X16.x + 6} y={SLOT.PCIE_X16.y + 9} width={SLOT.PCIE_X16.w - 12} height={10} rx={1} fill="#0b0f16" />
      <rect x={SLOT.PCIE_X16.x + 120} y={SLOT.PCIE_X16.y + 9} width={4} height={10} fill="#64748b" />
      <text x={SLOT.PCIE_X16.x} y={SLOT.PCIE_X16.y - 4} fontSize={8} fill="#94a3b8">
        PCIEX16_1
      </text>
      <rect x={SLOT.PCIE_X1.x} y={SLOT.PCIE_X1.y} width={SLOT.PCIE_X1.w} height={SLOT.PCIE_X1.h} rx={3} fill="#1e293b" stroke="#334155" />
      <rect x={SLOT.PCIE_X1.x + 6} y={SLOT.PCIE_X1.y + 6} width={SLOT.PCIE_X1.w - 12} height={8} rx={1} fill="#0b0f16" />
      <text x={SLOT.PCIE_X1.x} y={SLOT.PCIE_X1.y - 4} fontSize={8} fill="#94a3b8">
        PCIEX1_1
      </text>
      <rect x={80} y={660} width={480} height={22} rx={3} fill="#1e293b" stroke="#334155" />
      <rect x={86} y={667} width={468} height={8} rx={1} fill="#0b0f16" />
      <text x={80} y={656} fontSize={8} fill="#64748b">
        PCIEX16_2 (x4)
      </text>
      {/* chipset, bateria, SATA, złącza panelu */}
      <rect x={390} y={575} width={150} height={70} rx={8} fill="url(#alu)" stroke="#475569" />
      <text x={465} y={615} textAnchor="middle" fontSize={11} fill="#334155" fontWeight={700} letterSpacing={1}>
        {b.chipset}
      </text>
      <circle cx={300} cy={620} r={26} fill="url(#coin)" stroke="#94a3b8" />
      <text x={300} y={623} textAnchor="middle" fontSize={8} fill="#334155" fontWeight={700}>
        CR2032
      </text>
      {[0, 1, 2, 3].map((i) => (
        <g key={i}>
          <rect x={SLOT.SATA1.x + 4} y={SLOT.SATA1.y + i * 30 + 2} width={44} height={20} rx={2} fill="#0b0f16" stroke="#334155" />
          <rect x={SLOT.SATA1.x + 10} y={SLOT.SATA1.y + i * 30 + 9} width={32} height={6} fill="#1f2937" />
          <text x={SLOT.SATA1.x - 4} y={SLOT.SATA1.y + i * 30 + 15} textAnchor="end" fontSize={7} fill="#94a3b8">
            SATA{i + 1}
          </text>
        </g>
      ))}
      <rect x={520} y={780} width={80} height={20} rx={2} fill="#0b0f16" />
      <text x={560} y={812} textAnchor="middle" fontSize={7} fill="#94a3b8">
        F_PANEL
      </text>
      <rect x={400} y={780} width={70} height={20} rx={2} fill="#0b0f16" />
      <text x={435} y={812} textAnchor="middle" fontSize={7} fill="#94a3b8">
        USB3_1
      </text>
      <rect x={80} y={780} width={60} height={20} rx={2} fill="#0b0f16" />
      <text x={110} y={812} textAnchor="middle" fontSize={7} fill="#94a3b8">
        HD_AUDIO
      </text>
      <text x={250} y={740} fontSize={22} fontWeight={800} fill="#334155" opacity={0.55} letterSpacing={3}>
        {b.model}
      </text>
      <text x={250} y={758} fontSize={9} fill="#475569" letterSpacing={2}>
        {b.formFactor} · {b.chipset} · {b.mem}
      </text>
    </g>
  );
}

function CaseArt({ psuOn }: { psuOn: boolean }) {
  return (
    <g>
      <rect x={8} y={8} width={1164} height={924} rx={18} fill="url(#case)" stroke="#1e293b" strokeWidth={3} />
      <g opacity={0.25}>
        {Array.from({ length: 40 }, (_, i) => (
          <circle key={i} cx={28 + (i % 20) * 8} cy={i < 20 ? 886 : 896} r={2} fill="#020617" />
        ))}
      </g>
      {/* klatka na dyski */}
      <rect x={730} y={410} width={400} height={230} rx={10} fill="#0b1220" stroke="#334155" strokeDasharray="6 6" />
      <text x={1120} y={430} textAnchor="end" fontSize={10} fill="#475569" letterSpacing={1}>
        KLATKA 3,5"
      </text>
      {/* zasilacz */}
      <rect x={730} y={710} width={400} height={200} rx={12} fill="url(#psu)" stroke="#334155" strokeWidth={2} />
      <circle cx={1010} cy={810} r={74} fill="#020617" stroke="#334155" strokeWidth={2} />
      {Array.from({ length: 7 }, (_, i) => (
        <circle key={i} cx={1010} cy={810} r={14 + i * 9} fill="none" stroke="#334155" strokeWidth={1.5} />
      ))}
      <rect x={760} y={760} width={130} height={60} rx={4} fill="#111827" stroke="#334155" />
      <text x={825} y={786} textAnchor="middle" fontSize={16} fill="#e2e8f0" fontWeight={800}>
        650 W
      </text>
      <text x={825} y={806} textAnchor="middle" fontSize={8} fill="#facc15" letterSpacing={1}>
        80 PLUS GOLD
      </text>
      <circle cx={760} cy={880} r={5} fill={psuOn ? '#22c55e' : '#14532d'} className={psuOn ? 'asm-pulse' : undefined} />
      <text x={772} y={883} fontSize={8} fill="#64748b">
        PSU
      </text>
      <rect x={740} y={718} width={70} height={14} rx={3} fill="#0b0f16" />
    </g>
  );
}

function Defs() {
  return (
    <defs>
      <linearGradient id="case" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#0f172a" />
        <stop offset="1" stopColor="#020617" />
      </linearGradient>
      <linearGradient id="pcb" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#1a2332" />
        <stop offset="0.6" stopColor="#111a27" />
        <stop offset="1" stopColor="#0c131d" />
      </linearGradient>
      <linearGradient id="alu" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#cbd5e1" />
        <stop offset="1" stopColor="#64748b" />
      </linearGradient>
      <linearGradient id="steel" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#e2e8f0" />
        <stop offset="1" stopColor="#94a3b8" />
      </linearGradient>
      <linearGradient id="plastic" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#1e293b" />
        <stop offset="1" stopColor="#334155" />
      </linearGradient>
      <linearGradient id="ihs" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#f1f5f9" />
        <stop offset="0.5" stopColor="#cbd5e1" />
        <stop offset="1" stopColor="#94a3b8" />
      </linearGradient>
      <linearGradient id="fins" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#475569" />
        <stop offset="0.5" stopColor="#94a3b8" />
        <stop offset="1" stopColor="#475569" />
      </linearGradient>
      <radialGradient id="copper">
        <stop offset="0" stopColor="#fdba74" />
        <stop offset="1" stopColor="#c2410c" />
      </radialGradient>
      <linearGradient id="dimm" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#334155" />
        <stop offset="0.5" stopColor="#1e293b" />
        <stop offset="1" stopColor="#0f172a" />
      </linearGradient>
      <linearGradient id="gpu" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#334155" />
        <stop offset="1" stopColor="#111827" />
      </linearGradient>
      <linearGradient id="hdd" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#e2e8f0" />
        <stop offset="1" stopColor="#94a3b8" />
      </linearGradient>
      <linearGradient id="psu" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#1f2937" />
        <stop offset="1" stopColor="#0b0f16" />
      </linearGradient>
      <radialGradient id="coin">
        <stop offset="0" stopColor="#f1f5f9" />
        <stop offset="1" stopColor="#94a3b8" />
      </radialGradient>
      <pattern id="pins" width="6" height="6" patternUnits="userSpaceOnUse">
        <rect width="6" height="6" fill="#1f2937" />
        <circle cx="3" cy="3" r="1.2" fill="#d4a017" />
      </pattern>
      <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="6" result="b" />
        <feMerge>
          <feMergeNode in="b" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
    </defs>
  );
}

// ---------------------------------------------------------------- scena montażu
function BuildTab() {
  const { seed, build, log, result, power, set } = useAsm();
  const addRun = useStats((s) => s.addRun);
  const [picked, setPicked] = useState<string | null>(null);
  const [dragKind, setDragKind] = useState<PartKind | null>(null);
  const [over, setOver] = useState<SlotId | null>(null);
  const [flash, setFlash] = useState<{ slot: SlotId; ok: boolean; n: number } | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; msg: string; n: number } | null>(null);
  const placedIds = new Set(Object.values(build.placed));
  const tray = build.parts.filter((p) => !placedIds.has(p.id));
  const part = (id?: string) => build.parts.find((p) => p.id === id);
  const activeKind = dragKind ?? part(picked ?? undefined)?.kind ?? null;
  const targets = useMemo(() => new Set(activeKind ? KIND_TARGETS[activeKind].filter((s) => !build.placed[s]) : []), [activeKind, build]);
  const done = ORDER.filter((o) => o.done(build)).length;
  const on = !!power;
  const spin = !!power?.fans;

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const place = (id: string, slot: SlotId) => {
    const b = structuredClone(build);
    const r = tryPlace(b, id, slot);
    set({ build: b, log: [r, ...log].slice(0, 40), result: null, power: null });
    setPicked(null);
    setDragKind(null);
    const n = Date.now();
    setFlash({ slot, ok: r.ok, n });
    setToast({ ok: r.ok, msg: r.msg, n });
  };
  const unplace = (slot: SlotId) => {
    const b = structuredClone(build);
    const name = part(b.placed[slot])?.name;
    remove(b, slot);
    set({ build: b, log: [{ ok: true, msg: `Zdemontowano: ${name}` }, ...log].slice(0, 40), result: null, power: null });
  };

  const P = build.placed;
  const ramSlots = (['DIMM_A1', 'DIMM_A2', 'DIMM_B1', 'DIMM_B2'] as SlotId[]).filter((s) => P[s]);
  const sc = result ? scoreOf(result) : null;

  return (
    <div className="mod-grid grid grid-cols-[230px_1fr_290px] 2xl:grid-cols-[250px_1fr_330px] gap-4 h-full min-h-0 p-4">
      {/* zasobnik części */}
      <div className="overflow-auto min-h-0 space-y-2 pr-1">
        <div className="flex items-center justify-between">
          <span className="text-xs uppercase tracking-wide text-slate-500 font-semibold">Części na stole ({tray.length})</span>
        </div>
        {tray.map((p) => (
          <div
            key={p.id}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('text/plain', p.id);
              e.dataTransfer.effectAllowed = 'move';
              setDragKind(p.kind);
              setPicked(p.id);
            }}
            onDragEnd={() => (setDragKind(null), setOver(null))}
            onClick={() => setPicked(picked === p.id ? null : p.id)}
            className={cx(
              'group flex gap-2.5 items-center rounded-xl border p-2 cursor-grab active:cursor-grabbing transition-all bg-gradient-to-br from-slate-900 to-slate-950 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-sky-950/50',
              picked === p.id ? 'border-sky-400 ring-2 ring-sky-500/40' : 'border-slate-800 hover:border-slate-600',
            )}
          >
            <div className="shrink-0 rounded-lg bg-slate-800/60 p-1">
              <Thumb kind={p.kind} />
            </div>
            <div className="min-w-0">
              <div className="text-[12px] text-slate-100 font-medium leading-tight">{p.name}</div>
              <div className="text-[11px] text-slate-400 leading-tight mt-0.5">{p.desc}</div>
            </div>
          </div>
        ))}
        {!tray.length && <div className="text-xs text-emerald-400">Stół pusty — wszystko zamontowane.</div>}
        <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-2.5 text-[11px] text-slate-400 leading-relaxed">
          Przeciągnij część do obudowy — pasujące gniazda zaczną pulsować. Możesz też kliknąć część, a potem gniazdo. Kliknięcie zamontowanej części ją wyjmuje. Uwaga: nie wszystkie części pasują do tej płyty.
        </div>
      </div>

      {/* scena */}
      <div className="mod-work min-h-0 flex flex-col gap-2">
        <div className="flex items-center gap-2 text-xs flex-wrap">
          <Badge color="sky">
            {build.board.vendor} {build.board.model}
          </Badge>
          <Badge>{build.board.socket}</Badge>
          <Badge>{build.board.mem}</Badge>
          <Badge>{build.board.formFactor}</Badge>
          <div className="flex-1 flex items-center gap-2 min-w-40">
            <div className="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all duration-500" style={{ width: `${(done / ORDER.length) * 100}%` }} />
            </div>
            <span className="text-slate-400 mono">
              {done}/{ORDER.length}
            </span>
          </div>
          <Button size="sm" variant={on ? 'danger' : 'success'} onClick={() => set({ power: on ? null : postResult(build) })} title="Naciśnij przycisk zasilania obudowy">
            <Power size={13} /> {on ? 'Wyłącz' : 'Włącz zasilanie'}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => confirm('Rozpocząć montaż od nowa z inną płytą?') && (set(freshBuild()), setPicked(null))}
          >
            <Dices size={13} /> Inna płyta
          </Button>
        </div>

        <div className="relative flex-1 min-h-[420px] rounded-2xl border border-slate-800 bg-slate-950 overflow-hidden shadow-inner">
          <svg viewBox="0 0 1180 940" className="w-full h-full" preserveAspectRatio="xMidYMid meet">
            <Defs />
            <CaseArt psuOn={on} />
            <BoardArt build={build} led={power?.led} />

            {/* zamontowane części (kolejność warstw jak w realnej obudowie) */}
            {P.CPU && <CpuArt r={SLOT.CPU} part={part(P.CPU)!} />}
            {P.M2_1 && <M2Art r={SLOT.M2_1} />}
            {ramSlots.map((s) => (
              <DimmArt key={s} r={SLOT[s]} mem={part(P[s])?.mem} rgb={spin && !!power?.boots} />
            ))}
            {P.COOLER && <CoolerArt r={SLOT.COOLER} spin={spin} />}
            {P.SATA1 && (
              <>
                <HddArt spin={spin && !!P.SATA_PWR} />
                <path d="M 776 548 C 720 548, 700 612, 652 610" stroke="#dc2626" strokeWidth={7} fill="none" strokeLinecap="round" className="asm-pop" />
              </>
            )}
            {P.PCIE_X16 && <GpuArt spin={spin && !!P.GPU_PWR} />}
            {P.PCIE_X1 && (
              <g transform="translate(0 90)">
                <GpuArt spin={spin && !!P.GPU_PWR} />
              </g>
            )}
            {P.ATX24 && <Cable d="M 770 712 C 770 520, 720 270, 652 270" w={24} />}
            {P.EPS8 && <Cable d="M 750 712 C 700 420, 720 24, 420 24 S 130 22, 110 46" w={11} />}
            {P.GPU_PWR && <Cable d={`M 800 712 C 790 600, 650 ${P.PCIE_X1 ? 540 : 450}, 535 ${P.PCIE_X1 ? 560 : 470}`} w={11} />}
            {P.SATA_PWR && <Cable d="M 840 712 C 860 660, 700 560, 758 496" w={7} color="#1f2937" />}

            {/* gniazda — strefy upuszczania */}
            {visibleSlots(build).map((slot) => {
              let r = SLOT[slot];
              if (slot === 'GPU_PWR' && P.PCIE_X1) r = { ...r, y: r.y + 90 };
              const inside = part(P[slot]);
              const isTarget = targets.has(slot);
              const isOver = over === slot;
              return (
                <g key={slot}>
                  {isTarget && <rect x={r.x - 6} y={r.y - 6} width={r.w + 12} height={r.h + 12} rx={8} fill="none" stroke="#38bdf8" strokeWidth={3} className="asm-pulse" filter="url(#glow)" />}
                  {isOver && <rect x={r.x - 4} y={r.y - 4} width={r.w + 8} height={r.h + 8} rx={6} fill="#38bdf8" opacity={0.25} />}
                  {flash?.slot === slot && (
                    <rect key={flash.n} x={r.x - 8} y={r.y - 8} width={r.w + 16} height={r.h + 16} rx={10} fill={flash.ok ? '#22c55e' : '#ef4444'} className={flash.ok ? 'asm-flash-ok' : 'asm-flash-bad'} filter="url(#glow)" />
                  )}
                  <rect
                    x={r.x}
                    y={r.y}
                    width={r.w}
                    height={r.h}
                    rx={4}
                    fill="transparent"
                    style={{ cursor: inside || picked ? 'pointer' : 'default' }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (over !== slot) setOver(slot);
                    }}
                    onDragLeave={() => setOver(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setOver(null);
                      const id = e.dataTransfer.getData('text/plain');
                      if (id) place(id, slot);
                    }}
                    onClick={() => {
                      if (inside) unplace(slot);
                      else if (picked) place(picked, slot);
                      // strefa chłodzenia przykrywa gniazdo — bez chłodzenia kliknięcie wyjmuje procesor
                      else if (slot === 'COOLER' && P.CPU) unplace('CPU');
                    }}
                  >
                    <title>{inside ? `${SLOT_LABEL[slot]}: ${inside.name} (kliknij, aby wyjąć)` : SLOT_LABEL[slot]}</title>
                  </rect>
                </g>
              );
            })}
            {flash && !flash.ok && (
              <g key={`x${flash.n}`} className="asm-shake">
                <circle cx={SLOT[flash.slot].x + SLOT[flash.slot].w / 2} cy={SLOT[flash.slot].y + SLOT[flash.slot].h / 2} r={22} fill="#ef4444" opacity={0.9} />
                <path
                  d={`M ${SLOT[flash.slot].x + SLOT[flash.slot].w / 2 - 9} ${SLOT[flash.slot].y + SLOT[flash.slot].h / 2 - 9} l 18 18 m 0 -18 l -18 18`}
                  stroke="#fff"
                  strokeWidth={4}
                  strokeLinecap="round"
                />
              </g>
            )}
          </svg>

          {toast && (
            <div
              key={toast.n}
              className={cx(
                'asm-toast absolute top-3 left-1/2 max-w-[80%] rounded-xl border px-4 py-2 text-sm shadow-2xl backdrop-blur flex items-start gap-2',
                toast.ok ? 'border-emerald-700 bg-emerald-950/85 text-emerald-100' : 'border-rose-700 bg-rose-950/90 text-rose-100',
              )}
            >
              {toast.ok ? <CircleCheck size={16} className="shrink-0 mt-0.5" /> : <CircleX size={16} className="shrink-0 mt-0.5" />}
              {toast.msg}
            </div>
          )}

          {power && <PostScreen p={power} onClose={() => set({ power: null })} />}
        </div>
      </div>

      {/* panel boczny */}
      <div className="overflow-auto min-h-0 space-y-3">
        <Section title="Kolejność montażu">
          <ol className="space-y-1">
            {ORDER.map((o, i) => {
              const ok = o.done(build);
              const next = !ok && ORDER.slice(0, i).every((x) => x.done(build));
              return (
                <li key={o.label} className={cx('flex items-center gap-2 text-xs rounded-md px-2 py-1 transition-colors', ok ? 'text-emerald-300' : next ? 'bg-sky-950/60 text-sky-200 border border-sky-800' : 'text-slate-500')}>
                  <span className={cx('w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0', ok ? 'bg-emerald-600 text-white' : next ? 'bg-sky-600 text-white' : 'bg-slate-800')}>{ok ? '✓' : i + 1}</span>
                  {o.label}
                </li>
              );
            })}
          </ol>
          <Button
            variant="success"
            onClick={() => {
              const r = gradeBuild(build);
              set({ result: r });
              addRun({ module: 'asm', key: `asm:${seed}`, title: `Montaż: ${build.board.model}`, percent: scoreOf(r).percent });
            }}
          >
            <ClipboardCheck size={15} /> Sprawdź montaż
          </Button>
        </Section>
        {result && sc && (
          <Section title={`Wynik: ${sc.score}/${sc.max} pkt (${sc.percent}%)`}>
            <CheckList checks={result} />
          </Section>
        )}
        <Section
          title="Dziennik"
          right={
            log.length ? (
              <Button size="sm" variant="ghost" onClick={() => set({ log: [] })}>
                <RotateCcw size={11} />
              </Button>
            ) : undefined
          }
        >
          {!log.length && <div className="text-xs text-slate-500">Brak operacji.</div>}
          <ul className="space-y-1 text-xs">
            {log.map((l, i) => (
              <li key={i} className={cx('flex gap-1.5', l.ok ? 'text-slate-300' : 'text-rose-300')}>
                {l.ok ? <CircleCheck size={13} className="text-emerald-400 shrink-0 mt-px" /> : <CircleX size={13} className="shrink-0 mt-px" />}
                {l.msg}
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  );
}

/** „Monitor” z wynikiem próby uruchomienia */
function PostScreen({ p, onClose }: { p: PostResult; onClose: () => void }) {
  return (
    <div className="asm-screen absolute right-4 bottom-4 w-[min(440px,60%)] rounded-xl border-4 border-slate-700 bg-black shadow-2xl shadow-black/70">
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-slate-800 text-[11px] text-slate-400">
        <Zap size={12} className={p.boots ? 'text-emerald-400' : 'text-amber-400'} />
        <span className="flex-1">Monitor</span>
        <button type="button" onClick={onClose} className="cursor-pointer hover:text-slate-200">
          ✕
        </button>
      </div>
      {p.boots ? (
        <div className="p-4 mono text-[12px] leading-relaxed text-slate-200 bg-gradient-to-b from-[#0b1f3a] to-black">
          <div className="text-sky-300 font-bold">UEFI BIOS — POST</div>
          <div className="text-emerald-400 mb-2">{p.title}</div>
          {p.lines.map((l) => (
            <div key={l}>{l}</div>
          ))}
          {p.warnings.map((w) => (
            <div key={w} className="text-amber-300 mt-1">
              ⚠ {w}
            </div>
          ))}
          {!p.warnings.length && <div className="text-slate-400 mt-2">Press DEL to enter SETUP</div>}
        </div>
      ) : (
        <div className="p-4 text-[12px] leading-relaxed bg-black">
          <div className="text-rose-400 font-semibold">{p.title}</div>
          {p.led && <div className="text-rose-300 mt-1 mono">Dioda diagnostyczna: {p.led}</div>}
          {p.lines.map((l) => (
            <div key={l} className="text-slate-300 mt-1">
              {l}
            </div>
          ))}
          {!p.fans && <div className="text-slate-500 mt-2 mono">(brak sygnału)</div>}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- quiz
function QuizTab() {
  const [qs, setQs] = useState<CompatQ[]>(() => generateCompatQuiz(rngFrom(newSeed())));
  const [ans, setAns] = useState<Record<string, number>>({});
  const record = useStats((s) => s.record);
  const addRun = useStats((s) => s.addRun);
  const done = qs.every((q) => ans[q.id] !== undefined);
  const good = qs.filter((q) => ans[q.id] === q.answer).length;
  return (
    <div className="p-4 overflow-auto h-full max-w-3xl space-y-3">
      <div className="flex items-center gap-2">
        <span className="text-sm text-slate-300 flex-1">Dobór kompatybilnych części i zasady montażu</span>
        {done && <Badge color={good === qs.length ? 'green' : 'amber'}>{good}/{qs.length}</Badge>}
        <Button size="sm" variant="ghost" onClick={() => (setQs(generateCompatQuiz(rngFrom(newSeed()))), setAns({}))}>
          <Dices size={13} /> Nowy zestaw
        </Button>
      </div>
      {qs.map((q, n) => {
        const a = ans[q.id];
        return (
          <div key={q.id} className="rounded-xl border border-slate-800 bg-slate-900/50 p-3 space-y-2">
            <div className="text-sm text-slate-100">
              {n + 1}. {q.text}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {q.options.map((o, i) => (
                <button
                  key={o}
                  type="button"
                  disabled={a !== undefined}
                  onClick={() => {
                    const next = { ...ans, [q.id]: i };
                    setAns(next);
                    record(`asm:${q.id}`, i === q.answer);
                    if (qs.every((x) => next[x.id] !== undefined)) addRun({ module: 'asm', task: 'asm:czesci', title: 'Dobór części (quiz)', percent: Math.round((qs.filter((x) => next[x.id] === x.answer).length / qs.length) * 100) });
                  }}
                  className={cx(
                    'text-left text-xs rounded-lg border px-2 py-1.5 cursor-pointer disabled:cursor-default transition-colors',
                    a === undefined ? 'border-slate-700 hover:border-sky-600 hover:bg-slate-800/50' : i === q.answer ? 'border-emerald-500 bg-emerald-950/50 text-emerald-200' : i === a ? 'border-rose-500 bg-rose-950/50 text-rose-200' : 'border-slate-800 text-slate-500',
                  )}
                >
                  {String.fromCharCode(65 + i)}. {o}
                </button>
              ))}
            </div>
            {a !== undefined && <div className={cx('text-xs', a === q.answer ? 'text-emerald-300' : 'text-amber-300')}>{q.explain}</div>}
          </div>
        );
      })}
    </div>
  );
}

export function AssemblyTrainer() {
  const [tab, setTab] = useState<'build' | 'quiz'>('build');
  return (
    <div className="flex flex-col h-full">
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'build', label: 'Montaż w obudowie' },
          { id: 'quiz', label: 'Dobór części (quiz)' },
        ]}
      />
      <div className="flex-1 min-h-0">{tab === 'build' ? <BuildTab /> : <QuizTab />}</div>
    </div>
  );
}
