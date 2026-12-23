/**
 * Tests der Rechenlogik – ausschließlich mit frei erfundenen Beispielwerten.
 */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseEuro } from './money';
import { addMonths, budgetMonthForIncome, dayInMonth } from './dates';
import { isDue, priceFor } from './recurring';
import { overviewShows, summarizeMonth, potStatus, planSuggestion, potPlan } from './calc';
import { useTestDb, type Pot, type Recurring } from '../db/schema';
import { seedIfEmpty } from '../db/seed';
import * as A from '../db/actions';

describe('Beträge', () => {
  it('liest deutsche und englische Schreibweisen', () => {
    expect(parseEuro('12,5')).toBe(1250);
    expect(parseEuro('1.234,56')).toBe(123456);
    expect(parseEuro('12.50')).toBe(1250);
    expect(parseEuro('9,5')).toBe(950);
    expect(parseEuro('-19,99')).toBe(-1999); // Gutschrift
    expect(parseEuro('1.234')).toBe(123400);
    expect(parseEuro('abc')).toBeNull();
    expect(parseEuro('')).toBeNull();
  });
});

describe('Datum', () => {
  it('Einnahme ab dem Stichtag zählt für den Folgemonat', () => {
    expect(budgetMonthForIncome('2030-03-27', 25)).toBe('2030-04');
    expect(budgetMonthForIncome('2030-12-29', 25)).toBe('2031-01');
    expect(budgetMonthForIncome('2030-03-03', 25)).toBe('2030-03');
    expect(budgetMonthForIncome('2030-03-28', 0)).toBe('2030-03');
  });
  it('Monatsrechnung und Monatsende', () => {
    expect(addMonths('2030-12', 1)).toBe('2031-01');
    expect(addMonths('2030-01', -1)).toBe('2029-12');
    expect(dayInMonth('2030-02', 31)).toBe('2030-02-28');
  });
});

describe('Fixkosten-Vorlagen', () => {
  const miete = { interval: 'monthly', start: '2030-01', prices: [{ from: '2030-01', amount: 87300 }, { from: '2030-07', amount: 95000 }] } as Recurring;
  it('Preis-Historie', () => {
    expect(priceFor(miete, '2030-06')).toBe(87300);
    expect(priceFor(miete, '2030-07')).toBe(95000);
    expect(priceFor(miete, '2031-01')).toBe(95000);
  });
  it('vor dem ersten Preis gilt 0 € (kein rückwirkender Preis)', () => {
    const r = { interval: 'monthly', start: '2030-01', prices: [{ from: '2030-04', amount: 5000 }] } as Recurring;
    expect(priceFor(r, '2030-02')).toBe(0);
    expect(priceFor(r, '2030-04')).toBe(5000);
  });
  it('Fälligkeit: Ende, quartalsweise', () => {
    const vertrag = { interval: 'monthly', start: '2030-01', end: '2030-05', prices: [] } as unknown as Recurring;
    expect(isDue(vertrag, '2030-05')).toBe(true);
    expect(isDue(vertrag, '2030-06')).toBe(false);
    const q = { interval: 'quarterly', start: '2030-01', dueMonths: [1, 4, 7, 10], prices: [] } as unknown as Recurring;
    expect(isDue(q, '2030-04')).toBe(true);
    expect(isDue(q, '2030-05')).toBe(false);
  });
});

