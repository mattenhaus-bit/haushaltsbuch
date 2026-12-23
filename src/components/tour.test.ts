/** Einführung: wann sie beim ersten Start angeboten wird */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, HaushaltDB, setDb, useTestDb } from '../db/schema';
import { seedIfEmpty } from '../db/seed';
import * as A from '../db/actions';
import { shouldOfferTour } from './Tour';

// Sperren gibt es je nach Node-Version; hier werden offene Tabs ausdrücklich angegeben (Browser-Test deckt sie ab)
vi.stubGlobal('navigator', {});

describe('Einführung anbieten', () => {
  beforeEach(async () => {
    useTestDb(`tour-${Math.random()}`);
    await seedIfEmpty();
  });

  it('neue Installation ohne Buchungen: anbieten', async () => {
    expect(await shouldOfferTour()).toBe(true);
  });

  it('schon Buchungen vorhanden (z. B. aus Synchronisation oder Sicherung): nicht von selbst anbieten', async () => {
    await A.addExpense({ amount: 3605, date: '2030-03-05', categoryId: 'exp-sonstiges' });
    expect(await shouldOfferTour()).toBe(false);
  });

  it('einmal gesehen oder „Später“: nicht erneut anbieten', async () => {
    await A.setSetting('tour:done', true);
    expect(await shouldOfferTour()).toBe(false);
  });

  const lebt = async (id: string) => { const t = await db.transactions.get(id); return !!t && !t.deleted; };

  it('gelöscht wird nur die Beispielbuchung – nicht, was gleichzeitig in einem zweiten Tab entsteht', async () => {
    const alt = await A.addExpense({ amount: 3642, date: '2030-03-04', categoryId: 'exp-sonstiges' });
    const example = await A.beginTour();
    const tab1 = db;
    const tab2 = new HaushaltDB(tab1.name); // zweiter Tab: dieselbe Datenbank, eigene Verbindung
    setDb(tab2);
    const echt = await A.addExpense({ amount: 3716, date: '2030-03-05', categoryId: 'exp-sonstiges' });
    const [echterBon] = await A.addSplit({ date: '2030-03-05', parts: [{ amount: 3753, categoryId: 'exp-sonstiges' }] });
    setDb(tab1);
    const beispiel = await A.addExpense({ example, amount: 3679, date: '2030-03-05', categoryId: 'exp-sonstiges' });
    await A.updateTx(alt, { amount: 3605 });
    expect(await A.endTour(example)).toBe(1);
    expect(await lebt(beispiel)).toBe(false);
    for (const id of [alt, echt, echterBon]) expect(await lebt(id)).toBe(true);
    tab2.close();
  });

  it('App mittendrin geschlossen: beim nächsten Start aufräumen und Einführung wieder anbieten', async () => {
    const example = await A.beginTour();
    await A.addSplit({ example, date: '2030-03-05', parts: [{ amount: 3642, categoryId: 'exp-sonstiges' }, { amount: 3679, categoryId: 'exp-lebensmittel' }] });
    expect(await A.clearAbandonedTours([])).toBe(2); // App-Start, kein Tab mehr offen
    expect(await shouldOfferTour()).toBe(true);
  });

  it('zweiter App-Start lässt eine laufende Einführung in Ruhe', async () => {
    const laeuft = await A.beginTour();
    const abgebrochen = await A.beginTour();
    const beispiel = (example: string) => A.addExpense({ example, amount: 3642, date: '2030-03-05', categoryId: 'exp-sonstiges' });
    const [a, b] = [await beispiel(laeuft), await beispiel(abgebrochen)];
    expect(await A.clearAbandonedTours([laeuft])).toBe(1);
    expect(await lebt(a)).toBe(true);
    expect(await lebt(b)).toBe(false);
    expect(await lebt(await beispiel(laeuft))).toBe(true); // speichern geht weiter
    await expect(beispiel(abgebrochen)).rejects.toThrow(A.ExampleEnded);
    expect(await A.endTour(laeuft)).toBe(2);
  });

  it('zwei Einführungen gleichzeitig: jede beendet nur sich selbst', async () => {
    const eins = await A.beginTour(), zwei = await A.beginTour();
    const id = await A.addExpense({ example: eins, amount: 3642, date: '2030-03-05', categoryId: 'exp-sonstiges' });
    expect(await A.endTour(zwei)).toBe(0);
    expect(await lebt(id)).toBe(true);
    expect(await A.endTour(eins)).toBe(1);
  });

  it('auch die Beispiel-Einnahme wird gelöscht; echte Einnahmen bleiben', async () => {
    const example = await A.beginTour();
    const echt = await A.addIncome({ amount: 3716, date: '2030-03-05', categoryId: 'inc-gehalt' });
    const beispiel = await A.addIncome({ example, amount: 3642, date: '2030-03-28', categoryId: 'inc-gehalt' });
    expect((await db.transactions.get(beispiel))!.month).toBe('2030-04');
    expect(await A.endTour(example)).toBe(1);
    expect(await lebt(echt)).toBe(true);
    expect(await lebt(beispiel)).toBe(false);
    await expect(A.addIncome({ example, amount: 3642, date: '2030-03-05', categoryId: 'inc-gehalt' })).rejects.toThrow(A.ExampleEnded);
  });

  it('Durchlauf beendet: Beispiel wird nicht geschrieben und das Speichern schlägt sichtbar fehl', async () => {
    const example = await A.beginTour();
    await A.endTour(example);
    await expect(A.addExpense({ example, amount: 3642, date: '2030-03-05', categoryId: 'exp-sonstiges' })).rejects.toThrow(A.ExampleEnded);
    await expect(A.addSplit({ example, date: '2030-03-05', parts: [{ amount: 3642, categoryId: 'exp-sonstiges' }] })).rejects.toThrow(A.ExampleEnded);
    expect(await db.transactions.count()).toBe(0);
  });

  it('Speichern und Beenden gleichzeitig, in jeder Reihenfolge: Es bleibt nie ein Beispiel stehen', async () => {
    for (let i = 0; i < 20; i++) {
      const example = await A.beginTour();
      const save = () => A.addExpense({ example, amount: 3642, date: '2030-03-05', categoryId: 'exp-sonstiges' }).catch((e) => { if (!(e instanceof A.ExampleEnded)) throw e; });
      await Promise.all(i % 2 ? [save(), A.endTour(example)] : [A.endTour(example), save()]);
      expect(await db.transactions.filter((t) => !t.deleted).count()).toBe(0);
    }
  });
});

describe('App-Start neben einem anderen Tab', () => {
  beforeEach(async () => {
    useTestDb(`start-${Math.random()}`);
    await seedIfEmpty();
  });

  it('ohne abgebrochene Einführung wird beim Start nichts geschrieben (sonst wartet der neue Tab auf den alten)', async () => {
    await A.addExpense({ amount: 3605, date: '2030-03-05', categoryId: 'exp-sonstiges' });
    const tx = vi.spyOn(db, 'transaction');
    expect(await A.clearAbandonedTours()).toBe(0);
    expect(tx).not.toHaveBeenCalled();
    tx.mockRestore();
  });

  it('antwortet der Browser nicht, welche Durchläufe offen sind, wird nichts gelöscht', async () => {
    const run = await A.beginTour();
    const id = await A.addExpense({ amount: 3642, date: '2030-03-05', categoryId: 'exp-sonstiges', example: run });
    vi.stubGlobal('navigator', { locks: { query: () => new Promise(() => {}) } });
    expect(await A.openTours()).toBeUndefined();
    expect(await A.clearAbandonedTours()).toBe(0);
    vi.stubGlobal('navigator', {});
    expect((await db.transactions.get(id as string))?.deleted).toBeFalsy();
  });
});
