import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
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
import { useSyncState } from '../sync/controller';
import { PotSheet } from './PotSheet';
import { removeImport, type ImportLogEntry } from '../import/apply';
import { applyCategoryUpgrade, categoryUsage, deleteCategory, hasCategoryV2, planCategoryUpgrade, PROTECTED_CATEGORIES } from '../db/categories';
import { useLiveQuery } from 'dexie-react-hooks';
import { HelpList } from '../components/HelpList';
import type { EntryPreset } from '../App';
import { deviceText } from '../lib/device';
import { readSaveTime } from '../lib/saveTime';

const MONTH_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const GROUPS: [CategoryGroup, string][] = [['expense', 'Ausgaben'], ['income', 'Einnahmen'], ['bill', 'Fixkosten-Bereiche']];

/** Tresor eingerichtet, aber der Wiederherstellungsschlüssel ist noch nicht als notiert bestätigt */
export const keyOpen = (d: AppData) => !!d.settings['sync:vault'] && !!d.settings['sync:pendingKey'];

export type MorePage = 'cats' | 'shops' | 'pots' | 'accounts' | 'sync' | 'backup' | 'excel' | 'settings' | 'help';

/** Breiter Bildschirm: Menü und Bereich nebeneinander */
function useWide() {
  const mq = '(min-width: 900px)';
  return useSyncExternalStore((l) => { const m = window.matchMedia(mq); m.addEventListener('change', l); return () => m.removeEventListener('change', l); }, () => window.matchMedia(mq).matches);
}

