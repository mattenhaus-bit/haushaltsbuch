import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Transaction } from '../db/schema';
import * as A from '../db/actions';
import { addMonths, budgetMonthForIncome, monthLabel, today } from '../lib/dates';
import { priceFor } from '../lib/recurring';
import { centsToInput, euro, parseEuro } from '../lib/money';
import { topCategories, type AppData } from '../data';
import { CategoryPicker, Field, Sheet } from './ui';
import { SuggestList } from './pickers';
import { HelpList } from './HelpList';
import { buildHistory, catPath, categoryForEntry, rankShops, suggestTexts, type HistoryItem } from '../lib/suggest';
import { noteSaveTime } from '../lib/saveTime';
import { splitBookings, splitResult, type SplitPart } from '../lib/split';

export type EntryMode = 'expense' | 'income' | 'transfer';

interface Props {
  d: AppData;
  mode?: EntryMode;
  edit?: Transaction;
  /** Geld zurück (Retoure, Erstattung): Ausgabe mit Minus, ohne dass jemand ein Minus tippen muss */
  refund?: boolean;
  preset?: Partial<{ from: string; to: string; amount: number; text: string }>;
  /** Kennung der laufenden Einführung: neue Ausgabe oder Einnahme ist eine Beispielbuchung */
  example?: string;
  onClose: () => void;
  onSaved: (msg: string) => void;
}

export function EntrySheet({ d, mode: initialMode = 'expense', edit, refund: startRefund = false, preset, example, onClose, onSaved }: Props) {
  const [deleting, onceDelete, deleteError, deleteSlow] = useOnce();
  const editMode: EntryMode | undefined = edit
    ? edit.kind === 'income' ? 'income' : edit.kind === 'transfer' ? 'transfer' : 'expense'
    : undefined;
  const [mode, setMode] = useState<EntryMode>(editMode ?? initialMode);
  const [refund, setRefund] = useState(startRefund);
  const [help, setHelp] = useState(false);
  const back = refund && mode === 'expense'; // neue Rückzahlung, frei oder zu einem Kauf (edit)
  const isPurchase = edit?.kind === 'expense' && edit.amount > 0 && !edit.example;
  const title = help ? 'Wie buche ich …?' : back ? 'Geld zurück' : edit ? (edit.kind === 'bill' ? 'Fixkosten bearbeiten' : 'Buchung bearbeiten') : mode === 'transfer' ? 'Umbuchung' : 'Neue Buchung';
  return (
    <Sheet title={title} onClose={onClose}>
      {help && (
        <>
          <button type="button" className="linkbtn" onClick={() => setHelp(false)}>‹ Zurück zur Eingabe</button>
          <HelpList can={['refund', 'transfer']} onAction={(a) => { setHelp(false); setRefund(a === 'refund'); setMode(a === 'transfer' ? 'transfer' : 'expense'); }} />
        </>
      )}
      <div className="entrybody" hidden={help}>
      {back && !edit && <button type="button" className="linkbtn" onClick={() => setRefund(false)}>‹ Doch eine Ausgabe</button>}
      {!edit && !back && mode !== 'transfer' && (
        <div className="seg" style={{ marginBottom: 14 }}>
          {([['expense', 'Ausgabe'], ['income', 'Einnahme']] as const).map(([m, l]) => (
            <button key={m} data-tour={`tab-${m}`} className={mode === m ? 'on' : ''} aria-pressed={mode === m} onClick={() => setMode(m)}>{l}</button>
          ))}
        </div>
      )}
      {mode === 'expense' && <ExpenseForm key={edit && back ? 'refund' : 'form'} d={d} edit={back ? undefined : edit} refund={back} refundOf={back ? edit : undefined} example={example} onDone={onSaved} />}
      {mode === 'income' && <IncomeForm d={d} edit={edit} example={example} onDone={onSaved} />}
      {mode === 'transfer' && <TransferForm d={d} edit={edit} preset={preset} onDone={onSaved} />}
      {!edit && !back && mode !== 'transfer' && (
        <>
          <button type="button" className="linkbtn quiet" onClick={(e) => { setMode('expense'); setRefund(true); e.currentTarget.closest('.sheet')?.scrollTo({ top: 0 }); }}>↩ Geld zurückbekommen (Retoure)</button>
          <button type="button" className="linkbtn quiet" onClick={() => setMode('transfer')}>⇄ Geld zwischen eigenen Konten verschieben</button>
          <button type="button" className="linkbtn quiet" onClick={(e) => { setHelp(true); e.currentTarget.closest('.sheet')?.scrollTo({ top: 0 }); }}>❔ Wie buche ich …? Hilfe öffnen</button>
        </>
      )}
      {isPurchase && !back && <button type="button" className="btn block" style={{ marginTop: 8 }} onClick={(e) => { setRefund(true); e.currentTarget.closest('.sheet')?.scrollTo({ top: 0 }); }}>↩ Geld zurückbekommen</button>}
      <SaveError text={deleteError} slow={deleteSlow} />
      {edit && !back && (
        <button className="btn danger block" data-tour="delete" style={{ marginTop: 10 }} disabled={deleting} onClick={() => onceDelete(async () => { await A.deleteTx(edit.id); onSaved('Gelöscht'); })}>
          Löschen
        </button>
      )}
      </div>
    </Sheet>
  );
}

