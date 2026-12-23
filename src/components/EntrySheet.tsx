import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Transaction } from '../db/schema';
import * as A from '../db/actions';
import { addMonths, budgetMonthForIncome, monthLabel, today } from '../lib/dates';
import { priceFor } from '../lib/recurring';
import { centsToInput, euro, parseEuro } from '../lib/money';
import { topCategories, type AppData } from '../data';
import { CategoryPicker, Field, Sheet } from './ui';
import { SuggestList } from './pickers';
import { buildHistory, catPath, categoryForEntry, rankShops, suggestTexts, type HistoryItem } from '../lib/suggest';
import { noteSaveTime } from '../lib/saveTime';

export type EntryMode = 'expense' | 'income' | 'transfer';

interface Props {
  d: AppData;
  mode?: EntryMode;
  edit?: Transaction;
  preset?: Partial<{ from: string; to: string; amount: number; text: string }>;
  /** Kennung der laufenden Einführung: neue Ausgabe oder Einnahme ist eine Beispielbuchung */
  example?: string;
  onClose: () => void;
  onSaved: (msg: string) => void;
}

export function EntrySheet({ d, mode: initialMode = 'expense', edit, preset, example, onClose, onSaved }: Props) {
  const [deleting, onceDelete, deleteError] = useOnce();
  const editMode: EntryMode | undefined = edit
    ? edit.kind === 'income' ? 'income' : edit.kind === 'transfer' ? 'transfer' : 'expense'
    : undefined;
  const [mode, setMode] = useState<EntryMode>(editMode ?? initialMode);
  const title = edit ? (edit.kind === 'bill' ? 'Fixkosten bearbeiten' : 'Buchung bearbeiten') : mode === 'transfer' ? 'Umbuchung' : 'Neue Buchung';
  return (
    <Sheet title={title} onClose={onClose}>
      {!edit && mode !== 'transfer' && (
        <div className="seg" style={{ marginBottom: 14 }}>
          {([['expense', 'Ausgabe'], ['income', 'Einnahme']] as const).map(([m, l]) => (
            <button key={m} data-tour={`tab-${m}`} className={mode === m ? 'on' : ''} aria-pressed={mode === m} onClick={() => setMode(m)}>{l}</button>
          ))}
        </div>
      )}
      {mode === 'expense' && <ExpenseForm d={d} edit={edit} example={example} onDone={onSaved} />}
      {mode === 'income' && <IncomeForm d={d} edit={edit} example={example} onDone={onSaved} />}
      {mode === 'transfer' && <TransferForm d={d} edit={edit} preset={preset} onDone={onSaved} />}
      {!edit && mode !== 'transfer' && (
        <button type="button" className="linkbtn quiet" onClick={() => setMode('transfer')}>⇄ Geld zwischen eigenen Konten verschieben</button>
      )}
      <SaveError text={deleteError} />
      {edit && (
        <button className="btn danger block" data-tour="delete" style={{ marginTop: 10 }} disabled={deleting} onClick={() => onceDelete(async () => { await A.deleteTx(edit.id); onSaved('Gelöscht'); })}>
          Löschen
        </button>
      )}
    </Sheet>
  );
}

/**
 * Speichern nur einmal gleichzeitig: Wer mehrfach tippt (langsames Gerät, Tastatur schließt sich),
 * erzeugt sonst mehrere gleiche Buchungen. Der Knopf zeigt „Speichert …“, bis es fertig ist.
 */
function useOnce(): [boolean, (fn: () => Promise<void>) => void, string | null] {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    const start = performance.now();
    try {
      await fn();
      noteSaveTime(performance.now() - start);
    } catch (e) {
      console.error(e);
      setError(e instanceof Error && e.message ? e.message : 'Unbekannter Fehler');
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return [busy, run, error];
}

function SaveError({ text }: { text: string | null }) {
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

/** Ein weiterer Posten auf demselben Bon */
export interface SplitPart { amount: string; text?: string; categoryId?: string; touched?: boolean }

/**
 * Gemischter Bon: weitere Posten mit eigenem Betrag; der Rest bleibt bei der Hauptkategorie.
 * Beispiel: Wocheneinkauf 54 €, davon 8 € Klopapier → 46 € Lebensmittel + 8 € Haushaltsbedarf.
 */
function SplitEditor({ d, total, mainCat, parts, onChange, history }: {
  d: AppData; total: number | null; mainCat?: string; parts: SplitPart[]; onChange: (p: SplitPart[]) => void; history: HistoryItem[];
}) {
  const [pickFor, setPickFor] = useState<number | null>(null);
  const used = parts.reduce((s, p) => s + (parseEuro(p.amount) ?? 0), 0);
  const rest = (total ?? 0) - used;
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
            {p.categoryId ? <>{icon(p.categoryId)} {d.catById.get(p.categoryId)?.name} <span className="small muted">· ändern</span></> : 'Kategorie wählen'}
          </button>
          {pickFor === i && (
            <CategoryPicker d={d} group="expense" value={p.categoryId} history={history} showSelected={false}
              top={topCategories(d, 'expense', 6)} onChange={(id) => { set(i, { categoryId: id, touched: true }); setPickFor(null); }} />
          )}
        </div>
      ))}
      <button type="button" className="btn sm" onClick={() => onChange([...parts, { amount: '' }])}>+ Weiterer Posten</button>
      <div className={`splitrest ${rest < 0 ? 'neg' : ''}`} aria-live="polite">
        {total === null ? 'Trag oben den Gesamtbetrag vom Bon ein.'
          : rest < 0 ? `Die Posten sind ${euro(-rest)} mehr als der Gesamtbetrag.`
            : <>Rest <b className="num">{euro(rest)}</b> → {mainCat ? catPath(d.catById.get(mainCat), d.catById) : 'Sonstiges'}</>}
      </div>
    </div>
  );
}