describe('Monatsrechnung mit Datenbank (Beispieldaten)', () => {
  let n = 0;
  beforeEach(async () => {
    useTestDb(`test-${n++}`);
    await seedIfEmpty();
    await A.setSetting('startMonth', '2030-01');
    // frei erfundene Beispiel-Fixkosten und ein Topf
    await A.saveRecurring({ id: 'rec-miete', name: 'Miete', categoryId: 'bill-wohnen', interval: 'monthly', dueDay: 1, start: '2030-01', prices: [{ from: '2030-01', amount: 87300 }] });
    await A.saveRecurring({ id: 'rec-handy', name: 'Handyvertrag', categoryId: 'bill-abos', interval: 'monthly', dueDay: 15, start: '2030-01', prices: [{ from: '2030-01', amount: 1500 }] });
    await A.saveRecurring({ id: 'rec-vers', name: 'Versicherung', categoryId: 'bill-versicherung', interval: 'yearly', dueMonths: [3], dueDay: 1, start: '2030-01', prices: [{ from: '2030-01', amount: 12000 }] });
    await A.savePot({ id: 'pot-auto', name: 'Auto', accountId: 'acc-tagesgeld', yearlyAmount: 120000, dueMonths: [5], start: '2030-01' });
  });

  it('legt Fixkosten und Topf-Raten genau einmal an', async () => {
    expect(await A.ensureMonth('2030-03')).toBe(4); // Miete, Handy, Versicherung, Topf-Rate
    expect(await A.ensureMonth('2030-03')).toBe(0);
  });

  it('gelöschte Fixkosten-Instanz wird nicht neu erzeugt', async () => {
    const { db } = await import('../db/schema');
    await A.ensureMonth('2030-02');
    await A.deleteTx('rec:rec-handy:2030-02');
    await A.ensureMonth('2030-02');
    expect((await db.transactions.get('rec:rec-handy:2030-02'))?.deleted).toBe(1);
  });

  it('Zero-Based: Verfügbar, Topf-Ausgabe belastet den Monat nicht, Umbuchungen', async () => {
    const { db } = await import('../db/schema');
    await A.ensureMonth('2030-02');
    const base = summarizeMonth('2030-02', await db.transactions.toArray(), 'acc-giro');
    expect(base.bills).toBe(87300 + 1500 + 10000); // Miete + Handy + Topf-Rate (1.200 € / 12)
    expect(base.potRates).toBe(10000);

    await A.addIncome({ amount: 250000, categoryId: 'inc-gehalt', date: '2030-01-28' }); // zählt für Februar
    await A.addExpense({ amount: 4611, date: '2030-02-04', merchant: 'Aldi', categoryId: 'exp-lebensmittel-supermarkt' });
    await A.addExpense({ amount: 6000, date: '2030-02-04', merchant: 'Lidl', categoryId: 'exp-lebensmittel-supermarkt' });
    await A.addExpense({ amount: 5402, date: '2030-02-04', merchant: 'Aral', categoryId: 'exp-mobilitaet-tanken' });
    await A.addExpense({ amount: 30000, date: '2030-02-10', text: 'Werkstatt', categoryId: 'exp-mobilitaet-auto', potId: 'pot-auto' });
    await A.addTransfer({ from: 'acc-giro', to: 'acc-depot', amount: 20000, date: '2030-02-27' });

    const txs = await db.transactions.toArray();
    const s = summarizeMonth('2030-02', txs, 'acc-giro');
    expect(s.income).toBe(250000);
    expect(s.expenses).toBe(4611 + 6000 + 5402);
    expect(s.potFunded).toBe(30000);
    expect(s.savedOrInvested).toBe(20000);
    expect(s.available).toBe(250000 - 98800 - 16013 - 20000);
    expect(s.byCategory.get('exp-lebensmittel-supermarkt')).toBe(10611);
    expect(s.byCategory.get('exp-mobilitaet-tanken')).toBe(5402);
    const pot = (await db.pots.get('pot-auto'))!;
    expect(potStatus(pot, txs).balance).toBe(-30000);
    await A.togglePaid('pot:pot-auto:2030-02');
    expect(potStatus(pot, await db.transactions.toArray()).balance).toBe(10000 - 30000);
  });

  it('Entnahme aus Tagesgeld gleicht Minus-Monat aus', async () => {
    const { db } = await import('../db/schema');
    await A.addExpense({ amount: 50000, date: '2030-06-10', categoryId: 'exp-urlaub' });
    await A.addTransfer({ from: 'acc-tagesgeld', to: 'acc-giro', amount: 50000, date: '2030-06-30' });
    const s = summarizeMonth('2030-06', await db.transactions.toArray(), 'acc-giro');
    expect(s.withdrawals).toBe(50000);
    expect(s.available).toBe(0 - s.bills);
  });

  it('Topf beenden bzw. löschen: keine neuen Raten, bezahlte Raten bleiben', async () => {
    await A.ensureMonth('2030-03');
    await A.ensureMonth('2030-04');
    const { db } = await import('../db/schema');
    const rate = (m: string) => db.transactions.get(`pot:pot-auto:${m}`);
    await A.togglePaid(`pot:pot-auto:2030-03`);
    const pot = (await db.pots.get('pot-auto'))!;
    await A.savePot({ ...pot, archived: 1 });
    expect((await rate('2030-03'))!.deleted).toBe(0);        // bezahlte Rate bleibt
    expect((await rate('2030-04'))!.deleted).toBe(1);        // offene Rate entfällt
    await A.ensureMonth('2030-05');
    expect(await rate('2030-05')).toBeUndefined();           // keine neue Rate
    await A.savePot({ ...pot, archived: 0, deleted: 1 });
    expect((await db.pots.get('pot-auto'))!.deleted).toBe(1);
    expect((await rate('2030-03'))!.deleted).toBe(0);
  });

  it('Preisänderung passt nur offene Monate an', async () => {
    const { db } = await import('../db/schema');
    await A.ensureMonth('2030-02');
    await A.ensureMonth('2030-03');
    await A.togglePaid('rec:rec-miete:2030-02');
    await A.changePrice('rec-miete', '2030-02', 95000);
    expect((await db.transactions.get('rec:rec-miete:2030-02'))!.amount).toBe(87300); // schon bezahlt
    expect((await db.transactions.get('rec:rec-miete:2030-03'))!.amount).toBe(95000);
  });

  it('Datum ändern verschiebt Umbuchung und Ausgabe in den neuen Monat (auch über Jahreswechsel)', async () => {
    const { db } = await import('../db/schema');
    const t = await A.addTransfer({ from: 'acc-giro', to: 'acc-tagesgeld', amount: 10000, date: '2030-12-30' });
    await A.updateTx(t, { date: '2031-01-02' });
    expect((await db.transactions.get(t))!.month).toBe('2031-01');
    const e = await A.addExpense({ amount: 1000, date: '2030-12-31', categoryId: 'exp-kleidung' });
    await A.updateTx(e, { date: '2031-01-01' });
    expect((await db.transactions.get(e))!.month).toBe('2031-01');
  });

  it('Einnahme behält den ausdrücklich gewählten Budgetmonat', async () => {
    const { db } = await import('../db/schema');
    const i = await A.addIncome({ amount: 1000, categoryId: 'inc-zinsen', date: '2030-03-28', month: '2030-03' });
    await A.updateTx(i, { date: '2030-03-29', month: '2030-03' });
    expect((await db.transactions.get(i))!.month).toBe('2030-03');
  });

  it('Kategorien zusammenführen hängt Buchungen, Fixkosten, Pläne und Läden um', async () => {
    const { db } = await import('../db/schema');
    const { stamp } = await import('../db/meta');
    await A.addExpense({ amount: 1000, date: '2030-02-01', categoryId: 'exp-elektronik' });
    await A.saveRecurring({ id: 'rec-x', name: 'Cloud', categoryId: 'bill-abos', interval: 'monthly', dueDay: 1, start: '2030-01', prices: [{ from: '2030-01', amount: 300 }] });
    await db.budgets.put(await stamp({ month: '2030-02', categoryId: 'exp-elektronik', plan: 5000 }));
    await A.saveMerchant({ pattern: 'technikmarkt', label: 'Technikmarkt', categoryId: 'exp-elektronik' });
    await A.mergeCategory('exp-elektronik', 'exp-sonstiges');
    await A.mergeCategory('bill-abos', 'bill-wohnen');
    expect((await db.transactions.where('categoryId').equals('exp-elektronik').count())).toBe(0);
    expect((await db.recurring.get('rec-x'))!.categoryId).toBe('bill-wohnen');
    expect((await db.budgets.toArray()).every((b) => b.categoryId !== 'exp-elektronik')).toBe(true);
    expect((await db.merchants.toArray()).find((m) => m.label === 'Technikmarkt')!.categoryId).toBe('exp-sonstiges');
    expect((await db.categories.get('exp-elektronik'))!.archived).toBe(1);
  });

  it('jeder Datensatz trägt Sync-Felder (id, updatedAt, deviceId, deleted)', async () => {
    const { db } = await import('../db/schema');
    await A.ensureMonth('2030-02');
    await A.addExpense({ amount: 100, date: '2030-02-01', categoryId: 'exp-kleidung' });
    for (const t of ['accounts', 'categories', 'merchants', 'recurring', 'pots', 'transactions'] as const) {
      for (const r of (await db.table(t).toArray()) as Record<string, unknown>[]) {
        expect(typeof r.id).toBe('string');
        expect(typeof r.updatedAt).toBe('string');
        expect(typeof r.deviceId).toBe('string');
        expect([0, 1]).toContain(r.deleted);
      }
    }
  });

  it('Plan-Vorschlag = Ø der letzten 3 Monate', async () => {
    const { db } = await import('../db/schema');
    await A.addExpense({ amount: 60000, date: '2030-08-05', categoryId: 'exp-lebensmittel-supermarkt' });
    await A.addExpense({ amount: 30000, date: '2030-09-05', categoryId: 'exp-lebensmittel-supermarkt' });
    await A.addExpense({ amount: 45000, date: '2030-10-05', categoryId: 'exp-lebensmittel-bäcker' });
    const p = planSuggestion('2030-11', await db.transactions.toArray(), await db.categories.toArray(), 'acc-giro');
    expect(p.get('exp-lebensmittel')).toBe(45000);
  });

  it('Startdaten-Datei wird hinzugefügt, ohne vorhandene Daten zu löschen', async () => {
    const { db } = await import('../db/schema');
    await A.addExpense({ amount: 777, date: '2030-02-01', categoryId: 'exp-kleidung' });
    const file = JSON.stringify({ app: 'haushaltsbuch', kind: 'startdaten', data: {
      recurring: [{ id: 'rec-neu', name: 'Zeitung', categoryId: 'bill-abos', interval: 'monthly', dueDay: 5, start: '2030-01', prices: [{ from: '2030-01', amount: 1200 }], updatedAt: 'x', deviceId: 'y' }]
    } });
    const counts = await A.mergeImport(file);
    expect(counts.recurring).toBe(1);
    expect((await db.recurring.get('rec-neu'))!.deleted).toBe(0);
    expect((await db.transactions.toArray()).some((t) => t.amount === 777)).toBe(true);
  });

  it('Backup: Export und Wiederherstellung', async () => {
    const { db } = await import('../db/schema');
    await A.addExpense({ amount: 1234, date: '2030-02-01', categoryId: 'exp-kleidung' });
    const json = await A.exportBackup();
    await A.addExpense({ amount: 999, date: '2030-02-02', categoryId: 'exp-kleidung' });
    await A.importBackup(json);
    const t = (await db.transactions.toArray()).filter((x) => x.kind === 'expense' && !x.deleted);
    expect(t.length).toBe(1);
    expect(t[0].amount).toBe(1234);
  });
});

