/**
 * Vorschläge beim Erfassen: passende Kategorien und bereits verwendete Beschreibungen/Läden.
 * Quellen: Kategorienamen, eingebaute Stichwörter, Läden-Regeln und die eigenen bisherigen Buchungen
 * (was man schon einmal eingegeben hat, lernt die App so automatisch mit).
 */
import type { Category, MerchantRule, Transaction } from '../db/schema';

/** Kleinbuchstaben, Umlaute vereinheitlicht, nur Buchstaben/Ziffern/Leerzeichen */
export function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Eingebaute Stichwörter je Kategoriename (Haupt- oder Unterkategorie), bewusst allgemein gehalten.
 * Greift auch für selbst angelegte Kategorien mit demselben Namen. Eigene Stichwörter kann jeder
 * Nutzer zusätzlich je Kategorie hinterlegen (Feld „keywords“).
 */
const KEYWORDS: Record<string, string[]> = {
  'lebensmittel getraenke': ['lebensmittel', 'einkauf', 'wocheneinkauf', 'obst', 'gemuese', 'fleisch', 'wurst', 'kaese', 'metzger', 'metzgerei', 'markt', 'wochenmarkt', 'eiscreme'],
  supermarkt: ['supermarkt', 'discounter', 'wocheneinkauf'],
  baecker: ['brot', 'broetchen', 'semmel', 'brezel', 'breze', 'kuchen', 'baeckerei', 'konditorei', 'torte'],
  getraenke: ['getraenke', 'wasser', 'saft', 'bier', 'wein', 'sprudel', 'getraenkekasten', 'pfand'],
  'drogerie haushalt': ['drogerie'],
  'koerperpflege kosmetik': ['shampoo', 'duschgel', 'seife', 'haarfarbe', 'zahnpasta', 'zahnbuerste', 'deo', 'creme', 'kosmetik', 'makeup', 'schminke', 'haarwachs', 'haargel', 'haarspray', 'rasierer', 'parfum', 'sonnencreme', 'hygiene', 'nagellack', 'wattepads'],
  haushaltsbedarf: ['putzmittel', 'reiniger', 'spuelmittel', 'waschmittel', 'weichspueler', 'toilettenpapier', 'klopapier', 'kuechenrolle', 'taschentuecher', 'muellbeutel', 'schwamm', 'batterien', 'gluehbirne', 'alufolie', 'frischhaltefolie', 'backpapier'],
  friseur: ['friseur', 'frisoer', 'haarschnitt', 'barbier', 'barber'],
  'essen gehen': ['restaurant', 'pizza', 'pizzeria', 'doener', 'imbiss', 'cafe', 'mittagessen', 'abendessen', 'lieferdienst', 'burger', 'eisdiele', 'bar', 'kneipe', 'kantine', 'sushi', 'brunch', 'gaststaette', 'wirtshaus', 'biergarten', 'essen gehen'],
  mobilitaet: ['auto', 'fahrt'],
  'tanken laden': ['tanken', 'benzin', 'diesel', 'sprit', 'tankstelle', 'ladesaeule', 'adblue'],
  'werkstatt wartung': ['werkstatt', 'reifen', 'reifenwechsel', 'inspektion', 'tuev', 'oelwechsel', 'autowaesche', 'waschanlage', 'scheibenwischer'],
  'bus bahn': ['bus', 'bahn', 'zug', 'fahrkarte', 'bahnticket', 'deutschlandticket', 'nahverkehr', 'ubahn', 'sbahn', 'tram', 'taxi'],
  parken: ['parken', 'parkhaus', 'parkschein', 'parkplatz', 'parkgebuehr'],
  'wohnen garten': ['wohnen'],
  einrichtung: ['moebel', 'deko', 'dekoration', 'lampe', 'teppich', 'vorhang', 'bettwaesche', 'handtuch', 'geschirr', 'kissen', 'regal'],
  'baumarkt reparaturen': ['baumarkt', 'werkzeug', 'schrauben', 'farbe', 'handwerker', 'reparatur', 'material'],
  garten: ['garten', 'erde', 'blumenerde', 'duenger', 'rasen', 'samen', 'pflanzen', 'blumen', 'gartencenter', 'gaertnerei'],
  freizeit: ['freizeit'],
  'ausfluege eintritte': ['ausflug', 'eintritt', 'zoo', 'tierpark', 'freizeitpark', 'museum', 'schwimmbad', 'freibad', 'hallenbad', 'therme', 'sauna', 'minigolf', 'bowling', 'ausstellung'],
  'kultur veranstaltungen': ['kino', 'konzert', 'theater', 'oper', 'festival', 'veranstaltung', 'kabarett', 'musical', 'stadion', 'show'],
  'sport fitness': ['sport', 'fitness', 'fitnessstudio', 'vereinsbeitrag', 'sportschuhe', 'trikot', 'yoga'],
  'hobby freizeitbedarf': ['hobby', 'basteln', 'bastelbedarf', 'spiel', 'spiele', 'brettspiel', 'gesellschaftsspiel', 'kartenspiel', 'puzzle', 'wolle', 'naehen', 'angeln', 'modellbau', 'instrument', 'malen'],
  medien: ['buch', 'buecher', 'zeitschrift', 'zeitung', 'film', 'dvd', 'musik', 'hoerbuch', 'videospiel', 'game', 'streaming', 'netflix'],
  'urlaub reisen': ['urlaub', 'reise'],
  unterkunft: ['hotel', 'ferienwohnung', 'pension', 'hostel', 'unterkunft', 'camping', 'campingplatz'],
  anreise: ['flug', 'flughafen', 'mietwagen', 'fernbus', 'anreise', 'faehre'],
  'unternehmungen vor ort': ['souvenir', 'stadtfuehrung'],
  'kleidung schuhe': ['kleidung', 'schuhe', 'hose', 'jacke', 'shirt', 'pullover', 'kleid', 'socken', 'unterwaesche', 'mantel', 'muetze', 'tasche', 'guertel'],
  gesundheit: ['gesundheit'],
  apotheke: ['apotheke', 'medikament', 'medikamente', 'tabletten', 'salbe', 'pflaster'],
  'arzt behandlung': ['arzt', 'zahnarzt', 'praxis', 'zuzahlung', 'behandlung', 'physiotherapie', 'physio', 'heilpraktiker', 'massage'],
  'brille hilfsmittel': ['brille', 'kontaktlinsen', 'optiker', 'hoergeraet', 'hilfsmittel'],
  'geschenke feiern': ['geschenk', 'geschenke', 'geburtstag', 'hochzeit', 'taufe', 'weihnachten', 'mitbringsel', 'gutschein', 'feier', 'party', 'blumenstrauss'],
  spenden: ['spende', 'spenden', 'kirche', 'kollekte', 'hilfsorganisation', 'sammlung', 'charity'],
  technik: ['handy', 'smartphone', 'computer', 'laptop', 'tablet', 'kabel', 'ladegeraet', 'kopfhoerer', 'fernseher', 'software', 'zubehoer', 'elektronik', 'drucker', 'druckerpatrone'],
  kinder: ['kinder', 'kita', 'kindergarten', 'schule', 'spielzeug', 'windeln', 'babysitter', 'kinderkleidung', 'schulsachen'],
  haustiere: ['tierfutter', 'futter', 'hund', 'katze', 'tierarzt', 'katzenstreu', 'leine'],
  bildung: ['kurs', 'weiterbildung', 'seminar', 'lehrbuch', 'studium', 'schulung', 'volkshochschule'],
  sonstiges: ['sonstiges', 'diverses'],
  arbeitseinkommen: ['gehalt', 'lohn', 'arbeit'],
  nebenbeschaeftigungen: ['nebenjob', 'minijob', 'honorar'],
  zinsen: ['zinsen', 'dividende', 'ertrag'],
  finanzamt: ['steuer', 'erstattung', 'steuererstattung'],
  'sonstige einnahmen': ['verkauf', 'kleinanzeigen', 'rueckzahlung']
};

