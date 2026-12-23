/** Hilfe „Wie buche ich …?“: kurze Antworten zu Sonderfällen. Allgemein gehalten, ohne persönliche Angaben. */
import { norm } from './suggest';

export type HelpAction = 'refund' | 'transfer' | 'cats' | 'pots' | 'backup' | 'sync';
export interface HelpTopic {
  id: string;
  group: string;
  title: string;
  /** Wörter, nach denen jemand suchen könnte, die aber nicht im Titel stehen */
  words: string;
  text: string[];
  action?: HelpAction;
}

const BACK = 'Geld zurück', PAY = 'Bezahlen', SAVE = 'Sparen und eigene Konten', IN = 'Einnahmen', APP = 'App bedienen';

export const HELP: HelpTopic[] = [
  { id: 'retoure', group: BACK, title: 'Etwas zurückgeschickt (Retoure)', words: 'retour rücksendung rückgabe zurückgeben umtausch erstattung gutschrift widerruf storno paket online bestellung bestellt minus negativ', action: 'refund',
    text: ['Lass den Kauf stehen. Tippe ihn unter „Buchungen“ an und dann auf „Geld zurückbekommen“. Laden und Kategorie sind schon ausgefüllt, du prüfst nur den Betrag.', 'Als Datum nimmst du den Tag, an dem das Geld zurückkam. Kam nur ein Teil zurück, ändere den Betrag.', 'Wurde noch gar nichts abgebucht, lösche den Kauf einfach.'] },
  { id: 'auslegen', group: BACK, title: 'Für andere ausgelegt', words: 'auslage vorgestreckt freunde rechnung geteilt teilen restaurant zurückbekommen gemeinsam', action: 'refund',
    text: ['Trag den ganzen Betrag als Ausgabe ein. Geben dir die anderen ihren Anteil zurück, buche ihn als „Geld zurückbekommen“ in derselben Kategorie. Übrig bleibt dein eigener Anteil.'] },
  { id: 'pfand', group: BACK, title: 'Pfand zurückbekommen', words: 'leergut pfandbon flaschen kasten', action: 'refund',
    text: ['Wird der Pfandbon beim Einkauf abgezogen, trägst du nur den Betrag ein, den du wirklich bezahlt hast.', 'Bekommst du das Geld ausgezahlt, buche es als „Geld zurückbekommen“ bei den Lebensmitteln.'] },
  { id: 'kaution', group: BACK, title: 'Kaution oder verliehenes Geld', words: 'verleihen leihen geliehen mietkaution schulden zurückzahlen', action: 'refund',
    text: ['Trag es beim Bezahlen als Ausgabe ein, zum Beispiel unter „Sonstiges“. Kommt es zurück, buche es als „Geld zurückbekommen“ in derselben Kategorie.'] },

  { id: 'bargeld', group: PAY, title: 'Bargeld abgehoben', words: 'geldautomat automat abheben barzahlung bar geldbeutel portemonnaie',
    text: ['Das Abheben selbst trägst du nicht ein, sonst zählt das Geld doppelt. Trag stattdessen ein, was du mit dem Bargeld bezahlst.', 'Dir ist das zu genau? Dann trag die abgehobene Summe einmal unter „Sonstiges“ ein und die einzelnen Barkäufe nicht.'] },
  { id: 'kreditkarte', group: PAY, title: 'Mit Kreditkarte oder PayPal bezahlt', words: 'kartenzahlung abrechnung monatsabrechnung visa mastercard paypal später bezahlen',
    text: ['Trag jeden Kauf am Kauftag ein. Die Sammelabrechnung trägst du nicht noch einmal ein, sonst zählt alles doppelt.'] },
  { id: 'raten', group: PAY, title: 'Ratenkauf', words: 'rate finanzierung finanziert kredit abzahlen null prozent',
    text: ['Lege unter „Fixkosten“ einen Eintrag mit der Monatsrate an, Bereich „Raten & Schulden“. Bei „Bis (Kündigung)“ trägst du den Monat der letzten Rate ein. Den Kaufpreis trägst du nicht zusätzlich ein.'] },
  { id: 'jahresbeitrag', group: PAY, title: 'Beitrag nur einmal im Jahr', words: 'versicherung jährlich jahresbeitrag vierteljährlich quartal halbjährlich kfz steuer mitgliedschaft verein unregelmäßig', action: 'pots',
    text: ['Entscheide dich für einen der beiden Wege. Beides zusammen würde den Beitrag doppelt zählen.', 'Entweder als Fixkosten: Rhythmus und Monat wählen. Der ganze Betrag zählt dann in dem Monat, in dem er abgebucht wird.', 'Oder über einen Rücklagen-Topf: Die Kosten verteilen sich als Rate auf alle Monate. Kommt die Rechnung, trägst du sie über ＋ als Ausgabe ein und wählst bei „Bezahlt aus“ den Topf. Bei den Fixkosten legst du sie dann nicht an.'] },
  { id: 'preis', group: PAY, title: 'Fixkosten werden teurer oder enden', words: 'preiserhöhung erhöhung kündigung gekündigt vertrag abo miete strom ändern',
    text: ['Tippe unter „Fixkosten“ auf die Vorlage. Neuen Betrag eintragen und bei „Betrag gilt ab“ den Monat wählen, frühere Monate bleiben richtig.', 'Endet der Vertrag, trägst du bei „Bis (Kündigung)“ den letzten Monat ein.'] },
  { id: 'gutschein', group: PAY, title: 'Gutschein gekauft oder eingelöst', words: 'geschenkgutschein geschenkkarte guthaben einlösen',
    text: ['Gekauft: als Ausgabe eintragen, zum Verschenken unter „Geschenke & Feiern“.', 'Eingelöst: nur eintragen, was du zusätzlich bezahlt hast.'] },
  { id: 'aufteilen', group: PAY, title: 'Ein Einkauf, mehrere Kategorien', words: 'bon kassenbon kassenzettel aufteilen splitten gemischt drogerie lebensmittel',
    text: ['Du musst nichts trennen. Willst du es genauer, trag den Gesamtbetrag ein und tippe auf „Betrag aufteilen“. Der Rest bleibt in der Hauptkategorie.'] },
  { id: 'urlaub', group: PAY, title: 'Ausgaben im Urlaub', words: 'reise hotel ausland fremdwährung währung umrechnen',
    text: ['Trag den Betrag in Euro ein, so wie ihn deine Bank abbucht. Als Kategorie passt „Urlaub & Reisen“.'] },

  { id: 'umbuchung', group: SAVE, title: 'Geld aufs Sparkonto oder ins Depot', words: 'sparen tagesgeld umbuchen umbuchung überweisen überweisung eigenes konto investieren etf aktien', action: 'transfer',
    text: ['Das ist keine Ausgabe, das Geld gehört dir ja noch. Tippe auf ＋ und unten auf „Geld zwischen eigenen Konten verschieben“.'] },
  { id: 'topf', group: SAVE, title: 'Für Größeres zurücklegen', words: 'rücklage topf töpfe ansparen urlaubskasse reparatur auto notgroschen', action: 'pots',
    text: ['Lege unter „Mehr → Rücklagen-Töpfe“ einen Topf mit dem Jahresbedarf an. Die Monatsrate erscheint dann bei den Fixkosten.', 'Kommt die Rechnung, trag sie als Ausgabe ein und wähle bei „Bezahlt aus“ den Topf. Dein Monat wird dadurch nicht noch einmal belastet. Lege dieselbe Rechnung nicht zusätzlich bei den Fixkosten an.'] },

  { id: 'geldgeschenk', group: IN, title: 'Geld geschenkt bekommen', words: 'geldgeschenk geburtstag weihnachten geschenk',
    text: ['Trag es als Einnahme unter „Sonstige Einnahmen“ ein.'] },
  { id: 'verkauf', group: IN, title: 'Gebrauchtes verkauft', words: 'verkaufen flohmarkt kleinanzeigen second hand erlös',
    text: ['Trag den Erlös als Einnahme unter „Sonstige Einnahmen“ ein.'] },
  { id: 'steuer', group: IN, title: 'Steuer: Erstattung oder Nachzahlung', words: 'finanzamt steuererklärung steuererstattung steuerbescheid',
    text: ['Erstattung: als Einnahme unter „Finanzamt“.', 'Nachzahlung: als Ausgabe, zum Beispiel unter „Sonstiges“.'] },
  { id: 'nebenkosten', group: IN, title: 'Nebenkosten oder Strom: Abrechnung', words: 'nebenkostenabrechnung heizung gas stromabrechnung nachzahlung guthaben jahresabrechnung vermieter',
    text: ['Nachzahlung: als Ausgabe eintragen, zum Beispiel unter „Wohnen & Garten“.', 'Guthaben ausgezahlt: als „Geld zurückbekommen“ in derselben Kategorie.'], action: 'refund' },
  { id: 'gehalt', group: IN, title: 'Gehalt steht im nächsten Monat', words: 'lohn monatsende falscher monat folgemonat einnahme verschwunden',
    text: ['Das ist Absicht: Geld, das am Monatsende kommt, ist für den nächsten Monat gedacht. Ab welchem Tag das gilt, stellst du unter „Mehr → Einstellungen“ ein. Beim Eintragen kannst du den Monat auch selbst wählen.'] },

  { id: 'korrigieren', group: APP, title: 'Vertippt oder doppelt eingetragen', words: 'fehler falsch ändern korrigieren löschen bearbeiten',
    text: ['Tippe den Eintrag unter „Buchungen“ an. Dort kannst du alles ändern oder ihn löschen. Mit der Suche findest du auch ältere Einträge.'] },
  { id: 'nachtragen', group: APP, title: 'Ausgabe vergessen', words: 'nachtragen gestern letzter monat datum ändern vergangen',
    text: ['Trag sie ganz normal ein und ändere das Datum. Sie zählt dann für den richtigen Monat.'] },
  { id: 'kategorien', group: APP, title: 'Kategorien ändern oder ausblenden', words: 'kategorie umbenennen löschen entfernen neu anlegen hinzufügen unterkategorie brauche nicht', action: 'cats',
    text: ['Unter „Mehr → Kategorien“ kannst du Kategorien umbenennen, ausblenden, löschen und neue anlegen. Unterkategorien erscheinen, wenn du rechts auf den kleinen Pfeil tippst.'] },
  { id: 'laden-haengt', group: APP, title: 'App lädt oder speichert nicht', words: 'hängt langsam tab lädt nicht speichert fehler weiß',
    text: ['Meist ist das Haushaltsbuch noch in einem anderen Tab offen. Schließe es dort, dann geht es weiter.', 'Lösche nicht die App und keine Browserdaten: Einträge, die nur auf diesem Gerät liegen, wären sonst weg.'] },
  { id: 'neues-handy', group: APP, title: 'Neues Handy oder zweites Gerät', words: 'handy wechsel gerätewechsel synchronisieren synchronisation google drive übertragen umziehen', action: 'sync',
    text: ['Richte auf dem alten Gerät unter „Mehr → Synchronisation“ die Verbindung ein und melde dich auf dem neuen genauso an. Ohne Google geht es mit einer Datei aus „Mehr → Datensicherung“.'] },
  { id: 'sicherung', group: APP, title: 'Daten sichern', words: 'backup sicherung sicherungskopie exportieren wiederherstellen datenverlust', action: 'backup',
    text: ['Lade unter „Mehr → Datensicherung“ ab und zu eine Datei herunter und bewahre sie außerhalb des Handys auf. Daraus lässt sich alles wiederherstellen.'] }
];

