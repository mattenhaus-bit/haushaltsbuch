/**
 * Einführung für neue Nutzer: Schritt für Schritt an den echten Knöpfen und Feldern.
 * Vier Teile: Einnahme eintragen, Ausgabe eintragen, beide Beispiele unter „Buchungen“ selbst wieder löschen,
 * zeigen, wo man Kategorien ändert.
 * Was davon übrig bleibt (Abbruch, App geschlossen), löscht die App (siehe beginTour/endTour/clearAbandonedTours).
 *
 * Der Rahmen ist ein Stil am Ziel selbst (Attribut data-tour-on), und der Hinweis steht im Seitenfluss direkt
 * darunter. Dadurch kann beim Scrollen oder bei geöffneter Handy-Tastatur nichts verrutschen oder Felder
 * verdecken. Nur Hinweise zur Navigationsleiste schweben, dort ist keine Tastatur im Spiel.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { db } from '../db/schema';
import * as A from '../db/actions';
import type { AppData } from '../data';
import { monthLabel, type Month } from '../lib/dates';
import { parseEuro } from '../lib/money';

type Kind = 'income' | 'expense';
interface Ctx { has: (k: Kind) => boolean }
interface Step {
  id: string;
  part?: string;
  /** data-tour-Ziel; ohne Ziel: Hinweis in der Mitte */
  target?: string;
  title: string;
  text: string | ((month?: Month) => string);
  /** Schritt endet von selbst, sobald das erfüllt ist (für Knöpfe) */
  until?: (c: Ctx) => boolean;
  /** Eingabefeld: „Weiter“ geht erst, wenn das erfüllt ist – der Nutzer tippt in Ruhe zu Ende */
  need?: () => boolean;
  needText?: string;
  /** Eingabeschritt: Feld fokussieren, Platz für die Tastatur lassen */
  typing?: boolean;
  /** Voraussetzung; ist sie nicht (mehr) erfüllt, geht es zum Schritt `back` */
  when?: (c: Ctx) => boolean;
  back?: string;
}

const q = (sel: string) => document.querySelector<HTMLElement>(sel);
const val = (sel: string) => (q(sel) as HTMLInputElement | null)?.value ?? '';
const form = (k: Kind) => !!q(`[role=dialog] form[data-form=${k}]`);
const hasAmount = () => (parseEuro(val('[data-tour=amount] input')) ?? 0) > 0;
const splitOk = () => !q('[data-tour=split][data-problem]');
const deleting = () => !!q('[role=dialog] [data-tour=delete]');

const P1 = 'Teil 1 von 4 · Einnahme', P2 = 'Teil 2 von 4 · Ausgabe', P3 = 'Teil 3 von 4 · Löschen', P4 = 'Teil 4 von 4 · Anpassen';
const inIncome = { part: P1, when: () => form('income'), back: 'in-add' };
const inExpense = { part: P2, when: () => form('expense'), back: 'ex-add' };

