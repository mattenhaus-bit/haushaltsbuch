/**
 * Kategorien: Umstellung auf den Standard-Satz Version 2 und Verwaltung (löschen / zusammenführen / zuschalten).
 *
 * Umstellung (für bestehende Daten, vom Nutzer ausgelöst – mit automatischer Sicherung vorher):
 * - Standard-Kategorien werden angelegt bzw. umbenannt/verschoben (IDs bleiben gleich → Verlauf bleibt).
 * - Einige alte Kategorien gehen in neue über (CATEGORY_MERGE_V2), z. B. „Spende“ → „Spenden“.
 * - Eigene Kategorien des Nutzers bleiben unverändert.
 * Weil Geräte zeitversetzt synchronisieren, repariert repairCategoryRefs() nach jeder Synchronisation
 * Verweise (Buchungen, Fixkosten, Läden, Pläne, Unterkategorien), die noch auf eine übergegangene
 * oder gelöschte Kategorie zeigen. Dazu trägt jede gelöschte Kategorie dauerhaft „mergedInto“
 * (Ziel der Übertragung); der Löschvermerk wird mit synchronisiert.
 */
import { db, type Category, type Transaction } from './schema';
import { deviceId, stampSync } from './meta';
import { CATEGORY_MERGE_V2, CATEGORY_V2_MARKER, EXPENSE_TREE, buildCategories, merchants as seedMerchants, retiredV2Categories } from './seed';
import { exportBackup, mergeCategory, setSetting } from './actions';

const alive = <T extends { deleted?: 0 | 1 }>(x: T | undefined): x is T => !!x && !x.deleted;

/**
 * Sind die Kategorien schon auf Version 2?
 * Kennzeichen sind die Löschvermerke der übergegangenen alten Kategorien (mit Ziel) – sie bleiben,
 * auch wenn „Essen gehen“ später gelöscht wird. Braucht deshalb alle Datensätze einschließlich gelöschter.
 * Nach Einspielen einer älteren Sicherung fehlen die Vermerke (replaceAllData entfernt das Ziel bei nicht
 * enthaltenen Datensätzen) – dann gilt wieder: nicht umgestellt.
 */
export function hasCategoryV2(categories: Category[]): boolean {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const old = Object.keys(CATEGORY_MERGE_V2).map((id) => byId.get(id));
  if (old.some((c) => c?.deleted && c.mergedInto)) return true; // auch wenn ein altes Gerät eine davon zurückbringt
  if (old.some((c) => c && !c.deleted)) return false;
  return alive(byId.get(CATEGORY_V2_MARKER));
}

/** Auffangkategorien: können nicht gelöscht werden (Ziel für alles ohne passende Kategorie) */
export const PROTECTED_CATEGORIES = ['exp-sonstiges', 'inc-sonstige'];

/** Ersatzkategorie, wenn eine gelöschte Kategorie kein Ziel hat */
function fallbackFor(c: Pick<Category, 'group' | 'parentId'>): string | undefined {
  if (c.parentId) return c.parentId;
  return c.group === 'expense' ? 'exp-sonstiges' : c.group === 'income' ? 'inc-sonstige' : undefined;
}

/** Weiterleitungen gelöschter Kategorien bis zu einer lebenden Kategorie verfolgen */
function resolveTarget(id: string, byId: Map<string, Category>, extra: Record<string, string>): string | undefined {
  const seen = new Set<string>();
  let cur: string | undefined = id;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const c = byId.get(cur);
    if (c && !c.deleted) return cur;
    cur = c?.mergedInto ?? extra[cur] ?? (c ? fallbackFor(c) : undefined);
  }
  return undefined;
}

/** Anzahl lebender Verweise auf eine Kategorie */
async function refCount(id: string): Promise<number> {
  return (
    (await db.transactions.where('categoryId').equals(id).filter((t) => !t.deleted).count()) +
    (await db.recurring.filter((r) => !r.deleted && r.categoryId === id).count()) +
    (await db.merchants.filter((m) => !m.deleted && m.categoryId === id).count()) +
    (await db.budgets.filter((b) => !b.deleted && b.categoryId === id).count()) +
    (await db.categories.where('parentId').equals(id).filter((c) => !c.deleted).count())
  );
}

export interface UpgradePlan {
  /** alte Kategorie → neue Kategorie (mit Anzahl betroffener Buchungen) */
  merges: { from: string; to: string; count: number }[];
  /** Standard-Kategorien, die einen neuen Namen oder Platz bekommen */
  renames: { id: string; from: string; to: string }[];
  /** neu hinzukommende Standard-Kategorien */
  added: string[];
  /** eigene Kategorien, die unverändert bleiben */
  kept: string[];
}

const pathOf = (c: Pick<Category, 'name' | 'parentId'>, byId: Map<string, Pick<Category, 'name'>>) => {
  const p = c.parentId ? byId.get(c.parentId) : undefined;
  return p ? `${p.name} › ${c.name}` : c.name;
};

