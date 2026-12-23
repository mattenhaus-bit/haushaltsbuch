/** Tests der Vorschläge beim Erfassen – mit den neutralen Startdaten und erfundenen Buchungen */
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { useTestDb, type Category, type Transaction } from '../db/schema';
import { seedIfEmpty } from '../db/seed';
import { buildHistory, categoryForEntry, categoryForText, norm, rankShops, suggestCategories, suggestTexts } from './suggest';

let ctx: { categories: Category[]; catById: Map<string, Category>; merchants: import('../db/schema').MerchantRule[]; txs: Transaction[] };

const tx = (id: string, text: string, categoryId: string, date = '2030-03-01', amount = 1000): Transaction =>
  ({ id, kind: 'expense', date, month: date.slice(0, 7), amount, accountId: 'acc-giro', categoryId, text, updatedAt: '', deviceId: '', deleted: 0 } as Transaction);

beforeAll(async () => {
  const db = useTestDb('suggest-test');
  await seedIfEmpty();
  const categories = await db.categories.toArray();
  ctx = { categories, catById: new Map(categories.map((c) => [c.id, c])), merchants: await db.merchants.toArray(), txs: [] };
});

const first = (q: string, history = buildHistory(ctx.txs)) => ctx.catById.get(suggestCategories(q, ctx, 'expense', history)[0]?.id ?? '')?.name;

describe('Kategorie-Vorschläge', () => {
  const all = (q: string) => suggestCategories(q, ctx, 'expense').map((h) => ctx.catById.get(h.id)?.name);
  it('findet Kategorien über den Namen', () => {
    expect(first('Spende')).toBe('Spenden');
    expect(first('tank')).toBe('Tanken & Laden');
    expect(first('bäck')).toBe('Bäcker');
    expect(first('baeck')).toBe('Bäcker');
    expect(first('Drogerie')).toBe('Drogerie & Haushalt');
  });
  it('zeigt keine Geschwister, die nur über den Namen der Hauptkategorie passen', () => {
    // „Freizeit“ soll die Hauptkategorie liefern – nicht zusätzlich alle fünf Unterkategorien
    const hits = all('Freizeit');
    expect(hits[0]).toBe('Freizeit');
    for (const sibling of ['Medien', 'Sport & Fitness', 'Kultur & Veranstaltungen']) expect(hits).not.toContain(sibling);
    // „Spende“ genau einmal
    expect(all('Spende').filter((n) => n === 'Spenden').length).toBe(1);
  });
  it('findet Kategorien über allgemeine Stichwörter', () => {
    expect(first('Kirche')).toBe('Spenden');
    expect(first('Pizza')).toBe('Essen gehen');
    expect(first('Benzin')).toBe('Tanken & Laden');
    expect(first('Kino')).toBe('Kultur & Veranstaltungen');
    expect(first('Zoo')).toBe('Ausflüge & Eintritte');
    expect(first('Hotel')).toBe('Unterkunft');
    expect(first('Klopapier')).toBe('Haushaltsbedarf');
    expect(first('Shampoo')).toBe('Körperpflege & Kosmetik');
    expect(first('Puzzle')).toBe('Hobby & Freizeitbedarf');
  });
  it('ordnet die Beschreibung automatisch zu – Gegenstand vor Laden', () => {
    const cat = (t: string) => ctx.catById.get(categoryForText(t, [], ctx.merchants, ctx.categories) ?? '')?.name;
    expect(cat('Aldi')).toBe('Supermarkt');
    expect(cat('Aldi Klopapier')).toBe('Haushaltsbedarf');
    expect(cat('Müller Haarwachs')).toBe('Körperpflege & Kosmetik');
    expect(cat('Müller')).toBe('Drogerie & Haushalt');
    expect(cat('Zahnpastatube')).toBe('Körperpflege & Kosmetik');
    expect(cat('Spende Tierheim')).toBe('Spenden');
    expect(cat('Eintritt Freibad')).toBe('Ausflüge & Eintritte');
    expect(cat('xyz')).toBeUndefined();
  });
  it('lernt aus eigenen früheren Buchungen und eigenen Stichwörtern', () => {
    const spenden = ctx.categories.find((c) => c.name === 'Spenden')!.id;
    const history = buildHistory([tx('1', 'Bergwacht', spenden), tx('2', 'Bergwacht', spenden, '2030-04-01')]);
    expect(first('bergw', history)).toBe('Spenden');
    expect(categoryForText('bergwacht', history, ctx.merchants)).toBe(spenden);
    const hobby = ctx.categories.find((c) => c.name === 'Hobby & Freizeitbedarf')!;
    const own = ctx.categories.map((c) => (c.id === hobby.id ? { ...c, keywords: ['Angelschein'] } : c));
    expect(categoryForText('Angelschein 2030', [], ctx.merchants, own)).toBe(hobby.id);
  });
  it('liefert nichts bei leerer Eingabe und nichts Unpassendes', () => {
    expect(suggestCategories('', ctx, 'expense')).toEqual([]);
    expect(suggestCategories('xyzqq', ctx, 'expense')).toEqual([]);
  });
  it('Einnahmen-Kategorien getrennt von Ausgaben', () => {
    const hits = suggestCategories('Gehalt', ctx, 'income');
    expect(ctx.catById.get(hits[0].id)?.name).toBe('Arbeitseinkommen');
    expect(hits.every((h) => ctx.catById.get(h.id)?.group === 'income')).toBe(true);
  });
});