describe('Abbuchungstag ändern', () => {
  beforeEach(async () => {
    useTestDb(`due-${Math.random()}`);
    await seedIfEmpty();
  });
  it('gilt für offene Monate ab jetzt; abgehakte, vergangene und von Hand geänderte bleiben', async () => {
    const { db } = await import('../db/schema');
    await A.saveRecurring({ id: 'rec-abo', name: 'Abo', categoryId: 'bill-abos', interval: 'monthly', dueDay: 1, start: '2020-01', prices: [{ from: '2020-01', amount: 4999 }] });
    for (const m of ['2020-05', '2030-01', '2030-02', '2030-03']) await A.ensureMonth(m);
    await A.togglePaid('rec:rec-abo:2030-01');                                  // schon bezahlt
    await A.updateTx('rec:rec-abo:2030-02', { date: '2030-02-12' });           // nur dieser Monat von Hand
    const rec = (await db.recurring.get('rec-abo'))!;
    await A.saveRecurring({ ...rec, dueDay: 7 });
    const date = async (m: string) => (await db.transactions.get(`rec:rec-abo:${m}`))?.date;
    expect(await date('2030-03')).toBe('2030-03-07'); // offen, künftig → neuer Tag
    expect(await date('2030-01')).toBe('2030-01-01'); // abgehakt → unverändert
    expect(await date('2030-02')).toBe('2030-02-12'); // von Hand → bleibt
    expect([undefined, '2020-05-01']).toContain(await date('2020-05')); // Vergangenheit → bleibt (falls angelegt)
    await A.ensureMonth('2030-04');
    expect(await date('2030-04')).toBe('2030-04-07'); // neue Monate mit neuem Tag
    await A.changePrice('rec-abo', '2030-03', 5999);  // Preisänderung setzt Handdaten nicht zurück
    expect(await date('2030-02')).toBe('2030-02-12');
  });

  it('Betrag nur für diesen Monat + Abbuchungstag dauerhaft: beides bleibt erhalten', async () => {
    const { db } = await import('../db/schema');
    await A.saveRecurring({ id: 'rec-net', name: 'Netz', categoryId: 'bill-abos', interval: 'monthly', dueDay: 1, start: '2030-01', prices: [{ from: '2030-01', amount: 3333 }] });
    await A.ensureMonth('2030-05');
    await A.ensureMonth('2030-06');
    // wie im Bearbeiten-Fenster: erst die Buchung speichern, dann die Vorlage ändern
    await A.updateTx('rec:rec-net:2030-05', { amount: 4111, date: '2030-05-09' });
    await A.saveRecurring({ ...(await db.recurring.get('rec-net'))!, dueDay: 9 });
    const may = (await db.transactions.get('rec:rec-net:2030-05'))!;
    const june = (await db.transactions.get('rec:rec-net:2030-06'))!;
    expect(may.amount).toBe(4111);          // einmaliger Betrag bleibt
    expect(may.date).toBe('2030-05-09');
    expect(june.amount).toBe(3333);         // Folgemonat: Vorlagenpreis
    expect(june.date).toBe('2030-06-09');   // … mit neuem Abbuchungstag
    // Preisänderung dauerhaft: Monate mit Vorlagenpreis folgen, der Handbetrag bleibt
    await A.changePrice('rec-net', '2030-05', 3555);
    expect((await db.transactions.get('rec:rec-net:2030-05'))!.amount).toBe(4111);
    expect((await db.transactions.get('rec:rec-net:2030-06'))!.amount).toBe(3555);
  });
});

