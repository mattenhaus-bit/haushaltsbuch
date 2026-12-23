import { useMemo, useState } from 'react';
import type { Transaction } from '../db/schema';
import { overviewShows, planSuggestion, potPlan, potStatus, rollupToMain, summarizeMonth, type MonthSummary } from '../lib/calc';
import { potTxId } from '../lib/recurring';
import { addMonths, currentMonth, daysInMonth, dayLabel, monthLabel, monthShort, today, type Month } from '../lib/dates';
import { euro, euroShort, type Cents } from '../lib/money';
import { catColor, catIcon, catLabel, catTint, txShop, txTitle, type AppData } from '../data';
import { CumulativeArea, PlanActualBars, PotRing, Ring, Spark } from '../components/Charts';
import { MonthStrip } from '../components/Header';
import { pressable } from '../components/ui';
import type { EntryPreset } from '../App';
import { setSetting } from '../db/actions';
import { KpiSheet, type KpiKind } from './KpiSheet';

/** Topf-Ampel: Farbe immer zusammen mit Symbol und Text (nicht nur Farbe) */
const POT_LEVEL = {
  full: { color: 'var(--pot-full)', icon: '✓', text: 'voll' },
  ok: { color: 'var(--pos)', icon: '●', text: 'im Plan' },
  warn: { color: 'var(--warn)', icon: '▲', text: 'knapp' },
  low: { color: 'var(--neg)', icon: '!', text: 'hinter Plan' }
} as const;
import { PotSheet } from './PotSheet';
import type { Pot } from '../db/schema';

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

/** Veränderung zum Vormonat in Euro, z. B. „▼ 258 € zu Okt“ (Details beim Antippen der Kachel) */
function Delta({ cur, prev, goodWhenUp, prevLabel }: { cur: Cents; prev: Cents; goodWhenUp: boolean; prevLabel: string }) {
  if (!prev) return <div className="d">kein Wert im {prevLabel}</div>;
  const diff = cur - prev;
  const p = Math.round((diff / Math.abs(prev)) * 100);
  const up = diff > 0;
  const cls = diff === 0 ? '' : up === goodWhenUp ? (up ? 'up-good' : 'down-good') : up ? 'up-bad' : 'down-bad';
  if (diff === 0) return <div className="d">= wie im {prevLabel}</div>;
  return <div className={`d ${cls}`} title={`${up ? '+' : '−'}${Math.abs(p)} % zum ${prevLabel}`}>{up ? '▲' : '▼'} {euroShort(Math.abs(diff))} zu {prevLabel}</div>;
}

