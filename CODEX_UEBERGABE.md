# Übergabe an Codex: Haushaltsbuch-App auf GitHub bringen und prüfen

Stand: 14.11.2026 (2. Runde nach deinem Review) · Erstellt von Claude (Projekt „Haushaltsbuch“)

> **2. Runde:** Die Befunde aus deinem `REVIEW.md` sind umgesetzt (siehe Abschnitt „Umsetzung“ dort). Die persönlichen Daten sind aus dem Code entfernt. Bitte die Datenschutzprüfung erneut durchführen und bei Bestehen Teil 1 (Hochladen) abschließen. Teil 2 entfällt; bitte nur prüfen, ob die Befunde aus deiner Sicht erledigt sind, und das im Bericht ergänzen.

## Worum es geht
Eine private Haushaltsbuch-App als installierbare Web-App (PWA) für Windows-PC und iPhone.
Technik: React 19 + TypeScript + Vite, lokale Datenbank IndexedDB (Dexie), eigene SVG-Diagramme, vite-plugin-pwa.
Es gibt **keinen Server** und **keine Geheimnisse/Schlüssel** im Code. Die Finanzdaten liegen nur lokal im Browser.

**Dein Auftrag hat zwei Teile:**
1. Den Code in ein neues GitHub-Repository hochladen und über GitHub Pages online stellen.
2. Den Code prüfen und einen Prüfbericht schreiben. **Nur berichten, nichts umbauen.**

## Wo der Code liegt
`C:\Users\matte\haushaltsbuch\app` – **nur dieser Ordner** wird das Repository.

⚠️ Der übergeordnete Ordner enthält die **echten Excel-Finanzdaten**. Diese dürfen **niemals** ins Repository. Lege das Git-Repository deshalb ausschließlich in `app\` an, nicht eine Ebene höher.
⚠️ Im Ordner `app\privat\` liegt `startdaten.json` mit persönlichen Fixkosten/Töpfen – per `.gitignore` ausgeschlossen, **nicht hochladen**.

## Absolute Regeln
- **Keine persönlichen Daten hochladen.** Ausgeschlossen bleiben: `privat/` (persönliche Startdaten), `src/demo/` (Testdaten aus den echten Excel-Dateien), alle `*.xlsx`, `*.csv`, Sicherungsdateien `haushaltsbuch-sicherung-*.json`, `node_modules/`, `dist/`, `dist-preview/`. Die `.gitignore` regelt das bereits – **nicht verändern oder lockern**.
- Vor dem ersten Push prüfen: `git status` und `git ls-files` dürfen **keine** der oben genannten Dateien enthalten. Zusätzlich die versionierten Dateien nach Namen, Beträgen und Vertragsdaten durchsuchen: Abgleich mit `privat/startdaten.json` – **kein** Name, Anbieter oder Betrag daraus darf in einer versionierten Datei vorkommen. Die Testdaten in `src/lib/logic.test.ts` sind frei erfunden (Jahr 2030).
- **Keine Funktionen, Berechnungen oder Designs ändern.** Ausnahmen sind nur Änderungen, die für Build/Deployment zwingend nötig sind. Jede solche Änderung im Bericht auflisten.
- Kein `--force`-Push, keine Löschungen außerhalb des Repos.

## Teil 1: Hochladen & online stellen
1. Im Ordner `app`: `npm ci`, `npm test`, `npm run build` – alles muss fehlerfrei durchlaufen. Erwartet: **144 Tests** in `src/` (Stand 23.12.2026, Version 0.11). Lokal beim Nutzer kann ein zusätzlicher Test aus `privat/` mitlaufen (prüft mit den echten Excel-Dateien); der gehört nicht ins Repository.
2. Git ist bereits initialisiert (Branch `main`). Datenschutz-Prüfung wie oben, dann erster Commit.
3. Neues GitHub-Repository **`haushaltsbuch`** im Konto des Nutzers anlegen.
   - Hinweis: GitHub Pages ist im kostenlosen Konto nur für **öffentliche** Repositories verfügbar. Das ist hier unkritisch, weil keine Daten und keine Geheimnisse im Code sind. Falls der Nutzer ein Pro-Konto hat, geht auch privat. Im Zweifel den Nutzer fragen.
4. Push auf `main`.
5. In den Repository-Einstellungen: **Settings → Pages → Source: „GitHub Actions“**.
6. Die Workflow-Datei liegt bereits unter `.github/workflows/deploy.yml` (von dir verschoben). Falls im Projektordner noch eine `github-workflow-deploy.yml` liegt, ist sie identisch und kann entfallen. Der Workflow baut bei jedem Push auf `main` automatisch (`npm ci` → `npm test` → `npm run build`) und veröffentlicht `dist/`. Prüfen, dass der erste Lauf grün ist.
7. Die App aufrufen: `https://<benutzername>.github.io/haushaltsbuch/`. Prüfen, dass sie lädt, keine Konsolenfehler zeigt und das Manifest/den Service Worker findet. Die App nutzt relative Pfade (`base: './'`), Unterordner-Pfade funktionieren also.