/** Geöffneter Bereich; am Handy führt auch die Zurück-Taste bzw. -Geste ins Menü statt aus der App */
function useSubPage(initial: MorePage | undefined, wide: boolean): [MorePage | null, (p: MorePage) => void, () => void] {
  const [page, setPage] = useState<MorePage | null>(null);
  const pushed = useRef(false);
  const open = (p: MorePage) => {
    if (!wide && !pushed.current) { window.history.pushState({ more: p }, ''); pushed.current = true; }
    setPage(p);
    window.scrollTo(0, 0);
  };
  const back = () => { if (pushed.current) window.history.back(); else setPage(null); };
  useEffect(() => {
    const h = () => { pushed.current = false; setPage(null); window.scrollTo(0, 0); };
    window.addEventListener('popstate', h);
    if (initial) open(initial);
    return () => {
      window.removeEventListener('popstate', h);
      if (pushed.current) { pushed.current = false; window.history.back(); } // Bereich gewechselt: Verlaufseintrag wieder entfernen
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return [page, open, back];
}

export function More({ d, toast, openEntry, startTour, initial }: { d: AppData; toast: (m: string) => void; openEntry: (e: EntryPreset) => void; startTour: () => void; initial?: MorePage }) {
  const saveTime = readSaveTime();
  const [device, setDevice] = useState('');
  useEffect(() => { deviceText().then(setDevice, () => {}); }, []);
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

  const [openCat, setOpenCat] = useState<string | null>(null);
  const [shopQ, setShopQ] = useState('');
  const needsUpgrade = !hasCategoryV2([...d.catById.values()]);
  const shopGroups = useMemo(() => {
    const q = shopQ.trim().toLowerCase();
    const map = new Map<string, MerchantRule[]>();
    for (const m of d.merchants) {
      if (q && !`${m.label} ${m.pattern}`.toLowerCase().includes(q)) continue;
      const c = d.catById.get(m.categoryId);
      const main = (c?.parentId ? d.catById.get(c.parentId)?.name : c?.name) ?? 'Ohne Kategorie';
      map.set(main, [...(map.get(main) ?? []), m]);
    }
    for (const l of map.values()) l.sort((a, b) => a.label.localeCompare(b.label, 'de'));
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], 'de'));
  }, [d.merchants, d.catById, shopQ]);

  // ---------- Menü und Unterseiten ----------
  const wide = useWide();
  const [page, open, back] = useSubPage(initial, wide);
  const shown = page ?? (wide ? 'cats' : null);
  const sync = useSyncState();
  const lastSync = d.settings['sync:last'] as { at: string; ok: boolean } | undefined;
  const syncText = keyOpen(d) ? 'Wichtig: Wiederherstellungsschlüssel notieren' : !d.settings['sync:vault'] ? 'Nicht eingerichtet – Daten nur auf diesem Gerät'
    : sync.phase === 'syncing' ? 'Synchronisiere …' : sync.phase === 'needs-login' ? 'Bitte bei Google anmelden' : sync.phase === 'locked' ? 'Passwort nötig'
      : sync.phase === 'offline' ? 'Offline' : sync.phase === 'error' || lastSync?.ok === false ? 'Letzter Versuch fehlgeschlagen'
        : lastSync ? `Zuletzt ${new Date(lastSync.at).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}` : 'Verbunden';
  const livePots = d.pots.filter((p) => !p.archived);
  const expenseMains = d.categories.filter((c) => c.group === 'expense' && !c.parentId && !c.archived);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const MENU: { head: string; items: [MorePage, string, string, string][] }[] = [
    { head: 'Haushalt', items: [
      ['cats', '🏷️', 'Kategorien', needsUpgrade ? 'Neue Standard-Kategorien verfügbar' : plural(expenseMains.length, 'Bereich für Ausgaben', 'Bereiche für Ausgaben')],
      ['shops', '🛒', 'Läden', plural(d.merchants.length, 'Laden mit fester Kategorie', 'Läden mit fester Kategorie')],
      ['pots', '🫙', 'Rücklagen-Töpfe', livePots.length ? `${plural(livePots.length, 'Topf', 'Töpfe')} · ${euroShort(livePots.reduce((a, p) => a + potStatus(p, d.txs).balance, 0))}` : 'Für Kosten, die nicht jeden Monat kommen'],
      ['accounts', '🏦', 'Konten', d.accounts.map((a) => a.name).join(', ')]
    ] },
    { head: 'Daten', items: [
      ['sync', '🔄', 'Synchronisation', syncText],
      ['backup', '💾', 'Datensicherung', lastBackup ? `Letzte Datei: ${new Date(lastBackup).toLocaleDateString('de-DE')}` : 'Noch keine Datei gesichert'],
      ['excel', '📊', 'Excel-Import', imports.length ? `Übernommen: ${imports.map((l) => l.year).join(', ')}` : 'Für die eigene Haushaltsbuch-Vorlage']
    ] },
    { head: 'App', items: [['help', '❔', 'Hilfe', 'Wie buche ich …? Zum Beispiel eine Retoure'], ['settings', '⚙️', 'Einstellungen', 'Darstellung, Monatswechsel']] }
  ];
  const title = MENU.flatMap((g) => g.items).find((x) => x[0] === shown)?.[2];

  return (
    <>
      <div className="pagehead">
        {page && !wide ? (
          <div className="subhead"><button className="backbtn" onClick={back} aria-label="Zurück zu Mehr">‹</button><h1>{title}</h1></div>
        ) : <div><h1>Mehr</h1><div className="sub">Verwalten und einstellen</div></div>}
      </div>
      <div className="moregrid">
        {(wide || !page) && (
          <nav className="stack" aria-label="Bereiche">
            {MENU.map((g) => (
              <div key={g.head}>
                <div className="grouphead">{g.head}</div>
                <div className="card flush menu">
                  {g.items.map(([id, icon, name, sub]) => (
                    <button key={id} data-tour={`more-${id}`} className={`menurow ${wide && shown === id ? 'on' : ''}`} aria-current={wide && shown === id ? 'page' : undefined} onClick={() => open(id)}>
                      <span className="cico sm" style={{ background: 'var(--surface-2)' }} aria-hidden="true">{icon}</span>
                      <span className="grow"><span className="title">{name}</span><span className="sub">{sub}</span></span>
                      <span aria-hidden="true" className="muted">›</span>
                    </button>
                  ))}
                  {g.head === 'App' && (
                    <button className="menurow" onClick={startTour}>
                      <span className="cico sm" style={{ background: 'var(--surface-2)' }} aria-hidden="true">👋</span>
                      <span className="grow"><span className="title">Einführung ansehen</span><span className="sub">In drei Minuten erklärt</span></span>
                      <span aria-hidden="true" className="muted">›</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
            <p className="small muted" style={{ textAlign: 'center' }}>Haushaltsbuch · Version 0.12{device && <><br />{device}</>}{saveTime ? <><br />Speichern: zuletzt {saveTime.last} ms, höchstens {saveTime.max} ms</> : ''}</p>
          </nav>
        )}
        <div className="stack">
          {wide && <h2 className="pagetitle">{title}</h2>}
          {/* bleibt geladen, damit begonnene Schritte (z. B. Tresor einrichten) beim Zurückgehen nicht verloren gehen */}
          <div hidden={shown !== 'sync'}><SyncCard d={d} toast={toast} /></div>
          {shown === 'cats' && (
            <div className="card">
              <h2>{GROUPS.find(([g]) => g === catGroup)![1]} <button className="btn sm primary" onClick={() => setCat({ group: catGroup })}>+ Neu</button></h2>
              <div className="seg" style={{ marginBottom: 8 }}>
                {GROUPS.map(([g, l]) => <button key={g} className={catGroup === g ? 'on' : ''} onClick={() => setCatGroup(g)}>{l}</button>)}
              </div>
              {catGroup === 'expense' && needsUpgrade && <CategoryUpgradeCard d={d} toast={toast} />}
              <p className="small muted" data-tour="cats" style={{ margin: '0 0 4px' }}>Antippen zum Ändern, Ausblenden oder Löschen.</p>
              {mains.filter((c) => !c.archived).map((c) => {
                const subs = d.categories.filter((x) => x.parentId === c.id);
                const open = openCat === c.id;
                return (
                  <div key={c.id}>
                    <div className="row catrow">
                      <span className="cico sm" style={{ background: 'var(--surface-2)' }}>{c.icon ?? '•'}</span>
                      <div className="grow click" {...pressable(() => setCat(c))}><div className="title">{c.name}</div>{c.hint && <div className="sub">{c.hint}</div>}</div>
                      {catGroup === 'expense' && (
                        <button className="btn sm" aria-expanded={open} aria-label={`Unterkategorien von ${c.name}`} onClick={() => setOpenCat(open ? null : c.id)}>{subs.length || '+'} {open ? '▴' : '▾'}</button>
                      )}
                    </div>
                    {open && (
                      <div className="chips subcats">
                        {subs.map((x) => <button key={x.id} className="chip" style={{ opacity: x.archived ? 0.5 : 1 }} onClick={() => setCat(x)}>{x.name}{x.archived ? ' (ausgeblendet)' : ''}</button>)}
                        <button className="chip more" onClick={() => setCat({ group: c.group, parentId: c.id })}>+ Unterkategorie</button>
                      </div>
                    )}
                  </div>
                );
              })}
              {mains.some((c) => c.archived) && (
                <details className="hiddencats">
                  <summary>Ausgeblendet ({mains.filter((c) => c.archived).length})</summary>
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
          )}
          {shown === 'help' && (
            <div className="card">
              <h2>Wie buche ich …?</h2>
              <HelpList can={['refund', 'transfer', 'cats', 'pots', 'backup', 'sync']} onAction={(a) => {
                if (a === 'refund') openEntry({ mode: 'expense', refund: true });
                else if (a === 'transfer') openEntry({ mode: 'transfer' });
                else open(a);
              }} />
            </div>
          )}
          {shown === 'shops' && (
            <div className="card">
              <h2>Kategorie je Laden <button className="btn sm primary" onClick={() => setMerch('new')}>+ Neu</button></h2>
              <p className="small muted" style={{ marginTop: 0 }}>Hier legst du fest, welche Kategorie ein Laden bekommt. Läden ohne Eintrag funktionieren auch – die App merkt sich deine letzte Wahl.</p>
              <input className="input" placeholder="Laden suchen …" aria-label="Laden suchen" value={shopQ} onChange={(e) => setShopQ(e.target.value)} />
              {shopGroups.length === 0 && <div className="empty">Kein Laden gefunden.</div>}
              {shopGroups.map(([name, list]) => (
                <div key={name}>
                  <div className="grouphead">{name}</div>
                  {list.map((m) => (
                    <div className="row click" key={m.id} {...pressable(() => setMerch(m))}>
                      <div className="grow"><div className="title">{m.label}</div><div className="sub">{catLabel(d, m.categoryId)}</div></div>
                      <span aria-hidden="true" className="muted">›</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
          {shown === 'pots' && (
            <div className="card">
              <h2>Deine Töpfe <button className="btn sm primary" onClick={() => setPot('new')}>+ Neu</button></h2>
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
          )}
          {shown === 'accounts' && (
            <div className="card">
              {d.accounts.map((a) => (
                <div className="row click" key={a.id} {...pressable(() => setAcc(a))}>
                  <span className="cico sm" style={{ background: 'var(--surface-2)' }}>{a.kind === 'giro' ? '🏦' : a.kind === 'tagesgeld' ? '💶' : a.kind === 'depot' ? '📈' : '👛'}</span>
                  <div className="grow"><div className="title">{a.name}</div><div className="sub">{a.isBudget ? 'Haushaltskonto' : a.floor ? `Notgroschen ${euroShort(a.floor)}` : ''}</div></div>
                </div>
              ))}
            </div>
          )}
          {shown === 'settings' && (
            <div className="card">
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
          )}
          {shown === 'excel' && (
            <div className="card">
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
          )}
          {shown === 'backup' && (
            <div className="card">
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
          )}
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
      <Field label="Name"><input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="z. B. Kaufland" /></Field>
      <Field label="Stichwort im Text (optional)"><input className="input" value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder={label.toLowerCase()} /></Field>
      <Field label="Kategorie"><CategoryPicker d={d} group="expense" value={cat} onChange={setCat} /></Field>
      <label className="flex" style={{ marginBottom: 12 }}><input type="checkbox" checked={quick} onChange={(e) => setQuick(e.target.checked)} /> In der Läden-Leiste anbieten, auch wenn ich dort noch nie war</label>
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