/** Stichwörter einer Kategorie: eingebaute + eigene */
const keywordsOf = (c: Category) => [...(KEYWORDS[norm(c.name)] ?? []), ...(c.keywords ?? []).map(norm).filter(Boolean)];

export interface CatHit { id: string; reason?: string }

interface Ctx { categories: Category[]; catById: Map<string, Category>; merchants: MerchantRule[]; txs: Transaction[] }

const words = (s: string) => norm(s).split(' ').filter(Boolean);
/** Passt die Eingabe zu einem Text? (jedes eingegebene Wort ist Wortanfang im Text, ab 3 Zeichen auch innerhalb) */
function matches(query: string, target: string): number {
  const q = words(query);
  if (!q.length) return 0;
  const t = norm(target);
  const tw = t.split(' ');
  let score = 0;
  for (const w of q) {
    if (tw.some((x) => x === w)) score += 3;
    else if (tw.some((x) => x.startsWith(w))) score += 2;
    else if (w.length >= 3 && t.includes(w)) score += 1;
    else return 0;
  }
  return score;
}

/** Bisherige Beschreibungen/Läden mit ihrer häufigsten Kategorie */
export interface HistoryItem { text: string; categoryId?: string; count: number; last: string; amount?: number }

/**
 * field: 'any' = Laden oder Beschreibung (für die Kategoriesuche), 'text' = nur „Wofür?“, 'merchant' = nur „Wo?“.
 * Beim Laden zählt die Kategorie nur, wenn kein Gegenstand dabeistand: Ein Brettspiel von Amazon
 * macht Amazon nicht zum Hobby-Laden.
 */
