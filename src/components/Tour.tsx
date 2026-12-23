/**
 * Einführung für neue Nutzer: Schritt für Schritt mit Hinweis-Blasen an den echten Knöpfen.
 * Der Nutzer legt dabei selbst eine Beispielbuchung an; sie wird am Ende, bei Abbruch oder – wenn die App
 * mittendrin geschlossen wurde – beim nächsten Start wieder gelöscht (siehe beginTour/endTour/clearAbandonedTours).
 * Ziele werden über data-tour="…" gefunden.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { db } from '../db/schema';
import * as A from '../db/actions';
import { parseEuro } from '../lib/money';

interface Step {
  /** data-tour-Ziel; ohne Ziel: Hinweis in der Mitte */
  target?: string;
  title: string;
  text: string;
  /** Schritt endet von selbst, sobald das erfüllt ist (für Knöpfe) */
  until?: () => boolean;
  /** Eingabefeld: „Weiter“ geht erst, wenn das erfüllt ist – der Nutzer tippt in Ruhe zu Ende */
  need?: () => boolean;
  needText?: string;
  /** Schritt gehört zur geöffneten Eingabe; ist sie zu, geht es zurück zum ＋ */
  inSheet?: boolean;
}

const q = (sel: string) => document.querySelector<HTMLElement>(sel);
const val = (sel: string) => (q(sel) as HTMLInputElement | null)?.value ?? '';
const sheetOpen = () => !!q('[role=dialog] [data-tour=amount]');
const ADD = 1;

const STEPS: Step[] = [
  { title: 'Willkommen im Haushaltsbuch', text: 'In etwa einer Minute zeige ich dir, wie du eine Ausgabe einträgst. Dazu legst du eine Beispielbuchung an – sie wird am Ende wieder gelöscht.' },
  { target: 'add', title: 'Alles beginnt mit ＋', text: 'Hier trägst du jede Ausgabe und jede Einnahme ein. Tippe jetzt auf ＋.', until: sheetOpen },
  { target: 'amount', title: 'Wie viel?', text: 'Tippe einen Betrag ein, zum Beispiel 3,80.', need: () => (parseEuro(val('[data-tour=amount] input')) ?? 0) > 0, needText: 'Erst einen Betrag eintippen', inSheet: true },
  { target: 'what', title: 'Wofür?', text: 'Schreib, was du gekauft hast, zum Beispiel „Brötchen“.', need: () => val('#exp-text').trim().length > 0, needText: 'Erst etwas eintippen', inSheet: true },
  { target: 'where', title: 'Wo?', text: 'Den Laden kannst du dazuschreiben oder antippen. Du darfst das Feld auch leer lassen.', inSheet: true },
  { target: 'category', title: 'Kategorie', text: 'Die erkennt die App meist selbst. Passt sie nicht, kannst du sie hier ändern.', inSheet: true },
  { target: 'split', title: 'Gemischter Kassenbon?', text: 'Waren auf einem Bon zum Beispiel Lebensmittel und Klopapier, trägst du das hier getrennt ein. Für das Beispiel brauchst du es nicht.', inSheet: true },
  { target: 'save', title: 'Speichern', text: 'Tippe einmal auf „Speichern“.', until: () => !sheetOpen() },
  { target: 'nav-tx', title: 'Alles wiederfinden', text: 'Unter „Buchungen“ steht alles, was du eingetragen hast. Tippe einen Eintrag an, um ihn zu ändern oder zu löschen.' },
  { title: 'Fertig!', text: 'Deine Beispielbuchung ist wieder gelöscht. Unter „Mehr“ kannst du diese Einführung jederzeit wiederholen.' }
];
const LAST = STEPS.length - 1;

/** Beim ersten Start anbieten? Nur für neue Nutzer ohne Buchungen. */
export async function shouldOfferTour(): Promise<boolean> {
  if (await A.getSetting<boolean>('tour:done', false)) return false;
  if ((await A.openTours()).length) return false; // läuft gerade in einem anderen Tab
  return (await db.transactions.filter((t) => !t.deleted).count()) === 0;
}

interface Rect { x: number; y: number; w: number; h: number }