describe('Vorschläge für Beschreibung / Laden', () => {
  it('schlägt frühere Eingaben und Läden vor, häufige zuerst, mit Kategorie und letztem Betrag', () => {
    const lm = ctx.categories.find((c) => c.name === 'Supermarkt')!.id;
    const kl = ctx.categories.find((c) => c.name === 'Kleidung & Schuhe')!.id;
    const history = buildHistory([
      tx('1', 'Hofladen Huber', lm, '2030-01-02', 500), tx('2', 'Hofladen Huber', lm, '2030-02-02', 650),
      tx('3', 'Hosen-Shop', kl, '2030-01-05'), tx('4', 'Ausgleich März', lm)
    ]);
    const hits = suggestTexts('ho', history, ctx.merchants);
    expect(hits[0].text).toBe('Hofladen Huber');
    expect(hits[0].categoryId).toBe(lm);
    expect(hits[0].amount).toBe(650);
    expect(hits.some((h) => h.text === 'Hosen-Shop')).toBe(true);
    expect(suggestTexts('Ausgl', history, ctx.merchants)).toEqual([]); // Abgleich-/Ausgleichsbuchungen nicht vorschlagen
    expect(suggestTexts('lid', [], ctx.merchants)[0].text).toBe('Lidl'); // Läden-Regeln
  });
  it('häufigste Kategorie gewinnt', () => {
    const a = ctx.categories.find((c) => c.name === 'Supermarkt')!.id;
    const b = ctx.categories.find((c) => c.name === 'Haushaltsbedarf')!.id;
    const h = buildHistory([tx('1', 'Markt X', a), tx('2', 'Markt X', a), tx('3', 'Markt X', b)]);
    expect(h[0].categoryId).toBe(a);
  });
  it('normalisiert Umlaute und Sonderzeichen', () => {
    expect(norm('Bäckerei Über-Groß!')).toBe('baeckerei ueber gross');
  });
});