/** Vorschau der Umstellung – ändert nichts */
export function planCategoryUpgrade(categories: Category[], txs: Transaction[]): UpgradePlan {
  const cur = new Map(categories.filter(alive).map((c) => [c.id, c]));
  const target = buildCategories().filter((c) => c.group === 'expense');
  const tById = new Map(target.map((c) => [c.id, c]));
  const counts = new Map<string, number>();
  for (const t of txs) if (!t.deleted && t.categoryId) counts.set(t.categoryId, (counts.get(t.categoryId) ?? 0) + 1);

  const merges = Object.entries(CATEGORY_MERGE_V2)
    .filter(([from]) => cur.has(from))
    .map(([from, to]) => ({ from: pathOf(cur.get(from)!, cur), to: pathOf(tById.get(to)!, tById), count: counts.get(from) ?? 0 }));
  const renames: UpgradePlan['renames'] = [];
  const added: string[] = [];
  for (const t of target) {
    const c = cur.get(t.id);
    if (!c) { if (!t.archived) added.push(pathOf(t, tById)); continue; }
    const before = pathOf(c, cur), after = pathOf(t, tById);
    if (before !== after) renames.push({ id: t.id, from: before, to: after });
  }
  const known = new Set([...tById.keys(), ...Object.keys(CATEGORY_MERGE_V2)]);
  const kept = [...cur.values()].filter((c) => c.group === 'expense' && !known.has(c.id)).map((c) => pathOf(c, cur));
  return { merges, renames, added, kept };
}

/** Umstellung durchführen (vorher automatische Sicherung in „backup:vorKategorien“) */
export async function applyCategoryUpgrade(): Promise<void> {
  await setSetting('backup:vorKategorien', { at: new Date().toISOString(), json: await exportBackup() });
  const dev = await deviceId();
  const target = buildCategories();
  await db.transaction('rw', [db.categories, db.merchants], async () => {
    for (const t of target) {
      const prev = await db.categories.get(t.id);
      if (alive(prev)) {
        if (t.group !== 'expense') continue; // Einnahmen- und Fixkosten-Kategorien bleiben, wie sie sind
        const next = { ...prev, name: t.name, parentId: t.parentId, order: t.order, ...(t.parentId ? {} : { icon: t.icon, color: t.color, hint: t.hint }) };
        if (JSON.stringify(next) !== JSON.stringify(prev)) await db.categories.put(stampSync(next as Category, dev));
      } else {
        await db.categories.put(stampSync({ ...t, deleted: 0 } as Category, dev));
      }
    }
    // Löschvermerke für alte Kategorien, die es auf diesem Gerät nie gab (Kennzeichen der Umstellung)
    for (const r of retiredV2Categories()) if (!(await db.categories.get(r.id))) await db.categories.put(stampSync(r as Category, dev));
    // neue allgemeine Läden-Regeln ergänzen (vorhandene Regeln des Nutzers bleiben unberührt)
    const patterns = new Set((await db.merchants.toArray()).filter((m) => !m.deleted).map((m) => m.pattern));
    for (const m of seedMerchants) if (!patterns.has(m.pattern)) await db.merchants.put(stampSync({ ...m, deleted: 0 }, dev));
  });
  await repairCategoryRefs(true);
}

/**
 * Übergegangene alte Kategorien auflösen: Buchungen, Fixkosten, Läden und Unterkategorien
 * auf die neue Kategorie umhängen und die alte entfernen. Nur wenn Version 2 vorhanden ist; idempotent.
 */
