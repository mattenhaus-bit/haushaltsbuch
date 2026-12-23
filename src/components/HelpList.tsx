import { useMemo, useState } from 'react';
import { HELP, searchHelp, type HelpAction, type HelpTopic } from '../lib/help';

const LABEL: Record<HelpAction, string> = {
  refund: 'Geld zurück eintragen', transfer: 'Umbuchung eintragen', cats: 'Zu den Kategorien', pots: 'Zu den Töpfen', backup: 'Zur Datensicherung', sync: 'Zur Synchronisation'
};

/** Hilfe mit Suche. `can`: welche Sprünge von hier aus möglich sind (im Eingabeformular z. B. keine in andere Bereiche) */
export function HelpList({ can, onAction }: { can: HelpAction[]; onAction: (a: HelpAction) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const searching = q.trim().length > 0;
  const hits = useMemo(() => searchHelp(q), [q]);
  const item = (t: HelpTopic, first: boolean) => {
    const on = open === t.id || (searching && first && open === null); // bester Treffer steht gleich offen da
    return (
      <div key={t.id} className={`helpitem ${on ? 'on' : ''}`}>
        <button type="button" className="helpq" aria-expanded={on} onClick={() => setOpen(on ? '' : t.id)}><span className="grow">{t.title}</span><span aria-hidden="true" className="muted">{on ? '▴' : '▾'}</span></button>
        {on && (
          <div className="helpa">
            {t.text.map((p) => <p key={p}>{p}</p>)}
            {t.action && can.includes(t.action) && <button type="button" className="btn sm primary" onClick={() => onAction(t.action!)}>{LABEL[t.action]}</button>}
          </div>
        )}
      </div>
    );
  };
  return (
    <div className="help">
      <input className="input" type="search" placeholder="Suchen, z. B. Retoure" aria-label="Hilfe durchsuchen" value={q} onChange={(e) => { setQ(e.target.value); setOpen(null); }} />
      <div aria-live="polite" className="small muted helpcount">{searching && (hits.length ? `${hits.length} ${hits.length === 1 ? 'Antwort' : 'Antworten'}` : 'Dazu gibt es noch keine Antwort. Versuch ein anderes Wort oder nimm die Kategorie „Sonstiges“.')}</div>
      {searching ? hits.map((t, i) => item(t, i === 0))
        : [...new Set(HELP.map((t) => t.group))].map((g) => <div key={g}><div className="grouphead">{g}</div>{HELP.filter((t) => t.group === g).map((t) => item(t, false))}</div>)}
    </div>
  );
}