export function Overview({ d, month, setMonth, openEntry, go, onEdit }: {
  d: AppData; month: Month; setMonth: (m: Month) => void; openEntry: (p: EntryPreset) => void; go: (s: 'bills' | 'more' | 'tx') => void; onEdit: (t: Transaction) => void;
}) {
  const s = useMemo(() => summarizeMonth(month, d.txs, d.budgetAcc), [month, d]);
  const [kpi, setKpi] = useState<KpiKind | null>(null);
  const [potEdit, setPotEdit] = useState<Pot | null>(null);
  const pl = monthShort(addMonths(month, -1));
  // die teuersten Einzelausgaben des Monats (ohne Fixkosten und ohne Excel-Abgleichsbuchungen)
  const topExpenses = useMemo(() => d.txs
    .filter((t) => !t.deleted && t.kind === 'expense' && t.month === month && t.amount > 0 && !/^abgleich/i.test(t.text ?? ''))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 6), [d.txs, month]);
  const hist = useMemo(() => Array.from({ length: 6 }, (_, i) => summarizeMonth(addMonths(month, i - 5), d.txs, d.budgetAcc)), [month, d]);
  const prev = hist[4];
  const last3 = hist.slice(2, 5).filter((h) => h.income || h.expenses || h.bills);
  const avg = (f: (h: MonthSummary) => number) => (last3.length ? Math.round(last3.reduce((a, h) => a + f(h), 0) / last3.length) : 0);

  const mains = useMemo(() => rollupToMain(s.byCategory, d.categories), [s, d.categories]);
  const plan = useMemo(() => planSuggestion(month, d.txs, d.categories, d.budgetAcc), [month, d]);
  const planTotal = [...plan.values()].reduce((a, b) => a + b, 0);
  const catRows = useMemo(() => {
    const ids = new Set([...mains.keys(), ...plan.keys()]);
    return [...ids].map((id) => ({ id, actual: mains.get(id) ?? 0, plan: plan.get(id) ?? 0 })).sort((a, b) => b.actual - a.actual || b.plan - a.plan);
  }, [mains, plan]);

  const tagesgeld = d.accounts.find((a) => a.kind === 'tagesgeld');
  const depot = d.accounts.find((a) => a.kind === 'depot');
  const pots = d.pots.filter((p) => !p.archived).map((p) => potStatus(p, d.txs));
  const potsTotal = pots.reduce((a, p) => a + p.balance, 0);

  // Verlauf im Monat (kumulierte flexible Ausgaben je Tag)
  const cumul = (m: Month) => {
    const n = daysInMonth(m);
    const per = new Array(n).fill(0);
    for (const t of d.txs) if (t.kind === 'expense' && t.month === m && t.accountId === d.budgetAcc) per[Math.min(n, Number(t.date.slice(8, 10))) - 1] += t.amount;
    for (let i = 1; i < n; i++) per[i] += per[i - 1];
    return per;
  };
  const days = daysInMonth(month);
  const cm = currentMonth();
  const todayIdx = month === cm ? Number(today().slice(8, 10)) - 1 : month < cm ? days - 1 : -1;

  const bills = d.txs.filter((t) => t.kind === 'bill' && t.month === month).sort((a, b) => (a.paid === b.paid ? (a.date < b.date ? -1 : 1) : a.paid ? 1 : -1));
  const recent = d.txs.filter((t) => t.month === month && t.kind !== 'bill').sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 6);

  const fix = s.bills - s.potRates;
  const base = s.income + s.withdrawals;
  const segs = [
    { label: 'Fixkosten', value: fix, color: 'var(--s-fix)' },
    { label: 'Ausgaben', value: s.expenses, color: 'var(--s-exp)' },
    { label: 'Gespart / investiert', value: s.savedOrInvested, color: 'var(--s-save)' },
    { label: 'Rücklagen (Töpfe)', value: s.potRates, color: 'var(--s-pot)' }
  ];
  const saveRate = s.income ? Math.round(((s.savedOrInvested + s.potRates - s.withdrawals) / s.income) * 1000) / 10 : 0;
  const isPastOrNow = month <= cm;

  // Karten erscheinen erst, wenn es etwas zu zeigen gibt (neue Nutzer sehen sonst lauter leere Flächen)
  const show = overviewShows(month, d.txs);
  const touches = (id?: string) => !!id && d.txs.some((t) => t.kind === 'transfer' && (t.toAccountId === id || t.accountId === id));
  const usesDepot = touches(depot?.id);
  const usesSavings = pots.length > 0 || !!tagesgeld?.floor || touches(tagesgeld?.id);
  const segShown = [show.fix, show.expenses, show.transfers, show.pots];

  return (
    <>
      <div className="pagehead">
        <div><h1>{monthLabel(month)}</h1><div className="sub">Dein Monat auf einen Blick</div></div>
      </div>
      <MonthStrip month={month} onChange={setMonth} />
      <FirstSteps d={d} openEntry={openEntry} go={go} />

      <div className="cols c32">
        <div className="stack">
          {/* Monatsring */}
          <section className="hero" aria-label="Monatsbudget">
            <div className="top"><span>Monatsbudget</span><span>{pct(base - Math.max(0, s.available), base)} % verplant</span></div>
            <div className="body">
              <div className="ringc">
                <Ring segs={segs} total={Math.max(base, segs.reduce((a, x) => a + x.value, 0))} size={170} stroke={18} />
                <div className="center">
                  <span className="lbl">{Math.abs(s.available) < 100 ? 'Ausgeglichen' : s.available > 0 ? 'Verfügbar' : 'Fehlbetrag'}</span>
                  <span className="val num" style={{ color: s.available <= -100 ? '#ff9c9c' : undefined }}>{Math.abs(s.available) < 10000 ? euro(s.available) : euroShort(s.available)}</span>
                  <span className="of num">von {euroShort(base)}</span>
                </div>
              </div>
              <div className="legend">
                <div className="li"><span /><span>Einnahmen{s.withdrawals > 0 ? ' + Entnahmen' : ''}</span><span className="v num">{euro(base)}</span></div>
                {segs.filter((_, k) => segShown[k]).map((x) => (
                  <div className="li" key={x.label}><span className="dot" style={{ background: x.color }} /><span>{x.label}</span><span className="v num">−{euro(x.value)}</span></div>
                ))}
                <div className="li rest"><span /><span>{s.available >= 0 ? 'Bleibt übrig' : 'Fehlt noch'}</span><span className="v num">{euro(s.available)}</span></div>
              </div>
            </div>
            <div className="actions">
              {s.available <= -100 && usesSavings && tagesgeld && d.budgetAcc && (
                <button className="hbtn primary" onClick={() => openEntry({ mode: 'transfer', from: tagesgeld.id, to: d.budgetAcc, amount: -s.available, text: `Ausgleich ${monthLabel(month)}` })}>Aus Tagesgeld ausgleichen</button>
              )}
              {s.available >= 100 && usesDepot && depot && d.budgetAcc && isPastOrNow && s.income > 0 && (
                <button className="hbtn primary" onClick={() => openEntry({ mode: 'transfer', from: d.budgetAcc, to: depot.id, amount: s.available, text: `Investieren ${monthLabel(month)}` })}>{euroShort(s.available)} investieren</button>
              )}
              {s.billsOpen > 0 && <button className="hbtn" onClick={() => go('bills')}>{euroShort(s.billsOpen)} Fixkosten offen</button>}
              <button className="hbtn" onClick={() => openEntry({ mode: 'expense' })}>Ausgabe eintragen</button>
            </div>
          </section>

          {(show.income || show.expenses || show.fix || show.save) && <div className="tiles t4">
            {show.income && <div className="tile click" {...pressable(() => setKpi('income'))} aria-label="Einnahmen – Details"><div className="k"><i style={{ background: 'var(--pos)' }} />Einnahmen</div><div className="v num">{euroShort(s.income)}</div><Delta cur={s.income} prev={prev.income} goodWhenUp prevLabel={pl} /><Spark values={hist.map((h) => h.income)} color="var(--pos)" /></div>}
            {show.expenses && <div className="tile click" {...pressable(() => setKpi('expenses'))} aria-label="Ausgaben – Details"><div className="k"><i style={{ background: 'var(--s-exp)' }} />Ausgaben</div><div className="v num">{euroShort(s.expenses)}</div><Delta cur={s.expenses} prev={prev.expenses} goodWhenUp={false} prevLabel={pl} /><Spark values={hist.map((h) => h.expenses)} color="var(--s-exp)" /></div>}
            {show.fix && <div className="tile click" {...pressable(() => setKpi('fix'))} aria-label="Fixkosten – Details"><div className="k"><i style={{ background: 'var(--s-fix)' }} />Fixkosten</div><div className="v num">{euroShort(fix)}</div><Delta cur={fix} prev={prev.bills - prev.potRates} goodWhenUp={false} prevLabel={pl} /><Spark values={hist.map((h) => h.bills - h.potRates)} color="var(--s-fix)" /></div>}
            {show.save && <div className="tile click" {...pressable(() => setKpi('save'))} aria-label="Sparquote – Details"><div className="k"><i style={{ background: 'var(--s-save)' }} />Sparquote</div><div className="v num">{saveRate.toLocaleString('de-DE')} %</div><div className="d">{euroShort(s.savedOrInvested + s.potRates - s.withdrawals)} zurückgelegt</div><Spark values={hist.map((h) => (h.income ? (h.savedOrInvested + h.potRates - h.withdrawals) / h.income : 0))} color="var(--s-save)" /></div>}
          </div>}

          {show.trend && (
          <div className="card">
            <h2>Ausgabenverlauf <small>{planTotal > 0 ? `Plan ${euroShort(planTotal)}` : 'flexible Ausgaben'}</small></h2>
            {todayIdx >= 0 || s.expenses > 0 ? (
              <CumulativeArea days={days} current={cumul(month)} previous={cumul(addMonths(month, -1))} budget={planTotal || undefined} todayIdx={todayIdx >= 0 ? todayIdx : days - 1} />
            ) : <div className="empty">Dieser Monat liegt in der Zukunft.</div>}
          </div>
          )}

          {last3.length > 0 && (
          <div className="card">
            <h2>Plan und Ist <small>Plan = Ø der letzten 3 Monate</small></h2>
            <PlanActualBars groups={[
              { label: 'Einnahmen', plan: avg((h) => h.income), actual: s.income, color: 'var(--pos)' },
              { label: 'Fixkosten', plan: avg((h) => h.bills - h.potRates), actual: fix, color: 'var(--s-fix)' },
              { label: 'Ausgaben', plan: avg((h) => h.expenses), actual: s.expenses, color: 'var(--s-exp)' },
              { label: 'Gespart', plan: avg((h) => h.savedOrInvested + h.potRates), actual: s.savedOrInvested + s.potRates, color: 'var(--s-save)' }
            ]} />
          </div>
          )}
        </div>

        <div className="stack">
          {catRows.length > 0 && (
          <div className="card">
            <h2>Kategorien <small>{euro(s.expenses)}</small></h2>
            {catRows.length === 0 && <div className="empty">Noch keine Ausgaben. Tippe auf <b>+</b>.</div>}
            {catRows.filter((r) => r.actual !== 0).map((r) => {
              const c = d.catById.get(r.id);
              const col = catColor(d, r.id);
              const scale = Math.max(r.actual, r.plan, 1);
              return (
                <div className="row" key={r.id}>
                  <span className="cico" style={{ background: catTint(col) }}>{c?.icon ?? '•'}</span>
                  <div className="grow">
                    <div className="flex"><span className="grow title">{c?.name ?? 'Unbekannt'}</span><span className="amt num">{euro(r.actual)}</span></div>
                    <div className="track"><i style={{ width: `${Math.max(0, r.actual / scale) * 100}%`, background: col }} />{r.plan > 0 && <span className="planmark" style={{ left: `calc(${(r.plan / scale) * 100}% - 1px)` }} />}</div>
                    <div className="sub">{r.actual < 0 ? 'Mehr zurückbekommen als ausgegeben' : r.plan > 0 ? (r.actual > r.plan ? `${euroShort(r.actual - r.plan)} über Plan (${euroShort(r.plan)})` : `${euroShort(r.plan - r.actual)} unter Plan (${euroShort(r.plan)})`) : `${pct(r.actual, s.expenses)} % der Ausgaben`}</div>
                  </div>
                </div>
              );
            })}
            {catRows.some((r) => r.actual === 0) && (
              <div className="small muted" style={{ paddingTop: 10 }}>Noch nichts ausgegeben für: {catRows.filter((r) => r.actual === 0).map((r) => d.catById.get(r.id)?.name).join(', ')}</div>
            )}
          </div>
          )}

          {bills.length > 0 && (
          <div className="card">
            <h2>Fixkosten im {monthShort(month)} <small>{euroShort(s.billsPaid)} von {euroShort(s.bills)} bezahlt</small></h2>
            {(
              <div className="upcoming">
                {bills.map((b) => (
                  <button key={b.id} className={`upc ${b.paid ? 'paid' : ''}`} onClick={() => go('bills')} style={{ textAlign: 'left' }}>
                    <div className="day">{b.paid ? '✓ bezahlt' : `fällig ${dayLabel(b.date).slice(0, 6)}`}</div>
                    <div className="nm">{b.text}</div>
                    <div className="am num">{euro(b.amount)}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
          )}

          {usesSavings && (
          <div className="card">
            <h2>Tagesgeld & Töpfe <button className="btn sm" onClick={() => go('more')}>Alle Töpfe</button></h2>
            {tagesgeld?.floor !== undefined && (
              <div className="pot"><PotRing fill={1} color="var(--pot-safe)" center="🔒" label="Notgroschen: fester Sockel, nicht verplant" /><div><div className="title">Notgroschen</div><div className="small muted">fester Sockel · nicht verplant</div></div><b className="num">{euro(tagesgeld.floor)}</b></div>
            )}
            {pots.map((p) => {
              const plan = potPlan(p.pot, p.balance, month, { paidThisMonth: !!d.txs.find((t) => t.id === potTxId(p.pot.id, month))?.paid });
              const lv = POT_LEVEL[plan.level];
              const sollShare = plan.level !== 'full' && plan.soll !== undefined && plan.target ? plan.soll / plan.target : undefined;
              const nx = plan.next ? monthShort(plan.next) : '';
              const info = plan.level === 'full'
                ? `bereit für ${nx || 'die Zahlung'} (${euroShort(plan.target)})${plan.surplus > 0 ? ` · ${euroShort(plan.surplus)} mehr als nötig` : ''}`
                : plan.next === undefined
                  ? `${Math.round(plan.fill * 100)} % vom Jahresbedarf ${euroShort(plan.target)}`
                  : plan.shortfall > 0
                    ? `${euroShort(plan.target)} fällig ${nx} · mit der Rate fehlen ca. ${euroShort(plan.shortfall)}`
                    : `${euroShort(plan.target)} fällig ${nx}${plan.soll ? ` · Soll jetzt ${euroShort(plan.soll)}` : ''}`;
              return (
                <div className="pot click" key={p.pot.id} {...pressable(() => setPotEdit(p.pot))} aria-label={`Topf ${p.pot.name}: ${lv.text}, ${euro(p.balance)} – bearbeiten`}>
                  <PotRing fill={plan.fill} soll={sollShare} over={plan.target > 0 ? plan.surplus / plan.target : 0} color={lv.color}
                    label={`${Math.round(plan.fill * 100)} Prozent, ${lv.text}${plan.surplus > 0 ? `, ${euro(plan.surplus)} über Bedarf` : ''}`} />
                  <div style={{ minWidth: 0 }}>
                    <div className="title">{p.pot.name} <span className={`potbadge ${plan.level}`}>{lv.icon} {plan.surplus > 0 ? 'übervoll' : lv.text}</span></div>
                    <div className="small muted">{info}</div>
                  </div>
                  <b className={`num ${p.balance < 0 ? 'neg' : ''}`}>{euro(p.balance)}</b>
                </div>
              );
            })}
            <div className="pot" style={{ borderBottom: 0 }}><span /><b>Tagesgeld soll</b><b className="num">{euro((tagesgeld?.floor ?? 0) + potsTotal)}</b></div>
          </div>
          )}

          {topExpenses.length > 0 && (
            <div className="card flush">
              <div className="h2" style={{ padding: '10px 0 0' }}>{topExpenses.length === 1 ? 'Teuerste Ausgabe' : `Die ${topExpenses.length} teuersten Ausgaben`} <small>{monthShort(month)}</small></div>
              {topExpenses.map((t, i) => (
                <div className="row click topx" key={t.id} {...pressable(() => onEdit(t))}>
                  <span className="rank num">{i + 1}</span>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="title">{txTitle(d, t)}</div>
                    <div className="sub">{dayLabel(t.date)}{txShop(t)} · {catLabel(d, t.categoryId)}{t.potId ? ' · aus Topf' : ''}</div>
                    <div className="topbar"><i style={{ width: `${Math.max(3, (t.amount / topExpenses[0].amount) * 100)}%`, background: catColor(d, t.categoryId) }} /></div>
                  </div>
                  <span className="amt num">{euro(t.amount)}</span>
                </div>
              ))}
            </div>
          )}

          {recent.length > 0 && (
          <div className="card flush">
            <div className="h2" style={{ padding: '10px 0 0' }}>Letzte Buchungen <button className="btn sm" onClick={() => go('tx')}>Alle</button></div>
            {recent.map((t) => (
              <div className="row click" key={t.id} {...pressable(() => onEdit(t))}>
                <span className="cico sm" style={{ background: catTint(catColor(d, t.categoryId)) }}>{t.kind === 'transfer' ? '⇄' : catIcon(d, t.categoryId)}</span>
                <div className="grow"><div className="title">{t.kind === 'transfer' ? (t.text ?? 'Umbuchung') : txTitle(d, t)}</div><div className="sub">{dayLabel(t.date)}{t.kind === 'transfer' ? '' : txShop(t)} · {t.kind === 'transfer' ? 'Umbuchung' : catLabel(d, t.categoryId)}</div></div>
                <span className={`amt num ${t.kind === 'income' || (t.kind !== 'transfer' && t.amount < 0) ? 'pos' : ''}`}>{t.kind === 'transfer' ? '' : t.kind === 'income' || t.amount < 0 ? '+' : '−'}{euro(Math.abs(t.amount))}</span>
              </div>
            ))}
          </div>
          )}
        </div>
      </div>
      {kpi && <KpiSheet d={d} kind={kpi} month={month} onClose={() => setKpi(null)} />}
      {potEdit && <PotSheet d={d} pot={potEdit} onClose={() => setPotEdit(null)} />}
    </>
  );
}

/** Drei Startschritte für neue Nutzer; verschwindet, sobald alle erledigt oder ausgeblendet sind */
function FirstSteps({ d, openEntry, go }: { d: AppData; openEntry: (p: EntryPreset) => void; go: (s: 'bills') => void }) {
  const steps = [
    { ok: d.txs.some((t) => t.kind === 'income'), title: 'Einnahme eintragen', sub: 'z. B. dein Gehalt', run: () => openEntry({ mode: 'income' }) },
    { ok: d.recurring.length > 0, title: 'Fixkosten anlegen', sub: 'z. B. Miete, Strom, Handy', run: () => go('bills') },
    { ok: d.txs.some((t) => t.kind === 'expense'), title: 'Erste Ausgabe eintragen', sub: 'z. B. der letzte Einkauf', run: () => openEntry({ mode: 'expense' }) }
  ];
  if (d.settings['start:hidden'] || steps.every((x) => x.ok)) return null;
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <h2>Erste Schritte <button className="btn sm" onClick={() => setSetting('start:hidden', true)}>Ausblenden</button></h2>
      {steps.map((x) => (
        <button key={x.title} className={`startrow ${x.ok ? 'ok' : ''}`} onClick={x.run} disabled={x.ok}>
          <span className="tick" aria-hidden="true">{x.ok ? '✓' : ''}</span>
          <span className="grow"><span className="title">{x.title}</span><br /><span className="small muted">{x.ok ? 'erledigt' : x.sub}</span></span>
          {!x.ok && <span aria-hidden="true">›</span>}
        </button>
      ))}
    </div>
  );
}
