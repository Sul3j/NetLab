import { useEffect, useRef, useState } from 'react';
import { getModel, useStore } from '../store/store';
import { applyCliEffect, cliEffect, runCommand } from '../engine/cli';
import type { Device } from '../engine/types';

const BANNER = (name: string) => [`Symulowany wiersz poleceń — ${name}`, 'Wpisz "help", aby zobaczyć dostępne polecenia.', ''];

export function Terminal({ device }: { device: Device }) {
  const lines = useStore((s) => s.terminals[device.id]);
  const { termAppend, applyLearns, animate, log, track } = useStore.getState();
  const [input, setInput] = useState('');
  const [hist, setHist] = useState<string[]>([]);
  const [hIdx, setHIdx] = useState(-1);
  const end = useRef<HTMLDivElement>(null);
  const inp = useRef<HTMLInputElement>(null);
  const prompt = `C:\\Users\\${device.name}>`;

  useEffect(() => {
    if (!useStore.getState().terminals[device.id]) termAppend(device.id, BANNER(device.name));
  }, [device.id, lines, device.name, termAppend]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [lines]);

  const run = () => {
    const cmd = input;
    setInput('');
    setHIdx(-1);
    if (cmd.trim()) setHist((h) => [...h.filter((x) => x !== cmd), cmd].slice(-50));
    const eff = cliEffect(cmd);
    if (eff) useStore.getState().updateDevice(device.id, (d) => applyCliEffect(d, eff));
    const st = useStore.getState();
    const r = runCommand(getModel(st.project), device.id, cmd, st.inspector);
    let word = cmd.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    if (word === 'traceroute') word = 'tracert';
    if (word === 'ifconfig') word = 'ipconfig';
    if (word) {
      track(`cmd:${word}`);
      if (r.log?.ok) track(`cmd-ok:${word}`);
    }
    if (r.clear) {
      termAppend(device.id, [], true);
      return;
    }
    termAppend(device.id, [prompt + cmd, ...r.lines, '']);
    applyLearns(r.learns);
    if (r.anim && r.anim.segs.length + (r.anim.ok ? 0 : 1) > 0) animate(r.anim);
    if (r.log) log(r.log.ok ? 'ok' : 'error', r.log.text);
  };

  return (
    <div className="flex flex-col h-full min-h-[380px] rounded-lg border border-slate-800 bg-black/80 mono text-[12px] leading-snug" onClick={() => inp.current?.focus()}>
      <div className="flex-1 overflow-auto p-2.5 whitespace-pre text-slate-200">
        {(lines ?? []).map((l, i) => (
          <div key={i} className={l.startsWith('[Inspektor]') ? 'text-amber-300 whitespace-pre-wrap' : l.startsWith(prompt) ? 'text-sky-300' : ''}>
            {l || '\u00a0'}
          </div>
        ))}
        <div className="flex">
          <span className="text-sky-300">{prompt}</span>
          <input
            ref={inp}
            autoFocus
            value={input}
            spellCheck={false}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') run();
              else if (e.key === 'ArrowUp' && hist.length) {
                e.preventDefault();
                const i = hIdx < 0 ? hist.length - 1 : Math.max(0, hIdx - 1);
                setHIdx(i);
                setInput(hist[i]);
              } else if (e.key === 'ArrowDown' && hIdx >= 0) {
                e.preventDefault();
                const i = hIdx + 1;
                if (i >= hist.length) {
                  setHIdx(-1);
                  setInput('');
                } else {
                  setHIdx(i);
                  setInput(hist[i]);
                }
              }
            }}
            className="flex-1 bg-transparent outline-none text-slate-100 ml-1"
          />
        </div>
        <div ref={end} />
      </div>
      <div className="flex flex-wrap gap-1 p-1.5 border-t border-slate-800">
        {['ipconfig /all', 'ping ', 'tracert ', 'nslookup ', 'arp -a'].map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => {
              setInput(c);
              inp.current?.focus();
            }}
            className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] cursor-pointer"
          >
            {c.trim()}
          </button>
        ))}
      </div>
    </div>
  );
}