/**
 * Speichern nur einmal gleichzeitig: Wer mehrfach tippt (langsames Gerät, Tastatur schließt sich),
 * erzeugt sonst mehrere gleiche Buchungen. Der Knopf zeigt „Speichert …“, bis es fertig ist.
 */
function useOnce(): [boolean, (fn: () => Promise<void>) => void, string | null, boolean] {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slow, setSlow] = useState(false); // hängt vermutlich an einem anderen Tab
  const run = async (fn: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    const start = performance.now();
    const wait = setTimeout(() => setSlow(true), 4000);
    try {
      await fn();
      noteSaveTime(performance.now() - start);
    } catch (e) {
      console.error(e);
      setError(e instanceof Error && e.message ? e.message : 'Unbekannter Fehler');
    } finally {
      clearTimeout(wait);
      setSlow(false);
      running.current = false;
      setBusy(false);
    }
  };
  return [busy, run, error, slow];
}

/** Beim Erscheinen ins Bild rollen */
const intoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'center' });

function SaveError({ text, slow }: { text: string | null; slow: boolean }) {
  if (slow) return <p ref={intoView} className="note small" role="alert"><b>Das dauert ungewöhnlich lange.</b> Ist das Haushaltsbuch noch in einem anderen Tab oder als App offen? Schließe es dort, dann geht es hier von selbst weiter. Lass dieses Fenster so lange offen.</p>;
  return text ? <p className="small neg" role="alert">Das hat nicht geklappt. Deine Eingaben sind noch da – bitte noch einmal versuchen. ({text})</p> : null;
}

/** Eingabetaste springt zum nächsten Feld, statt halb fertig zu speichern */
const enterTo = (selector: string) => (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  e.currentTarget.closest('form')?.querySelector<HTMLElement>(selector)?.focus();
};

function AmountField({ value, onChange, autoFocus, next, label }: { value: string; onChange: (v: string) => void; autoFocus?: boolean; next?: string; label?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!autoFocus) return;
    const t = setTimeout(() => {
      const other = document.activeElement;
      if (other instanceof HTMLInputElement && other !== ref.current && ref.current?.form?.contains(other)) return; // schon weitergetippt: Cursor nicht wegziehen
      ref.current?.focus();
    }, 50);
    return () => clearTimeout(t);
  }, [autoFocus]);
  const parsed = parseEuro(value);
  return (
    <div className="amountbox" data-tour="amount">
      {label && <div className="small muted" style={{ textAlign: 'center' }}>{label}</div>}
      <input ref={ref} className="amount num" inputMode="decimal" placeholder="0,00 €" value={value}
        onChange={(e) => onChange(e.target.value)} aria-label="Betrag" enterKeyHint={next ? 'next' : undefined} onKeyDown={next ? enterTo(next) : undefined} />
      {value && parsed === null && <div className="small neg" style={{ textAlign: 'center' }}>Betrag nicht lesbar</div>}
    </div>
  );
}

