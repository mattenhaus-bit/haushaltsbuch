/**
 * Detailansicht hinter den Kacheln der Jahresübersicht: Jahr gegenüber Vorjahr –
 * Summen, vergleichbarer Zeitraum, Monat für Monat und die größten Veränderungen je Kategorie bzw. Posten.
 */
import { useMemo } from 'react';
import { rollupToMain, summarizeMonth, type MonthSummary } from '../lib/calc';
import { monthShort, monthsOfYear, type Month } from '../lib/dates';
import { euro, type Cents } from '../lib/money';
import type { AppData } from '../data';
import { StackedBars } from '../components/Charts';
import { Sheet } from '../components/ui';

export type YearKpi = 'income' | 'fix' | 'expenses' | 'save' | 'rate' | 'avg';

const TITLE: Record<YearKpi, string> = {
  income: 'Einnahmen', fix: 'Fixkosten', expenses: 'Ausgaben', save: 'Zurückgelegt', rate: 'Sparquote', avg: 'Ø Ausgaben pro Monat'
};
const COLOR: Record<YearKpi, string> = {
  income: 'var(--pos)', fix: 'var(--s-fix)', expenses: 'var(--s-exp)', save: 'var(--s-save)', rate: 'var(--s-save)', avg: 'var(--s-exp)'
};
/** Steigt der Wert, ist das gut? (für die Farbe der Veränderung) */
const GOOD_UP: Record<YearKpi, boolean> = { income: true, fix: false, expenses: false, save: true, rate: true, avg: false };

const sumv = (a: number[]) => a.reduce((x, y) => x + y, 0);
const fixOf = (s: MonthSummary) => s.bills - s.potRates;
const savedOf = (s: MonthSummary) => s.savedOrInvested + s.potRates - s.withdrawals;
/** Monat mit irgendeiner Buchung (auch nur Spar- oder Rücküberweisungen bzw. Topf-Ausgaben) */
export const hasData = (s: MonthSummary) => !!(s.income || s.expenses || s.bills || s.savedOrInvested || s.withdrawals || s.potFunded);
/** Monat mit Ausgabenbetrieb – Grundlage für „Ø pro Monat“, wie auf der Kachel */
const spendMonth = (s: MonthSummary) => !!(s.income || s.expenses || s.bills);
const pct = (num: number, den: number) => (den ? (num / den) * 100 : 0);
const fmtPct = (v: number) => `${v.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
const signed = (c: Cents) => `${c > 0 ? '+' : c < 0 ? '−' : '±'}${euro(Math.abs(c))}`;
const signedPct = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Pkt.`;

/** Monatswert einer Kennzahl (Sparquote in Prozent, sonst Cent) */
function monthValue(k: YearKpi, s: MonthSummary): number {
  switch (k) {
    case 'income': return s.income;
    case 'fix': return fixOf(s);
    case 'expenses': case 'avg': return s.expenses;
    case 'save': return savedOf(s);
    case 'rate': return pct(savedOf(s), s.income);
  }
}
/** Jahreswert über eine Auswahl von Monaten */
export function total(k: YearKpi, list: MonthSummary[]): number {
  if (k === 'rate') return pct(sumv(list.map(savedOf)), sumv(list.map((s) => s.income)));
  if (k === 'avg') { const n = list.filter(spendMonth).length; return n ? Math.round(sumv(list.map((s) => s.expenses)) / n) : 0; }
  return sumv(list.map((s) => monthValue(k, s)));
}

function Change({ k, cur, prev }: { k: YearKpi; cur: number; prev: number }) {
  if (!prev && k !== 'rate') return <span className="muted">–</span>;
  const diff = cur - prev;
  const good = diff === 0 ? undefined : (diff > 0) === GOOD_UP[k];
  const cls = good === undefined ? '' : good ? 'pos' : 'neg';
  if (k === 'rate') return <span className={cls}>{signedPct(diff)}</span>;
  const p = prev ? Math.round((diff / Math.abs(prev)) * 100) : null;
  return <span className={cls}>{signed(diff)}{p !== null && diff ? ` (${p > 0 ? '+' : ''}${p} %)` : ''}</span>;
}

