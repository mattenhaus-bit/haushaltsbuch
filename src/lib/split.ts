/** Betrag auf mehrere Posten aufteilen: prüfen und zusammenrechnen */
import { euro, parseEuro, type Cents } from './money';

/** Ein extra aufgeführter Posten, wie er im Formular steht */
export interface SplitPart { amount: string; text?: string; categoryId?: string; touched?: boolean }

export interface SplitResult {
  /** fertige Posten; ganz leere Zeilen sind weggelassen */
  parts: { amount: Cents; categoryId: string; text?: string }[];
  /** bleibt bei der Hauptkategorie */
  rest: Cents;
  /** in einfachen Worten, was noch fehlt; undefined = kann gespeichert werden */
  problem?: string;
}

/**
 * Großzügig: Leere Zeilen stören nicht, und ohne Kategorie landet ein Posten unter „Sonstiges“ – genau wie eine
 * normale Ausgabe. Nur was wirklich nicht aufgeht, wird gemeldet.
 */
export function splitResult(total: Cents | null, rows: SplitPart[]): SplitResult {
  const used = rows.filter((p) => p.amount.trim() || p.text?.trim() || p.categoryId);
  const parts: SplitResult['parts'] = [];
  let problem: string | undefined;
  for (const p of used) {
    const name = p.text?.trim() ? `„${p.text.trim()}“` : 'einen Posten';
    const amount = parseEuro(p.amount);
    if (!p.amount.trim()) problem ??= `Für ${name} fehlt noch der Betrag.`;
    else if (amount === null || amount <= 0) problem ??= `Der Betrag für ${name} ist nicht lesbar.`;
    else parts.push({ amount, categoryId: p.categoryId ?? 'exp-sonstiges', text: p.text });
  }
  const sum = parts.reduce((s, p) => s + p.amount, 0);
  if (used.length && !problem) {
    if (total === null) problem = 'Oben fehlt noch der Gesamtbetrag.';
    else if (sum > total) problem = `Die Posten sind ${euro(sum - total)} mehr als der Gesamtbetrag.`;
  }
  return { parts, rest: (total ?? 0) - sum, problem };
}

/**
 * Buchungen, die aus der Aufteilung entstehen. Bleibt ein Rest, trägt er die Hauptbeschreibung. Ist alles verteilt,
 * gibt es keinen Rest, der sie tragen könnte – dann steht sie bei den Posten: „Klopapier (Wocheneinkauf)“.
 */
export function splitBookings(r: SplitResult, main: { text: string; categoryId?: string }): SplitResult['parts'] {
  const text = main.text.trim();
  if (r.rest > 0) return [{ amount: r.rest, categoryId: main.categoryId ?? 'exp-sonstiges', text }, ...r.parts];
  if (!text) return r.parts;
  return r.parts.map((p) => {
    const own = p.text?.trim();
    return { ...p, text: !own || own.toLowerCase() === text.toLowerCase() ? text : `${own} (${text})` };
  });
}