## Teil 2: Code-Prüfung (Bericht als `REVIEW.md` im Repo, separater Commit)
Bitte prüfen und mit Schweregrad (hoch/mittel/niedrig) und Datei+Zeile berichten:
- **Datenschutz & Sicherheit:** versehentlich enthaltene Daten, unsichere Muster (z. B. `dangerouslySetInnerHTML`, `eval`), Abhängigkeiten (`npm audit`).
- **Rechenlogik:** `src/lib/calc.ts`, `src/lib/recurring.ts`, `src/db/actions.ts` – Randfälle (Monatsende, Jahreswechsel, negative Beträge/Gutschriften, gelöschte Einträge, Preisänderungen). Die fachlichen Regeln stehen in `README.md` und in den Kommentaren. Beträge sind immer ganze **Cent**.
- **Daten & spätere Synchronisation:** Jeder Datensatz hat `id`, `updatedAt`, `deviceId`, `deleted` (Löschen = Markierung). Fixkosten-Instanzen haben deterministische IDs (`rec:<vorlage>:<monat>`). Ist das konsequent umgesetzt?
- **PWA/iOS:** Manifest, Icons, Service-Worker-Update-Verhalten, Safe-Area, Verhalten als Home-Bildschirm-App.
- **Barrierefreiheit & Mobilbedienung:** Tippflächen ≥ 40 px, Kontraste, Fokus.
- **Code-Qualität:** TypeScript-Strenge, offensichtliche Bugs, unnötige Komplexität.

Gefundene Probleme **nicht selbst beheben**, sondern im Bericht beschreiben und einen Lösungsvorschlag machen. Der Nutzer entscheidet danach, was umgesetzt wird.

## Rückmeldung an den Nutzer
- Link zum Repository und zur Live-App
- Ergebnis von Tests, Build und `npm audit`
- Liste aller Änderungen, die du für das Deployment machen musstest
- Zusammenfassung des Prüfberichts (wichtigste Punkte zuerst)

## Was als Nächstes kommt (nicht Teil deines Auftrags)
- Excel-Import direkt in der App (läuft im Browser, Daten verlassen das Gerät nicht)

## Phase 6 – verschlüsselte Google-Drive-Synchronisation (Stand 14.11.2026)

