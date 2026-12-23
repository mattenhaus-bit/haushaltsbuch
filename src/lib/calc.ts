/**
 * Alle Auswertungen werden aus den Buchungen berechnet – nichts wird als Summe gespeichert.
 * Grundformel (Zero-Based wie in der Excel-Datei, erweitert um Umbuchungen):
 *   Verfügbar = Einnahmen + Entnahmen − Fixkosten (inkl. Topf-Raten) − Ausgaben − Sparen/Investieren
 * Gezählt wird nur, was über das Haushaltskonto (Girokonto) läuft.
 * Ausgaben, die aus einem Topf bezahlt werden, belasten den Monat deshalb nicht.
 */
import type { Account, Category, Pot, Transaction } from '../db/schema';
import { addMonths, compareMonth, type Month } from './dates';
import { sum, type Cents } from './money';

export interface MonthSummary {
  month: Month;
  income: Cents;
  bills: Cents; // alle fälligen Fixkosten inkl. Topf-Raten (bezahlt + offen)
  billsPaid: Cents;
  billsOpen: Cents;
  potRates: Cents; // davon Topf-Raten
  expenses: Cents; // flexible Ausgaben vom Haushaltskonto
  potFunded: Cents; // aus Töpfen bezahlt (nur Info)
  withdrawals: Cents; // Umbuchungen auf das Haushaltskonto (z. B. aus Tagesgeld)
  savedOrInvested: Cents; // Umbuchungen vom Haushaltskonto weg (Tagesgeld, Depot)
  available: Cents;
  byCategory: Map<string, Cents>; // Ausgaben je (Unter-)Kategorie
}

export function budgetAccountId(accounts: Account[]): string | undefined {
  return accounts.find((a) => a.isBudget && !a.deleted)?.id ?? accounts.find((a) => a.kind === 'giro')?.id;
}

export function summarizeMonth(month: Month, txs: Transaction[], budgetAcc: string | undefined): MonthSummary {
  const live = txs.filter((t) => !t.deleted && t.month === month);
  const inc = live.filter((t) => t.kind === 'income' && t.accountId === budgetAcc);
  const bills = live.filter((t) => t.kind === 'bill');
  const exp = live.filter((t) => t.kind === 'expense' && t.accountId === budgetAcc);
  const potExp = live.filter((t) => t.kind === 'expense' && t.accountId !== budgetAcc);
  const tin = live.filter((t) => t.kind === 'transfer' && t.toAccountId === budgetAcc && t.accountId !== budgetAcc);
  const tout = live.filter((t) => t.kind === 'transfer' && t.accountId === budgetAcc && t.toAccountId !== budgetAcc);

  const byCategory = new Map<string, Cents>();
  for (const t of exp) {
    const k = t.categoryId ?? 'unbekannt';
    byCategory.set(k, (byCategory.get(k) ?? 0) + t.amount);
  }
  const s = {
    income: sum(inc, (t) => t.amount),
    bills: sum(bills, (t) => t.amount),
    billsPaid: sum(bills.filter((t) => t.paid), (t) => t.amount),
    potRates: sum(bills.filter((t) => t.potId), (t) => t.amount),
    expenses: sum(exp, (t) => t.amount),
    potFunded: sum(potExp, (t) => t.amount),
    withdrawals: sum(tin, (t) => t.amount),
    savedOrInvested: sum(tout, (t) => t.amount)
  };
  return {
    month,
    ...s,
    billsOpen: s.bills - s.billsPaid,
    available: s.income + s.withdrawals - s.bills - s.expenses - s.savedOrInvested,
    byCategory
  };
}

/** Fasst Unterkategorien zur Hauptkategorie zusammen */
export function rollupToMain(byCategory: Map<string, Cents>, cats: Category[]): Map<string, Cents> {
  const parentOf = new Map(cats.map((c) => [c.id, c.parentId ?? c.id]));
  const out = new Map<string, Cents>();
  for (const [id, v] of byCategory) {
    const main = parentOf.get(id) ?? id;
    out.set(main, (out.get(main) ?? 0) + v);
  }
  return out;
}

/** Plan-Vorschlag: Durchschnitt der letzten 3 Monate mit Daten (Hauptkategorie) */
export function planSuggestion(month: Month, txs: Transaction[], cats: Category[], budgetAcc: string | undefined): Map<string, Cents> {
  const sums: Map<string, Cents>[] = [];
  for (let i = 1; i <= 3; i++) {
    const m = addMonths(month, -i);
    const s = summarizeMonth(m, txs, budgetAcc);
    if (s.expenses !== 0) sums.push(rollupToMain(s.byCategory, cats));
  }
  const out = new Map<string, Cents>();
  if (!sums.length) return out;
  for (const m of sums) for (const [k, v] of m) out.set(k, (out.get(k) ?? 0) + v);
  for (const [k, v] of out) out.set(k, Math.round(v / sums.length));
  return out;
}

export interface PotStatus {
  pot: Pot;
  balance: Cents;
  paidIn: Cents;
  paidOut: Cents;
}

/** Topfstand = Anfangsbestand + bezahlte Raten − aus dem Topf bezahlte Ausgaben (bis einschließlich Monat) */
export function potStatus(pot: Pot, txs: Transaction[], upTo?: Month): PotStatus {
  const rel = txs.filter((t) => !t.deleted && t.potId === pot.id && (!upTo || compareMonth(t.month, upTo) <= 0));
  const paidIn = sum(rel.filter((t) => t.kind === 'bill' && t.paid), (t) => t.amount) + sum(rel.filter((t) => t.kind === 'transfer'), (t) => t.amount);
  const paidOut = sum(rel.filter((t) => t.kind === 'expense'), (t) => t.amount);
  return { pot, paidIn, paidOut, balance: pot.openingBalance + paidIn - paidOut };
}