export function buildHistory(txs: Transaction[], kind: 'expense' | 'income' = 'expense', field: 'any' | 'text' | 'merchant' = 'any'): HistoryItem[] {
  const map = new Map<string, { text: string; cats: Map<string, number>; count: number; last: string; amount?: number }>();
  for (const t of txs) {
    if (t.deleted || t.kind !== kind || t.amount < 0) continue; // Rückzahlungen sind keine Käufe
    const label = ((field === 'any' ? t.merchant || t.text : t[field]) || '').trim();
    if (!label || label.length < 2 || /^(abgleich|ausgleich)\b/i.test(label)) continue;
    const key = norm(label);
    if (!key) continue;
    let e = map.get(key);
    if (!e) { e = { text: label, cats: new Map(), count: 0, last: '' }; map.set(key, e); }
    e.count++;
    if (t.date >= e.last) { e.last = t.date; e.text = label; e.amount = t.amount; }
    if (t.categoryId && !(field === 'merchant' && t.text)) e.cats.set(t.categoryId, (e.cats.get(t.categoryId) ?? 0) + 1);
  }
  return [...map.values()].map((e) => ({
    text: e.text, count: e.count, last: e.last, amount: e.amount,
    categoryId: [...e.cats.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  }));
}

/** Vorschläge für Beschreibung / Laden beim Tippen */
export function suggestTexts(query: string, history: HistoryItem[], merchants: MerchantRule[], n = 6): HistoryItem[] {
  if (norm(query).length < 1) return [];
  const pool = new Map<string, HistoryItem & { score: number }>();
  for (const h of history) {
    const m = matches(query, h.text);
    if (m) pool.set(norm(h.text), { ...h, score: m * 10 + Math.min(h.count, 30) + (h.last >= recent() ? 5 : 0) });
  }
  for (const r of merchants) {
    const m = Math.max(matches(query, r.label), matches(query, r.pattern));
    const key = norm(r.label);
    if (m && !pool.has(key)) pool.set(key, { text: r.label, categoryId: r.categoryId, count: 0, last: '', score: m * 10 + (r.quick ? 3 : 0) });
  }
  const q = norm(query);
  return [...pool.values()]
    .filter((x) => norm(x.text) !== q)
    .sort((a, b) => b.score - a.score || b.count - a.count)
    .slice(0, n);
}
function recent() {
  return new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
}

/** Pfadname einer Kategorie, z. B. „Geschenke & Spenden › Spende“ */
export function catPath(c: Category | undefined, catById: Map<string, Category>): string {
  if (!c) return '';
  const parent = c.parentId ? catById.get(c.parentId) : undefined;
  return parent ? `${parent.name} › ${c.name}` : c.name;
}

/** Kategorie-Vorschläge zur Eingabe (Name, Stichwort, Laden-Regel, eigene frühere Buchungen) */
export function suggestCategories(query: string, ctx: Ctx, group: 'expense' | 'income' | 'bill', history?: HistoryItem[], n = 6): CatHit[] {
  if (!norm(query)) return [];
  const score = new Map<string, { s: number; reason?: string }>();
  const add = (id: string | undefined, s: number, reason?: string) => {
    if (!id) return;
    const c = ctx.catById.get(id);
    if (!c || c.archived || c.deleted || c.group !== group) return;
    const cur = score.get(id);
    if (!cur || s > cur.s) score.set(id, { s, reason: reason ?? cur?.reason });
  };
  // 1) Name der Kategorie selbst (stärkster Treffer)
  const direct = new Set<string>();
  for (const c of ctx.categories) {
    if (c.group !== group || c.archived || c.deleted) continue;
    const m = matches(query, c.name);
    if (m) { add(c.id, 120 + m * 10 + (c.parentId ? 1 : 0)); direct.add(c.id); }
    for (const k of keywordsOf(c)) {
      const km = matches(query, k) || (compound(norm(query), k) ? 1 : 0);
      if (km) add(c.id, 80 + km * 5 + (c.parentId ? 2 : 0), k);
    }
  }
  // 2) Nur über den Namen der Hauptkategorie gefunden: schwach – und gar nicht, wenn die Hauptkategorie
  //    selbst schon passt (sonst erscheinen alle Geschwister, z. B. dreimal „… & Spenden“)
  for (const c of ctx.categories) {
    if (c.group !== group || c.archived || c.deleted || !c.parentId || direct.has(c.id) || direct.has(c.parentId)) continue;
    const parent = ctx.catById.get(c.parentId);
    const m = parent ? matches(query, `${parent.name} ${c.name}`) : 0;
    if (m) add(c.id, 30 + m * 5);
  }
  for (const r of ctx.merchants) {
    const m = Math.max(matches(query, r.label), matches(query, r.pattern));
    if (m) add(r.categoryId, 70 + m * 5, r.label);
  }
  for (const h of history ?? []) {
    const m = matches(query, h.text);
    if (m && h.categoryId) add(h.categoryId, 60 + m * 5 + Math.min(h.count, 20), h.text);
  }
  return [...score.entries()]
    .sort((a, b) => b[1].s - a[1].s)
    .slice(0, n)
    .map(([id, v]) => ({ id, reason: v.reason }));
}

/** Zusammengesetztes Wort, das auf ein Stichwort endet („Brettspiel“ → „spiel“); der Wortteil davor muss echt sein */
const compound = (w: string, k: string) => k.length >= 5 && w.length >= k.length + 3 && w.endsWith(k);

/** Wörter eines Textes, die ein Stichwort bzw. einen Kategorienamen eindeutig treffen */
function keywordCategory(text: string, categories: Category[], group: 'expense' | 'income' | 'bill', skip: string[] = []): string | undefined {
  const words = norm(text).split(' ').filter((w) => w.length >= 3 && !skip.includes(w));
  if (!words.length) return undefined;
  const full = ` ${norm(text)} `;
  let best: { id: string; s: number } | undefined;
  for (const c of categories) {
    if (c.group !== group || c.archived || c.deleted) continue;
    for (const k of [...keywordsOf(c), norm(c.name)]) {
      if (!k) continue;
      const hit = k.includes(' ') ? full.includes(` ${k} `) : words.some((w) => w === k || (k.length >= 5 && w.startsWith(k)) || compound(w, k));
      if (!hit) continue;
      const s = k.length + (c.parentId ? 2 : 0); // spezifischere Treffer bevorzugen
      if (!best || s > best.s) best = { id: c.id, s };
    }
  }
  return best?.id;
}

/** „Sonstiges“ ist keine erkannte Kategorie, sondern der Auffang */
const UNKNOWN = 'exp-sonstiges';

/**
 * Kategorie zu einer Beschreibung/einem Laden:
 * 1. genau so schon einmal gebucht → dieselbe Kategorie
 * 2. ein Gegenstand im Text passt zu einem Stichwort (z. B. „Aldi Klopapier“ → Haushaltsbedarf)
 * 3. Laden-Regel (z. B. „Aldi“ → Supermarkt)
 */
export function categoryForText(text: string, history: HistoryItem[], merchants: MerchantRule[], categories?: Category[]): string | undefined {
  const key = norm(text);
  if (!key) return undefined;
  const exact = history.find((h) => norm(h.text) === key && h.categoryId && h.categoryId !== UNKNOWN);
  if (exact) return exact.categoryId;
  const t = text.toLowerCase();
  const rule = [...merchants].filter((r) => !r.deleted).sort((a, b) => b.pattern.length - a.pattern.length).find((r) => t.includes(r.pattern));
  if (categories) {
    const kw = keywordCategory(text, categories, 'expense', rule ? [norm(rule.pattern)] : []);
    if (kw) return kw;
  }
  return rule?.categoryId;
}

/**
 * Kategorie zu „Wofür?“ und „Wo?“: Der Gegenstand entscheidet, der Laden hilft nur, wenn der
 * Gegenstand nichts verrät. undefined = nicht erkannt (wird als „Sonstiges“ gespeichert).
 */
export function categoryForEntry(text: string, shop: string, items: HistoryItem[], shops: HistoryItem[], merchants: MerchantRule[], categories: Category[]): string | undefined {
  const usable = (id?: string) => (id && id !== UNKNOWN && categories.some((c) => c.id === id && !c.deleted) ? id : undefined);
  return usable(categoryForText(text, items, merchants, categories))
    ?? usable(categoryForText(shop, shops, merchants, categories))
    ?? usable(categoryForText(shop, items, merchants, categories));
}

/**
 * Alle schon benutzten Läden, die häufigsten zuerst. Neuere Einkäufe zählen mehr (nach einem halben Jahr
 * noch halb), damit ein früher oft besuchter Laden langsam nach hinten rückt. Danach die Schnellwahl-Läden,
 * in denen noch nie eingekauft wurde.
 */
export function rankShops(txs: Transaction[], merchants: MerchantRule[], today: string): { label: string; count: number }[] {
  const rules = merchants.filter((m) => !m.deleted);
  const known = new Map(rules.map((m) => [norm(m.label), m.label]));
  const now = Date.parse(today);
  const map = new Map<string, { label: string; count: number; score: number; last: string }>();
  for (const t of txs) {
    if (t.deleted || t.kind !== 'expense' || t.amount < 0) continue;
    // früher stand der Laden auch im Beschreibungsfeld – dann zählt er, wenn er als Laden bekannt ist
    const label = t.merchant?.trim() || known.get(norm(t.text ?? ''));
    const key = norm(label ?? '');
    if (!label || !key) continue;
    const e = map.get(key) ?? { label: known.get(key) ?? label, count: 0, score: 0, last: '' };
    e.count++;
    e.score += 0.5 ** (Math.max(0, now - Date.parse(t.date)) / (182 * 864e5));
    if (t.date >= e.last) { e.last = t.date; e.label = known.get(key) ?? label; } // gepflegte Schreibweise geht vor
    map.set(key, e);
  }
  const used = [...map.values()].sort((a, b) => b.score - a.score || a.label.localeCompare(b.label, 'de'));
  const rest = rules.filter((m) => m.quick && !map.has(norm(m.label))).map((m) => ({ label: m.label, count: 0 }));
  return [...used.map(({ label, count }) => ({ label, count })), ...rest];
}