- `src/config.ts`: öffentliche OAuth-Client-ID (darf im Frontend stehen). **Kein Clientschlüssel** – wird nicht benötigt und darf nie ins Repository.
- `src/sync/crypto.ts`: AES-256-GCM (WebCrypto). Datenschlüssel, eingepackt per PBKDF2-SHA256 (600.000 Iterationen) mit Tresor-Passwort bzw. Wiederherstellungsschlüssel. `vault.json` enthält nur eingepackte Schlüssel.
- `src/sync/drive.ts`: Drive-REST nur im versteckten App-Ordner (Scope `drive.appdata`).
- `src/sync/engine.ts`: je Gerät eigene Änderungspakete `ops-*.enc`, Gesamtstände `snap-*.enc` (wöchentlich bzw. nach 40 Paketen, 10 bleiben). Zusammenführung je Datensatz „neuer gewinnt“, Konfliktprotokoll mit Wiederherstellung.
- `src/sync/auth.ts`: Google Identity Services Token-Client, Token ca. 1 h, keine Refresh-Tokens; danach Knopf „Bei Google anmelden“.
- `src/sync/controller.ts`: automatische Synchronisation (Start, Rückkehr in die App, online, 4 s nach Änderungen, alle 3 min).
- Automatisch erzeugte Datensätze (Startdaten, Fixkosten-Monatseinträge) tragen den Zeitstempel `2000-01-01` (`GENESIS`), damit echte Änderungen immer gewinnen.
- Wiederherstellen einer Sicherung stempelt alle Datensätze neu und markiert fehlende als gelöscht (wirkt so auch auf anderen Geräten).
- Zeitstempel (nach Codex-Review): `nowIso()` ist eine hybride logische Uhr – streng steigend, nie zwei gleiche Werte, läuft bei zurückgestellter Geräteuhr weiter vorwärts und berücksichtigt empfangene Zeitstempel (`observeTime`, gespeichert als `sync:clock`, geladen per `initClock()` beim App-Start). Upload-Cursor mit 10-Sekunden-Sicherheitsfenster und Liste bereits gesendeter Fassungen (`sync:recent`).
- Konflikterkennung (nach 2. Codex-Review): Jede Datei enthält den Kenntnisstand des Absenders (`seen`: je Gerät höchster empfangener Zeitstempel). Kannte der Absender unsere Fassung nicht, war die Änderung gleichzeitig → unterlegene Fassung ins Konfliktprotokoll, auch wenn beide schon hochgeladen hatten. Automatisch erzeugte Einträge (GENESIS) und ältere eigene Fassungen zählen nicht als Konflikt.
- Tests: `src/sync/sync.test.ts` (Verschlüsselung, gleichzeitige Uploads + zwei/drei simulierte Geräte, gleiche Millisekunde, verspätet gespeicherte Änderung, vorgehende Geräteuhr).

## Version 0.6 – Bedienung (Stand 20.11.2026)

- Kacheln der Monatsübersicht antippbar → `src/screens/KpiSheet.tsx`: Vergleich zum Vormonat in Euro und Prozent, Erklärung der Fixkosten-Veränderung je Posten, Stand seit Jahresbeginn, Vorjahresvergleich, Monatsverlauf, beim Sparen Zusammensetzung und kumulierter Verlauf. Kachel zeigt die Veränderung jetzt in Euro.
- Kategorieauswahl neu (`src/components/pickers.tsx`): Suchfeld mit Vorschlägen (Name, eingebaute Stichwörter, Läden-Regeln, eigene frühere Buchungen), häufige Kategorien, „Alle Kategorien“ als Baum.
- Beschreibung und Einkauf: Vorschläge beim Tippen aus früheren Eingaben und Läden (`src/lib/suggest.ts`), Kategorie wird übernommen; beim Einkauf je Laden sichtbar und änderbar.
- Töpfe: direkt aus der Monatsübersicht antippbar, gemeinsames `src/screens/PotSheet.tsx` mit „Topf beenden“ und „Topf löschen“; beendete Töpfe in „Mehr“ eingeklappt.
- Neue Tests: `src/lib/suggest.test.ts`, Topf beenden/löschen in `src/lib/logic.test.ts`. Testdaten erfunden.

## Version 0.7 (Stand 22.11.2026)

- Fixkosten: Abbuchungstag einer Vorlage gilt ab dem laufenden Monat für alle offenen Monate (abgehakte, vergangene und von Hand geänderte Monate bleiben). Beim Bearbeiten eines einzelnen Monats fragt die App bei geändertem Datum bzw. Betrag „nur für diesen Monat“ oder „ab jetzt dauerhaft“ (Vorlage bzw. Preisänderung). `refreshOpenInstances` in `src/db/actions.ts`.
- Töpfe als Füllstand-Ringe (`PotRing` in `src/components/Charts.tsx`, `potPlan` in `src/lib/calc.ts`): 100 % = nächste Zahlung, Strich = Soll laut Ansparplan, Farbe + Symbol + Text (voll / im Plan / knapp / hinter Plan), Hinweis bei voraussichtlicher Lücke bis zur Fälligkeit.
- Monatsübersicht: die 6 teuersten Ausgaben des Monats (ohne Fixkosten und Excel-Abgleichsbuchungen).
- Neue Tests in `src/lib/logic.test.ts` (Abbuchungstag, Topf-Füllstand). Testwerte erfunden.