describe('Fixkosten abhaken mit Abbuchungsdatum', () => {
  beforeEach(async () => {
    useTestDb(`paid-${Math.random()}`);
    await seedIfEmpty();
  });
  it('setzt bezahlt und das tatsächliche Datum nur für diesen Monat', async () => {
    const { db } = await import('../db/schema');
    await A.saveRecurring({ id: 'rec-x', name: 'Dienst', categoryId: 'bill-abos', interval: 'monthly', dueDay: 21, start: '2030-01', prices: [{ from: '2030-01', amount: 2345 }] });
    await A.ensureMonth('2030-05');
    await A.ensureMonth('2030-06');
    await A.markPaid('rec:rec-x:2030-05', '2030-05-07');
    const may = (await db.transactions.get('rec:rec-x:2030-05'))!;
    expect(may.paid).toBe(1);
    expect(may.date).toBe('2030-05-07');
    expect(may.month).toBe('2030-05');
    expect((await db.transactions.get('rec:rec-x:2030-06'))!.date).toBe('2030-06-21'); // andere Monate unverändert
    expect((await db.recurring.get('rec-x'))!.dueDay).toBe(21);                         // Vorlage unverändert
  });

  it('lehnt ein Datum außerhalb des Monats oder ein ungültiges Datum ab und ändert nichts', async () => {
    const { db } = await import('../db/schema');
    await A.saveRecurring({ id: 'rec-y', name: 'Dienst2', categoryId: 'bill-abos', interval: 'monthly', dueDay: 10, start: '2030-01', prices: [{ from: '2030-01', amount: 1234 }] });
    await A.ensureMonth('2030-02');
    for (const bad of ['2030-03-05', '2030-01-31', '2030-02-30', 'irgendwas']) {
      await expect(A.markPaid('rec:rec-y:2030-02', bad)).rejects.toThrow();
    }
    const t = (await db.transactions.get('rec:rec-y:2030-02'))!;
    expect(t.paid).toBe(0);
    expect(t.date).toBe('2030-02-10');
    expect(A.dateInMonth('2030-02-28', '2030-02')).toBe(true);
    expect(A.dateInMonth('2032-02-29', '2032-02')).toBe(true);   // Schaltjahr
  });
});

