import { describe, expect, it } from 'vitest';
import { splitBookings, splitResult } from './split';

describe('Betrag aufteilen', () => {
  it('nur ein Betrag, ohne Namen und Kategorie: geht und landet unter „Sonstiges“', () => {
    const r = splitResult(380, [{ amount: '1' }]);
    expect(r.problem).toBeUndefined();
    expect(r.parts).toEqual([{ amount: 100, categoryId: 'exp-sonstiges', text: undefined }]);
    expect(r.rest).toBe(280);
  });
  it('leere Zeilen stören nicht', () => {
    expect(splitResult(380, [{ amount: '' }, { amount: ' ', text: ' ' }])).toEqual({ parts: [], rest: 380, problem: undefined });
    expect(splitResult(null, [{ amount: '' }]).problem).toBeUndefined();
  });
  it('sagt, was fehlt', () => {
    expect(splitResult(380, [{ amount: '', text: 'Klopapier' }]).problem).toContain('„Klopapier“ fehlt noch der Betrag');
    expect(splitResult(380, [{ amount: 'abc' }]).problem).toContain('nicht lesbar');
    expect(splitResult(380, [{ amount: '3' }, { amount: '1' }]).problem).toContain('mehr als der Gesamtbetrag');
    expect(splitResult(null, [{ amount: '1' }]).problem).toContain('Gesamtbetrag');
  });
  it('alles aufgeteilt: Rest ist null', () => {
    expect(splitResult(380, [{ amount: '3,80', categoryId: 'exp-lebensmittel' }])).toMatchObject({ rest: 0, problem: undefined });
  });
});

describe('Buchungen aus der Aufteilung', () => {
  const main = { text: 'Wocheneinkauf', categoryId: 'exp-lebensmittel' };
  const book = (rows: Parameters<typeof splitResult>[1], m: { text: string; categoryId?: string } = main) => splitBookings(splitResult(380, rows), m);

  it('mit Rest trägt der Rest die Hauptbeschreibung', () => {
    expect(book([{ amount: '1', text: 'Klopapier', categoryId: 'exp-haus-haushalt' }])).toEqual([
      { amount: 280, categoryId: 'exp-lebensmittel', text: 'Wocheneinkauf' },
      { amount: 100, categoryId: 'exp-haus-haushalt', text: 'Klopapier' }
    ]);
  });
  it('ohne Rest geht die Hauptbeschreibung nicht verloren', () => {
    expect(book([{ amount: '3,80', text: 'Klopapier' }]).map((p) => p.text)).toEqual(['Klopapier (Wocheneinkauf)']);
    expect(book([{ amount: '2,80', text: 'Klopapier' }, { amount: '1' }]).map((p) => p.text)).toEqual(['Klopapier (Wocheneinkauf)', 'Wocheneinkauf']);
    expect(book([{ amount: '3,80', text: 'wocheneinkauf' }]).map((p) => p.text)).toEqual(['Wocheneinkauf']);
    expect(book([{ amount: '3,80', text: 'Klopapier' }], { text: ' ' }).map((p) => p.text)).toEqual(['Klopapier']);
  });
  it('die Summe bleibt immer der Gesamtbetrag, und jede Beschreibung kommt vor', () => {
    for (const a of ['0,01', '1', '3,79', '3,80']) for (const t of [undefined, 'Klopapier']) {
      const out = book([{ amount: a, text: t }]);
      expect(out.reduce((s, p) => s + p.amount, 0)).toBe(380);
      const all = out.map((p) => p.text).join(' ');
      for (const x of ['Wocheneinkauf', ...(t ? [t] : [])]) expect(all).toContain(x);
    }
  });
});
