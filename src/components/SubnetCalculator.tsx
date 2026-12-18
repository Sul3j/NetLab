import { useState } from 'react';
import { Calculator, X } from 'lucide-react';
import { useStore } from '../store/store';
import { broadcastOf, ipClass, ipToStr, isPrivate, maskToPrefix, networkOf, parseIp, parseMask, toBinary } from '../engine/ip';
import { TextInput } from './ui';

export function SubnetCalculator() {
  const open = useStore((s) => s.calcOpen);
  const { setCalcOpen } = useStore.getState();
  const [input, setInput] = useState('192.168.1.10/24');
  const [maskIn, setMaskIn] = useState('');
  if (!open) return null;

  const [ipPart, prefixPart] = input.trim().split('/');
  const ip = parseIp(ipPart);
  const mask = parseMask(maskIn.trim() || (prefixPart !== undefined ? prefixPart : ''));
  const ok = ip !== null && mask !== null;
  const prefix = ok ? maskToPrefix(mask!)! : 0;

  let rows: Array<[string, string, string?]> = [];
  if (ok) {
    const net = networkOf(ip!, mask!);
    const bc = broadcastOf(ip!, mask!);
    const total = 2 ** (32 - prefix);
    const hosts = prefix >= 31 ? (prefix === 32 ? 1 : 2) : total - 2;
    const first = prefix >= 31 ? net : net + 1;
    const last = prefix >= 31 ? bc : bc - 1;
    rows = [
      ['Adres IP', ipToStr(ip!), toBinary(ip!)],
      ['Maska (dziesiętnie)', `${ipToStr(mask!)}  =  /${prefix}`, toBinary(mask!)],
      ['Maska odwrotna (wildcard)', ipToStr(~mask! >>> 0), toBinary(~mask! >>> 0)],
      ['Adres sieci', ipToStr(net), toBinary(net)],
      ['Adres rozgłoszeniowy', ipToStr(bc), toBinary(bc)],
      ['Pierwszy host', ipToStr(first >>> 0)],
      ['Ostatni host', ipToStr(last >>> 0)],
      ['Liczba hostów', hosts.toLocaleString('pl-PL'), `2^${32 - prefix} − 2`],
      ['Klasa / typ', `Klasa ${ipClass(ip!)} · ${isPrivate(ip!) ? 'adres prywatny (RFC 1918)' : 'adres publiczny'}`],
    ];
  }

  const bits = ok ? toBinary(ip!).replace(/\./g, '') : '';

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onPointerDown={() => setCalcOpen(false)}>
      <div className="w-[720px] max-w-full rounded-xl border border-slate-700 bg-slate-950 shadow-2xl" onPointerDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 p-4 border-b border-slate-800">
          <Calculator size={18} className="text-sky-400" />
          <span className="font-semibold flex-1">Kalkulator podsieci IPv4</span>
          <button type="button" onClick={() => setCalcOpen(false)} className="text-slate-400 hover:text-slate-200 cursor-pointer">
            <X size={18} />
          </button>
        </div>
        <div className="p-4 space-y-4">
          <div className="grid grid-cols-[1fr_14rem] gap-3">
            <label className="block">
              <span className="block text-[11px] uppercase tracking-wide text-slate-400 mb-1">Adres IP / CIDR</span>
              <TextInput value={input} onChange={setInput} mono placeholder="np. 10.0.5.130/26" />
            </label>
            <label className="block">
              <span className="block text-[11px] uppercase tracking-wide text-slate-400 mb-1">lub maska dziesiętna</span>
              <TextInput value={maskIn} onChange={setMaskIn} validate="mask" placeholder="255.255.255.192" />
            </label>
          </div>
          {!ok && <div className="text-sm text-rose-300">Wprowadź poprawny adres i prefiks, np. 172.16.10.5/20.</div>}
          {ok && (
            <>
              <div className="mono text-[13px] flex flex-wrap gap-px" title="Bity sieci (niebieskie) i hosta (zielone)">
                {bits.split('').map((b, k) => (
                  <span key={k} className={`w-4 text-center rounded-sm ${k < prefix ? 'bg-sky-900/70 text-sky-200' : 'bg-emerald-900/60 text-emerald-200'} ${k % 8 === 7 && k < 31 ? 'mr-2' : ''}`}>
                    {b}
                  </span>
                ))}
              </div>
              <div className="text-[11px] text-slate-500">
                <span className="text-sky-300">■</span> część sieciowa ({prefix} b) &nbsp; <span className="text-emerald-300">■</span> część hosta ({32 - prefix} b)
              </div>
              <table className="w-full text-sm">
                <tbody>
                  {rows.map(([k, v, b]) => (
                    <tr key={k} className="border-t border-slate-800/70">
                      <td className="py-1.5 pr-3 text-slate-400 whitespace-nowrap">{k}</td>
                      <td className="py-1.5 pr-3 mono text-slate-100">{v}</td>
                      <td className="py-1.5 mono text-[11px] text-slate-500">{b}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
