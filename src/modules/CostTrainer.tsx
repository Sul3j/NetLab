// ===== Moduł 21 — kosztorys w mini-arkuszu kalkulacyjnym =====
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { create } from 'zustand';
import { ArrowDownToLine, ClipboardCheck, Dices, Eye, FunctionSquare, Percent, Redo2, Undo2 } from 'lucide-react';
import { Badge, Button, cx, Hint, Section } from '../components/ui';
import { autosaveDraft, newSeed, restoreDraft, rngFrom, scoreOf, useStats, type ModuleCheck } from './common';
import { addr, COLS, cycleAbs, evaluate, formatValue, generateCostTask, gradeCost, insertRef, isFormula, shiftFormula, solveCost, type Cell, type CellFormat, type CostTask, type Sheet } from './costing';
import { CheckList } from './LinuxTrainer';

interface CostState {
  seed: number;
  task: CostTask;
  sheet: Sheet;
  past: Sheet[];
  future: Sheet[];
  /** wstawiono rozwiązanie wzorcowe — wynik nie trafia do historii */
  revealed: boolean;
  result: ModuleCheck[] | null;
  set: (p: Partial<CostState>) => void;
}
const freshCost = (seed = newSeed()) => {
  const task = generateCostTask(rngFrom(seed));
  return { seed, task, sheet: structuredClone(task.sheet), past: [] as Sheet[], future: [] as Sheet[], revealed: false, result: null };
};
type CostDraft = Pick<CostState, 'seed' | 'sheet' | 'revealed'>;
const useCost = create<CostState>((set) => ({
  ...restoreDraft(
    'cost',
    (d: CostDraft) => {
      const f = freshCost(d.seed);
      return { ...f, sheet: { ...f.sheet, ...d.sheet }, revealed: d.revealed };
    },
    () => freshCost(),
  ),
  set: (p) => set(p),
}));
autosaveDraft('cost', useCost, ({ seed, sheet, revealed }): CostDraft => ({ seed, sheet, revealed }));

/** Zmiana arkusza z zapisem do historii cofania */
function change(sheet: Sheet) {
  const s = useCost.getState();
  s.set({ sheet, past: [...s.past, s.sheet].slice(-100), future: [], result: null });
}
function undo() {
  const s = useCost.getState();
  const prev = s.past[s.past.length - 1];
  if (prev) s.set({ sheet: prev, past: s.past.slice(0, -1), future: [s.sheet, ...s.future], result: null });
}
function redo() {
  const s = useCost.getState();
  const [n, ...rest] = s.future;
  if (n) s.set({ sheet: n, past: [...s.past, s.sheet], future: rest, result: null });
}

const WIDTH = [36, 290, 48, 110, 56, 110, 100, 120, 90, 70];

type Sel = { c: number; r: number };

