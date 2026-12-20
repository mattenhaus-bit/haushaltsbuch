/**
 * Tests: Umstellung auf den Kategorien-Satz Version 2 und Kategorien löschen/zusammenführen.
 * Nur erfundene Werte.
 */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, useTestDb, GENESIS, type Category } from './schema';
import { seedIfEmpty } from './seed';
import * as A from './actions';
import { applyCategoryUpgrade, deleteCategory, hasCategoryV2, planCategoryUpgrade, repairCategoryRefs } from './categories';

/** Kategorien wie im alten Standard-Satz (Version 1) */
const V1: [string, string, string?][] = [
  ['exp-lebensmittel', 'Lebensmittel'], ['exp-lebensmittel-supermarkt', 'Supermarkt', 'exp-lebensmittel'], ['exp-lebensmittel-bäcker', 'Bäcker', 'exp-lebensmittel'],
  ['exp-mobilitaet', 'Mobilität'], ['exp-mobilitaet-tanken', 'Tanken', 'exp-mobilitaet'], ['exp-mobilitaet-auto', 'Auto', 'exp-mobilitaet'], ['exp-mobilitaet-parken', 'Parken', 'exp-mobilitaet'],
  ['exp-haus', 'Haus & Garten'], ['exp-haus-hauswartung', 'Hauswartung', 'exp-haus'], ['exp-haus-garten', 'Garten', 'exp-haus'], ['exp-haus-pflanzen', 'Pflanzen', 'exp-haus'], ['exp-haus-haushalt', 'Haushalt', 'exp-haus'],
  ['exp-freizeit', 'Freizeit'], ['exp-freizeit-aktivitäten', 'Aktivitäten', 'exp-freizeit'], ['exp-freizeit-unterhaltung', 'Unterhaltung', 'exp-freizeit'],
  ['exp-freizeit-ausgehen-freunde', 'Ausgehen / Freunde', 'exp-freizeit'], ['exp-freizeit-essen-gehen', 'Essen gehen', 'exp-freizeit'],
  ['exp-geschenke', 'Geschenke & Spenden'], ['exp-geschenke-geschenke-feiern', 'Geschenke & Feiern', 'exp-geschenke'], ['exp-geschenke-spende', 'Spende', 'exp-geschenke'],
  ['exp-gesundheit', 'Gesundheit & Sport'], ['exp-kleidung', 'Kleidung'], ['exp-elektronik', 'Elektronik'], ['exp-urlaub', 'Urlaub'], ['exp-sonstiges', 'Sonstiges'],
  ['exp-eigene', 'Meine eigene Kategorie'], ['exp-lebensmittel-eigene-sub', 'Eigene Unterkategorie', 'exp-lebensmittel']
];

async function makeV1Database() {
  useTestDb(`cat-${Math.random()}`);
  await seedIfEmpty();
  // Ausgaben-Kategorien durch den alten Satz ersetzen
  const old = await db.categories.where('group').equals('expense').toArray();
  await db.categories.bulkDelete(old.map((c) => c.id));
  await db.categories.bulkPut(V1.map(([id, name, parentId], i) => ({ id, name, parentId, group: 'expense', order: i, updatedAt: GENESIS, deviceId: 'alt', deleted: 0 } as Category)));
  await db.merchants.clear();
  await db.merchants.put({ id: 'mr-x', pattern: 'pizzeria x', label: 'Pizzeria X', categoryId: 'exp-freizeit-essen-gehen', quick: 0, order: 0, updatedAt: GENESIS, deviceId: 'alt', deleted: 0 });
  const add = (amount: number, categoryId: string, date = '2030-03-03') => A.addExpense({ amount, date, categoryId });
  await add(1229, 'exp-freizeit-essen-gehen');
  await add(817, 'exp-freizeit-ausgehen-freunde');
  await add(2029, 'exp-geschenke-spende');
  await add(3531, 'exp-geschenke-geschenke-feiern');
  await add(463, 'exp-haus-pflanzen');
  await add(990, 'exp-mobilitaet-tanken');
  await add(310, 'exp-haus-haushalt');
  await add(777, 'exp-eigene');
  await add(123, 'exp-lebensmittel-eigene-sub');
}