// ---------- Topf: Plan-Stand ----------
export type PotLevel = 'full' | 'ok' | 'warn' | 'low';
export interface PotPlan {
  /** Betrag, den der Topf zur nächsten Fälligkeit braucht (= 100 %) */
  target: Cents;
  /** so viel sollte jetzt drin sein (Ansparplan, aber nie mehr als seit dem Start möglich war) */
  soll?: Cents;
  /** nächster Fälligkeitsmonat */
  next?: Month;
  /** voraussichtlicher Stand zur Fälligkeit, wenn alle Raten gezahlt werden */
  forecast?: Cents;
  /** voraussichtliche Lücke zur Fälligkeit (0 = reicht) */
  shortfall: Cents;
  /** Füllstand 0…1 (bezogen auf target) */
  fill: number;
  /** mehr im Topf als für die nächste Zahlung nötig (0 = nicht übervoll) */
  surplus: Cents;
  level: PotLevel;
}

const monthsBetween = (a: Month, b: Month) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));

/**
 * Wie voll ist ein Topf – und reicht das?
 * Mit Fälligkeiten: 100 % = Betrag der nächsten Zahlung (Jahresbedarf ÷ Anzahl Fälligkeiten).
 * „Soll jetzt“ wächst gleichmäßig von der letzten bis zur nächsten Fälligkeit – aber nie über das,
 * was seit dem Start des Topfs mit der Monatsrate möglich war. Ein frisch angelegter Topf ist also
 * nicht „hinter Plan“; reicht die Rate bis zur Fälligkeit nicht, wird die Lücke angezeigt.
 * Ohne Fälligkeiten: 100 % = Jahresbedarf, Farbe nach Dritteln.
 */
export function potPlan(pot: Pot, balance: Cents, month: Month, opts: { paidThisMonth?: boolean } = {}): PotPlan {
  const due = [...new Set(pot.dueMonths ?? [])].filter((m) => m >= 1 && m <= 12).sort((a, b) => a - b);
  const cur = Number(month.slice(5, 7));
  if (!due.length || pot.yearlyAmount <= 0) {
    const target = Math.max(pot.yearlyAmount, 1);
    const fill = Math.max(0, Math.min(1, balance / target));
    const level: PotLevel = balance >= target && pot.yearlyAmount > 0 ? 'full' : fill >= 2 / 3 ? 'ok' : fill >= 1 / 3 ? 'warn' : 'low';
    return { target: pot.yearlyAmount, fill, level, shortfall: 0, surplus: pot.yearlyAmount > 0 ? Math.max(0, balance - pot.yearlyAmount) : 0 };
  }
  const target = Math.round(pot.yearlyAmount / due.length);
  const rate = pot.monthlyRate ?? Math.round(pot.yearlyAmount / 12);
  const nextNum = due.find((m) => m >= cur) ?? due[0] + 12;
  // vorherige Fälligkeit (ggf. im Vorjahr)
  const prev = nextNum > 12 ? due[due.length - 1] : (due.filter((m) => m < nextNum).pop() ?? due[due.length - 1] - 12);
  const cycle = Math.max(1, nextNum - prev);
  const toNext = nextNum - cur;
  const planSoll = Math.round((target * Math.min(cycle, Math.max(0, cycle - toNext))) / cycle);
  const paidRates = Math.max(0, monthsBetween(pot.start, month)) + (opts.paidThisMonth ? 1 : 0);
  const possible = (pot.openingBalance ?? 0) + rate * paidRates;
  const soll = Math.min(planSoll, possible);
  // Raten bis einschließlich Fälligkeitsmonat (die Rate wird am Monatsanfang gebucht)
  const forecast = balance + rate * (toNext + (opts.paidThisMonth ? 0 : 1));
  const shortfall = Math.max(0, target - forecast);
  const fill = Math.max(0, Math.min(1, balance / Math.max(target, 1)));
  const ratio = soll > 0 ? balance / soll : 1;
  let level: PotLevel = balance >= target ? 'full' : balance < 0 ? 'low' : ratio >= 0.9 ? 'ok' : ratio >= 0.6 ? 'warn' : 'low';
  if (level === 'ok' && shortfall > target * 0.02) level = 'warn'; // Rate reicht bis zur Fälligkeit nicht ganz
  return { target, soll, next: addMonths(month, toNext), forecast, shortfall, fill, level, surplus: Math.max(0, balance - target) };
}

/**
 * Was gibt es auf der Monatsseite zu zeigen? Zählt vorhandene Buchungen, nicht Summen: Eine reine Entnahme
 * oder Kauf und Erstattung in gleicher Höhe sind auch Daten. Kacheln vergleichen sechs Monate.
 */
export function overviewShows(month: Month, txs: Transaction[]) {
  const from = addMonths(month, -5), prev = addMonths(month, -1);
  const w = txs.filter((t) => !t.deleted && t.month >= from && t.month <= month);
  const has = (f: (t: Transaction) => boolean) => w.some(f);
  const pots = has((t) => t.kind === 'bill' && !!t.potId);
  const transfers = has((t) => t.kind === 'transfer');
  return {
    income: has((t) => t.kind === 'income'),
    expenses: has((t) => t.kind === 'expense'),
    fix: has((t) => t.kind === 'bill' && !t.potId),
    pots, transfers, save: pots || transfers,
    trend: has((t) => t.kind === 'expense' && t.month >= prev)
  };
}