export function CostTrainer() {
  const { seed, task, sheet, past, future, revealed, result, set } = useCost();
  const addRun = useStats((s) => s.addRun);
  const [sel, setSel] = useState<Sel>({ c: 5, r: task.rows[0] });
  const [anchor, setAnchor] = useState<Sel | null>(null);
  const [edit, setEditState] = useState<string | null>(null);
  // kopia w ref: zdarzenie blur przychodzi, zanim React odświeży stan
  const editNow = useRef<string | null>(null);
  const setEdit = (v: string | null) => {
    editNow.current = v;
    setEditState(v);
  };
  const clip = useRef<Array<{ dc: number; dr: number; c: number; r: number; cell: Cell }>>([]);
  const [showFormulas, setShowFormulas] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);
  const editRef = useRef<HTMLInputElement>(null);
  const rows = task.payRow + 2;
  const ev = useMemo(() => evaluate(sheet), [sheet]);
  const cur = addr(sel.c, sel.r);
  const curCell = sheet[cur];

  const range = (): Sel[] => {
    if (!anchor) return [sel];
    const out: Sel[] = [];
    for (let r = Math.min(anchor.r, sel.r); r <= Math.max(anchor.r, sel.r); r++) for (let c = Math.min(anchor.c, sel.c); c <= Math.max(anchor.c, sel.c); c++) out.push({ c, r });
    return out;
  };
  const inRange = (c: number, r: number) => range().some((x) => x.c === c && x.r === r);
  /** Komórki zablokowane: nagłówki i dane z cennika */
  const locked = (c: number, r: number) => r === 0 || (c <= 4 && task.rows.includes(r)) || (c === 1 && r > task.rows[task.rows.length - 1]) || (c >= 8 && r <= 1);

  const write = (a: string, raw: string) => {
    const s = useCost.getState().sheet;
    if ((s[a]?.raw ?? '') !== raw) change({ ...s, [a]: { raw, fmt: s[a]?.fmt ?? 'general' } });
  };
  const store = () => {
    const v = editNow.current;
    setEdit(null);
    if (v !== null && !locked(sel.c, sel.r)) write(cur, v);
  };
  const commit = (move: Sel | null) => {
    store();
    if (move) (setAnchor(null), setSel(move));
    gridRef.current?.focus();
  };
  /** Ustawia treść paska formuły i położenie kursora */
  const putEdit = (e: { text: string; caret: number }) => {
    setEdit(e.text);
    requestAnimationFrame(() => {
      editRef.current?.focus();
      editRef.current?.setSelectionRange(e.caret, e.caret);
    });
  };
  const copy = () => {
    const cells = range();
    const c0 = Math.min(...cells.map((x) => x.c)), r0 = Math.min(...cells.map((x) => x.r));
    clip.current = cells.map(({ c, r }) => ({ dc: c - c0, dr: r - r0, c, r, cell: sheet[addr(c, r)] ?? { raw: '', fmt: 'general' } }));
  };
  const paste = () => {
    if (!clip.current.length) return;
    const next = { ...sheet };
    const targets = range();
    // jedna skopiowana komórka wypełnia całe zaznaczenie, blok wkleja się od lewego górnego rogu
    const at = clip.current.length === 1 ? targets : [{ c: Math.min(...targets.map((x) => x.c)), r: Math.min(...targets.map((x) => x.r)) }];
    for (const t of at)
      for (const k of clip.current) {
        const c = t.c + k.dc, r = t.r + k.dr;
        if (c >= COLS.length || r >= rows || locked(c, r)) continue;
        next[addr(c, r)] = { raw: shiftFormula(k.cell.raw, r - k.r, c - k.c), fmt: k.cell.fmt };
      }
    change(next);
  };
  const shortcut = (e: KeyboardEvent) => {
    const f = { c: copy, v: paste, z: e.shiftKey ? redo : undo, y: redo, d: fillDown }[e.key.toLowerCase()];
    if (!f) return;
    e.preventDefault();
    f();
  };
  const setFmt = (fmt: CellFormat) => {
    const next = { ...sheet };
    for (const { c, r } of range()) {
      const a = addr(c, r);
      next[a] = { raw: next[a]?.raw ?? '', fmt };
    }
    change(next);
  };
  const fillDown = () => {
    const src = sheet[cur];
    if (!src?.raw) return;
    const last = task.rows[task.rows.length - 1];
    // cennik i nagłówki są chronione, a poniżej ostatniej pozycji nie ma czego wypełniać
    if (locked(sel.c, sel.r) || sel.r >= last) return;
    const next = { ...sheet };
    for (let r = sel.r + 1; r <= last; r++) if (!locked(sel.c, r)) next[addr(sel.c, r)] = { raw: shiftFormula(src.raw, r - sel.r, 0), fmt: src.fmt };
    change(next);
  };
  const move = (dc: number, dr: number, extend = false) => {
    const n = { c: Math.max(0, Math.min(COLS.length - 1, sel.c + dc)), r: Math.max(0, Math.min(rows - 1, sel.r + dr)) };
    if (extend) setAnchor(anchor ?? sel);
    else setAnchor(null);
    setSel(n);
  };

  const sc = result ? scoreOf(result) : null;

  return (
    <div className="mod-grid grid grid-cols-[1fr_360px] gap-4 h-full min-h-0 p-4">
      <div className="mod-work flex flex-col min-h-0 min-w-0 gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <Button size="sm" variant="ghost" onClick={undo} disabled={!past.length} title="Cofnij (Ctrl+Z)">
            <Undo2 size={13} />
          </Button>
          <Button size="sm" variant="ghost" onClick={redo} disabled={!future.length} title="Ponów (Ctrl+Y)">
            <Redo2 size={13} />
          </Button>
          <Button size="sm" onClick={() => setFmt('currency')} title="Format walutowy: 1 234,50 zł">
            zł Walutowy
          </Button>
          <Button size="sm" onClick={() => setFmt('percent')} title="Format procentowy">
            <Percent size={12} /> Procentowy
          </Button>
          <Button size="sm" onClick={() => setFmt('general')}>
            Ogólny
          </Button>
          <div className="w-px h-5 bg-slate-700 mx-1" />
          <Button size="sm" onClick={fillDown} title="Ctrl+D. Kopiuje formułę z zaznaczonej komórki w dół do ostatniej pozycji — adresy względne przesuwają się, bezwzględne ($) nie">
            <ArrowDownToLine size={12} /> Wypełnij w dół
          </Button>
          <Button size="sm" variant={showFormulas ? 'primary' : 'default'} onClick={() => setShowFormulas(!showFormulas)}>
            <FunctionSquare size={12} /> Pokaż formuły
          </Button>
          <span className="flex-1" />
          <Button size="sm" variant="ghost" onClick={() => confirm('Wstawić rozwiązanie wzorcowe? Twoje formuły zostaną zastąpione, a wynik tego kosztorysu nie trafi już do historii.') && (change(solveCost(task)), set({ revealed: true }))}>
            <Eye size={12} /> Rozwiązanie
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              if (!confirm('Wylosować nowy kosztorys?')) return;
              const f = freshCost();
              set(f);
              setSel({ c: 5, r: f.task.rows[0] });
              setAnchor(null);
            }}
          >
            <Dices size={12} /> Nowy
          </Button>
        </div>
        <div className="flex items-center gap-2 rounded border border-slate-700 bg-slate-950 px-2 py-1">
          <span className="mono text-xs text-slate-400 w-12">{anchor ? `${addr(Math.min(anchor.c, sel.c), Math.min(anchor.r, sel.r))}:${addr(Math.max(anchor.c, sel.c), Math.max(anchor.r, sel.r))}` : cur}</span>
          <span className="italic text-slate-500 text-sm">fx</span>
          <input
            ref={editRef}
            value={edit ?? curCell?.raw ?? ''}
            disabled={locked(sel.c, sel.r)}
            spellCheck={false}
            aria-label="Pasek formuły"
            onChange={(e) => setEdit(e.target.value)}
            onBlur={store}
            onKeyDown={(e) => {
              if (e.key === 'F4') {
                e.preventDefault();
                const n = cycleAbs(e.currentTarget.value, e.currentTarget.selectionStart ?? 0);
                if (n) putEdit(n);
              }
              if (e.key === 'Enter') commit({ c: sel.c, r: Math.min(rows - 1, sel.r + 1) });
              if (e.key === 'Escape') (setEdit(null), gridRef.current?.focus());
              if (e.key === 'Tab') (e.preventDefault(), commit({ c: Math.min(COLS.length - 1, sel.c + 1), r: sel.r }));
            }}
            className="flex-1 mono text-[13px] bg-transparent outline-none text-slate-100 disabled:text-slate-500"
          />
        </div>
        <div
          ref={gridRef}
          tabIndex={0}
          className="flex-1 min-h-0 overflow-auto rounded border border-slate-700 bg-white outline-none focus:ring-1 focus:ring-sky-600"
          onKeyDown={(e) => {
            if (edit !== null) return;
            const k = e.key;
            if (e.ctrlKey || e.metaKey) shortcut(e);
            else if (k.startsWith('Arrow')) {
              e.preventDefault();
              move(k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : 0, k === 'ArrowUp' ? -1 : k === 'ArrowDown' ? 1 : 0, e.shiftKey);
            } else if (k === 'Enter' || k === 'F2') {
              e.preventDefault();
              if (!locked(sel.c, sel.r)) (setEdit(curCell?.raw ?? ''), setTimeout(() => editRef.current?.focus(), 0));
            } else if (k === 'Delete' || k === 'Backspace') {
              e.preventDefault();
              const next = { ...sheet };
              for (const { c, r } of range()) if (!locked(c, r) && next[addr(c, r)]) next[addr(c, r)] = { ...next[addr(c, r)], raw: '' };
              change(next);
            } else if (k === 'Tab') {
              e.preventDefault();
              move(e.shiftKey ? -1 : 1, 0);
            } else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !locked(sel.c, sel.r)) {
              e.preventDefault();
              setEdit(k);
              setTimeout(() => editRef.current?.focus(), 0);
            }
          }}
        >
          <table className="border-collapse text-[12.5px] text-slate-900 select-none">
            <thead>
              <tr>
                <th className="sticky top-0 left-0 z-20 bg-slate-200 border border-slate-300 w-8" />
                {COLS.map((c, i) => (
                  <th key={c} style={{ minWidth: WIDTH[i] }} className={cx('sticky top-0 z-10 bg-slate-200 border border-slate-300 font-normal text-slate-600 text-xs', sel.c === i && 'bg-slate-300')}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: rows }, (_, r) => (
                <tr key={r}>
                  <td className={cx('sticky left-0 bg-slate-200 border border-slate-300 text-center text-xs text-slate-600', sel.r === r && 'bg-slate-300')}>{r + 1}</td>
                  {COLS.map((_, c) => {
                    const a = addr(c, r);
                    const cell = sheet[a];
                    const v = ev[a] ?? { value: null };
                    const shown = showFormulas && cell && isFormula(cell.raw) ? cell.raw : formatValue(v, cell?.fmt ?? 'general');
                    const isSel = sel.c === c && sel.r === r;
                    const numeric = typeof v.value === 'number' || v.error;
                    return (
                      <td
                        key={c}
                        onMouseDown={(e) => {
                          if (edit !== null && editRef.current && !isSel) {
                            // w trakcie pisania formuły kliknięcie wstawia adres komórki, jak w Excelu
                            const n = insertRef(edit, editRef.current.selectionStart ?? edit.length, a, e.shiftKey);
                            if (n) {
                              e.preventDefault();
                              putEdit(n);
                              return;
                            }
                          }
                          if (edit !== null) commit(null);
                          if (e.shiftKey) setAnchor(anchor ?? sel);
                          else setAnchor(null);
                          setSel({ c, r });
                        }}
                        onMouseEnter={(e) => {
                          if (e.buttons !== 1 || edit !== null) return;
                          setAnchor(anchor ?? sel);
                          setSel({ c, r });
                        }}
                        onDoubleClick={() => !locked(c, r) && (setEdit(cell?.raw ?? ''), setTimeout(() => editRef.current?.focus(), 0))}
                        className={cx(
                          'border border-slate-300 px-1.5 py-0.5 whitespace-nowrap overflow-hidden max-w-0',
                          r === 0 && 'font-semibold bg-slate-100',
                          (r === task.sumRow || r === task.payRow) && 'font-semibold',
                          locked(c, r) && r !== 0 && 'bg-slate-50',
                          inRange(c, r) && !isSel && 'bg-sky-100',
                          isSel && 'outline-2 outline-emerald-600 -outline-offset-2',
                          numeric && !showFormulas && 'text-right',
                          v.error && 'text-rose-600',
                          showFormulas && cell && isFormula(cell.raw) && 'mono text-[11.5px] text-sky-800',
                        )}
                        title={cell && isFormula(cell.raw) ? cell.raw : undefined}
                      >
                        {isSel && edit !== null ? <span className="mono text-[11.5px] text-sky-800">{edit}</span> : shown}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="text-[11px] text-slate-500">
          Wpisz formułę zaczynając od „=”, np. <code>=D2*E2</code>, <code>=F2*$J$1</code>, <code>=SUMA(F2:F6)</code>. W trakcie pisania formuły kliknij komórkę, aby wstawić jej adres (Shift+klik — zakres), <b>F4</b> — przełączanie „$”. Strzałki — ruch, Shift+strzałki lub przeciąganie — zaznaczenie, Enter/F2 — edycja, Delete — czyszczenie, Ctrl+C/V — kopiowanie, Ctrl+Z/Y — cofnij/ponów, Ctrl+D — wypełnij w dół. Funkcje: SUMA, ZAOKR, ŚREDNIA, MIN, MAX (argumenty rozdzielaj średnikiem).
        </div>
      </div>

      <div className="overflow-auto min-h-0 space-y-3">
        <Section title={<span className="flex items-center gap-2">Polecenia <Badge>{task.rows.length} pozycji</Badge></span>}>
          <ol className="list-decimal pl-5 space-y-1.5 text-xs text-slate-300">
            {task.text.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <Button
            variant="success"
            onClick={() => {
              const r = gradeCost(task, useCost.getState().sheet);
              set({ result: r });
              if (!revealed) addRun({ module: 'cost', key: `cost:${seed}`, title: `Kosztorys (${task.rows.length} pozycji)`, percent: scoreOf(r).percent });
            }}
          >
            <ClipboardCheck size={15} /> Sprawdź
          </Button>
        </Section>
        {result && sc && (
          <Section title={`Wynik: ${sc.score}/${sc.max} pkt (${sc.percent}%)`}>
            {revealed && <Hint tone="warn">Wstawiono rozwiązanie wzorcowe — ten wynik nie trafia do historii. Wylosuj nowy kosztorys, aby zaliczyć moduł.</Hint>}
            <CheckList checks={result} />
          </Section>
        )}
        <Hint>
          <b>Adres względny</b> (F2) przy kopiowaniu formuły w dół zmienia się na F3, F4… <b>Adres bezwzględny</b> ($J$1) zostaje bez zmian — dlatego stawkę VAT i rabat z jednej komórki adresuje się z „$”. Sprawdź to przyciskiem „Wypełnij w dół”.
        </Hint>
      </div>
    </div>
  );
}
