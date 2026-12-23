import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { db, useTestDb } from '../db/schema';
import { seedIfEmpty } from '../db/seed';
import * as A from '../db/actions';
import { budgetAccountId, summarizeMonth } from './calc';
import { monthsOfYear } from './dates';
import { HELP, searchHelp } from './help';

const first = (q: string) => searchHelp(q)[0]?.id;

describe('Hilfe durchsuchen', () => {
  it.each([
    ['Retour', 'retoure'], ['Retoure', 'retoure'], ['Retouren', 'retoure'], ['Retoere', 'retoure'], ['zurückgeschickt', 'retoure'],
    ['Wie verbuche ich eine Amazon Retoure?', 'retoure'], ['Rückgabe', 'retoure'], ['minus', 'retoure'],
    ['Pfand', 'pfand'], ['geldautomat', 'bargeld'], ['paypal', 'kreditkarte'], ['Ratenzahlung', 'raten'], ['Kategorie löschen', 'kategorien'],
    ['Tagesgeld', 'umbuchung'], ['Kaution', 'kaution'], ['neues Handy', 'neues-handy'], ['Gehalt', 'gehalt'], ['backup', 'sicherung']
  ])('„%s“', (q, id) => { if (id) expect(first(q)).toBe(id); });

  it('leere Suche zeigt alles, Unbekanntes nichts', () => {
    expect(searchHelp('  ')).toHaveLength(HELP.length);
    expect(searchHelp('xyzxyz')).toEqual([]);
  });
  it('Kennungen sind eindeutig', () => { expect(new Set(HELP.map((t) => t.id)).size).toBe(HELP.length); });
});

describe('Was die Hilfe rät, geht im Budget auf', () => {
  /** Belastung des ganzen Jahres */
  const year = async (setup: () => Promise<unknown>) => {
    useTestDb(`help-${Math.random()}`);
    await seedIfEmpty();
    await setup();
    for (const m of monthsOfYear(2030)) await A.ensureMonth(m);
    const [txs, acc] = [await db.transactions.toArray(), budgetAccountId(await db.accounts.toArray())];
    return monthsOfYear(2030).reduce((sum, m) => sum - summarizeMonth(m, txs, acc).available, 0);
  };
  const bill = () => A.saveRecurring({ name: 'Beitrag', categoryId: 'bill-versicherung', interval: 'yearly', dueMonths: [3], dueDay: 1, start: '2030-01', prices: [{ from: '2030-01', amount: 12000 }] });
  const pot = async () => {
    await A.savePot({ id: 'pot-beitrag', name: 'Beitrag', accountId: 'acc-tagesgeld', yearlyAmount: 12000, dueMonths: [3], start: '2030-01' });
    await A.addExpense({ amount: 12000, date: '2030-03-05', categoryId: 'exp-sonstiges', potId: 'pot-beitrag' });
  };

  it('Jahresbeitrag: jeder der beiden Wege zählt ihn genau einmal, beide zusammen doppelt', async () => {
    expect(await year(bill)).toBe(12000);
    expect(await year(pot)).toBe(12000);
    expect(await year(async () => { await bill(); await pot(); })).toBe(24000); // davor warnt die Hilfe
  });
  it('Retoure: Kauf und Rückzahlung heben sich auf', async () => {
    expect(await year(async () => {
      await A.addExpense({ amount: 3605, date: '2030-03-05', categoryId: 'exp-kleidung' });
      await A.addExpense({ amount: -3605, date: '2030-04-05', categoryId: 'exp-kleidung' });
    })).toBe(0);
  });
});