describe('Jahresvergleich: Monate mit Daten', () => {
  it('zählt auch Monate, in denen nur gespart oder zurücküberwiesen wurde', async () => {
    const { hasData, total } = await import('../screens/YearKpiSheet');
    const base = { income: 0, bills: 0, billsPaid: 0, billsOpen: 0, potRates: 0, expenses: 0, potFunded: 0, withdrawals: 0, savedOrInvested: 0, available: 0, byCategory: new Map() };
    const onlySaved = { ...base, month: '2030-04', savedOrInvested: 25000 };
    const onlyBack = { ...base, month: '2030-05', withdrawals: 12000 };
    const empty = { ...base, month: '2030-06' };
    expect(hasData(onlySaved)).toBe(true);
    expect(hasData(onlyBack)).toBe(true);
    expect(hasData(empty)).toBe(false);
    expect(total('save', [onlySaved, onlyBack])).toBe(13000);
    // Ø Ausgaben zählt wie die Kachel nur Monate mit Einnahmen/Ausgaben/Fixkosten
    expect(total('avg', [onlySaved, { ...base, month: '2030-07', expenses: 30000 }])).toBe(30000);
  });
});

describe('Topf-Füllstand', () => {
  const pot = (dueMonths: number[], yearlyAmount = 120000, start = '2029-01', openingBalance = 0) => ({ yearlyAmount, dueMonths, start, openingBalance } as Pot);
  it('jährliche Fälligkeit: 100 % = Jahresbetrag, Soll wächst bis zur Fälligkeit', () => {
    const p = potPlan(pot([10]), 10000, '2030-11', { paidThisMonth: true }); // einen Monat nach der Zahlung
    expect(p.target).toBe(120000);
    expect(p.soll).toBe(10000);
    expect(p.next).toBe('2031-10');
    expect(p.shortfall).toBe(0);
    expect(p.level).toBe('ok');
    expect(potPlan(pot([10]), 60000, '2030-09').level).toBe('low');   // kurz vor Fälligkeit nur halb voll
    expect(potPlan(pot([10]), 120000, '2030-09').level).toBe('full');
  });
  it('neuer Topf ist nicht „hinter Plan“, zeigt aber eine Lücke, wenn die Rate nicht reicht', () => {
    const fresh = potPlan(pot([9], 174000, '2030-11'), 0, '2030-11');   // Start Nov, fällig Sep, Rate 145 €
    expect(fresh.soll).toBe(0);
    expect(fresh.forecast).toBe(159500);                                 // 11 Raten Nov–Sep
    expect(fresh.shortfall).toBe(14500);
    expect(fresh.level).toBe('warn');
    expect(potPlan(pot([9], 174000, '2030-11', 30000), 30000, '2030-11').level).toBe('ok'); // Anfangsbestand deckt die Lücke
  });
  it('zwei Fälligkeiten: 100 % = halber Jahresbetrag', () => {
    const p = potPlan(pot([4, 10]), 30000, '2030-07', { paidThisMonth: true }); // Apr → Okt, 3 von 6 Monaten
    expect(p.target).toBe(60000);
    expect(p.soll).toBe(30000);
    expect(p.level).toBe('ok');
    expect(potPlan(pot([4, 10]), 20000, '2030-07', { paidThisMonth: true }).level).toBe('warn');  // 67 % vom Soll
  });
  it('übervoll: Überschuss wird ausgewiesen, Füllstand bleibt bei 100 %', () => {
    const p = potPlan(pot([4, 10]), 72000, '2030-07', { paidThisMonth: true }); // Bedarf 600 €, drin 720 €
    expect(p.level).toBe('full');
    expect(p.fill).toBe(1);
    expect(p.surplus).toBe(12000);
    expect(potPlan(pot([4, 10]), 60000, '2030-07').surplus).toBe(0);       // genau voll
    expect(potPlan(pot([]), 130000, '2030-05').surplus).toBe(10000);      // ohne Fälligkeit: über Jahresbedarf
  });
  it('ohne Fälligkeit: Drittel vom Jahresbedarf', () => {
    expect(potPlan(pot([]), 30000, '2030-05').level).toBe('low');
    expect(potPlan(pot([]), 50000, '2030-05').level).toBe('warn');
    expect(potPlan(pot([]), 87000, '2030-05').level).toBe('ok');
    expect(potPlan(pot([]), 120000, '2030-05').level).toBe('full');
  });
});

