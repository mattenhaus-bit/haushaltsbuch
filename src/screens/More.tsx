import { lazy, Suspense, useState } from 'react';
import type { Account, Category, CategoryGroup, MerchantRule, Pot } from '../db/schema';
import { db } from '../db/schema';
import { stamp } from '../db/meta';
import * as A from '../db/actions';
import { potStatus } from '../lib/calc';
import { today } from '../lib/dates';
import { centsToInput, euroShort, parseEuro } from '../lib/money';
import { catLabel, type AppData } from '../data';
import { CategoryPicker, ConfirmButton, Field, Money, pressable, Sheet } from '../components/ui';
// Excel-Import erst bei Bedarf laden (enthält den xlsx-Leser)
const ImportSheet = lazy(() => import('./ImportSheet').then((m) => ({ default: m.ImportSheet })));
import { SyncCard } from './SyncCard';
import { PotSheet } from './PotSheet';
import { removeImport, type ImportLogEntry } from '../import/apply';
import { applyCategoryUpgrade, categoryUsage, deleteCategory, hasCategoryV2, planCategoryUpgrade, PROTECTED_CATEGORIES } from '../db/categories';
import { useLiveQuery } from 'dexie-react-hooks';
import { readSaveTime } from '../lib/saveTime';

const MONTH_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const GROUPS: [CategoryGroup, string][] = [['expense', 'Ausgaben'], ['income', 'Einnahmen'], ['bill', 'Fixkosten-Bereiche']];