/**
 * Gemischter Bon: weitere Posten mit eigenem Betrag; der Rest bleibt bei der Hauptkategorie.
 * Beispiel: Wocheneinkauf 54 €, davon 8 € Klopapier → 46 € Lebensmittel + 8 € Haushaltsbedarf.
 */
function SplitEditor({ d, total, mainCat, mainText, parts, onChange, history }: {
  d: AppData; total: number | null; mainCat?: string; mainText: string; parts: SplitPart[]; onChange: (p: SplitPart[]) => void; history: HistoryItem[];
}) {
  const [pickFor, setPickFor] = useState<number | null>(null);
  const { rest, problem, parts: ready } = splitResult(total, parts);
  const set = (i: number, patch: Partial<SplitPart>) => onChange(parts.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  const icon = (id: string) => d.catById.get(id)?.icon ?? d.catById.get(d.catById.get(id)?.parentId ?? '')?.icon ?? '';
  return (
    <div className="split">
      <div className="splithead"><b>Davon extra aufführen</b></div>
      {parts.map((p, i) => (
        <div key={i} className="splitpart">
          <div className="splitrow">
            <input className="input" placeholder="z. B. Klopapier" aria-label={`Posten ${i + 1}: Wofür?`} autoComplete="off" value={p.text ?? ''} onKeyDown={enterTo(`#part-${i}`)}
              onChange={(e) => set(i, { text: e.target.value, ...(p.touched ? {} : { categoryId: categoryForEntry(e.target.value, '', history, [], d.merchants, d.categories) }) })} />
            <input id={`part-${i}`} className="input num" inputMode="decimal" placeholder="0,00" aria-label={`Posten ${i + 1}: Betrag`} value={p.amount} onKeyDown={enterTo('[data-tour=save]')} onChange={(e) => set(i, { amount: e.target.value })} />
            <button type="button" className="xbtn" aria-label={`Posten ${i + 1} entfernen`} onClick={() => { onChange(parts.filter((_, k) => k !== i)); setPickFor(null); }}>✕</button>
          </div>
          <button type="button" className={`catchip ${p.categoryId ? '' : 'empty'}`} onClick={() => setPickFor(pickFor === i ? null : i)}>
            {p.categoryId ? <>{icon(p.categoryId)} {d.catById.get(p.categoryId)?.name} <span className="small muted">· ändern</span></> : <>Kategorie wählen <span className="small muted">· sonst „Sonstiges“</span></>}
          </button>
          {pickFor === i && (
            <CategoryPicker d={d} group="expense" value={p.categoryId} history={history} showSelected={false}
              top={topCategories(d, 'expense', 6)} onChange={(id) => { set(i, { categoryId: id, touched: true }); setPickFor(null); }} />
          )}
        </div>
      ))}
      <button type="button" className="btn sm" onClick={() => onChange([...parts, { amount: '' }])}>+ Weiterer Posten</button>
      <div className={`splitrest ${problem ? 'neg' : ''}`} aria-live="polite">
        {problem ?? (rest === 0 && ready.length > 0
          ? <>Alles verteilt, kein Rest.{mainText.trim() && <> „{mainText.trim()}“ steht dann bei {ready.length === 1 ? 'diesem Posten' : 'den Posten'} dabei.</>}</>
          : <>Rest <b className="num">{euro(rest)}</b> → {mainCat ? catPath(d.catById.get(mainCat), d.catById) : 'Sonstiges'}</>)}
      </div>
    </div>
  );
}

const ENDED = 'Beispiel nicht gespeichert – die Einführung wurde beendet.';

/** So viele Läden stehen in der wischbaren Leiste, alle weiteren unter „Alle“ */
const SWIPE_SHOPS = 20;

function ExpenseForm({ d, edit, refund, refundOf, example, onDone }: { d: AppData; edit?: Transaction; refund: boolean; refundOf?: Transaction; example?: string; onDone: (m: string) => void }) {
  const [saving, once, error, slow] = useOnce();
  const isBill = edit?.kind === 'bill';
  const from = edit ?? refundOf;
  const [amount, setAmount] = useState(from ? centsToInput(isBill ? from.amount : Math.abs(from.amount)) : '');
  const [cat, setCat] = useState<string | undefined>(from?.categoryId);
  const [text, setText] = useState(edit ? edit.text ?? '' : refundOf ? `Retoure ${refundOf.text ?? ''}`.trim() : '');
  const [shop, setShop] = useState(from?.merchant ?? '');
  const [done, setDone] = useState({ count: 0, sum: 0, last: '' }); // „Speichern und nächster Laden“
  const [date, setDate] = useState(edit?.date ?? today());
  const [potId, setPotId] = useState(from?.potId ?? '');
  const [catTouched, setCatTouched] = useState(!!from);
  const [picking, setPicking] = useState(false);
  const [parts, setParts] = useState<SplitPart[]>([]);
  const top = useMemo(() => topCategories(d, 'expense', 8), [d]);
  const history = useMemo(() => buildHistory(d.txs, 'expense'), [d.txs]);
  const items = useMemo(() => buildHistory(d.txs, 'expense', 'text'), [d.txs]);
  const shops = useMemo(() => buildHistory(d.txs, 'expense', 'merchant'), [d.txs]);
  const [focus, setFocus] = useState<'text' | 'shop' | null>(null);
  const textHits = useMemo(() => (focus === 'text' ? suggestTexts(text, items, [], 4) : []), [focus, text, items]);
  const shopHits = useMemo(() => (focus === 'shop' ? suggestTexts(shop, shops, d.merchants, 4) : []), [focus, shop, shops, d.merchants]);
  // alle benutzten Läden, die häufigsten vorn; die ersten zum Wischen, der Rest unter „Alle“
  const ranked = useMemo(() => rankShops(d.txs, d.merchants, today()), [d.txs, d.merchants]);
  const [allShops, setAllShops] = useState(false);
  const pickShop = (l: string) => { setShop(l); setAllShops(false); };
  // Geld zurück ist eine Ausgabe mit Minus. Das Vorzeichen setzt die App, denn Handy-Tastaturen haben oft kein Minus.
  const raw = parseEuro(amount);
  const isBack = !isBill && (refund || (edit?.amount ?? 0) < 0 || (raw ?? 0) < 0);
  const cents = raw !== null && isBack ? -Math.abs(raw) : raw;
  const split = splitResult(cents, isBack ? [] : parts);
  // Fixkosten aus einer Vorlage: Änderung nur für diesen Monat oder dauerhaft?
  const rec = isBill && edit?.recurringId ? d.recurring.find((r) => r.id === edit.recurringId) : undefined;
  const day = Number(date.slice(8, 10));
  const dayChanged = !!rec && !!date && day !== rec.dueDay;
  const priceChanged = !!rec && cents !== null && cents !== priceFor(rec, edit!.month);
  const [dayAll, setDayAll] = useState(false);
  const [priceAll, setPriceAll] = useState(false);

  // Kategorie ableiten: Der Gegenstand entscheidet, der Laden hilft nach
  useEffect(() => {
    if (catTouched) return;
    setCat(categoryForEntry(text, shop, items, shops, d.merchants, d.categories));
  }, [text, shop, catTouched, d.merchants, d.categories, items, shops]);

  const pickText = (h: HistoryItem) => {
    setText(h.text);
    if (!catTouched && h.categoryId) setCat(h.categoryId);
  };
  const chooseCat = (c: string) => { setCat(c); setCatTouched(true); setPicking(false); };

  const save = async (more = false) => {
    if (cents === null || cents === 0) return;
    let msg = isBack ? `${euro(-cents)} zurück eingetragen` : `${euro(cents)} gespeichert`;
    if (edit) {
      await A.updateTx(edit.id, { amount: cents, categoryId: cat, text: text.trim() || undefined, date, ...(isBill ? {} : { merchant: shop.trim() || undefined, potId: potId || undefined }) });
      const notes: string[] = [];
      if (rec && dayChanged && dayAll) {
        await A.saveRecurring({ ...rec, dueDay: day });
        notes.push(`Abbuchung ab jetzt am ${day}.`);
      }
      if (rec && priceChanged && priceAll) {
        await A.changePrice(rec.id, edit.month, cents);
        notes.push(`Betrag ab ${monthLabel(edit.month)} ${euro(cents)}`);
      }
      onDone(notes.length ? `Gespeichert · ${notes.join(' · ')}` : 'Gespeichert');
      return;
    }
    if (split.problem) return;
    try {
      if (split.parts.length) {
        await A.addSplit({ example, date, merchant: shop, potId: potId || undefined, parts: splitBookings(split, { text, categoryId: cat }) });
        msg += ` · auf ${split.parts.length + (split.rest > 0 ? 1 : 0)} Posten verteilt`;
      } else {
        await A.addExpense({ example, amount: cents, categoryId: cat ?? 'exp-sonstiges', text, merchant: shop, date, potId: potId || undefined });
      }
    } catch (e) {
      if (!(e instanceof A.ExampleEnded)) throw e;
      onDone(ENDED);
      return;
    }
    if (!more) { onDone(done.count ? `${msg} · ${done.count + 1} Käufe, zusammen ${euro(done.sum + cents)}` : msg); return; }
    setDone((p) => ({ count: p.count + 1, sum: p.sum + cents, last: `${euro(cents)}${shop.trim() ? ` bei ${shop.trim()}` : ''}` }));
    setAmount(''); setText(''); setShop(''); setCat(undefined); setCatTouched(false); setPicking(false); setParts([]);
  };
  const canSave = cents !== null && cents !== 0 && !split.problem;
  const catLine = cat ? catPath(d.catById.get(cat), d.catById) : undefined;
  const catIcon = cat ? (d.catById.get(cat)?.icon ?? d.catById.get(d.catById.get(cat)?.parentId ?? '')?.icon ?? '') : '';
  return (
    <form data-form={edit ? 'edit' : isBack ? 'refund' : 'expense'} onSubmit={(e) => { e.preventDefault(); once(() => save()); }}>
      <div aria-live="polite">
        {done.count > 0 && <div className="note saved">✓ {done.last} gespeichert{done.count > 1 ? ` · ${done.count} Käufe, zusammen ${euro(done.sum)}` : ''}. Jetzt der nächste:</div>}
      </div>
      <AmountField key={done.count} value={amount} onChange={setAmount} autoFocus={!from} next="#exp-text" label={isBack ? 'So viel hast du zurückbekommen' : parts.length ? 'Gesamtbetrag vom Bon' : undefined} />
      {isBack && <div className="note small backnote">↩ Wird von deinen Ausgaben abgezogen, ein Minus brauchst du nicht.{refundOf && ' Nur ein Teil kam zurück? Dann ändere den Betrag.'}</div>}
      <div className="field" data-tour="what">
        <label htmlFor="exp-text">{isBill ? 'Bezeichnung' : 'Wofür?'}</label>
        <input id="exp-text" className="input" enterKeyHint="next" onKeyDown={enterTo(isBill ? '[data-tour=save]' : '#exp-shop')} value={text} autoComplete="off" onChange={(e) => { setText(e.target.value); if (!e.target.value.trim() && !shop.trim() && !edit) setCatTouched(false); }}
          onFocus={() => setFocus('text')} onBlur={() => setFocus(null)} placeholder={isBill ? '' : 'z. B. Wocheneinkauf, Schuhe, Kino'} />
        {!isBill && (
          <SuggestList label="Frühere Eingaben" items={textHits} onPick={pickText} render={(h) => (
            <>
              <span className="stack2">
                <span>{h.text}</span>
                <span className="small muted">{h.categoryId ? catPath(d.catById.get(h.categoryId), d.catById) : ''}{h.amount && h.count ? ` · zuletzt ${euro(h.amount)}` : ''}</span>
              </span>
            </>
          )} />
        )}
      </div>
      {!isBill && (
        <div className="field" data-tour="where">
          <label htmlFor="exp-shop">Wo? <span className="muted">(optional)</span></label>
          <input id="exp-shop" className="input" value={shop} autoComplete="off" enterKeyHint="done" onKeyDown={enterTo('[data-tour=save]')} onChange={(e) => setShop(e.target.value)}
            onFocus={() => setFocus('shop')} onBlur={() => setFocus(null)} placeholder="z. B. Aldi, Amazon" />
          <SuggestList label="Läden" items={shopHits} onPick={(h) => setShop(h.text)} render={(h) => <span>{h.text}</span>} />
          {!edit && !shop && ranked.length > 0 && (
            <div className={allShops ? 'chips allshops' : 'chips shopchips'} role="group" aria-label="Läden, häufigste zuerst">
              {(allShops ? ranked : ranked.slice(0, SWIPE_SHOPS)).map((x) => <button type="button" key={x.label} className="chip" onClick={() => pickShop(x.label)}>{x.label}</button>)}
              {ranked.length > SWIPE_SHOPS && <button type="button" className="chip more" onClick={() => setAllShops(!allShops)}>{allShops ? 'Weniger' : `Alle ${ranked.length}`}</button>}
            </div>
          )}
        </div>
      )}
      {!isBill && (
        <div className="field" data-tour="category">
          <label>{parts.length ? 'Kategorie für den Rest' : 'Kategorie'}</label>
          {!picking && (
            <button type="button" className={`catchosen ${cat ? '' : 'empty'}`} onClick={() => setPicking(true)}>
              {cat ? <><span className="ic">{catIcon}</span><span className="grow">{catLine}</span><span className="small">{catTouched ? 'ändern' : 'erkannt · ändern'}</span></>
                : <><span className="ic">📂</span><span className="grow">{text.trim() || shop.trim() ? 'Nicht erkannt – Kategorie wählen' : 'Kategorie wählen'}</span><span className="small">wird sonst „Sonstiges“</span></>}
            </button>
          )}
          {picking && (
            <>
              <CategoryPicker d={d} group="expense" value={cat} top={top} history={history} showSelected={false} onChange={chooseCat} />
              <button type="button" className="btn sm" style={{ marginTop: 8 }} onClick={() => setPicking(false)}>Schließen</button>
            </>
          )}
        </div>
      )}
      {!edit && !isBill && !isBack && <div data-tour="split" data-problem={split.problem ? '1' : undefined}>{parts.length > 0
        ? <SplitEditor d={d} total={cents} mainCat={cat} mainText={text} parts={parts} onChange={setParts} history={items} />
        : <button type="button" className="linkbtn" onClick={() => setParts([{ amount: '' }])}>+ Betrag aufteilen (optional)</button>}</div>}
      <div className="flex">
        <div className="grow"><Field label="Datum"><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field></div>
        {!isBill && d.pots.length > 0 && (
          <div className="grow">
            <Field label={isBack ? 'Zurück auf' : 'Bezahlt aus'}>
              <select className="input" value={potId} onChange={(e) => setPotId(e.target.value)}>
                <option value="">Haushaltskonto</option>
                {d.pots.filter((p) => !p.archived).map((p) => <option key={p.id} value={p.id}>Topf {p.name}</option>)}
              </select>
            </Field>
          </div>
        )}
      </div>
      {rec && (
        <div className="note recnote">
          <div className="small muted">Vorlage „{rec.name}“: Abbuchung am {rec.dueDay}. · {euro(priceFor(rec, edit!.month))}</div>
          {dayChanged && (
            <fieldset className="choice">
              <legend>Neues Datum ({day}.) gilt …</legend>
              <label><input type="radio" checked={!dayAll} onChange={() => setDayAll(false)} /> nur für {monthLabel(edit!.month)}</label>
              <label><input type="radio" checked={dayAll} onChange={() => setDayAll(true)} /> ab jetzt jeden Monat am {day}. (Vorlage ändern)</label>
            </fieldset>
          )}
          {priceChanged && cents !== null && (
            <fieldset className="choice">
              <legend>Neuer Betrag ({euro(cents)}) gilt …</legend>
              <label><input type="radio" checked={!priceAll} onChange={() => setPriceAll(false)} /> nur für {monthLabel(edit!.month)}</label>
              <label><input type="radio" checked={priceAll} onChange={() => setPriceAll(true)} /> ab {monthLabel(edit!.month)} dauerhaft (Preisänderung)</label>
            </fieldset>
          )}
        </div>
      )}
      {potId && <div className="note">{isBack ? 'Das Geld kommt zurück in den Topf und verändert den Monat nicht.' : 'Wird aus dem Topf bezahlt und belastet den Monat nicht. Geld dafür vom Tagesgeld holen.'}</div>}
      <SaveError text={error} slow={slow} />
      {split.problem && <p className="small neg" style={{ textAlign: 'center' }}>{split.problem}</p>}
      <button className="btn primary block" data-tour="save" disabled={saving || !canSave}>{saving ? 'Speichert …' : 'Speichern'}</button>
      {!edit && !isBack && <button type="button" className="btn block" style={{ marginTop: 8 }} disabled={saving || !canSave} onClick={() => once(() => save(true))}>Speichern und nächster Laden</button>}
    </form>
  );
}

function IncomeForm({ d, edit, example, onDone }: { d: AppData; edit?: Transaction; example?: string; onDone: (m: string) => void }) {
  const [saving, once, error, slow] = useOnce();
  const shift = (d.settings.incomeShiftDay as number) ?? 25;
  const [amount, setAmount] = useState(edit ? centsToInput(edit.amount) : '');
  const [cat, setCat] = useState<string | undefined>(edit?.categoryId ?? 'inc-gehalt');
  const [text, setText] = useState(edit?.text ?? '');
  const [date, setDate] = useState(edit?.date ?? today());
  const auto = budgetMonthForIncome(date, shift);
  const [month, setMonth] = useState<string | null>(edit ? edit.month : null);
  const m = month ?? auto;
  const cents = parseEuro(amount);
  const last = useMemo(() => {
    const prev = d.txs.filter((t) => t.kind === 'income' && t.categoryId === cat).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    return prev?.amount;
  }, [d.txs, cat]);
  const save = async () => {
    if (cents === null || cents === 0 || !cat) return;
    if (edit) await A.updateTx(edit.id, { amount: cents, categoryId: cat, text: text || undefined, date, month: m });
    else {
      try { await A.addIncome({ example, amount: cents, categoryId: cat, date, text, month: m }); } catch (e) {
        if (!(e instanceof A.ExampleEnded)) throw e;
        onDone(ENDED);
        return;
      }
    }
    onDone(edit ? 'Gespeichert' : `Einnahme ${euro(cents)} für ${monthLabel(m)}`);
  };
  return (
    <form data-form={edit ? 'edit' : 'income'} onSubmit={(e) => { e.preventDefault(); once(save); }}>
      <AmountField value={amount} onChange={setAmount} autoFocus={!edit} />
      {!edit && last !== undefined && !amount && (
        <button type="button" className="btn sm" style={{ marginBottom: 10 }} onClick={() => setAmount(centsToInput(last))}>Wie zuletzt: {euro(last)}</button>
      )}
      <Field label="Einkommensart"><CategoryPicker d={d} group="income" value={cat} onChange={setCat} /></Field>
      <Field label="Beschreibung (optional)"><input className="input" value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <div className="flex">
        <div className="grow"><Field label="Eingang am"><input className="input" type="date" value={date} onChange={(e) => { setDate(e.target.value); setMonth(null); }} /></Field></div>
        <div className="grow">
          <Field label="Zählt für Monat">
            <select className="input" value={m} onChange={(e) => setMonth(e.target.value)}>
              {[-1, 0, 1].map((k) => addMonths(auto, k)).map((x) => <option key={x} value={x}>{monthLabel(x)}</option>)}
            </select>
          </Field>
        </div>
      </div>
      {auto !== date.slice(0, 7) && month === null && <p className="small muted" style={{ marginTop: -6 }}>Eingang ab dem {shift}. → zählt automatisch für den Folgemonat.</p>}
      <SaveError text={error} slow={slow} />
      <button className="btn primary block" data-tour="save" disabled={saving || cents === null || cents === 0}>{saving ? 'Speichert …' : 'Speichern'}</button>
    </form>
  );
}

function TransferForm({ d, edit, preset, onDone }: { d: AppData; edit?: Transaction; preset?: Props['preset']; onDone: (m: string) => void }) {
  const [saving, once, error, slow] = useOnce();
  const giro = d.budgetAcc ?? d.accounts[0]?.id;
  const [from, setFrom] = useState(edit?.accountId ?? preset?.from ?? giro);
  const [to, setTo] = useState(edit?.toAccountId ?? preset?.to ?? d.accounts.find((a) => a.kind === 'depot')?.id ?? '');
  const [amount, setAmount] = useState(edit ? centsToInput(edit.amount) : preset?.amount ? centsToInput(preset.amount) : '');
  const [text, setText] = useState(edit?.text ?? preset?.text ?? '');
  const [date, setDate] = useState(edit?.date ?? today());
  const [potId, setPotId] = useState(edit?.potId ?? '');
  const cents = parseEuro(amount);
  const toAcc = d.accounts.find((a) => a.id === to);
  const save = async () => {
    if (cents === null || cents <= 0 || from === to || !to) return;
    if (edit) await A.updateTx(edit.id, { accountId: from, toAccountId: to, amount: cents, text: text || undefined, date, potId: potId || undefined });
    else await A.addTransfer({ from, to, amount: cents, date, text, potId: potId || undefined });
    onDone('Umbuchung gespeichert');
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); once(save); }}>
      <AmountField value={amount} onChange={setAmount} autoFocus={!edit && !preset?.amount} />
      <div className="flex">
        <div className="grow"><Field label="Von"><select className="input" value={from} onChange={(e) => setFrom(e.target.value)}>{d.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field></div>
        <div className="grow"><Field label="Nach"><select className="input" value={to} onChange={(e) => setTo(e.target.value)}>{d.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field></div>
      </div>
      {toAcc?.kind === 'tagesgeld' && from === giro && d.pots.length > 0 && (
        <Field label="Für Topf (optional)">
          <select className="input" value={potId} onChange={(e) => setPotId(e.target.value)}>
            <option value="">– Notgroschen / allgemein –</option>
            {d.pots.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
      )}
      <Field label="Notiz (optional)"><input className="input" value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <Field label="Datum"><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <p className="small muted">Umbuchungen verschieben Geld zwischen deinen Konten. Sie sind weder Einnahme noch Ausgabe.</p>
      <SaveError text={error} slow={slow} />
      <button className="btn primary block" disabled={saving || cents === null || cents <= 0 || from === to}>{saving ? 'Speichert …' : 'Speichern'}</button>
    </form>
  );
}
