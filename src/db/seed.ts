/**
 * Neutrale Startdaten für eine neue, leere App: Konten, Kategorien und allgemein bekannte Läden.
 * Enthält bewusst KEINE persönlichen Daten (keine Beträge, Verträge, Namen).
 * Persönliche Fixkosten, Töpfe usw. kommen über „Mehr → Startdaten / Daten importieren“
 * aus einer privaten Datei (Ordner privat/, wird nie hochgeladen) oder über den Excel-Import.
 */
import { db, GENESIS, type Account, type Category, type MerchantRule } from './schema';
import { deviceId } from './meta';
import { currentMonth } from '../lib/dates';
type Seed<T> = Omit<T, 'updatedAt' | 'deviceId'>;

const accounts: Seed<Account>[] = [
  { id: 'acc-giro', name: 'Girokonto', kind: 'giro', isBudget: 1, order: 1 },
  { id: 'acc-tagesgeld', name: 'Tagesgeld', kind: 'tagesgeld', order: 2 },
  { id: 'acc-depot', name: 'Broker / Depot', kind: 'depot', order: 3 }
];

/**
 * Standard-Ausgabenkategorien (Version 2): allgemeine Lebensbereiche, für jeden verständlich.
 * IDs bisheriger Kategorien bleiben erhalten (umbenannt bzw. verschoben), damit Verlauf und Import weiter passen.
 * optional = beim Start ausgeblendet, unter „Mehr → Kategorien“ zuschaltbar.
 */
export interface SeedCat { id: string; name: string; icon: string; color: string; hint: string; subs: [string, string][]; optional?: boolean }
export const EXPENSE_TREE: SeedCat[] = [
  { id: 'exp-lebensmittel', name: 'Lebensmittel & Getränke', icon: '🛒', color: '#1baf7a', hint: 'Supermarkt, Bäcker, Metzger, Getränke',
    subs: [['exp-lebensmittel-supermarkt', 'Supermarkt'], ['exp-lebensmittel-bäcker', 'Bäcker'], ['exp-lebensmittel-getraenke', 'Getränke']] },
  { id: 'exp-drogerie', name: 'Drogerie & Haushalt', icon: '🧴', color: '#0f9fb0', hint: 'Körperpflege, Kosmetik, Putz- und Waschmittel, Toilettenpapier, Friseur',
    subs: [['exp-drogerie-koerperpflege', 'Körperpflege & Kosmetik'], ['exp-haus-haushalt', 'Haushaltsbedarf'], ['exp-drogerie-friseur', 'Friseur']] },
  { id: 'exp-essen', name: 'Essen gehen', icon: '🍽️', color: '#d9822b', hint: 'Restaurant, Café, Imbiss, Bar, Lieferdienst, Kantine', subs: [] },
  { id: 'exp-mobilitaet', name: 'Mobilität', icon: '🚗', color: '#eb6834', hint: 'Tanken, Laden, Werkstatt, Bus und Bahn, Parken, Taxi',
    subs: [['exp-mobilitaet-tanken', 'Tanken & Laden'], ['exp-mobilitaet-auto', 'Werkstatt & Wartung'], ['exp-mobilitaet-oepnv', 'Bus & Bahn'], ['exp-mobilitaet-parken', 'Parken']] },
  { id: 'exp-haus', name: 'Wohnen & Garten', icon: '🏡', color: '#2f8f3a', hint: 'Möbel, Deko, Baumarkt, Reparaturen, Garten',
    subs: [['exp-haus-einrichtung', 'Einrichtung'], ['exp-haus-hauswartung', 'Baumarkt & Reparaturen'], ['exp-haus-garten', 'Garten']] },
  { id: 'exp-freizeit', name: 'Freizeit', icon: '🎟️', color: '#6250d6', hint: 'Ausflüge ohne Übernachtung, Eintritte, Kino, Konzert, Sport, Hobby, Bücher',
    subs: [['exp-freizeit-aktivitäten', 'Ausflüge & Eintritte'], ['exp-freizeit-kultur', 'Kultur & Veranstaltungen'], ['exp-freizeit-sport', 'Sport & Fitness'],
      ['exp-freizeit-hobby', 'Hobby & Freizeitbedarf'], ['exp-freizeit-unterhaltung', 'Medien']] },
  { id: 'exp-urlaub', name: 'Urlaub & Reisen', icon: '✈️', color: '#4aa3b8', hint: 'Alles rund um Reisen mit Übernachtung: Unterkunft, Anreise, vor Ort',
    subs: [['exp-urlaub-unterkunft', 'Unterkunft'], ['exp-urlaub-anreise', 'Anreise'], ['exp-urlaub-vor-ort', 'Unternehmungen vor Ort']] },
  { id: 'exp-kleidung', name: 'Kleidung & Schuhe', icon: '👕', color: '#eda100', hint: 'Kleidung, Schuhe, Accessoires', subs: [] },
  { id: 'exp-gesundheit', name: 'Gesundheit', icon: '💊', color: '#e34948', hint: 'Apotheke, Arzt, Zuzahlungen, Brille',
    subs: [['exp-gesundheit-apotheke', 'Apotheke'], ['exp-gesundheit-arzt', 'Arzt & Behandlung'], ['exp-gesundheit-hilfsmittel', 'Brille & Hilfsmittel']] },
  { id: 'exp-geschenke', name: 'Geschenke & Feiern', icon: '🎁', color: '#e87ba4', hint: 'Geschenke, Geburtstage, Feste, Mitbringsel', subs: [] },
  { id: 'exp-spenden', name: 'Spenden', icon: '🤝', color: '#b0607a', hint: 'Spenden an Vereine, Organisationen, Kirche', subs: [] },
  { id: 'exp-elektronik', name: 'Technik', icon: '💻', color: '#2a78d6', hint: 'Geräte, Zubehör, Software', subs: [] },
  { id: 'exp-kinder', name: 'Kinder', icon: '🧸', color: '#c98a3a', hint: 'Kinderkleidung, Spielzeug, Betreuung, Schule', subs: [], optional: true },
  { id: 'exp-haustiere', name: 'Haustiere', icon: '🐾', color: '#8f6f4e', hint: 'Futter, Tierarzt, Zubehör', subs: [], optional: true },
  { id: 'exp-bildung', name: 'Bildung', icon: '📚', color: '#5a6fb3', hint: 'Kurse, Weiterbildung, Lernmaterial', subs: [], optional: true },
  { id: 'exp-sonstiges', name: 'Sonstiges', icon: '📦', color: '#8a93a3', hint: 'Wenn nichts anderes passt', subs: [] }
];