## Version 0.8 (Stand 05.12.2026)

- Kennzahl-Details Monat (`KpiSheet.tsx`): Vormonatsvergleich eindeutig beschriftet („Dez gegenüber Nov“, Hinweis bei laufendem Monat).
- Plan und Ist (`PlanActualBars`): Werte auch an den Plan-Balken (Ø 3 Monate), Beschriftungen überlappen nicht.
- Jahresübersicht: Kacheln antippbar → `src/screens/YearKpiSheet.tsx` (Jahr gegenüber Vorjahr, fairer Vergleich nur über Monate mit Daten in beiden Jahren, Monat-für-Monat-Tabelle, größte Veränderungen je Kategorie/Posten).
- Fixkosten abhaken mit tatsächlichem Abbuchungsdatum (`markPaid` in `src/db/actions.ts`, Abfrage in `src/screens/Bills.tsx`); gilt nur für den Monat, Vorlage unverändert.
- Töpfe: eigene Farben `--pot-full` (voll, violett ✓) und `--pot-safe` (Notgroschen 🔒); übervolle Töpfe zeigen den Überschuss (`surplus` in `potPlan`, innerer Ring in `PotRing`).
- `src/import/excel.ts`: Schreibvarianten von „Therme“ als allgemeines Muster statt einzelner Tippfehler.
- Neue Tests: Abhaken mit Datum, übervoller Topf. Testwerte erfunden und gegen privat/startdaten.json abgeglichen.

### Nach dem Codex-Review zu 0.8
- `markPaid` akzeptiert nur ein gültiges Datum im Monat der Fixkosten (`dateInMonth`), sonst Fehler ohne Änderung; „Bezahlt“ ist bei falschem Datum gesperrt und zeigt einen Hinweis.
- Jahresvergleich: Monate mit nur Spar-/Rücküberweisungen oder Topf-Ausgaben zählen als Monate mit Daten (`hasData`); „Ø Ausgaben pro Monat“ zählt weiter wie die Kachel (`spendMonth`).
- `npm audit`: 0 Befunde (minimatch-Override auf ^11.0.10, terser aktualisiert, Lockfile neu aufgelöst).
- Kleineres Startpaket: Jahresansicht und Excel-Import werden bei Bedarf geladen (React.lazy); beide Teile sind im Service Worker vorgeladen (offline verfügbar).

## Version 0.9 – Kategorien & Erfassung für Einsteiger (Stand 20.12.2026)

- Neue allgemeine Standard-Kategorien (`EXPENSE_TREE` in `src/db/seed.ts`): 13 Hauptkategorien mit kurzer Erklärung „Was gehört hier rein?“ (`hint`), dazu optional Kinder, Haustiere, Bildung (ausgeblendet). Bewusst allgemein gehalten, nicht auf einen Haushalt zugeschnitten.
- Bestehende Datenbanken: Umstellung nur auf Knopfdruck mit Vorschau (`src/db/categories.ts`: `planCategoryUpgrade`, `applyCategoryUpgrade`). IDs bleiben erhalten (umbenannt/verschoben); nur 5 alte Kategorien werden zusammengelegt (`CATEGORY_MERGE_V2`). Vorher automatische Sicherung `backup:vorKategorien`, in „Mehr“ wiederherstellbar.
- Sync: Ein noch nicht umgestelltes Gerät kann alte Kategorie-IDs nachliefern → `repairCategoryRefs()` nach jedem Pull (`src/sync/controller.ts`) und beim Start (`src/App.tsx`); greift nur, wenn die Umstellung schon erfolgt ist.
- Kategorien verwalten (`CategorySheet` in `src/screens/More.tsx`): Erklärung, eigene Stichwörter, Ausblenden/Einblenden, Löschen (unbenutzt direkt; benutzt nur mit Übertragen auf Zielkategorie, `deleteCategory`).
- Erfassung (`src/components/EntrySheet.tsx`): Reihenfolge Betrag → „Was / wo?“ → Kategorie wird automatisch erkannt (`categoryForText` in `src/lib/suggest.ts`: bisherige Buchungen → Artikel-Stichwort → Laden-Regel). Kategorieauswahl zweistufig (Hauptkategorie mit Erklärung → Unterkategorie), Suche über allgemeine Stichwörter.
- „Bon aufteilen“: ein Bon auf mehrere Kategorien; je Teil eine Buchung mit gemeinsamer `splitId` (`addSplit` in `src/db/actions.ts`), Rest bleibt in der Hauptkategorie. Auch je Laden im Einkauf.
- Suche: keine Geschwister-Flut mehr (Treffer nur über den Namen der Hauptkategorie zählen schwächer).
- Neue Tests: `src/db/categories.test.ts`, „Bon aufteilen“ in `src/lib/logic.test.ts`, neue Fälle in `src/lib/suggest.test.ts`. Testwerte erfunden und gegen privat/startdaten.json und die lokale Sicherung abgeglichen (Euro, Cent, ganze Euro).
- Lokal geprüft: 83 Tests, `tsc`, Build, Browser-Test (Umstellung mit Vorschau, Erfassung, Bon aufteilen) und Sync-Test mit zwei Geräten.

