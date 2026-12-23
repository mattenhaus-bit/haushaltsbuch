import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import type { Transaction } from './db/schema';
import * as A from './db/actions';
import { seedIfEmpty } from './db/seed';
import { repairCategoryRefs } from './db/categories';
import { initClock } from './db/meta';
import { addMonths, currentMonth, type Month } from './lib/dates';
import { useAppData } from './data';
import { Starting } from './components/Starting';
import { EntrySheet, type EntryMode } from './components/EntrySheet';
import { Toast } from './components/ui';
import { UpdateBar } from './components/UpdateBar';
import { Tour, shouldOfferTour } from './components/Tour';
import { startAutoSync } from './sync/controller';
import { Overview } from './screens/Overview';
import { Transactions } from './screens/Transactions';
import { Bills } from './screens/Bills';
// Jahresansicht erst bei Bedarf laden (kleineres Startpaket)
const Year = lazy(() => import('./screens/Year').then((m) => ({ default: m.Year })));
import { keyOpen, More, type MorePage } from './screens/More';
import { IcBills, IcHome, IcList, IcMore, IcPlus, IcYear } from './components/Icons';
import type { JSX } from 'react';

type Screen = 'overview' | 'tx' | 'bills' | 'year' | 'more';
export interface EntryPreset { mode: EntryMode; refund?: boolean; from?: string; to?: string; amount?: number; text?: string }

const NAV: [Screen, () => JSX.Element, string][] = [
  ['overview', IcHome, 'Monat'],
  ['tx', IcList, 'Buchungen'],
  ['bills', IcBills, 'Fixkosten'],
  ['year', IcYear, 'Jahr'],
  ['more', IcMore, 'Mehr']
];