const STEPS: Step[] = [
  { id: 'start', title: 'Willkommen im Haushaltsbuch', text: 'In etwa drei Minuten trägst du eine Einnahme und eine Ausgabe ein, löschst sie wieder und siehst, wo du Kategorien änderst. Danach kannst du alles Wichtige.' },

  { id: 'in-add', part: P1, target: 'add', title: 'Alles beginnt mit ＋', text: 'Hier trägst du alles ein. Tippe auf ＋.', until: () => form('expense') || form('income') },
  { id: 'in-tab', part: P1, target: 'tab-income', title: 'Zuerst das Geld, das reinkommt', text: 'Tippe auf „Einnahme“.', until: () => form('income'), when: () => form('expense') || form('income'), back: 'in-add' },
  { id: 'in-amount', ...inIncome, target: 'amount', title: 'Wie viel?', text: 'Tippe einen Betrag ein, zum Beispiel 1234.', typing: true, need: hasAmount, needText: 'Erst einen Betrag eintippen' },
  { id: 'in-save', ...inIncome, target: 'save', title: 'Speichern', text: 'Als Art ist „Arbeitseinkommen“ schon gewählt. Tippe auf „Speichern“.', until: (c) => c.has('income') },

  { id: 'ex-add', part: P2, target: 'add', title: 'Jetzt eine Ausgabe', text: 'Tippe wieder auf ＋.', until: () => form('expense') },
  { id: 'ex-amount', ...inExpense, target: 'amount', title: 'Wie viel?', text: 'Tippe einen Betrag ein, zum Beispiel 3,80.', typing: true, need: hasAmount, needText: 'Erst einen Betrag eintippen' },
  { id: 'ex-what', ...inExpense, target: 'what', title: 'Wofür?', text: 'Schreib, was du gekauft hast, zum Beispiel „Brötchen“.', typing: true, need: () => val('#exp-text').trim().length > 0, needText: 'Erst etwas eintippen' },
  { id: 'ex-where', ...inExpense, target: 'where', title: 'Wo? Nur wenn du magst', text: 'Tippe einen Laden an oder schreib ihn dazu. Du kannst das Feld auch leer lassen.' },
  { id: 'ex-cat', ...inExpense, target: 'category', title: 'Kategorie', text: 'Die erkennt die App meist selbst. Passt sie nicht, kannst du sie hier ändern.' },
  { id: 'ex-split', ...inExpense, target: 'split', title: 'Aufteilen? Kein Muss', text: 'Ein Einkauf darf einfach komplett unter einer Kategorie stehen. Nur wer es genauer wissen will, trennt hier zum Beispiel Lebensmittel und Klopapier.', need: splitOk, needText: 'Betrag ergänzen oder ✕ tippen' },
  { id: 'ex-save', ...inExpense, target: 'save', title: 'Speichern', text: 'Tippe auf „Speichern“.', until: (c) => c.has('expense'), when: () => form('expense') && splitOk(), back: 'ex-split' },

  { id: 'list', part: P3, target: 'nav-tx', title: 'Alles wiederfinden', text: 'Unter „Buchungen“ steht alles, was du eingetragen hast. Tippe darauf.', until: () => !!q('[data-screen=tx]') },
  { id: 'del-ex', part: P3, target: 'ex-expense', title: 'Deine Ausgabe', text: 'Tippe sie an. So kannst du jeden Eintrag ändern oder löschen.', until: (c) => deleting() || !c.has('expense'), when: () => !!q('[data-screen=tx]'), back: 'list' },
  { id: 'del-ex2', part: P3, target: 'delete', title: 'Löschen', text: 'Das war nur ein Beispiel. Tippe auf „Löschen“.', until: (c) => !c.has('expense'), when: deleting, back: 'del-ex' },
  { id: 'del-in', part: P3, target: 'ex-income', title: 'Deine Einnahme', text: (m) => `Tippe auch sie an.${m ? ` Sie steht im ${monthLabel(m)}, weil Einnahmen am Monatsende für den nächsten Monat zählen.` : ''}`, until: (c) => deleting() || !c.has('income'), when: () => !!q('[data-screen=tx]'), back: 'list' },
  { id: 'del-in2', part: P3, target: 'delete', title: 'Löschen', text: 'Tippe auf „Löschen“.', until: (c) => !c.has('income'), when: deleting, back: 'del-in' },

  { id: 'more', part: P4, target: 'nav-more', title: 'An dich anpassen', text: 'Kein Auto, kein Haustier? Unter „Mehr“ änderst du die Kategorien. Tippe darauf.', until: () => !!q('[data-tour=more-cats]') },
  { id: 'cats', part: P4, target: 'more-cats', title: 'Kategorien', text: 'Tippe auf „Kategorien“.', until: () => !!q('[data-tour=cats]'), when: () => !!q('[data-tour=more-cats], [data-tour=cats]'), back: 'more' },
  { id: 'cats-in', part: P4, target: 'cats', title: 'Hier änderst du sie', text: 'Tippst du später eine Kategorie an, kannst du sie umbenennen, ausblenden oder löschen. Der kleine Pfeil rechts zeigt die Unterkategorien.', when: () => !!q('[data-tour=cats]'), back: 'more' },

  { id: 'end', title: 'Herzlichen Glückwunsch!', text: 'Du kannst jetzt alles, was du für dein Haushaltsbuch brauchst. Der Anfang ist gemacht – ab heute weißt du, wo dein Geld bleibt. Bei Sonderfällen wie einer Retoure hilft „Mehr → Hilfe“. Unter „Mehr“ kannst du auch die Einführung wiederholen.' }
];
const LAST = STEPS.length - 1;
const at = (id: string) => STEPS.findIndex((s) => s.id === id);

/** Beim ersten Start anbieten? Nur für neue Nutzer ohne Buchungen. */
export async function shouldOfferTour(): Promise<boolean> {
  if (await A.getSetting<boolean>('tour:done', false)) return false;
  const open = await A.openTours();
  if (!open || open.length) return false; // läuft gerade in einem anderen Tab
  return (await db.transactions.filter((t) => !t.deleted).count()) === 0;
}