### Nach dem Codex-Review zu 0.9
- Gelöschte Kategorien tragen dauerhaft `mergedInto` (Ziel der Übertragung; ohne Ziel: Hauptkategorie bzw. „Sonstiges“). Der Löschvermerk wird mit synchronisiert; `repairCategoryRefs` hängt danach alle später eintreffenden Verweise um – Buchungen, Fixkosten, Läden, Planwerte, Unterkategorien – und folgt Ketten mehrerer Löschungen.
- Kennzeichen der Umstellung sind die Löschvermerke der fünf übergegangenen alten Kategorien (`retiredV2Categories`), nicht mehr die löschbare Kategorie „Essen gehen“. Neue Installationen bekommen die Vermerke mit. Beim Einspielen einer Sicherung verlieren nicht enthaltene Datensätze ihr Ziel (`replaceAllData`), sodass eine Sicherung von vor der Umstellung wieder als „nicht umgestellt“ gilt.
- `categoryUsage`/`deleteCategory` zählen Planwerte mit; Löschen verlangt dann ein Ziel. Die Oberfläche nennt Buchungen, Fixkosten und Planwerte.
- Neue Tests in `src/db/categories.test.ts` für alle vier Befunde sowie Sicherung vor/nach der Umstellung zurückspielen.
- Nachprüfung (Auffangkategorie): „Sonstiges“ und „Sonstige Einnahmen“ (`PROTECTED_CATEGORIES`) sind nicht löschbar (Funktion und Oberfläche). Ein Löschziel ist nie die Kategorie selbst oder eine ihrer Unterkategorien. `repairCategoryRefs` stellt eine gelöschte Auffangkategorie wieder her; ist ein Ziel nicht auflösbar, wird die gelöschte Kategorie mit ihren nachgelieferten Verweisen wieder sichtbar statt ins Leere zu zeigen. Tests (80).
- Zweite Nachprüfung: Ist ein Ziel nicht auflösbar, bleibt auch eine alte Kategorie aus der Umstellung sichtbar (kein Wechsel zwischen Wiederherstellen und Löschen). Wiederhergestellte Kategorien werden auch eingeblendet (`archived: 0`). `repairCategoryRefs` bearbeitet zuerst gelöschte Kategorien, dann die festen Übergänge – ein wiederhergestelltes Ziel nimmt den Übergang im selben Durchlauf auf. Löschvermerke der Umstellung tragen lesbare Namen („Spende (alt)“). Tests (83).

## Version 0.10 – Befunde aus dem ersten Einsteiger-Test (Stand 23.12.2026)

Test auf einem Android-Handy (Chrome) mit einer Person ohne Vorwissen. Ersetzt frühere, nie veröffentlichte Entwürfe von 0.10.