describe('„Wofür?“ und „Wo?“', () => {
  const name = (text: string, shop: string, txs: Transaction[] = []) => {
    const id = categoryForEntry(text, shop, buildHistory(txs, 'expense', 'text'), buildHistory(txs, 'expense', 'merchant'), ctx.merchants, ctx.categories);
    return id && ctx.catById.get(id)?.name;
  };
  const buy = (id: string, text: string | undefined, merchant: string, categoryId: string) => ({ ...tx(id, '', categoryId), text, merchant }) as Transaction;

  it('der Gegenstand entscheidet, der Laden hilft nur aus', () => {
    expect(name('Brettspiel', 'Amazon')).toBe('Hobby & Freizeitbedarf');
    expect(name('Klopapier', 'Aldi')).toBe('Haushaltsbedarf');
    expect(name('', 'Aldi')).toBe('Supermarkt');
    expect(name('irgendwas', 'Aldi')).toBe('Supermarkt');
    expect(name('Aldi', '')).toBe('Supermarkt'); // Laden im falschen Feld geht auch
  });
  it('„Sonstiges“ gilt nicht als erkannt', () => {
    expect(name('', 'Amazon')).toBeUndefined();
    expect(name('Xyz', 'Amazon')).toBeUndefined();
  });
  it('ein Gegenstand von einem Laden prägt nicht den Laden', () => {
    const hobby = ctx.categories.find((c) => c.name === 'Hobby & Freizeitbedarf')!.id;
    const txs = [buy('1', 'Brettspiel', 'Laden X', hobby)];
    expect(name('', 'Laden X', txs)).toBeUndefined();
    expect(name('', 'Laden X', [...txs, buy('2', undefined, 'Laden X', hobby)])).toBe('Hobby & Freizeitbedarf');
  });
  it('zusammengesetzte Wörter: nur mit echtem Wortteil davor', () => {
    expect(name('Kartenspiel', '')).toBe('Hobby & Freizeitbedarf');
    expect(name('Winterschuhe', '')).toBe('Kleidung & Schuhe');
    expect(name('Eiscreme', '')).toBe('Lebensmittel & Getränke');
    expect(name('Haarfarbe', '')).toBe('Körperpflege & Kosmetik');
    expect(name('Kleine', '')).toBeUndefined(); // nicht „Leine“
  });
});

describe('Läden-Leiste', () => {
  const buy = (id: string, merchant: string | undefined, date: string, text?: string) => ({ ...tx(id, '', 'exp-sonstiges', date), text, merchant }) as Transaction;
  const labels = (txs: Transaction[]) => rankShops(txs, ctx.merchants, '2030-06-30').map((x) => x.label);

  it('alle benutzten Läden, die häufigsten zuerst, danach unbenutzte Vorschläge', () => {
    const got = labels([buy('1', 'Laden A', '2030-06-01'), buy('2', 'Laden B', '2030-06-02'), buy('3', 'laden b', '2030-06-03'), buy('4', 'Laden C', '2030-06-04'), buy('5', 'Laden B', '2030-06-05'), buy('6', 'Laden C', '2030-06-06')]);
    expect(got.slice(0, 3)).toEqual(['Laden B', 'Laden C', 'Laden A']);
    expect(got).toContain('Aldi');
    expect(new Set(got.map((x) => x.toLowerCase())).size).toBe(got.length);
  });
  it('früher oft besuchte Läden rücken nach hinten', () => {
    const old = [1, 2, 3, 4].map((n) => buy(`o${n}`, 'Früher', `2028-01-0${n}`));
    expect(labels([...old, buy('n1', 'Neu', '2030-06-20'), buy('n2', 'Neu', '2030-06-21')]).slice(0, 2)).toEqual(['Neu', 'Früher']);
  });
  it('Laden im alten Beschreibungsfeld zählt mit, andere Beschreibungen nicht', () => {
    const got = labels([buy('1', undefined, '2030-06-01', 'Lidl'), buy('2', undefined, '2030-06-01', 'Schuhe')]);
    expect(got[0]).toBe('Lidl');
    expect(labels([buy('1', 'lidl', '2030-06-01')])[0]).toBe('Lidl'); // gepflegte Schreibweise
    expect(got).not.toContain('Schuhe');
  });
});