/** Alte Standard-Kategorien, die in neue übergehen (Version 1 → 2) */
export const CATEGORY_MERGE_V2: Record<string, string> = {
  'exp-freizeit-essen-gehen': 'exp-essen',
  'exp-freizeit-ausgehen-freunde': 'exp-essen',
  'exp-geschenke-geschenke-feiern': 'exp-geschenke',
  'exp-geschenke-spende': 'exp-spenden',
  'exp-haus-pflanzen': 'exp-haus-garten'
};
/** Kennzeichen: Die Kategorien sind auf dem Stand von Version 2 */
export const CATEGORY_V2_MARKER = 'exp-essen';

/**
 * Löschvermerke der übergegangenen alten Kategorien („geht über in …“). Sie sind das dauerhafte
 * Kennzeichen, dass die Kategorien auf Version 2 stehen, und werden mit synchronisiert.
 */
export function retiredV2Categories(): Omit<Category, 'updatedAt' | 'deviceId'>[] {
  const names: Record<string, string> = { 'exp-freizeit-essen-gehen': 'Essen gehen (alt)', 'exp-freizeit-ausgehen-freunde': 'Ausgehen / Freunde (alt)', 'exp-geschenke-geschenke-feiern': 'Geschenke & Feiern (alt)', 'exp-geschenke-spende': 'Spende (alt)', 'exp-haus-pflanzen': 'Pflanzen (alt)' };
  return Object.entries(CATEGORY_MERGE_V2).map(([id, to], order) => ({ id, name: names[id] ?? id, group: 'expense', order, archived: 1, deleted: 1, mergedInto: to }));
}

const incomeCats: [string, string, string, string][] = [
  ['inc-gehalt', 'Arbeitseinkommen', '💼', '#2a78d6'],
  ['inc-neben', 'Nebenbeschäftigungen', '🧰', '#6250d6'],
  ['inc-zinsen', 'Zinsen', '📈', '#eda100'],
  ['inc-finanzamt', 'Finanzamt', '🧾', '#eb6834'],
  ['inc-sonstige', 'Sonstige Einnahmen', '➕', '#8a93a3']
];

const billCats: [string, string, string, string][] = [
  ['bill-wohnen', 'Wohnen & Energie', '💡', '#eb6834'],
  ['bill-abos', 'Abos & Kommunikation', '📱', '#2a78d6'],
  ['bill-familie', 'Familie', '👨‍👧', '#e87ba4'],
  ['bill-versicherung', 'Versicherungen', '🛡️', '#1baf7a'],
  ['bill-raten', 'Raten & Schulden', '💳', '#e34948'],
  ['bill-ruecklagen', 'Rücklagen (Töpfe)', '🫙', '#eda100']
];