- **Ein Formular statt „Ausgabe“/„Einkauf“** (`src/components/EntrySheet.tsx`): Reiter nur noch „Ausgabe“ und „Einnahme“; Umbuchung über einen Link unten. Getrennte Felder „Wofür?“ (`text`) und „Wo?“ (`merchant`, optional, mit Schnellwahl der häufigsten Läden). „Speichern und nächster Laden“ ersetzt die Einkaufstour, Datum bleibt stehen. „Noch etwas anderes auf dem Bon?“ ersetzt „Bon aufteilen“; jeder Posten hat Beschreibung, Betrag und eigene Kategorie. `addTrip` und `categorizeMerchant` sind entfallen. Kein Schemawechsel, alte Buchungen (auch mit `tripId`) bleiben unverändert.
- **Kategorie-Erkennung** (`categoryForEntry` in `src/lib/suggest.ts`): Der Gegenstand entscheidet, der Laden hilft nur aus. Ein Kauf mit Beschreibung prägt nicht die Kategorie des Ladens. Zusammengesetzte Wörter werden erkannt („Brettspiel“). „Sonstiges“ gilt nicht mehr als „erkannt“.
- **Doppelbuchungen und Speicherfehler** (`useOnce`): Speichern/Löschen läuft nur einmal gleichzeitig. Bei einem Fehler erscheint eine Meldung, die Eingaben bleiben stehen, der Knopf wird wieder frei.
- **Messung statt Vermutung:** Dauer des Speicherns wird nur lokal gemerkt (`src/lib/saveTime.ts`) und unter „Mehr“ neben der Version angezeigt. Ursache des langsamen Speicherns auf dem Testhandy ist weiter offen.
- **Einführung** (`src/components/Tour.tsx`): 10 Schritte an den echten Knöpfen, Angebot nur beim ersten Start ohne Buchungen, wiederholbar unter „Mehr → Einstellungen“. Eingabeschritte warten auf „Weiter“ bzw. die Eingabetaste. Die Beispielbuchung trägt das Feld `example` mit der Kennung des Durchlaufs; gesetzt wird es nur vom Formular des Tabs, in dem die Einführung läuft. Jeder Tab hat einen eigenen Durchlauf (Einstellung `tour:run:<Kennung>`) und hält solange eine Browser-Sperre (Web Locks) gleichen Namens. `endTour` beendet nur den eigenen; der App-Start (`clearAbandonedTours`) räumt nur Durchläufe ohne Sperre auf, also geschlossene Tabs. Speichern (`putExpenses`) und Beenden laufen je in einer Transaktion über dieselben Tabellen. Ist der Durchlauf beendet, wirft das Speichern `ExampleEnded`, und das Formular meldet „Beispiel nicht gespeichert“. Browser ohne Web Locks: Ein zweiter App-Start beendet den Durchlauf, dann greift diese Meldung.
- **Monatsseite** (`src/screens/Overview.tsx`): Karten und Kacheln erscheinen erst, wenn es Daten dafür gibt (`overviewShows` in `src/lib/calc.ts`: zählt vorhandene Buchungen, nicht Summen – reine Entnahmen und ausgeglichene Beträge zählen mit). Neue Nutzer sehen „Erste Schritte“ (Einnahme, Fixkosten, Ausgabe), ausblendbar.
- Lokal geprüft: 100 Tests (Node 22 und 24), `tsc`, Build; Handy-Browser mit Tippen Buchstabe für Buchstabe, kleiner Sichtbereich (wie bei offener Tastatur), Schließen mitten in der Einführung, echte Ausgabe in einem zweiten Tab während der Einführung, zweiter vollständiger App-Start während der Einführung, erzwungener Speicherfehler, fünffaches Tippen; echte Sicherung eingespielt (alle Karten da); Sync-Test mit zwei Geräten. Nicht auf echten Handys geprüft.

## Version 0.11 – „Mehr“ aufgeräumt, Läden-Leiste (Stand 23.12.2026)