/** Nur in der Vorschau: Testdaten aus der Excel 2026 laden (Datei ist nicht Teil des Repos) */
async function loadPreviewData() {
  if (!import.meta.env.VITE_PREVIEW) return;
  if (await A.getSetting('demoLoaded', false)) return;
  // Private Dateien (nicht im Repository): Startdaten und Testbuchungen
  const files = { ...import.meta.glob('../privat/startdaten.json', { query: '?raw', import: 'default' }), ...import.meta.glob('./demo/demo-data.json', { query: '?raw', import: 'default' }) };
  for (const load of Object.values(files)) await A.mergeImport((await load()) as string);
  await A.setSetting('demoLoaded', true);
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [startError, setStartError] = useState<string>();
  const [screen, setScreen] = useState<Screen>('overview');
  const [more, setMore] = useState<{ n: number; page?: MorePage }>({ n: 0 }); // n: erneutes Antippen von „Mehr“ öffnet wieder das Menü
  const [month, setMonth] = useState<Month>(currentMonth());
  const [entry, setEntry] = useState<EntryPreset | null>(null);
  const [editTx, setEditTx] = useState<Transaction | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [tour, setTour] = useState(false);
  const [tourRun, setTourRun] = useState<string>(); // gesetzt, solange die Einführung in diesem Tab läuft
  const d = useAppData();

  useEffect(() => {
    (async () => {
      await initClock(); // Zeitstempel bleiben auch nach Uhr-Umstellungen streng steigend
      await seedIfEmpty();
      await repairCategoryRefs().catch(() => 0); // nach einer Kategorien-Umstellung auf einem anderen Gerät
      await loadPreviewData();
      await A.clearAbandonedTours(); // Einführung wurde mittendrin geschlossen: Beispielbuchung entfernen
      await A.ensureMonth(currentMonth());
      // Speicher als „dauerhaft“ anfragen (verringert das Risiko, dass der Browser Daten löscht)
      // Nicht darauf warten: Manche Browser antworten erst nach einer Rückfrage
      navigator.storage?.persist?.().catch(() => { /* nicht unterstützt */ });
      setReady(true);
      if (!import.meta.env.VITE_PREVIEW && (await shouldOfferTour())) setTour(true); // erster Start: Einführung anbieten
      if (!import.meta.env.VITE_PREVIEW) startAutoSync(); // Vorschau-Datei synchronisiert nie
    })().catch((e) => setStartError(e instanceof Error ? e.message : String(e)));
  }, []);

  useEffect(() => {
    if (ready && month <= addMonths(currentMonth(), 1)) A.ensureMonth(month);
  }, [month, ready]);

  const theme = (d?.settings.theme as string) ?? 'system';
  useEffect(() => {
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  const saved = useCallback((msg: string) => { setEntry(null); setEditTx(null); setToast(msg); }, []);
  const clearToast = useCallback(() => setToast(null), []);
  const goHome = useCallback(() => { setScreen('overview'); setMonth(currentMonth()); setEditTx(null); }, []);
  const endTour = useCallback(() => { setTour(false); setTourRun(undefined); setEntry(null); }, []);

  if (!ready || !d) return <Starting error={startError} />;

  return (
    <div className="app">
      <nav className="nav">
        <div className="brand"><i>€</i>Haushaltsbuch</div>
        {NAV.slice(0, 2).map(([s, Ic, l]) => (
          <button key={s} data-tour={`nav-${s}`} className={screen === s ? 'active' : ''} onClick={() => { setMore((m) => ({ n: m.n + 1 })); setScreen(s); }} aria-current={screen === s ? 'page' : undefined}><Ic /><span className="lbl">{l}</span></button>
        ))}
        <button className="add" onClick={() => setEntry({ mode: 'expense' })} aria-label="Neue Buchung"><span className="plus" data-tour="add"><IcPlus /></span></button>
        {NAV.slice(2).map(([s, Ic, l]) => (
          <button key={s} data-tour={`nav-${s}`} className={screen === s ? 'active' : ''} onClick={() => { setMore((m) => ({ n: m.n + 1 })); setScreen(s); }} aria-current={screen === s ? 'page' : undefined}><Ic /><span className="lbl">{l}</span></button>
        ))}
      </nav>
      <main className="main">
        {import.meta.env.VITE_PREVIEW && (
          <div className="banner">Vorschau: Jan–Okt 2026 sind <b>Testdaten aus deiner Excel</b> (vorläufig, ungeprüft). Daten bleiben nur in diesem Browser, bitte noch nichts Echtes pflegen.</div>
        )}
        {keyOpen(d) && screen !== 'more' && (
          <div className="note keynote" role="status">
            <span className="grow"><b>Wiederherstellungsschlüssel notieren.</b> Ohne ihn kommst du nicht mehr an deine Daten in Google Drive, falls du das Passwort vergisst.</span>
            <button className="btn sm" onClick={() => { setMore((m) => ({ n: m.n + 1, page: 'sync' })); setScreen('more'); }}>Anzeigen</button>
          </div>
        )}
        {screen === 'overview' && <Overview d={d} month={month} setMonth={setMonth} openEntry={setEntry} go={(x) => { setMore((m) => ({ n: m.n + 1, page: x === 'more' ? 'pots' : undefined })); setScreen(x); }} onEdit={setEditTx} />}
        {screen === 'tx' && <Transactions d={d} month={month} setMonth={setMonth} onEdit={setEditTx} />}
        {screen === 'bills' && <Bills d={d} month={month} setMonth={setMonth} onEdit={setEditTx} />}
        {screen === 'year' && <Suspense fallback={<div className="empty">Lädt …</div>}><Year d={d} /></Suspense>}
        {screen === 'more' && <More key={more.n} initial={more.page} d={d} toast={setToast} openEntry={setEntry} startTour={() => setTour(true)} />}
      </main>
      {entry && <EntrySheet d={d} mode={entry.mode} refund={entry.refund} preset={entry} example={tourRun} onClose={() => setEntry(null)} onSaved={saved} />}
      {editTx && <EntrySheet d={d} edit={editTx} onClose={() => setEditTx(null)} onSaved={saved} />}
      {toast && <Toast text={toast} onDone={clearToast} />}
      <UpdateBar />
      {tour && <Tour d={d} month={month} setMonth={setMonth} onEnd={endTour} onRun={setTourRun} goHome={goHome} />}
    </div>
  );
}