/** Konfetti zum Abschluss: fliegt einmal aus der Mitte und verschwindet (nur Schmuck, für Vorleseprogramme unsichtbar) */
const COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#4a3aa7'];
function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: 44 }, (_, k) => {
        const angle = (k / 44) * 2 * Math.PI, far = 90 + ((k * 53) % 110);
        return <i key={k} style={{
          background: COLORS[k % COLORS.length], animationDelay: `${(k % 5) * 35}ms`,
          '--x': `${Math.round(Math.cos(angle) * far)}px`, '--y': `${Math.round(Math.sin(angle) * far * 1.3 - 70)}px`, '--r': `${(k * 97) % 720 - 360}deg`
        } as React.CSSProperties} />;
      })}
    </div>
  );
}

/**
 * Ziel samt Hinweis in die Mitte des sichtbaren Bereichs scrollen. Bei Eingabefeldern zählt nur der Teil über
 * der Handy-Tastatur (gut die Hälfte des Bildschirms); am PC gibt es keine.
 */
function centre(el: HTMLElement, hint: HTMLElement, typing: boolean) {
  if (!el.isConnected) return;
  const box = el.closest<HTMLElement>('.sheet');
  const touch = window.matchMedia('(pointer: coarse)').matches;
  const top = box ? box.getBoundingClientRect().top : 0;
  const bottom = typing && touch ? Math.min(window.visualViewport?.height ?? Infinity, window.innerHeight * 0.56) : window.innerHeight - (box ? 0 : 90);
  const r = el.getBoundingClientRect(), h = hint.getBoundingClientRect();
  const block = Math.max(h.bottom, r.bottom) - r.top;
  const wanted = top + Math.max(28, (bottom - top - block) / 2);
  (box ?? window).scrollBy({ top: r.top - wanted });
}