describe('Bon aufteilen', () => {
  beforeEach(async () => {
    useTestDb(`split-${Math.random()}`);
    await seedIfEmpty();
  });
  it('legt je Teil eine Ausgabe mit gemeinsamer Kennung an; Summe bleibt der Bon-Betrag', async () => {
    const { db } = await import('../db/schema');
    const ids = await A.addSplit({ date: '2030-04-04', merchant: 'Markt A', parts: [{ amount: 4611, categoryId: 'exp-lebensmittel-supermarkt', text: 'Wocheneinkauf' }, { amount: 791, categoryId: 'exp-haus-haushalt', text: 'Klopapier' }] });
    const txs = (await db.transactions.bulkGet(ids))!.map((t) => t!);
    expect(txs).toHaveLength(2);
    expect(new Set(txs.map((t) => t.splitId)).size).toBe(1);
    expect(txs[0].splitId).toBeTruthy();
    expect(txs.map((t) => t.text)).toEqual(['Wocheneinkauf', 'Klopapier']);
    expect(txs.every((t) => t.merchant === 'Markt A' && t.date === '2030-04-04' && t.month === '2030-04')).toBe(true);
    expect(txs.reduce((s, t) => s + t.amount, 0)).toBe(5402);
    const s = summarizeMonth('2030-04', await db.transactions.toArray(), 'acc-giro');
    expect(s.expenses).toBe(5402);
  });
  it('ein einzelner Posten braucht keine gemeinsame Kennung', async () => {
    const { db } = await import('../db/schema');
    const [id] = await A.addSplit({ date: '2030-04-05', merchant: 'Markt A', parts: [{ amount: 3087, categoryId: 'exp-lebensmittel' }, { amount: 0, categoryId: 'exp-haus-haushalt' }] });
    expect((await db.transactions.get(id))!.splitId).toBeUndefined();
    expect(await db.transactions.filter((t) => t.kind === 'expense').count()).toBe(1);
  });
});