const alive = async () => (await db.categories.toArray()).filter((c) => !c.deleted);
const expenseSum = async () => (await db.transactions.toArray()).filter((t) => !t.deleted && t.kind === 'expense').reduce((s, t) => s + t.amount, 0);

describe('Umstellung auf Kategorien Version 2', () => {
  beforeEach(makeV1Database);

  it('Vorschau zeigt Übergänge, Umbenennungen, neue und eigene Kategorien – ohne etwas zu ändern', async () => {
    const before = JSON.stringify(await db.categories.toArray());
    const plan = planCategoryUpgrade(await db.categories.toArray(), await db.transactions.toArray());
    expect(plan.merges).toContainEqual({ from: 'Geschenke & Spenden › Spende', to: 'Spenden', count: 1 });
    expect(plan.merges).toContainEqual({ from: 'Freizeit › Essen gehen', to: 'Essen gehen', count: 1 });
    expect(plan.renames).toContainEqual({ id: 'exp-mobilitaet-tanken', from: 'Mobilität › Tanken', to: 'Mobilität › Tanken & Laden' });
    expect(plan.renames).toContainEqual({ id: 'exp-haus-haushalt', from: 'Haus & Garten › Haushalt', to: 'Drogerie & Haushalt › Haushaltsbedarf' });
    expect(plan.added).toContain('Drogerie & Haushalt');
    expect(plan.added).not.toContain('Kinder'); // optional, bleibt ausgeblendet
    expect(plan.kept).toEqual(expect.arrayContaining(['Meine eigene Kategorie', 'Lebensmittel › Eigene Unterkategorie']));
    expect(JSON.stringify(await db.categories.toArray())).toBe(before);
  });

  it('stellt um: Buchungen wandern mit, Summen bleiben gleich, eigene Kategorien bleiben, Sicherung vorhanden', async () => {
    const sum = await expenseSum();
    await applyCategoryUpgrade();
    const cats = await alive();
    expect(hasCategoryV2(cats)).toBe(true);
    const catOf = async (amount: number) => (await db.transactions.toArray()).find((t) => t.amount === amount && !t.deleted)!.categoryId;
    expect(await catOf(1229)).toBe('exp-essen');
    expect(await catOf(817)).toBe('exp-essen');
    expect(await catOf(2029)).toBe('exp-spenden');
    expect(await catOf(3531)).toBe('exp-geschenke');
    expect(await catOf(463)).toBe('exp-haus-garten');
    expect(await catOf(990)).toBe('exp-mobilitaet-tanken');          // ID bleibt, nur umbenannt
    expect(await catOf(310)).toBe('exp-haus-haushalt');              // ID bleibt, neue Hauptkategorie
    expect(await catOf(777)).toBe('exp-eigene');
    expect(await catOf(123)).toBe('exp-lebensmittel-eigene-sub');
    expect(await expenseSum()).toBe(sum);

    const byId = new Map(cats.map((c) => [c.id, c]));
    expect(byId.get('exp-mobilitaet-tanken')!.name).toBe('Tanken & Laden');
    expect(byId.get('exp-haus-haushalt')!.parentId).toBe('exp-drogerie');
    expect(byId.get('exp-geschenke')!.name).toBe('Geschenke & Feiern');
    expect(byId.get('exp-eigene')!.name).toBe('Meine eigene Kategorie');
    expect(byId.has('exp-geschenke-spende')).toBe(false);
    expect(byId.has('exp-freizeit-essen-gehen')).toBe(false);
    expect(byId.get('exp-kinder')!.archived).toBe(1);
    expect((await db.merchants.get('mr-x'))!.categoryId).toBe('exp-essen');
    expect(await A.getSetting('backup:vorKategorien', null)).not.toBeNull();
    // keine doppelten Pfade
    const paths = cats.filter((c) => c.group === 'expense').map((c) => `${c.parentId ?? ''}/${c.name}`);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('ist wiederholbar ohne Änderungen und repariert später eintreffende alte Verweise', async () => {
    await applyCategoryUpgrade();
    const snapshot = JSON.stringify((await db.transactions.toArray()).map((t) => [t.id, t.categoryId]));
    await applyCategoryUpgrade();
    expect(JSON.stringify((await db.transactions.toArray()).map((t) => [t.id, t.categoryId]))).toBe(snapshot);
    // ein anderes Gerät (noch alter Stand) bucht auf die alte „Spende“ – kommt per Synchronisation herein
    await db.transactions.put({ id: 'vom-iphone', kind: 'expense', date: '2030-03-09', month: '2030-03', amount: 1547, accountId: 'acc-giro', categoryId: 'exp-geschenke-spende', updatedAt: '2030-03-09T10:00:00.000Z', deviceId: 'iphone', deleted: 0 });
    await db.categories.put({ id: 'exp-geschenke-spende', name: 'Spende', parentId: 'exp-geschenke', group: 'expense', order: 1, updatedAt: '2030-03-09T10:00:00.000Z', deviceId: 'iphone', deleted: 0 });
    expect(await repairCategoryRefs()).toBeGreaterThan(0);
    expect((await db.transactions.get('vom-iphone'))!.categoryId).toBe('exp-spenden');
    expect((await db.categories.get('exp-geschenke-spende'))!.deleted).toBe(1);
    expect(await repairCategoryRefs()).toBe(0);
  });

  it('repariert nichts, solange die Umstellung nicht gemacht wurde', async () => {
    expect(await repairCategoryRefs()).toBe(0);
    expect((await db.categories.get('exp-geschenke-spende'))!.deleted).toBe(0);
  });
});

describe('Neue Installation und Kategorien verwalten', () => {
  beforeEach(async () => {
    useTestDb(`cat-new-${Math.random()}`);
    await seedIfEmpty();
  });

  it('neue Installation startet direkt mit Version 2, optionale Kategorien ausgeblendet', async () => {
    const cats = await alive();
    expect(hasCategoryV2(cats)).toBe(true);
    const mains = cats.filter((c) => c.group === 'expense' && !c.parentId && !c.archived).map((c) => c.name);
    expect(mains).toEqual(expect.arrayContaining(['Lebensmittel & Getränke', 'Drogerie & Haushalt', 'Essen gehen', 'Freizeit', 'Urlaub & Reisen', 'Spenden', 'Sonstiges']));
    expect(mains).not.toContain('Kinder');
    expect(cats.find((c) => c.id === 'exp-freizeit')!.hint).toMatch(/ohne Übernachtung/);
  });

  it('löscht leere Kategorien direkt, verlangt bei Buchungen ein Ziel und führt dann zusammen', async () => {
    await deleteCategory('exp-bildung');
    expect((await db.categories.get('exp-bildung'))!.deleted).toBe(1);

    await A.addExpense({ amount: 2561, date: '2030-05-05', categoryId: 'exp-freizeit-sport' });
    await expect(deleteCategory('exp-freizeit')).rejects.toThrow();
    await expect(deleteCategory('exp-freizeit', 'exp-freizeit-sport')).rejects.toThrow(); // nicht in die eigene Unterkategorie
    await deleteCategory('exp-freizeit', 'exp-sonstiges');
    const t = (await db.transactions.toArray()).find((x) => x.amount === 2561)!;
    expect(t.categoryId).toBe('exp-sonstiges');
    expect((await db.categories.get('exp-freizeit'))!.deleted).toBe(1);
    expect((await db.categories.get('exp-freizeit-sport'))!.deleted).toBe(1);
  });
});

/** Datensatz, wie ihn ein anderes (noch nicht umgestelltes) Gerät per Synchronisation nachliefert */
const lateTx = (id: string, amount: number, categoryId: string) =>
  db.transactions.put({ id, kind: 'expense', date: '2030-03-20', month: '2030-03', amount, accountId: 'acc-giro', categoryId, updatedAt: '2030-03-20T10:00:00.000Z', deviceId: 'anderes', deleted: 0 });
const lateBudget = (id: string, plan: number, categoryId: string) =>
  db.budgets.put({ id, month: '2030-03', categoryId, plan, updatedAt: '2030-03-20T10:00:00.000Z', deviceId: 'anderes', deleted: 0 });
const txCat = async (id: string) => (await db.transactions.get(id))!.categoryId;

describe('Gelöschte Kategorien und später eintreffende Verweise', () => {
  it('Umstellung bleibt erkannt, auch wenn „Essen gehen“ gelöscht wird; alte Verweise folgen der Löschung', async () => {
    await makeV1Database();
    await applyCategoryUpgrade();
    await deleteCategory('exp-essen', 'exp-lebensmittel');
    expect(hasCategoryV2(await db.categories.toArray())).toBe(true);
    // altes Gerät: Buchung und wiederbelebte alte Kategorie
    await lateTx('alt-1', 3605, 'exp-freizeit-essen-gehen');
    const old = (await db.categories.get('exp-freizeit-essen-gehen'))!;
    await db.categories.put({ ...old, deleted: 0, mergedInto: undefined, updatedAt: '2030-03-20T10:00:00.000Z', deviceId: 'anderes' });
    await repairCategoryRefs();
    expect(await txCat('alt-1')).toBe('exp-lebensmittel');
    expect((await db.categories.get('exp-freizeit-essen-gehen'))!.deleted).toBe(1);
    expect((await alive()).some((c) => c.id === 'exp-essen')).toBe(false);
  });

  it('Löschen zählt Planwerte mit und überträgt sie', async () => {
    useTestDb(`cat-${Math.random()}`);
    await seedIfEmpty();
    await lateBudget('plan-1', 3642, 'exp-freizeit-kultur');
    await expect(deleteCategory('exp-freizeit-kultur')).rejects.toThrow();
    expect((await db.categories.get('exp-freizeit-kultur'))!.deleted).toBeFalsy();
    await deleteCategory('exp-freizeit-kultur', 'exp-freizeit');
    const plans = (await db.budgets.toArray()).filter((b) => !b.deleted);
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ categoryId: 'exp-freizeit', plan: 3642 });
    expect((await db.categories.get('exp-freizeit-kultur'))!.mergedInto).toBe('exp-freizeit');
  });

  it('nach der Umstellung nachgelieferte Planwerte wandern in die neue Kategorie', async () => {
    await makeV1Database();
    await applyCategoryUpgrade();
    await lateBudget('plan-alt', 3679, 'exp-geschenke-spende');
    await repairCategoryRefs();
    expect(await db.budgets.get('plan-alt')).toMatchObject({ categoryId: 'exp-spenden', plan: 3679 });
  });

  it('später eintreffende Buchungen auf selbst gelöschte Kategorien folgen dem gespeicherten Ziel – auch über mehrere Löschungen', async () => {
    useTestDb(`cat-${Math.random()}`);
    await seedIfEmpty();
    await A.addExpense({ amount: 3716, date: '2030-03-05', categoryId: 'exp-freizeit-unterhaltung' });
    await deleteCategory('exp-freizeit-unterhaltung', 'exp-freizeit-kultur');
    await lateTx('spaet-1', 3753, 'exp-freizeit-unterhaltung');
    await repairCategoryRefs();
    expect(await txCat('spaet-1')).toBe('exp-freizeit-kultur');
    await deleteCategory('exp-freizeit-kultur', 'exp-freizeit');
    await lateTx('spaet-2', 3605, 'exp-freizeit-unterhaltung');
    await repairCategoryRefs();
    expect(await txCat('spaet-2')).toBe('exp-freizeit');
    // ohne Buchungen gelöschte Unterkategorie: spätere Buchung landet in der Hauptkategorie
    await deleteCategory('exp-urlaub-anreise');
    await lateTx('spaet-3', 3642, 'exp-urlaub-anreise');
    await repairCategoryRefs();
    expect(await txCat('spaet-3')).toBe('exp-urlaub');
    expect(await repairCategoryRefs()).toBe(0); // nichts mehr zu tun
  });
});