export function YearKpiSheet({ d, kind, year, onClose }: { d: AppData; kind: YearKpi; year: number; onClose: () => void }) {
  const months = monthsOfYear(year), prevMonths = monthsOfYear(year - 1);
  const cur = useMemo(() => months.map((m) => summarizeMonth(m, d.txs, d.budgetAcc)), [d, year]); // eslint-disable-line react-hooks/exhaustive-deps
  const prev = useMemo(() => prevMonths.map((m) => summarizeMonth(m, d.txs, d.budgetAcc)), [d, year]); // eslint-disable-line react-hooks/exhaustive-deps
  const fmt = (v: number) => (kind === 'rate' ? fmtPct(v) : euro(Math.round(v)));

  const yCur = total(kind, cur), yPrev = total(kind, prev);
  // Vergleichbarer Zeitraum: nur Monate, die in beiden Jahren Daten haben
  const both = months.map((_, i) => i).filter((i) => hasData(cur[i]) && hasData(prev[i]));
  const cCur = total(kind, both.map((i) => cur[i])), cPrev = total(kind, both.map((i) => prev[i]));
  const prevHas = prev.some(hasData);
  const range = both.length ? (both.length === 1 ? monthShort(months[both[0]]) : `${monthShort(months[both[0]])}–${monthShort(months[both[both.length - 1]])}`) : '';
  const gaps = both.length !== cur.filter(hasData).length || both.length !== prev.filter(hasData).length;

  return (
    <Sheet title={`${TITLE[kind]} ${year} gegenüber ${year - 1}`} onClose={onClose}>
      <div className="kpihead">
        <div className="big num">{fmt(yCur)}</div>
        <div className="small muted">{TITLE[kind]} {year}{kind === 'avg' ? ` (über ${cur.filter(spendMonth).length} Monate)` : ''}</div>
        <div className="kpicmp">
          <span>{year - 1}: <b className="num">{prevHas ? fmt(yPrev) : '–'}</b></span>
          {prevHas && <span>Unterschied: <b className="num"><Change k={kind} cur={yCur} prev={yPrev} /></b></span>}
        </div>
      </div>

      {prevHas && both.length > 0 && (
        <div className="card flat">
          <h3>Fairer Vergleich <small>gleiche Monate: {range} ({both.length})</small></h3>
          <div className="kpigrid">
            <div><span className="small muted">{year}</span><b className="num">{fmt(cCur)}</b></div>
            <div><span className="small muted">{year - 1}</span><b className="num">{fmt(cPrev)}</b></div>
            <div style={{ gridColumn: '1 / -1' }}><span className="small muted">Veränderung</span><b className="num"><Change k={kind} cur={cCur} prev={cPrev} /></b></div>
          </div>
          {gaps && <p className="small muted" style={{ margin: '8px 0 0' }}>Nur Monate, für die es in beiden Jahren Buchungen gibt – fehlende oder noch nicht erfasste Monate verfälschen sonst den Jahresvergleich.</p>}
        </div>
      )}

      {kind !== 'rate' && (
        <div className="card flat">
          <h3>Monatsverlauf</h3>
          <StackedBars labels={months.map(monthShort)} stacks={[{ name: String(year), color: COLOR[kind], values: cur.map((s) => monthValue(kind, s)) }]}
            line={prevHas ? { name: String(year - 1), color: 'var(--muted)', values: prev.map((s) => monthValue(kind, s)) } : undefined} lineUntil={11} height={180} />
        </div>
      )}

      <div className="card flat tablewrap">
        <h3>Monat für Monat</h3>
        <table className="cmp">
          <thead><tr><th>Monat</th><th className="num">{year}</th>{prevHas && <><th className="num">{year - 1}</th><th className="num">Veränderung</th></>}</tr></thead>
          <tbody>
            {months.map((m, i) => {
              const a = monthValue(kind, cur[i]), b = monthValue(kind, prev[i]);
              if (!hasData(cur[i]) && !hasData(prev[i])) return null;
              return (
                <tr key={m}>
                  <td>{monthShort(m)}</td>
                  <td className="num">{hasData(cur[i]) ? fmt(a) : '–'}</td>
                  {prevHas && <>
                    <td className="num">{hasData(prev[i]) ? fmt(b) : '–'}</td>
                    <td className="num">{hasData(cur[i]) && hasData(prev[i]) ? <Change k={kind} cur={a} prev={b} /> : ''}</td>
                  </>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {prevHas
        ? <Breakdown d={d} kind={kind} months={months} prevMonths={prevMonths} cur={cur} prev={prev} year={year} />
        : <p className="small muted" style={{ margin: '0 2px 12px' }}>Für {year - 1} gibt es noch keine Buchungen – importiere das Vorjahr unter „Mehr → Excel-Import“, dann erscheint hier der Vergleich.</p>}
    </Sheet>
  );
}

/** Größte Veränderungen je Kategorie bzw. Posten (ganzes Jahr gegenüber Vorjahr) */
function Breakdown({ d, kind, months, prevMonths, cur, prev, year }: {
  d: AppData; kind: YearKpi; months: Month[]; prevMonths: Month[]; cur: MonthSummary[]; prev: MonthSummary[]; year: number;
}) {
  const rows = useMemo(() => {
    const collect = (ms: Month[], sums: MonthSummary[]): Map<string, Cents> => {
      const out = new Map<string, Cents>();
      const add = (k: string, v: Cents) => out.set(k, (out.get(k) ?? 0) + v);
      if (kind === 'expenses' || kind === 'avg') for (const s of sums) for (const [k, v] of rollupToMain(s.byCategory, d.categories)) add(k, v);
      if (kind === 'income' || kind === 'fix' || kind === 'save' || kind === 'rate') {
        const set = new Set(ms);
        for (const t of d.txs) {
          if (t.deleted || !set.has(t.month)) continue;
          if (kind === 'income' && t.kind === 'income' && t.accountId === d.budgetAcc) add(t.categoryId ?? '?', t.amount);
          if (kind === 'fix' && t.kind === 'bill' && !t.potId) add(`t:${t.text ?? '?'}`, t.amount);
          if ((kind === 'save' || kind === 'rate') && t.kind === 'bill' && t.potId) add('k:Rücklagen in Töpfe', t.amount);
          if ((kind === 'save' || kind === 'rate') && t.kind === 'transfer' && t.accountId === d.budgetAcc && t.toAccountId !== d.budgetAcc) add(`a:${t.toAccountId}`, t.amount);
          if ((kind === 'save' || kind === 'rate') && t.kind === 'transfer' && t.toAccountId === d.budgetAcc && t.accountId !== d.budgetAcc) add('k:Entnahmen', -t.amount);
        }
      }
      return out;
    };
    const a = collect(months, cur), b = collect(prevMonths, prev);
    return [...new Set([...a.keys(), ...b.keys()])]
      .map((k) => ({ k, now: a.get(k) ?? 0, before: b.get(k) ?? 0 }))
      .filter((r) => r.now !== r.before)
      .sort((x, y) => Math.abs(y.now - y.before) - Math.abs(x.now - x.before))
      .slice(0, 10);
  }, [d, kind, months, prevMonths, cur, prev]);
  if (!rows.length) return null;
  const label = (k: string) => {
    if (k.startsWith('t:') || k.startsWith('k:')) return k.slice(2);
    if (k.startsWith('a:')) return d.accounts.find((a) => a.id === k.slice(2))?.name ?? 'Konto';
    const c = d.catById.get(k);
    return c ? `${c.icon ?? ''} ${c.name}` : 'Ohne Kategorie';
  };
  const title = kind === 'fix' ? 'Größte Veränderungen je Posten' : kind === 'save' || kind === 'rate' ? 'Wohin zurückgelegt wurde' : 'Größte Veränderungen je Kategorie';
  return (
    <div className="card flat">
      <h3>{title} <small>{year} gegenüber {year - 1}</small></h3>
      {rows.map((r) => (
        <div className="row" key={r.k}>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="title">{label(r.k)}</div>
            <div className="sub num">{euro(r.before)} → {euro(r.now)}</div>
          </div>
          <b className="num"><Change k={kind === 'rate' || kind === 'avg' ? (kind === 'rate' ? 'save' : 'expenses') : kind} cur={r.now} prev={r.before} /></b>
        </div>
      ))}
    </div>
  );
}