export function Tour({ d, month, setMonth, onEnd, onRun, goHome }: {
  d: AppData; month: Month; setMonth: (m: Month) => void; onEnd: () => void; onRun: (run: string) => void; goHome: () => void;
}) {
  const [i, setI] = useState(0);
  const [ready, setReady] = useState(true);
  const [float, setFloat] = useState<React.CSSProperties | null>(null); // Lage des Hinweises zur Navigationsleiste
  const [run, setRun] = useState<string | null>(null);
  const [host] = useState(() => Object.assign(document.createElement('div'), { className: 'tourhost' }));
  const missing = useRef(0);
  const step = STEPS[i];
  const inline = !!step.target && !float;

  const mine = (k: Kind) => d.txs.find((t) => !!run && t.example === run && t.kind === k);
  const ctx = useRef<Ctx>({ has: () => false });
  ctx.current = { has: (k) => !!mine(k) };
  // Einnahmen am Monatsende zählen für den Folgemonat – dann dorthin blättern
  const incomeMonth = step.id === 'del-in' ? mine('income')?.month : undefined;
  const [shifted, setShifted] = useState<Month>();
  useEffect(() => { if (incomeMonth && incomeMonth !== month) { setShifted(incomeMonth); setMonth(incomeMonth); } }, [incomeMonth, month, setMonth]);

  useEffect(() => { goHome(); }, [goHome]);
  useEffect(() => () => {
    host.remove();
    delete document.documentElement.dataset.touring;
    document.querySelectorAll('[data-tour-on]').forEach((x) => x.removeAttribute('data-tour-on'));
  }, [host]);

  // Ziel markieren, Hinweis darunter einhängen, Bedingungen prüfen
  useLayoutEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let placed: HTMLElement | null = null;
    let height = 0;
    missing.current = 0;
    document.documentElement.dataset.touring = step.target ? 'on' : 'center';
    const tick = () => {
      if (step.until?.(ctx.current)) { setI((n) => Math.min(n + 1, LAST)); return; }
      if (step.when && !step.when(ctx.current)) {
        if (++missing.current > 4) { setI(at(step.back!)); return; }
      } else missing.current = 0;
      setReady(step.need ? step.need() : true);
      const el = step.target ? q(`[data-tour="${step.target}"]`) : null;
      document.querySelectorAll('[data-tour-on]').forEach((x) => { if (x !== el) x.removeAttribute('data-tour-on'); });
      const nav = !!el?.closest('.nav');
      if (el) {
        el.setAttribute('data-tour-on', '');
        if (nav) {
          const r = el.getBoundingClientRect();
          const side = r.left < 232 && window.innerWidth >= 900; // PC: Leiste links, sonst unten
          const w = Math.min(340, window.innerWidth - 24);
          const arrow = Math.min(w - 26, Math.max(26, r.left + r.width / 2 - (window.innerWidth - w) / 2)); // Pfeil zeigt auf den Knopf
          const next: React.CSSProperties = side ? { left: 248, top: Math.max(12, r.top - 8) } : { bottom: window.innerHeight - r.top + 22, '--ax': `${Math.round(arrow)}px` } as React.CSSProperties;
          setFloat((p) => (p && JSON.stringify(p) === JSON.stringify(next) ? p : next));
        } else setFloat(null);
      } else setFloat(null);
      const anchor = el?.closest<HTMLElement>('.seg') ?? el; // unter die ganze Umschaltleiste, nicht hinein
      const parent = nav || !step.target ? document.body : anchor?.parentElement;
      if (!parent) host.remove();
      else if (parent === document.body) { if (host.parentElement !== document.body) document.body.append(host); }
      else if (anchor!.nextElementSibling !== host) anchor!.after(host);
      if (el && !nav && placed !== el) {
        // neues Ziel: gleich fokussieren – noch innerhalb des Antippens, sonst öffnet das iPhone die Tastatur nicht –
        // und danach mit seinem Hinweis in die Mitte holen
        placed = el;
        height = el.offsetHeight;
        if (step.typing) el.querySelector('input')?.focus({ preventScroll: true });
        else if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
        requestAnimationFrame(() => centre(el, host, !!step.typing));
      }
      if (el && !nav && Math.abs(el.offsetHeight - height) > 24) {
        // Bereich auf- oder zugeklappt (z. B. Posten hinzugefügt): „Weiter“ soll sichtbar bleiben, wenn beides passt
        height = el.offsetHeight;
        if (height + host.offsetHeight < window.innerHeight * 0.85) centre(el, host, false);
      }
      timer = setTimeout(tick, 120);
    };
    tick();
    return () => clearTimeout(timer);
  }, [step, host]);

  // Nur Ziel und Hinweis sind bedienbar
  useEffect(() => {
    const block = (e: Event) => {
      const t = e.target as Element | null;
      if (t?.closest?.('[data-tour-on], .tourhost, .updatebar')) return;
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener('mousedown', block, true);
    document.addEventListener('click', block, true);
    return () => { document.removeEventListener('mousedown', block, true); document.removeEventListener('click', block, true); };
  }, []);

  const finish = useCallback(async () => {
    if (run) await A.endTour(run);
    await A.setSetting('tour:done', true);
    goHome(); // zurück zum aktuellen Monat und den „Ersten Schritten“
    onEnd();
  }, [run, onEnd, goHome]);

  // Von außen beendet (z. B. Daten in einem anderen Tab ersetzt): nicht im Kreis laufen, sondern aufhören
  const seen = useRef(false);
  const live = !!run && !!d.settings[`tour:run:${run}`];
  useEffect(() => {
    if (live) seen.current = true;
    else if (seen.current && i < LAST) onEnd();
  }, [live, i, onEnd]);

  const begin = async () => {
    if (!run) { const r = await A.beginTour(); setRun(r); onRun(r); }
    setI(1);
  };
  const next = useCallback(() => { if (!step.need || step.need()) setI((n) => Math.min(n + 1, LAST)); }, [step]);

  // Eingabetaste (auch auf der Handy-Tastatur) = „Weiter“, solange ein Eingabefeld dran ist
  useEffect(() => {
    if (step.until || !step.target) return;
    const h = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
      e.preventDefault();
      e.stopPropagation();
      next();
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [step, next]);

  const keep = (e: React.MouseEvent) => e.preventDefault(); // „Weiter“ nimmt dem Feld nicht den Fokus: Tastatur bleibt ruhig
  return createPortal(
    <div className={step.target ? '' : 'tourdim'}>
      <div className={`tourbubble ${inline ? 'inline' : float ? 'float' : 'center'} ${i === LAST ? 'party' : ''}`} style={float ?? undefined} role="group" aria-label="Einführung">
        {i === LAST && <><Confetti /><div className="tourparty" aria-hidden="true">🎉</div></>}
        <div aria-live="polite">
          {step.part && <div className="tourstep">{step.part}</div>}
          <b>{step.title}</b>
          <p>{typeof step.text === 'string' ? step.text : step.text(shifted)}</p>
        </div>
        {step.target && <div className="tourbar" aria-hidden="true"><i style={{ width: `${(i / LAST) * 100}%` }} /></div>}
        <div className="tourbtns">
          {i === 0 ? (
            <>
              <button type="button" className="btn" onClick={finish}>Später</button>
              <button type="button" className="btn primary" onClick={begin}>Einführung starten</button>
            </>
          ) : i === LAST ? (
            <button type="button" className="btn primary" onClick={finish}>Los geht’s</button>
          ) : (
            <>
              <button type="button" className="btn sm" onClick={finish}>Beenden</button>
              {step.until ? null : ready ? <button type="button" className="btn primary sm" onMouseDown={keep} onClick={next}>Weiter</button> : <span className="small muted">{step.needText}</span>}
            </>
          )}
        </div>
      </div>
    </div>,
    host
  );
}