export function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9äöüß]+/g, '-').replace(/^-|-$/g, '');
}

/** Standard-Kategorien als Datensätze (Ausgaben v2, Einnahmen, Fixkosten) */
export function buildCategories(): Seed<Category>[] {
  const out: Seed<Category>[] = [];
  EXPENSE_TREE.forEach((m, i) => {
    out.push({ id: m.id, name: m.name, icon: m.icon, color: m.color, hint: m.hint, group: 'expense', order: i, ...(m.optional ? { archived: 1 as const } : {}) });
    m.subs.forEach(([id, name], j) => out.push({ id, name, group: 'expense', parentId: m.id, order: j }));
  });
  incomeCats.forEach(([id, name, icon, color], i) => out.push({ id, name, icon, color, group: 'income', order: i }));
  billCats.forEach(([id, name, icon, color], i) => out.push({ id, name, icon, color, group: 'bill', order: i }));
  return out;
}

const SUB = (main: string, sub: string) => `exp-${main}-${slug(sub)}`;

export const merchants: Seed<MerchantRule>[] = (
  [
    ['aldi', 'Aldi', SUB('lebensmittel', 'Supermarkt'), 1],
    ['lidl', 'Lidl', SUB('lebensmittel', 'Supermarkt'), 1],
    ['penny', 'Penny', SUB('lebensmittel', 'Supermarkt'), 1],
    ['netto', 'Netto', SUB('lebensmittel', 'Supermarkt'), 1],
    ['edeka', 'Edeka', SUB('lebensmittel', 'Supermarkt'), 1],
    ['rewe', 'Rewe', SUB('lebensmittel', 'Supermarkt'), 0],
    ['bäcker', 'Bäcker', 'exp-lebensmittel-bäcker', 0],
    ['aral', 'Aral', 'exp-mobilitaet-tanken', 0],
    ['esso', 'Esso', 'exp-mobilitaet-tanken', 0],
    ['tanken', 'Tanken', 'exp-mobilitaet-tanken', 0],
    ['parken', 'Parken', 'exp-mobilitaet-parken', 0],
    ['hagebau', 'Hagebaumarkt', 'exp-haus-hauswartung', 1],
    ['obi', 'OBI', 'exp-haus-hauswartung', 0],
    ['ikea', 'IKEA', 'exp-haus-einrichtung', 0],
    ['amazon', 'Amazon', 'exp-sonstiges', 1],
    ['rossmann', 'Rossmann', 'exp-drogerie', 0],
    ['müller', 'Müller', 'exp-drogerie', 0],
    ['apotheke', 'Apotheke', 'exp-gesundheit-apotheke', 0],
    ['kino', 'Kino', 'exp-freizeit-kultur', 0],
    ['mcdonald', "McDonald's", 'exp-essen', 0]
  ] as [string, string, string, number][]
).map(([pattern, label, categoryId, quick], i) => ({ id: `mr-${slug(pattern)}`, pattern, label, categoryId, quick: quick as 0 | 1, order: i }));

export const DEFAULT_SETTINGS: Record<string, unknown> = {
  incomeShiftDay: 25, // Einnahmen ab dem 25. zählen für den Folgemonat
  theme: 'system',
  startMonth: null // erster Monat, ab dem Fixkosten automatisch angelegt werden
};

export async function seedIfEmpty(): Promise<boolean> {
  if ((await db.accounts.count()) > 0) return false;
  const dev = await deviceId();
  // GENESIS-Zeitstempel: jedes Gerät erzeugt dieselben Startdaten; echte Änderungen gewinnen immer
  const meta = { updatedAt: GENESIS, deviceId: dev, deleted: 0 as const };
  await db.transaction('rw', [db.accounts, db.categories, db.merchants, db.settings], async () => {
    await db.accounts.bulkPut(accounts.map((a) => ({ ...a, ...meta })));
    await db.categories.bulkPut(buildCategories().map((c) => ({ ...c, ...meta })));
    await db.categories.bulkPut(retiredV2Categories().map((c) => ({ ...c, updatedAt: GENESIS, deviceId: dev })));
    await db.merchants.bulkPut(merchants.map((m) => ({ ...m, ...meta })));
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      await db.settings.put({ key, value: key === 'startMonth' ? currentMonth() : value });
    }
  });
  return true;
}