- **„Mehr“ ist ein Menü** (`src/screens/More.tsx`): Gruppen Haushalt, Daten, App; je Bereich eine Zeile mit kurzer Zusammenfassung, Antippen öffnet die Unterseite. Ab 900 px Breite stehen Menü und Bereich nebeneinander.
- **Zurück:** Pfeil oben links oder Zurück-Taste/-Geste (`useSubPage`, ein Verlaufseintrag je geöffneter Unterseite; beim Bereichswechsel wieder entfernt). Erneutes Antippen von „Mehr“ öffnet das Menü. „Alle Töpfe“ auf der Monatsseite öffnet direkt die Töpfe.
- `SyncCard` bleibt innerhalb von „Mehr“ geladen (nur ausgeblendet), damit begonnene Schritte wie die Anzeige des Wiederherstellungsschlüssels beim Zurückgehen nicht verloren gehen.
- **Kategorien:** Unterkategorien aufklappbar; Block „Ausgeblendet“ erscheint nur noch einmal (stand vorher unter jeder Hauptkategorie). **Läden:** Suche, nach Hauptkategorie gruppiert.
- **Läden-Leiste bei der Eingabe** (`rankShops` in `src/lib/suggest.ts`): alle benutzten Läden, häufigste zuerst, neuere Käufe zählen mehr. 20 zum Wischen, „Alle“ zeigt den Rest.
- Nach „Speichern und nächster Laden“ nennt auch die letzte Meldung Anzahl und Gesamtsumme.
- **Einführung überarbeitet** (`src/components/Tour.tsx`, ersetzt die Fassung aus 0.10): drei Teile – Einnahme eintragen, Ausgabe eintragen, beide unter „Buchungen“ selbst löschen. Der Rahmen ist jetzt ein Stil am Ziel (`data-tour-on`), der Hinweis steht per Portal im Seitenfluss direkt darunter; nur Hinweise zur Navigationsleiste schweben. Grund: Auf dem iPhone verrutschte der gezeichnete Rahmen bei geöffneter Tastatur. Während der Einführung sind nur Ziel und Hinweis bedienbar. Zum Abschluss Glückwunsch mit Konfetti (reines CSS, ohne Bibliothek; entfällt bei „Bewegung reduzieren“). Bei Einnahmen am Monatsende blättert sie in den Folgemonat.
- Auch Einnahmen können Beispiel sein (`addIncome` mit `example`, `putExpenses` heißt jetzt `putNew`). Aufräumen bei Abbruch und App-Start wie bisher.
- „Noch etwas anderes auf dem Bon?“ heißt jetzt „Betrag aufteilen (optional)“. Der Cursor springt nach dem Öffnen nicht mehr ins Betragsfeld, wenn schon ein anderes Feld benutzt wird.
- **Wiederherstellungsschlüssel** (`src/sync/engine.ts`, Einstellung `sync:pendingKey`): wird vor dem Hochladen des Tresors auf dem Gerät vermerkt und bleibt sichtbar, bis das Notieren bestätigt ist (`confirmRecoveryKey` löscht ihn). Übersteht Seitenwechsel, Neuladen und Schließen der App. Solange er offen ist, weist jede Hauptseite darauf hin. Gerätebezogen: nie in Sicherungsdateien oder Drive. Bewusste Abwägung: Er liegt bis zur Bestätigung lesbar auf dem Gerät – dort sind auch die Buchungen selbst nicht verschlüsselt.
- Keine Änderung am Datenmodell der Buchungen, am Tresorformat oder am Ablauf der Synchronisation. Lokal geprüft: 108 Tests, `tsc`, Build; Einführung vollständig in Chromium und WebKit (Handy, kleiner Sichtbereich, PC, Datum 28.12.); Browser-Test in Handy- und PC-Größe mit echter Sicherung (alle Unterseiten, Zurück-Taste, Läden-Leiste), Sync-Test mit zwei Geräten. Nicht auf echten Handys geprüft.

## Version 0.11.1 – Einführung: Schritte in der Bildschirmmitte (Stand 23.12.2026)

- Rückmeldung vom iPhone: Die hervorgehobenen Felder standen zu weit oben. `centre` in `src/components/Tour.tsx` scrollt Ziel und Hinweis jetzt gemeinsam in die Mitte des sichtbaren Bereichs, bei Eingabefeldern auf Touch-Geräten in die Mitte des Teils über der Tastatur. Sonst keine Änderung. Weiterhin 108 Tests.