export function Tour({ onEnd, onRun, goHome }: { onEnd: () => void; onRun: (run: string) => void; goHome: () => void }) {
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [view, setView] = useState({ top: 0, bottom: window.innerHeight });
  const [ready, setReady] = useState(true);
  const [bubbleH, setBubbleH] = useState(190);
  const bubble = useRef<HTMLDivElement>(null);
  const missing = useRef(0);
  const run = useRef<string | null>(null);
  const step = STEPS[i];

  useEffect(() => { goHome(); }, [goHome]);

  // Ziel verfolgen (Layout, Tastatur, Scrollen) und Bedingungen prüfen
  useLayoutEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    missing.current = 0;
    const tick = () => {
      const vv = window.visualViewport;
      const top = vv?.offsetTop ?? 0, bottom = top + (vv?.height ?? window.innerHeight);
      setView((p) => (p.top === top && p.bottom === bottom ? p : { top, bottom }));
      if (bubble.current) setBubbleH(bubble.current.offsetHeight);
      const r = step.target ? q(`[data-tour="${step.target}"]`)?.getBoundingClientRect() : undefined;
      setRect((p) => (!r ? null : p && p.x === r.left && p.y === r.top && p.w === r.width && p.h === r.height ? p : { x: r.left, y: r.top, w: r.width, h: r.height }));
      setReady(step.need ? step.need() : true);
      if (step.inSheet && !sheetOpen() && ++missing.current > 4) { setI(ADD); return; }
      if (step.until?.()) { setI((n) => Math.min(n + 1, LAST)); return; }
      timer = setTimeout(tick, 120);
    };
    tick();
    return () => clearTimeout(timer);
  }, [step]);

  // Ziel in den sichtbaren Bereich holen; Eingabefeld bzw. „Weiter“ fokussieren
  useEffect(() => {
    const t = setTimeout(() => {
      const el = step.target ? q(`[data-tour="${step.target}"]`) : null;
      el?.scrollIntoView({ block: 'center' });
      if (step.need) el?.querySelector('input')?.focus({ preventScroll: true });
      else if (step.until) (el as HTMLElement | null)?.focus({ preventScroll: true });
      else bubble.current?.querySelector<HTMLElement>('.primary')?.focus({ preventScroll: true });
    }, 60);
    return () => clearTimeout(t);
  }, [step]);

  const finish = useCallback(async () => {
    if (run.current) await A.endTour(run.current);
    await A.setSetting('tour:done', true);
    onEnd();
  }, [onEnd]);

  const next = useCallback(async () => {
    if (i === LAST) return finish();
    if (step.need && !step.need()) return;
    if (i === 0 && !run.current) { run.current = await A.beginTour(); onRun(run.current); }
    if (i === LAST - 1 && run.current) await A.endTour(run.current);
    setI(i + 1);
  }, [i, step, finish, onRun]);

  // Eingabetaste (auch auf der Handy-Tastatur) = „Weiter“, solange ein Eingabefeld dran ist
  useEffect(() => {
    if (!step.inSheet) return;
    const h = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
      e.preventDefault();
      e.stopPropagation();
      next();
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [step, next]);

  const pad = 6;
  const hole = rect && { x: rect.x - pad, y: rect.y - pad, w: rect.w + pad * 2, h: rect.h + pad * 2 };
  // Blase unter das Ziel, sonst darüber, sonst an den unteren Rand des sichtbaren Bereichs (offene Tastatur)
  const top = !hole ? view.top + (view.bottom - view.top - bubbleH) / 2
    : hole.y + hole.h + 12 + bubbleH <= view.bottom ? hole.y + hole.h + 12
      : hole.y - 12 - bubbleH >= view.top ? hole.y - 12 - bubbleH
        : view.bottom - bubbleH - 8;

  return (
    <div className="tour" role="dialog" aria-label="Einführung">
      {hole ? (
        <>
          <div className="tourdim" style={{ left: 0, top: 0, right: 0, height: Math.max(0, hole.y) }} />
          <div className="tourdim" style={{ left: 0, top: hole.y + hole.h, right: 0, bottom: 0 }} />
          <div className="tourdim" style={{ left: 0, top: hole.y, width: Math.max(0, hole.x), height: hole.h }} />
          <div className="tourdim" style={{ left: hole.x + hole.w, top: hole.y, right: 0, height: hole.h }} />
          <div className="tourring" style={{ left: hole.x, top: hole.y, width: hole.w, height: hole.h }} />
        </>
      ) : <div className="tourdim" style={{ inset: 0 }} />}
      <div className="tourbubble" ref={bubble} style={{ top }}>
        <div aria-live="polite">
          <div className="tourstep">Schritt {i + 1} von {STEPS.length}</div>
          <b>{step.title}</b>
          <p>{step.text}</p>
        </div>
        <div className="tourbtns">
          {i === 0 ? (
            <>
              <button className="btn" onClick={finish}>Später</button>
              <button className="btn primary" onClick={next}>Einführung starten</button>
            </>
          ) : i === LAST ? (
            <button className="btn primary" onClick={finish}>Los geht’s</button>
          ) : (
            <>
              <button className="btn sm" onClick={finish}>Beenden</button>
              {step.until ? null : ready ? <button className="btn primary sm" onClick={next}>Weiter</button> : <span className="small muted">{step.needText}</span>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
