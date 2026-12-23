/** Misst, wie lange das Speichern dauert (nur auf diesem Gerät) – hilft bei „auf meinem Handy ist es langsam“. */
const KEY = 'haushaltsbuch:saveTime';
export interface SaveTime { last: number; max: number; count: number }

export function readSaveTime(): SaveTime | null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') as SaveTime | null; } catch { return null; }
}
export function noteSaveTime(ms: number) {
  try {
    const p = readSaveTime();
    localStorage.setItem(KEY, JSON.stringify({ last: Math.round(ms), max: Math.max(p?.max ?? 0, Math.round(ms)), count: (p?.count ?? 0) + 1 }));
  } catch { /* Speicher gesperrt: Messung ist entbehrlich */ }
}