## Version 0.11.2 – Sackgasse beim Aufteilen behoben (Stand 23.12.2026)

- Befund aus dem Test: In der Einführung beim Aufteilen nur einen Betrag eingetippt → „Speichern“ blieb grau, ohne Erklärung, und es half nur „Beenden“.
- `src/lib/split.ts` (`splitResult`): Leere Zeilen stören nicht, ein Posten ohne Kategorie landet unter „Sonstiges“ (wie eine normale Ausgabe). Fehlt wirklich etwas, steht es in Worten am Posten und über „Speichern“.
- Einführung: Beim Aufteilen erscheint „Weiter“ erst, wenn alles aufgeht; sonst steht dort, was zu tun ist. Stimmt es beim Speichern doch nicht, geht sie zum Aufteilen zurück.
- Ist der Betrag vollständig verteilt (Rest null), geht die Hauptbeschreibung nicht verloren: `splitBookings` setzt sie zu den Posten („Klopapier (Wocheneinkauf)“; Posten ohne Namen übernehmen sie). Das Formular kündigt es vor dem Speichern an.
- Tests: `src/lib/split.test.ts` (115 gesamt).

## Version 0.11.3 – Zweiter Tab blockiert nicht mehr (Stand 23.12.2026)

Befund des Nutzers: Ist die App schon in einem Tab offen, lädt ein zweiter nicht („Lade Haushaltsbuch …“ ohne Ende); „Speichert …“ hing über eine Minute. Nachgestellt, indem ein Tab eine Datenbank-Transaktion offen hält. Vermutete Ursache auf dem Handy: Der eingefrorene Hintergrund-Tab hält so eine Transaktion.
- `useAppData` (`src/data.ts`): Tabs im Hintergrund lesen nicht mehr bei jeder Änderung alles neu, sondern erst wieder, wenn sie sichtbar werden.
- `clearAbandonedTours` schreibt beim Start nur noch, wenn es etwas aufzuräumen gibt. Antwortet der Browser nicht auf die Frage nach offenen Durchläufen, wird nichts gelöscht.
- Start wartet nicht mehr auf `storage.persist()`; Startfehler werden angezeigt. `Starting.tsx`: nach 5 s Hinweis auf andere Tabs und „Neu laden“.
- Speichern/Löschen: nach 4 s Hinweis auf andere Tabs; es bleibt bei einem Speichervorgang.
- „Mehr“, ganz unten: System, Browser und Speicherzeit (`src/lib/device.ts`) – wird nur angezeigt, nie gesendet.
- Tests: `tour.test.ts`, `device.test.ts` (122 gesamt).

## Version 0.12 – Geld zurück, Hilfe, deutlichere Einführung (Stand 23.12.2026)

Enthält auch alles aus 0.11.3 (nicht einzeln veröffentlicht).
- **Geld zurück (Retoure, Erstattung):** gespeichert wie bisher als Ausgabe mit Minus; das Vorzeichen setzt die App (`isBack` in `ExpenseForm`), weil Handy-Tastaturen oft kein Minus haben. Zugang: Kauf antippen → „Geld zurückbekommen“ (vorausgefüllt, der Kauf bleibt unverändert) oder ＋ → „Geld zurückbekommen (Retoure)“. Rückzahlungen zählen nicht für Vorschläge und Läden-Reihenfolge. Monatsseite: Kategorie mit negativem Betrag zeigt keinen Balken.
- **Hilfe „Wie buche ich …?“:** Inhalte und Suche in `src/lib/help.ts`, Anzeige `src/components/HelpList.tsx`; unter „Mehr → Hilfe“ und im Eingabeformular (Eingaben bleiben dabei erhalten).
- **Einführung:** Hinweis in Akzentfarbe mit Pfeil, dickerer pulsierender Rahmen (nicht bei „weniger Bewegung“), übriger Bereich blasser. Neuer Teil 4 zeigt, wo man Kategorien ändert (Befund aus dem Einsteiger-Test).
- Tests: `help.test.ts`, darunter Nachrechnen der Ratschläge zu Jahresbeitrag und Retoure (144 gesamt).