describe('Monatsseite: Karten nur mit Daten, aber nie Daten ohne Karte', () => {
  const t = (p: object) => ({ id: Math.random().toString(), updatedAt: '', deviceId: 'x', deleted: 0, date: '2030-04-10', month: '2030-04', amount: 3605, accountId: 'acc-giro', kind: 'expense', ...p }) as Parameters<typeof overviewShows>[1][number];
  const entnahme = t({ kind: 'transfer', accountId: 'acc-tagesgeld', toAccountId: 'acc-giro' });

  it('ohne Buchungen ist nichts zu zeigen', () => {
    expect(Object.values(overviewShows('2030-04', [])).some(Boolean)).toBe(false);
    expect(Object.values(overviewShows('2030-04', [t({ deleted: 1 })])).some(Boolean)).toBe(false);
  });
  it('nur eine Rücküberweisung: Sparquote erscheint', () => {
    expect(summarizeMonth('2030-04', [entnahme], 'acc-giro').withdrawals).toBe(3605);
    expect(overviewShows('2030-04', [entnahme])).toMatchObject({ save: true, transfers: true, income: false });
  });
  it('Kauf und Erstattung heben sich auf: Ausgaben erscheinen trotzdem', () => {
    expect(overviewShows('2030-04', [t({}), t({ amount: -3605 })])).toMatchObject({ expenses: true, trend: true });
  });
  it('Topf-Raten und Fixkosten getrennt; Zeitraum sechs Monate', () => {
    expect(overviewShows('2030-04', [t({ kind: 'bill', potId: 'p' })])).toMatchObject({ pots: true, save: true, fix: false });
    expect(overviewShows('2030-04', [t({ kind: 'bill' })])).toMatchObject({ fix: true, save: false });
    expect(overviewShows('2030-04', [t({ month: '2029-11' })])).toMatchObject({ expenses: true, trend: false });
    expect(overviewShows('2030-04', [t({ month: '2029-10' })]).expenses).toBe(false);
  });
});