describe('Kennzeichen der Umstellung', () => {
  it('neue Installation gilt als umgestellt, auch nach Löschen von „Essen gehen“', async () => {
    useTestDb(`cat-${Math.random()}`);
    await seedIfEmpty();
    await deleteCategory('exp-essen');
    expect(hasCategoryV2(await db.categories.toArray())).toBe(true);
    await lateTx('alt-2', 3679, 'exp-geschenke-spende');
    await repairCategoryRefs();
    expect(await txCat('alt-2')).toBe('exp-spenden');
  });

  it('Sicherung von vor der Umstellung zurückspielen: wieder alter Stand, keine automatische Umstellung', async () => {
    await makeV1Database();
    const before = await A.exportBackup();
    await applyCategoryUpgrade();
    await deleteCategory('exp-essen', 'exp-lebensmittel');
    await A.importBackup(before);
    const cats = await db.categories.toArray();
    expect(hasCategoryV2(cats)).toBe(false);
    expect(await repairCategoryRefs()).toBe(0);
    expect(cats.find((c) => c.id === 'exp-freizeit-essen-gehen')!.deleted).toBeFalsy();
    const essen = (await db.transactions.toArray()).filter((t) => !t.deleted && t.categoryId === 'exp-freizeit-essen-gehen');
    expect(essen).toHaveLength(1);
  });

  it('Sicherung von nach der Umstellung zurückspielen: bleibt umgestellt', async () => {
    await makeV1Database();
    await applyCategoryUpgrade();
    const after = await A.exportBackup();
    await A.importBackup(after);
    expect(hasCategoryV2(await db.categories.toArray())).toBe(true);
  });
});

