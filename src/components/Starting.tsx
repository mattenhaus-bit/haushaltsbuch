import { useEffect, useState } from 'react';

/** Startbildschirm. Dauert es ungewöhnlich lange oder schlägt etwas fehl, sagt er, was hilft – statt endlos zu „laden“. */
export function Starting({ error }: { error?: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="empty" style={{ paddingTop: 80, maxWidth: 420, margin: '0 auto' }} role="status">
      <p>{error ? 'Das Haushaltsbuch konnte nicht gestartet werden.' : 'Lade Haushaltsbuch …'}</p>
      {(slow || error) && (
        <>
          <p>Ist es noch in einem anderen Tab oder als App offen? Dann schließe es dort und lade hier neu.</p>
          <p className="small">Deine Einträge bleiben erhalten. Lösche bitte nicht die App oder Browserdaten.</p>
          <button className="btn primary" onClick={() => location.reload()}>Neu laden</button>
          {error && <p className="small muted">Meldung: {error}</p>}
        </>
      )}
    </div>
  );
}
