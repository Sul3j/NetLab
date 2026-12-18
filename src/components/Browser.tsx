import { useState } from 'react';
import { ArrowRightLeft, Globe } from 'lucide-react';
import { getModel, useStore } from '../store/store';
import type { HttpResult } from '../engine/network';
import type { Device } from '../engine/types';
import { ipToStr } from '../engine/ip';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function Browser({ device }: { device: Device }) {
  const [url, setUrl] = useState('http://');
  const [res, setRes] = useState<HttpResult | null>(null);
  const { applyLearns, animate, log, track } = useStore.getState();
  const inspector = useStore((s) => s.inspector);

  const go = () => {
    const r = getModel(useStore.getState().project).httpGet(device.id, url);
    setRes(r);
    if (r.ping) {
      applyLearns(r.ping.learns);
      animate({ segs: r.ping.segs, ok: r.ok, failAt: r.ping.failure?.atDevice });
    }
    if (r.ok) track('browser-ok');
    log(r.ok ? 'ok' : 'error', `${device.name}: HTTP GET ${url} → ${r.ok ? '200 OK' : r.error}`);
  };

  const page = res?.ok
    ? `<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:system-ui,sans-serif;margin:16px;color:#0f172a}</style></head><body>${res.body}</body></html>`
    : res
      ? `<!doctype html><html><head><meta charset="utf-8"></head><body style="font-family:system-ui;margin:24px;color:#334155"><h2 style="color:#be123c">Nie można wyświetlić strony</h2><p>${esc(res.error ?? '')}</p>${
          inspector && res.hints.length ? `<ul style="color:#92400e">${res.hints.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''
        }</body></html>`
      : `<!doctype html><html><body style="font-family:system-ui;margin:24px;color:#64748b"><p>Wpisz adres IP lub nazwę domeny (np. http://www.egzamin.local) i naciśnij Enter.</p></body></html>`;

  return (
    <div className="flex flex-col h-full min-h-[380px] rounded-lg border border-slate-800 overflow-hidden">
      <div className="flex items-center gap-1.5 p-1.5 bg-slate-800">
        <Globe size={15} className="text-slate-400 shrink-0" />
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && go()}
          spellCheck={false}
          className="flex-1 rounded bg-slate-900 border border-slate-700 px-2 py-1 text-sm mono outline-none focus:border-sky-500"
        />
        <button type="button" onClick={go} className="px-2 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs cursor-pointer flex items-center gap-1">
          <ArrowRightLeft size={13} /> Idź
        </button>
      </div>
      {res?.ok && (
        <div className="px-2 py-1 text-[11px] bg-slate-900 text-slate-400 border-b border-slate-800">
          {res.title} — {ipToStr(res.ip!)} — HTTP/1.1 200 OK
        </div>
      )}
      <iframe title="mini-przeglądarka" sandbox="" srcDoc={page} className="flex-1 bg-white w-full" />
    </div>
  );
}