describe('Auffangkategorien', () => {
  beforeEach(async () => {
    useTestDb(`cat-${Math.random()}`);
    await seedIfEmpty();
  });

  it('„Sonstiges“ und „Sonstige Einnahmen“ lassen sich nicht löschen', async () => {
    await expect(deleteCategory('exp-sonstiges')).rejects.toThrow();
    await expect(deleteCategory('inc-sonstige')).rejects.toThrow();
    expect((await alive()).some((c) => c.id === 'exp-sonstiges')).toBe(true);
    expect((await alive()).some((c) => c.id === 'inc-sonstige')).toBe(true);
  });

  it('von einem Gerät gelöschte Auffangkategorie wird wiederhergestellt; Ketten dorthin lösen sich auf', async () => {
    // Zustand, wie ihn eine ältere Version hinterlassen könnte: Sonstiges zeigt auf sich selbst
    const s = (await db.categories.get('exp-sonstiges'))!;
    await db.categories.put({ ...s, deleted: 1, mergedInto: 'exp-sonstiges', updatedAt: '2030-03-10T10:00:00.000Z' });
    await deleteCategory('exp-elektronik'); // leer gelöscht → Ziel Sonstiges (zu diesem Zeitpunkt gelöscht)
    await lateTx('spaet-4', 3605, 'exp-sonstiges');
    await lateTx('spaet-5', 3642, 'exp-elektronik');
    await lateBudget('plan-4', 3679, 'exp-elektronik');
    await repairCategoryRefs();
    const sonst = (await db.categories.get('exp-sonstiges'))!;
    expect(sonst.deleted).toBe(0);
    expect(sonst.mergedInto).toBeUndefined();
    expect(await txCat('spaet-4')).toBe('exp-sonstiges');
    expect(await txCat('spaet-5')).toBe('exp-sonstiges');
    expect((await db.budgets.get('plan-4'))!.categoryId).toBe('exp-sonstiges');
    expect(await repairCategoryRefs()).toBe(0);
  });

  it('nicht auflösbares Ziel: gelöschte Kategorie wird mit ihren nachgelieferten Buchungen wieder sichtbar', async () => {
    const c = (await db.categories.get('exp-kleidung'))!;
    await db.categories.put({ ...c, deleted: 1, mergedInto: 'gibt-es-nicht', updatedAt: '2030-03-10T10:00:00.000Z' });
    await lateTx('spaet-6', 3716, 'exp-kleidung');
    await repairCategoryRefs();
    expect((await db.categories.get('exp-kleidung'))!.deleted).toBe(0);
    expect(await txCat('spaet-6')).toBe('exp-kleidung');
  });
});