/** Gültige Teile (Betrag > 0 und Kategorie) und Rest; null, wenn die Aufteilung so nicht geht */
function splitResult(total: number | null, parts: SplitPart[]) {
  type Part = { amount: number; categoryId: string; text?: string };
  if (!parts.length) return { ok: true, parts: [] as Part[], rest: total ?? 0 };
  const list = parts.map((p) => ({ amount: parseEuro(p.amount) ?? 0, categoryId: p.categoryId, text: p.text }));
  const ok = total !== null && list.every((p) => p.amount > 0 && !!p.categoryId) && list.reduce((s, p) => s + p.amount, 0) <= total;
  return { ok, parts: list as Part[], rest: (total ?? 0) - list.reduce((s, p) => s + p.amount, 0) };
}

const ENDED = 'Beispiel nicht gespeichert – die Einführung wurde beendet.';

/** So viele Läden stehen in der wischbaren Leiste, alle weiteren unter „Alle“ */
const SWIPE_SHOPS = 20;

function ExpenseForm({ d, edit, example, onDone }: { d: AppData; edit?: Transaction; example?: string; onDone: (m: string) => void }) {
  const [saving, once, error] = useOnce();
  const [amount, setAmount] = useState(edit ? centsToInput(edit.amount) : '');
  const [cat, setCat] = useState<string | undefined>(edit?.categoryId);
  const [text, setText] = useState(edit?.text ?? '');
  const [shop, setShop] = useState(edit?.merchant ?? '');
  const [done, setDone] = useState({ count: 0, sum: 0, last: '' }); // „Speichern und nächster Laden“
  const [date, setDate] = useState(edit?.date ?? today());
  const [potId, setPotId] = useState(edit?.potId ?? '');
  const [catTouched, setCatTouched] = useState(!!edit);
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
  const isBill = edit?.kind === 'bill';
  const cents = parseEuro(amount);
  const split = splitResult(cents, parts);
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
    let msg = `${euro(cents)} gespeichert`;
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
    if (!split.ok) return;
    try {
      if (parts.length) {
        await A.addSplit({ example, date, merchant: shop, potId: potId || undefined, parts: [...(split.rest > 0 ? [{ amount: split.rest, categoryId: cat ?? 'exp-sonstiges', text }] : []), ...split.parts] });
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
  const canSave = cents !== null && cents !== 0 && (parts.length === 0 || split.ok);
  const catLine = cat ? catPath(d.catById.get(cat), d.catById) : undefined;
  const catIcon = cat ? (d.catById.get(cat)?.icon ?? d.catById.get(d.catById.get(cat)?.parentId ?? '')?.icon ?? '') : '';
  return (
    <form data-form={edit ? 'edit' : 'expense'} onSubmit={(e) => { e.preventDefault(); once(() => save()); }}>
      <div aria-live="polite">
        {done.count > 0 && <div className="note saved">✓ {done.last} gespeichert{done.count > 1 ? ` · ${done.count} Käufe, zusammen ${euro(done.sum)}` : ''}. Jetzt der nächste:</div>}
      </div>
      <AmountField key={done.count} value={amount} onChange={setAmount} autoFocus={!edit} next="#exp-text" label={parts.length ? 'Gesamtbetrag vom Bon' : undefined} />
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
      {!edit && !isBill && <div data-tour="split">{parts.length > 0
        ? <SplitEditor d={d} total={cents} mainCat={cat} parts={parts} onChange={setParts} history={items} />
        : <button type="button" className="linkbtn" onClick={() => setParts([{ amount: '' }])}>+ Betrag aufteilen (optional)</button>}</div>}
      <div className="flex">
        <div className="grow"><Field label="Datum"><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field></div>
        {!isBill && d.pots.length > 0 && (
          <div className="grow">
            <Field label="Bezahlt aus">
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
      {potId && <div className="note">Wird aus dem Topf bezahlt und belastet den Monat nicht. Geld dafür vom Tagesgeld holen.</div>}
      <SaveError text={error} />
      <button className="btn primary block" data-tour="save" disabled={saving || !canSave}>{saving ? 'Speichert …' : 'Speichern'}</button>
      {!edit && <button type="button" className="btn block" style={{ marginTop: 8 }} disabled={saving || !canSave} onClick={() => once(() => save(true))}>Speichern und nächster Laden</button>}
    </form>
  );
}

function IncomeForm({ d, edit, example, onDone }: { d: AppData; edit?: Transaction; example?: string; onDone: (m: string) => void }) {
  const [saving, once, error] = useOnce();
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
      <SaveError text={error} />
      <button className="btn primary block" data-tour="save" disabled={saving || cents === null || cents === 0}>{saving ? 'Speichert …' : 'Speichern'}</button>
    </form>
  );
}

function TransferForm({ d, edit, preset, onDone }: { d: AppData; edit?: Transaction; preset?: Props['preset']; onDone: (m: string) => void }) {
  const [saving, once, error] = useOnce();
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
      <SaveError text={error} />
      <button className="btn primary block" disabled={saving || cents === null || cents <= 0 || from === to}>{saving ? 'Speichert …' : 'Speichern'}</button>
    </form>
  );
}