export function More({ d, toast, startTour }: { d: AppData; toast: (m: string) => void; startTour: () => void }) {
  const saveTime = readSaveTime();
  const [pot, setPot] = useState<Pot | 'new' | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [acc, setAcc] = useState<Account | null>(null);
  const [cat, setCat] = useState<Partial<Category> | null>(null);
  const [merch, setMerch] = useState<MerchantRule | 'new' | null>(null);
  const [catGroup, setCatGroup] = useState<CategoryGroup>('expense');
  const [importFile, setImportFile] = useState<File | null>(null);
  const imports = (d.settings.imports as ImportLogEntry[] | undefined) ?? [];
  const preBackup = d.settings['backup:vorImport'] as { at: string; json: string } | undefined;
  const catBackup = d.settings['backup:vorKategorien'] as { at: string; json: string } | undefined;

  const theme = (d.settings.theme as string) ?? 'system';
  const shift = (d.settings.incomeShiftDay as number) ?? 25;

  const download = async () => {
    const json = await A.exportBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `haushaltsbuch-sicherung-${today()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    await A.setSetting('lastBackup', new Date().toISOString());
  };
  const [pending, setPending] = useState<{ name: string; text: string } | null>(null);
  const addFile = async (f: File) => {
    try {
      const counts = await A.mergeImport(await f.text());
      const labels: Record<string, string> = { recurring: 'Fixkosten', pots: 'Töpfe', categories: 'Kategorien', merchants: 'Läden', accounts: 'Konten', transactions: 'Buchungen', budgets: 'Pläne' };
      toast(`Übernommen: ${Object.entries(counts).map(([k, v]) => `${v} ${labels[k] ?? k}`).join(', ') || 'nichts'}`);
    } catch (e) { toast((e as Error).message); }
  };
  const restore = async (f: File) => setPending({ name: f.name, text: await f.text() });
  const doRestore = async () => {
    if (!pending) return;
    try { await A.importBackup(pending.text); toast('Sicherung wiederhergestellt'); } catch (e) { toast((e as Error).message); }
    setPending(null);
  };

  const mains = d.categories.filter((c) => c.group === catGroup && !c.parentId);
  const lastBackup = d.settings.lastBackup as string | undefined;

  return (
    <>
      <div className="pagehead"><div><h1>Mehr</h1><div className="sub">Töpfe, Kategorien, Einstellungen</div></div></div>
      <div className="cols c2">
        <div className="stack">
          <SyncCard d={d} toast={toast} />
          <div className="card">
            <h2>Rücklagen-Töpfe <button className="btn sm primary" onClick={() => setPot('new')}>+ Neu</button></h2>
            {[...d.pots.filter((p) => !p.archived), ...(showArchived ? d.pots.filter((p) => p.archived) : [])].map((p) => {
              const st = potStatus(p, d.txs);
              const rate = p.monthlyRate ?? Math.round(p.yearlyAmount / 12);
              return (
                <div className="row click" key={p.id} {...pressable(() => setPot(p))} style={{ opacity: p.archived ? 0.5 : 1 }}>
                  <span className="cico sm" style={{ background: 'var(--surface-2)' }}>🫙</span>
                  <div className="grow">
                    <div className="title">{p.name}{p.archived ? ' (beendet)' : ''}</div>
                    <div className="sub">{euroShort(rate)}/Monat · {euroShort(p.yearlyAmount)}/Jahr · fällig {p.dueMonths.map((m) => MONTH_SHORT[m - 1]).join(', ')}</div>
                  </div>
                  <Money c={st.balance} />
                </div>
              );
            })}
            {d.pots.some((p) => p.archived) && (
              <button className="btn sm" style={{ marginTop: 8 }} onClick={() => setShowArchived(!showArchived)}>
                {showArchived ? 'Beendete Töpfe ausblenden' : `Beendete Töpfe zeigen (${d.pots.filter((p) => p.archived).length})`}
              </button>
            )}
            <p className="small muted" style={{ margin: '8px 0 0' }}>Antippen zum Bearbeiten, Beenden oder Löschen. Töpfe liegen auf dem Tagesgeld, zusätzlich zum Notgroschen; die Monatsrate erscheint automatisch bei den Fixkosten.</p>
          </div>
          <div className="card">
            <h2>Konten</h2>
            {d.accounts.map((a) => (
              <div className="row click" key={a.id} {...pressable(() => setAcc(a))}>
                <span className="cico sm" style={{ background: 'var(--surface-2)' }}>{a.kind === 'giro' ? '🏦' : a.kind === 'tagesgeld' ? '💶' : a.kind === 'depot' ? '📈' : '👛'}</span>
                <div className="grow"><div className="title">{a.name}</div><div className="sub">{a.isBudget ? 'Haushaltskonto' : a.floor ? `Notgroschen ${euroShort(a.floor)}` : ''}</div></div>
              </div>
            ))}
          </div>
          <div className="card">
            <h2>Läden <button className="btn sm primary" onClick={() => setMerch('new')}>+ Neu</button></h2>
            <p className="small muted" style={{ marginTop: 0 }}>Enthält ein Text das Stichwort, wird die Kategorie automatisch gesetzt.</p>
            {d.merchants.map((m) => (
              <div className="row click" key={m.id} {...pressable(() => setMerch(m))}>
                <div className="grow"><div className="title">{m.label} {m.quick ? '⭐' : ''}</div><div className="sub">„{m.pattern}“ → {catLabel(d, m.categoryId)}</div></div>
              </div>
            ))}
          </div>
        </div>
        <div className="stack">
          <div className="card">
            <h2>Kategorien <button className="btn sm primary" onClick={() => setCat({ group: catGroup })}>+ Neu</button></h2>
            <div className="seg" style={{ marginBottom: 8 }}>
              {GROUPS.map(([g, l]) => <button key={g} className={catGroup === g ? 'on' : ''} onClick={() => setCatGroup(g)}>{l}</button>)}
            </div>
            {catGroup === 'expense' && !hasCategoryV2([...d.catById.values()]) && <CategoryUpgradeCard d={d} toast={toast} />}
            {mains.filter((c) => !c.archived).map((c) => (
              <div key={c.id}>
                <div className="row click" {...pressable(() => setCat(c))} style={{ opacity: c.archived ? 0.45 : 1 }}>
                  <span className="cico sm" style={{ background: 'var(--surface-2)' }}>{c.icon ?? '•'}</span>
                  <span className="grow title">{c.name}{c.archived ? ' (archiviert)' : ''}</span>
                  {catGroup === 'expense' && <button className="btn sm" onClick={(e) => { e.stopPropagation(); setCat({ group: c.group, parentId: c.id }); }}>+ Unter</button>}
                </div>
                {c.hint && <div className="small muted" style={{ padding: '0 0 6px 44px', marginTop: -4 }}>{c.hint}</div>}
                {d.categories.filter((s) => s.parentId === c.id).map((s) => (
                  <div className="row click" key={s.id} {...pressable(() => setCat(s))} style={{ paddingLeft: 44, opacity: s.archived ? 0.45 : 1 }}>
                    <span className="grow small">{s.name}{s.archived ? ' (archiviert)' : ''}</span>
                  </div>
                ))}
            {mains.some((c) => c.archived) && (
              <details className="hiddencats">
                <summary>Ausgeblendet ({mains.filter((c) => c.archived).length}) – antippen zum Einblenden</summary>
                {mains.filter((c) => c.archived).map((c) => (
                  <div className="row" key={c.id}>
                    <span className="cico sm" style={{ background: 'var(--surface-2)' }}>{c.icon ?? '•'}</span>
                    <div className="grow"><div className="title">{c.name}</div>{c.hint && <div className="sub">{c.hint}</div>}</div>
                    <button className="btn sm" onClick={async () => { await A.saveCategory({ ...c, archived: 0 }); toast(`${c.name} eingeblendet`); }}>Einblenden</button>
                  </div>
                ))}
              </details>
            )}
              </div>
            ))}
          </div>
          <div className="card">
            <h2>Einstellungen</h2>
            <button className="btn" style={{ marginBottom: 14 }} onClick={startTour}>Einführung ansehen</button>
            <Field label="Darstellung">
              <div className="seg">
                {[['system', 'Automatisch'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([v, l]) => (
                  <button key={v} className={theme === v ? 'on' : ''} onClick={() => A.setSetting('theme', v)}>{l}</button>
                ))}
              </div>
            </Field>
            <Field label="Einnahmen ab diesem Tag zählen für den Folgemonat">
              <select className="input" value={shift} onChange={(e) => A.setSetting('incomeShiftDay', Number(e.target.value))}>
                <option value={0}>nie (immer Eingangsmonat)</option>
                {[20, 22, 24, 25, 26, 27, 28].map((n) => <option key={n} value={n}>ab dem {n}.</option>)}
              </select>
            </Field>
          </div>
          <div className="card">
            <h2>Excel-Import</h2>
            <p className="small muted" style={{ marginTop: 0 }}>Übernimmt ein Jahr aus deiner Excel-Haushaltsbuch-Vorlage. Du siehst vorher einen Prüfbericht gegen die Excel-Summen. Die Datei wird nur gelesen.</p>
            {imports.map((l) => (
              <div className="row" key={l.year}>
                <span className="cico sm" style={{ background: 'var(--surface-2)' }}>📊</span>
                <div className="grow"><div className="title">{l.year}</div><div className="sub">{l.count} Buchungen · {l.mode === 'sums' ? 'Monatssummen' : 'Einzelkäufe'} · {new Date(l.at).toLocaleDateString('de-DE')}</div></div>
                <ConfirmButton className="btn sm danger" label="Entfernen" confirmLabel="Sicher? Tippen" onConfirm={async () => toast(`${await removeImport(l.year)} Buchungen aus ${l.year} entfernt`)} />
              </div>
            ))}
            <label className="btn primary block" style={{ textAlign: 'center', marginTop: 8 }}>
              Excel-Datei auswählen (.xlsx)
              <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setImportFile(f); e.target.value = ''; }} />
            </label>
          </div>
          <div className="card">
            <h2>Datensicherung als Datei</h2>
            <p className="small muted" style={{ marginTop: 0 }}>
              {d.settings['sync:vault']
                ? 'Zusätzlich zur Synchronisation kannst du jederzeit eine Sicherungsdatei herunterladen. Achtung: Die Datei ist nicht verschlüsselt – sicher aufbewahren.'
                : <>Ohne Synchronisation liegen deine Daten <strong>nur auf diesem Gerät</strong>. Bitte regelmäßig eine Sicherung herunterladen (die Datei ist nicht verschlüsselt).</>}
              {lastBackup && <><br />Letzte Sicherung: {new Date(lastBackup).toLocaleString('de-DE')}</>}
            </p>
            <div className="flex">
              <button className="btn primary grow" onClick={download}>Sicherung herunterladen</button>
              <label className="btn grow" style={{ textAlign: 'center' }}>
                Wiederherstellen
                <input type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && restore(e.target.files[0])} />
              </label>
            </div>
            <label className="btn block" style={{ textAlign: 'center', marginTop: 10 }}>
              Startdaten hinzufügen (private Datei)
              <input type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && addFile(e.target.files[0])} />
            </label>
            <p className="small muted" style={{ margin: '6px 0 0' }}>Fügt z. B. deine Fixkosten und Töpfe aus <code>privat/startdaten.json</code> hinzu, ohne vorhandene Daten zu löschen.</p>
            {preBackup && (
              <div className="small muted" style={{ marginTop: 10 }}>
                Automatische Sicherung vor dem letzten Import: {new Date(preBackup.at).toLocaleString('de-DE')}{' '}
                <button className="btn sm" onClick={() => setPending({ name: 'Sicherung vor Import', text: preBackup.json })}>Wiederherstellen …</button>
              </div>
            )}
            {catBackup && (
              <div className="small muted" style={{ marginTop: 10 }}>
                Automatische Sicherung vor der Kategorien-Umstellung: {new Date(catBackup.at).toLocaleString('de-DE')}{' '}
                <button className="btn sm" onClick={() => setPending({ name: 'Sicherung vor Kategorien-Umstellung', text: catBackup.json })}>Wiederherstellen …</button>
              </div>
            )}
            {pending && (
              <div className="note" style={{ marginTop: 10 }}>
                „{pending.name}“ ersetzt <strong>alle aktuellen Daten</strong>. Tipp: vorher selbst eine Sicherung herunterladen.
                <div className="flex" style={{ marginTop: 8 }}>
                  <button className="btn danger" onClick={doRestore}>Ersetzen</button>
                  <button className="btn" onClick={() => setPending(null)}>Abbrechen</button>
                </div>
              </div>
            )}
          </div>
          <p className="small muted" style={{ textAlign: 'center' }}>Haushaltsbuch · Version 0.10{saveTime ? ` · Speichern: zuletzt ${saveTime.last} ms, höchstens ${saveTime.max} ms` : ''}</p>
        </div>
      </div>

      {pot && <PotSheet d={d} pot={pot === 'new' ? undefined : pot} onClose={() => setPot(null)} />}
      {acc && <AccountSheet acc={acc} onClose={() => setAcc(null)} />}
      {cat && <CategorySheet d={d} cat={cat} toast={toast} onClose={() => setCat(null)} />}
      {importFile && <Suspense fallback={null}><ImportSheet d={d} file={importFile} log={imports} onClose={() => setImportFile(null)} onDone={(m) => { setImportFile(null); toast(m); }} /></Suspense>}
      {merch && <MerchantSheet d={d} m={merch === 'new' ? undefined : merch} onClose={() => setMerch(null)} />}
    </>
  );
}

function AccountSheet({ acc, onClose }: { acc: Account; onClose: () => void }) {
  const [name, setName] = useState(acc.name);
  const [floor, setFloor] = useState(acc.floor !== undefined ? centsToInput(acc.floor) : '');
  const save = async () => {
    await db.accounts.put(await stamp({ ...acc, name: name.trim() || acc.name, floor: floor ? parseEuro(floor) ?? undefined : undefined }));
    onClose();
  };
  return (
    <Sheet title="Konto" onClose={onClose}>
      <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      {acc.kind === 'tagesgeld' && <Field label="Notgroschen (Mindestbestand)"><input className="input num" inputMode="decimal" value={floor} onChange={(e) => setFloor(e.target.value)} /></Field>}
      <button className="btn primary block" onClick={save}>Speichern</button>
    </Sheet>
  );
}

function CategorySheet({ d, cat, onClose, toast }: { d: AppData; cat: Partial<Category>; onClose: () => void; toast: (m: string) => void }) {
  const [name, setName] = useState(cat.name ?? '');
  const [icon, setIcon] = useState(cat.icon ?? '');
  const [hint, setHint] = useState(cat.hint ?? '');
  const [keywords, setKeywords] = useState((cat.keywords ?? []).join(', '));
  const [mergeTo, setMergeTo] = useState('');
  const group = cat.group ?? 'expense';
  const parent = cat.parentId ? d.catById.get(cat.parentId) : undefined;
  const subs = cat.id ? d.categories.filter((c) => c.parentId === cat.id) : [];
  const ids = new Set([cat.id, ...subs.map((c) => c.id)]);
  const usage = useLiveQuery(() => (cat.id ? categoryUsage(cat.id) : undefined), [cat.id]);
  const used = usage?.total ?? 0;
  const usedLabel = usage ? [usage.txs && `${usage.txs} Buchung${usage.txs === 1 ? '' : 'en'}`, usage.recurring && `${usage.recurring} Fixkosten`, usage.budgets && `${usage.budgets} Planwert${usage.budgets === 1 ? '' : 'e'}`].filter(Boolean).join(', ') : '';
  const save = async (archived?: 0 | 1) => {
    if (!name.trim()) return;
    const kw = keywords.split(',').map((k) => k.trim()).filter(Boolean);
    await A.saveCategory({ ...cat, group, name: name.trim(), icon: icon || undefined, hint: hint.trim() || undefined, keywords: kw.length ? kw : undefined, archived: archived ?? cat.archived });
    onClose();
  };
  const remove = async () => {
    try {
      await deleteCategory(cat.id!, used ? mergeTo : undefined);
      toast(used ? `${cat.name} gelöscht – ${usedLabel} übertragen` : `${cat.name} gelöscht`);
      onClose();
    } catch (e) { toast((e as Error).message); }
  };
  return (
    <Sheet title={cat.id ? 'Kategorie bearbeiten' : parent ? `Neue Unterkategorie von ${parent.name}` : 'Neue Kategorie'} onClose={onClose}>
      <div className="flex">
        {!cat.parentId && <div style={{ width: 80 }}><Field label="Symbol"><input className="input" value={icon} onChange={(e) => setIcon(e.target.value)} placeholder="🙂" /></Field></div>}
        <div className="grow"><Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field></div>
      </div>
      {!cat.parentId && group === 'expense' && (
        <Field label="Was gehört hier rein? (wird bei der Auswahl angezeigt)"><input className="input" value={hint} onChange={(e) => setHint(e.target.value)} placeholder="z. B. Futter, Tierarzt, Zubehör" /></Field>
      )}
      {group !== 'bill' && (
        <Field label="Eigene Stichwörter (mit Komma getrennt)"><input className="input" value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="z. B. Verein, Kurs" /></Field>
      )}
      <button className="btn primary block" onClick={() => save()} disabled={!name.trim()}>Speichern</button>
      {cat.id && !PROTECTED_CATEGORIES.includes(cat.id) && (
        <div className="dangerzone">
          <h3>Kategorie nicht mehr nötig?</h3>
          <button className="btn block" onClick={() => save(cat.archived ? 0 : 1)}>{cat.archived ? 'Wieder einblenden' : 'Ausblenden'}</button>
          <p className="small muted">Ausgeblendet erscheint sie nicht mehr bei der Auswahl; bisherige Buchungen bleiben unverändert.</p>
          {!usage && cat.id ? null : used === 0 ? (
            <ConfirmButton className="btn danger block" label="Löschen" confirmLabel="Wirklich löschen?" onConfirm={remove} />
          ) : (
            <>
              <Field label={`Löschen – ${usedLabel}${subs.length ? ' (inkl. Unterkategorien)' : ''} übertragen nach …`}>
                <CategoryPicker d={d} group={group} value={mergeTo} onChange={setMergeTo} />
              </Field>
              <ConfirmButton className="btn danger block" label="Löschen und übertragen" confirmLabel="Wirklich löschen?"
                disabled={!mergeTo || ids.has(mergeTo)} onConfirm={remove} />
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}

function MerchantSheet({ d, m, onClose }: { d: AppData; m?: MerchantRule; onClose: () => void }) {
  const [label, setLabel] = useState(m?.label ?? '');
  const [pattern, setPattern] = useState(m?.pattern ?? '');
  const [cat, setCat] = useState(m?.categoryId ?? 'exp-sonstiges');
  const [quick, setQuick] = useState(m ? !!m.quick : true);
  const save = async () => {
    if (!label.trim()) return;
    await A.saveMerchant({ id: m?.id, label: label.trim(), pattern: (pattern || label).trim(), categoryId: cat, quick: quick ? 1 : 0 });
    onClose();
  };
  return (
    <Sheet title={m ? 'Laden bearbeiten' : 'Neuer Laden'} onClose={onClose}>
      <Field label="Name (Schnellwahl)"><input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="z. B. Kaufland" /></Field>
      <Field label="Stichwort im Text (optional)"><input className="input" value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder={label.toLowerCase()} /></Field>
      <Field label="Kategorie"><CategoryPicker d={d} group="expense" value={cat} onChange={setCat} /></Field>
      <label className="flex" style={{ marginBottom: 12 }}><input type="checkbox" checked={quick} onChange={(e) => setQuick(e.target.checked)} /> Als Schnellwahl beim Einkauf anzeigen</label>
      <button className="btn primary block" onClick={save} disabled={!label.trim()}>Speichern</button>
      {m && <button className="btn danger block" style={{ marginTop: 8 }} onClick={async () => { await db.merchants.put(await stamp({ ...m, deleted: 1 as const })); onClose(); }}>Löschen</button>}
    </Sheet>
  );
}

/** Umstellung bestehender Daten auf die neuen Standard-Kategorien – mit Vorschau */
function CategoryUpgradeCard({ d, toast }: { d: AppData; toast: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const plan = planCategoryUpgrade(d.categories, d.txs);
  return (
    <div className="note upgrade">
      <b>Neue Standard-Kategorien verfügbar</b>
      <p className="small" style={{ margin: '4px 0 8px' }}>Übersichtlicher und allgemeiner (z. B. eigene Kategorien für Drogerie & Haushalt, Essen gehen, Spenden). Deine Buchungen wandern mit, eigene Kategorien bleiben. Vorher wird automatisch eine Sicherung angelegt.</p>
      <button className="btn sm" onClick={() => setOpen(!open)}>{open ? 'Vorschau schließen' : 'Vorschau ansehen'}</button>
      {open && (
        <div className="upgradeplan">
          {plan.merges.length > 0 && <><h4>Wird zusammengelegt</h4>{plan.merges.map((m) => <div key={m.from} className="small">{m.from} → <b>{m.to}</b> ({m.count} Buchungen)</div>)}</>}
          {plan.renames.length > 0 && <><h4>Neuer Name oder Platz</h4>{plan.renames.map((r) => <div key={r.id} className="small">{r.from} → <b>{r.to}</b></div>)}</>}
          {plan.added.length > 0 && <><h4>Kommt neu dazu</h4><div className="small">{plan.added.join(' · ')}</div></>}
          {plan.kept.length > 0 && <><h4>Bleibt wie bisher (deine eigenen)</h4><div className="small">{plan.kept.join(' · ')}</div></>}
          <p className="small muted" style={{ margin: '8px 0 0' }}>Kinder, Haustiere und Bildung kommen ausgeblendet dazu und lassen sich bei Bedarf einblenden.</p>
        </div>
      )}
      <ConfirmButton className="btn primary block" style={{ marginTop: 10 }} label={busy ? 'Stelle um …' : 'Jetzt umstellen'} confirmLabel="Wirklich umstellen?" disabled={busy}
        onConfirm={async () => { setBusy(true); try { await applyCategoryUpgrade(); toast('Kategorien umgestellt – Sicherung liegt unter „Datensicherung“'); } catch (e) { toast((e as Error).message); } finally { setBusy(false); } }} />
    </div>
  );
}