describe('Nicht auflösbare Ziele', () => {
  it('Übergang der Umstellung mit verschwundenem Ziel: alte Kategorie bleibt sichtbar, Verweise bleiben dort', async () => {
    await makeV1Database();
    await applyCategoryUpgrade();
    // Ziel ohne eigene Verweise verschwunden (Löschvermerk mit unbekanntem Ziel)
    for (const t of await db.transactions.where('categoryId').equals('exp-spenden').toArray()) await db.transactions.put({ ...t, deleted: 1 });
    const ziel = (await db.categories.get('exp-spenden'))!;
    await db.categories.put({ ...ziel, deleted: 1, mergedInto: 'gibt-es-nicht', updatedAt: '2030-03-10T10:00:00.000Z' });
    await lateTx('spaet-7', 3753, 'exp-geschenke-spende');
    await lateBudget('plan-7', 3605, 'exp-geschenke-spende');
    await repairCategoryRefs();
    const alt = (await db.categories.get('exp-geschenke-spende'))!;
    expect(alt.deleted).toBe(0);
    expect(alt.archived).toBe(0);
    expect(await txCat('spaet-7')).toBe('exp-geschenke-spende');
    expect((await db.budgets.get('plan-7'))!.categoryId).toBe('exp-geschenke-spende');
    expect(await repairCategoryRefs()).toBe(0); // stabil: kein Wechsel zwischen wiederherstellen und löschen
    expect((await db.categories.get('exp-geschenke-spende'))!.deleted).toBe(0);
  });

  it('wiederhergestellte eigene Kategorie ist nicht ausgeblendet', async () => {
    useTestDb(`cat-${Math.random()}`);
    await seedIfEmpty();
    const c = (await db.categories.get('exp-kleidung'))!;
    await db.categories.put({ ...c, deleted: 1, archived: 1, mergedInto: 'gibt-es-nicht', updatedAt: '2030-03-10T10:00:00.000Z' });
    await lateTx('spaet-8', 3642, 'exp-kleidung');
    await repairCategoryRefs();
    expect(await db.categories.get('exp-kleidung')).toMatchObject({ deleted: 0, archived: 0 });
    expect(await txCat('spaet-8')).toBe('exp-kleidung');
  });

  it('Ziel mit eigenen Verweisen wird wiederhergestellt und nimmt den Übergang in einem Durchlauf auf', async () => {
    await makeV1Database();
    await applyCategoryUpgrade();
    const ziel = (await db.categories.get('exp-spenden'))!;
    await db.categories.put({ ...ziel, deleted: 1, mergedInto: 'gibt-es-nicht', updatedAt: '2030-03-10T10:00:00.000Z' });
    await lateTx('spaet-9', 3716, 'exp-geschenke-spende');
    await repairCategoryRefs();
    expect((await db.categories.get('exp-spenden'))!.deleted).toBe(0);
    expect(await txCat('spaet-9')).toBe('exp-spenden');
    expect((await db.categories.get('exp-geschenke-spende'))!.deleted).toBe(1);
    expect(await repairCategoryRefs()).toBe(0);
  });
});