const FILL = new Set('wie was wo wenn ich man mir mich ein eine einen einem der die das den dem buche buchen verbuche verbuchen buchung trage eintragen und oder habe hab ist mit von bei zu im in auf fuer es'.split(' '));

/** Höchstens ein Tippfehler (Buchstabe falsch, fehlt oder zu viel) */
function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const s = a.length >= b.length ? i + 1 : i, t = b.length >= a.length ? i + 1 : i;
  return a.slice(s) === b.slice(t);
}

function wordScore(q: string, words: string[]): number {
  let best = 0;
  for (const w of words) {
    if (w === q) return 4;
    if (w.startsWith(q) || (w.length >= 4 && q.startsWith(w))) best = Math.max(best, 3);
    else if (q.length >= 4 && w.includes(q)) best = Math.max(best, 2);
    else if (q.length >= 5 && (near(q, w) || near(q, w.slice(0, q.length)))) best = Math.max(best, 2);
  }
  return best;
}

const INDEX = HELP.map((t) => ({ t, title: norm(t.title).split(' '), words: norm(t.words).split(' '), text: norm(t.text.join(' ')).split(' ') }));

/** Suche: findet auch Wortanfänge („Retour“), längere Formen („Retouren“) und kleine Tippfehler */
export function searchHelp(query: string): HelpTopic[] {
  const all = norm(query).split(' ').filter(Boolean);
  if (!all.length) return HELP;
  const tokens = all.filter((w) => !FILL.has(w));
  const hits = INDEX.map((x) => {
    const per = (tokens.length ? tokens : all).map((q) => Math.max(wordScore(q, x.title) * 3, wordScore(q, x.words) * 2.5, q.length >= 4 ? wordScore(q, x.text) * 0.5 : 0));
    return { t: x.t, found: per.filter((s) => s > 0).length, score: per.reduce((a, b) => a + b, 0) };
  }).filter((x) => x.found > 0);
  const most = Math.max(0, ...hits.map((x) => x.found));
  return hits.filter((x) => x.found === most).sort((a, b) => b.score - a.score).map((x) => x.t);
}