export async function repairCategoryRefs(upgrading = false): Promise<number> {
  const cats = await db.categories.toArray();
  const byId = new Map(cats.map((c) => [c.id, c]));
  const fixed: Record<string, string> = upgrading || hasCategoryV2(cats) ? CATEGORY_MERGE_V2 : {};
  // zu prüfen: feste Übergänge der Umstellung + gelöschte Kategorien mit gespeichertem Ziel
  // Reihenfolge: erst gelöschte Kategorien (ggf. wiederhergestellt), dann die festen Übergänge, die darauf zeigen können
  const candidates = new Set<string>([...cats.filter((c) => c.deleted && c.mergedInto && !(c.id in fixed)).map((c) => c.id), ...Object.keys(fixed)]);
  const dev = await deviceId();
  let changed = 0;
  // Auffangkategorien müssen leben (z. B. falls ein Gerät sie gelöscht hat) – sonst laufen Weiterleitungen ins Leere
  for (const id of PROTECTED_CATEGORIES) {
    const c = byId.get(id);
    if (c?.deleted) {
      const { mergedInto: _drop, ...rest } = c; void _drop;
      const revived = stampSync({ ...rest, deleted: 0, archived: 0 } as Category, dev) as Category;
      await db.categories.put(revived);
      byId.set(id, revived);
      changed++;
    }
  }
  for (const from of candidates) {
    const fromCat = byId.get(from);
    const via = fixed[from] ?? fromCat?.mergedInto;
    if (!via) continue;
    const to = resolveTarget(via, byId, fixed);
    const refs = await refCount(from);
    let keep = false;
    if (refs && to && to !== from) { await mergeCategory(from, to); changed += refs; }
    else if (refs) {
      // Ziel nicht auflösbar: Kategorie sichtbar lassen bzw. wieder sichtbar machen (auch nicht ausgeblendet),
      // statt Verweise ins Leere zeigen zu lassen – gilt auch für Übergänge der Umstellung
      keep = true;
      if (fromCat && (fromCat.deleted || fromCat.archived)) {
        const { mergedInto: _drop, ...rest } = fromCat; void _drop;
        const revived = stampSync({ ...rest, deleted: 0, archived: 0 } as Category, dev) as Category;
        await db.categories.put(revived);
        byId.set(from, revived);
        changed += refs;
      }
    }
    // Übergang der Umstellung: alte Kategorie (auch wenn ein altes Gerät sie zurückgebracht hat) mit Ziel löschen
    if (from in fixed && !keep) {
      const cur = await db.categories.get(from);
      if (cur && (!cur.deleted || cur.mergedInto !== via)) await db.categories.put(stampSync({ ...cur, deleted: 1, mergedInto: via }, dev));
    }
  }
  return changed;
}

/** Wie viele Buchungen, Fixkosten, Planwerte und Unterkategorien hängen an einer Kategorie? */
export async function categoryUsage(id: string) {
  const subs = await db.categories.where('parentId').equals(id).filter((c) => !c.deleted).toArray();
  const ids = [id, ...subs.map((s) => s.id)];
  const txs = await db.transactions.where('categoryId').anyOf(ids).filter((t) => !t.deleted).count();
  const recurring = await db.recurring.filter((r) => !r.deleted && ids.includes(r.categoryId)).count();
  const budgets = await db.budgets.filter((b) => !b.deleted && ids.includes(b.categoryId)).count();
  return { txs, recurring, budgets, subs: subs.length, total: txs + recurring + budgets };
}

/**
 * Kategorie entfernen. Ohne Buchungen/Fixkosten wird sie gelöscht.
 * Sonst muss ein Ziel angegeben werden: alles (auch Unterkategorien) geht dorthin über.
 */
export async function deleteCategory(id: string, mergeInto?: string): Promise<void> {
  const use = await categoryUsage(id);
  const dev = await deviceId();
  const cat = await db.categories.get(id);
  if (!cat) return;
  if (PROTECTED_CATEGORIES.includes(id)) throw new Error(`„${cat.name}“ ist die Auffangkategorie und kann nicht gelöscht werden.`);
  const subs = await db.categories.where('parentId').equals(id).filter((c) => !c.deleted).toArray();
  const badTarget = !mergeInto || mergeInto === id || subs.some((s) => s.id === mergeInto) || !alive(await db.categories.get(mergeInto));
  if (use.total > 0 && badTarget) throw new Error('Bitte eine andere Kategorie wählen, in die Buchungen und Planwerte übergehen.');
  // Ziel für alles, was später noch (z. B. von einem anderen Gerät) auf diese Kategorie zeigt
  const fallback = cat.parentId ?? fallbackFor({ group: cat.group });
  const target = !badTarget ? mergeInto! : fallback && fallback !== id && !subs.some((s) => s.id === fallback) ? fallback : undefined;
  if (use.total > 0) {
    for (const s of subs) await mergeCategory(s.id, target!);
    await mergeCategory(id, target!);
  }
  await db.transaction('rw', [db.categories, db.merchants], async () => {
    // Unterkategorien entfernen (Liste von vorher – beim Zusammenführen wurden sie ggf. schon umgehängt)
    for (const sub of subs) {
      const cur = await db.categories.get(sub.id);
      if (cur) await db.categories.put(stampSync({ ...cur, parentId: id, deleted: 1, mergedInto: target }, dev));
    }
    const c = await db.categories.get(id);
    if (c) await db.categories.put(stampSync({ ...c, deleted: 1, mergedInto: target }, dev));
    const fallback = target ?? 'exp-sonstiges';
    for (const m of await db.merchants.toArray()) {
      if (!m.deleted && (m.categoryId === id || subs.some((s) => s.id === m.categoryId))) await db.merchants.put(stampSync({ ...m, categoryId: fallback }, dev));
    }
  });
}

/** Optionale Standard-Kategorien (Kinder, Haustiere, Bildung …) */
export const OPTIONAL_CATEGORIES = EXPENSE_TREE.filter((c) => c.optional).map((c) => c.id);
