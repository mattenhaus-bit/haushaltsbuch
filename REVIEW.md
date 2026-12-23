# Code-Review Haushaltsbuch

Stand: 14.11.2026

## Kurzfazit

Der Code baut mit strengem TypeScript fehlerfrei, und alle 12 vorhandenen Tests bestehen. Die Kernlogik verwendet konsequent ganze Cent, blendet gelöschte Buchungen in Auswertungen aus und erzeugt Fixkosten- sowie Topf-Instanzen mit deterministischen IDs. PWA-Manifest, Service Worker, iOS-Metadaten, Safe-Area-Abstände und reduzierte Bewegung sind vorhanden.

Eine Veröffentlichung des aktuellen Stands als öffentliches GitHub-Repository ist dennoch nicht vertretbar: Die Startdaten enthalten aus den echten Excel-Dateien übernommene persönliche Finanzdetails. Daneben wurden vier funktionale bzw. strukturelle Risiken mittlerer Schwere und mehrere Barrierefreiheits-/PWA-Punkte niedriger Schwere gefunden. Es wurden keine Funktionen geändert.

## Befunde

### Hoch – Persönliche Finanzdaten sind Bestandteil des Quellcodes

- **Dateien/Zeilen:** `src/db/seed.ts:1-3`, `src/db/seed.ts:13`, `src/db/seed.ts:32-38`, `src/db/seed.ts:94-118`; zusätzlich konkrete, offenbar aus diesen Daten abgeleitete Werte in `src/lib/logic.test.ts:38-44` und `src/lib/logic.test.ts:79-114`.
- **Beobachtung:** Der Kommentar bezeichnet die Startdaten ausdrücklich als aus der privaten Excel-Datei übernommen. Enthalten sind ein Personenname, Anbieter/Vertragsarten, Fälligkeitstage, Laufzeiten, Preisänderungen, konkrete Fixkosten, Rücklagenbeträge und ein Mindestbestand. Die Übergabe erlaubt den Kategorienamen in `seed.ts`, verbietet vor dem Push aber Treffer mit Beträgen oder Datumslisten aus der Excel.
- **Auswirkung:** Ein öffentliches Repository und die ausgelieferte JavaScript-Datei würden diese persönlichen Finanzinformationen weltweit offenlegen. `.gitignore` schützt nur `src/demo/`, Excel-/CSV- und Sicherungsdateien; eingecheckte Werte in TypeScript-Dateien werden dadurch nicht ausgeschlossen.
- **Vorschlag:** Vor der Veröffentlichung alle realen Start- und Testwerte durch klar fiktive Beispieldaten ersetzen oder die App ohne persönliche Seed-Daten starten lassen. Danach erneut nach Namen, Beträgen und Datumslisten suchen. Diese Änderung ist fachlich vom Nutzer freizugeben und wurde im Review nicht vorgenommen.

### Mittel – Geändertes Datum einer Umbuchung aktualisiert den Budgetmonat nicht

- **Dateien/Zeilen:** `src/components/EntrySheet.tsx:232`, `src/db/actions.ts:120-125`.
- **Beobachtung:** Beim Bearbeiten einer Umbuchung wird ein neues `date`, aber kein neues `month` übergeben. `updateTx` leitet den Monat nur bei Ausgaben neu ab. Einnahmen setzen ihren Monat im Formular ausdrücklich, Umbuchungen nicht.
- **Auswirkung:** Wird eine Umbuchung über eine Monatsgrenze verschoben, bleibt sie in Auswertungen im alten Monat. `summarizeMonth` filtert ausschließlich über `t.month` (`src/lib/calc.ts:31-38`).
- **Vorschlag:** Beim Bearbeiten einer Umbuchung den Monat aus dem neuen Datum setzen oder die Ableitung zentral in `updateTx` für alle Buchungsarten definieren; dazu einen Jahreswechsel-Test ergänzen.

### Mittel – Kategorien-Zusammenführen lässt Referenzen in Stammdaten zurück

- **Dateien/Zeilen:** `src/db/actions.ts:148-156`; betroffene Referenzen sind in `src/db/schema.ts:43`, `src/db/schema.ts:90`, `src/db/schema.ts:97` definiert.
- **Beobachtung:** `mergeCategory` hängt Transaktionen und Unterkategorien um, nicht aber Fixkosten-Vorlagen (`Recurring.categoryId`), Budgets (`Budget.categoryId`) oder Händlerregeln (`MerchantRule.categoryId`).
- **Auswirkung:** Neue Fixkosten und automatisch kategorisierte Einkäufe können weiterhin auf die archivierte Quellkategorie zeigen; vorhandene Budgets können verwaisen. Die Zusammenführung ist damit nicht vollständig.
- **Vorschlag:** Alle Tabellen mit `categoryId` in einer Dexie-Transaktion umhängen und mit einem Integrationstest absichern.

### Mittel – Sync-Metadaten sind nicht für jeden Datensatz vollständig garantiert

- **Dateien/Zeilen:** `src/db/schema.ts:5-11`, `src/db/schema.ts:102-105`, `src/db/meta.ts:26-29`, `src/db/seed.ts:127-139`.
- **Beobachtung:** `deleted` ist optional und wird bei neuen/gesäten Datensätzen meist nicht als `0` gespeichert. `Setting` besitzt überhaupt keine `id`, `updatedAt`, `deviceId` oder `deleted`-Felder. Die Aussage in README und Übergabe, jeder Datensatz habe diese Felder, trifft daher wörtlich nicht zu.
- **Auswirkung:** Eine spätere Synchronisation muss fehlende Werte normalisieren und für Einstellungen einen separaten Konfliktmechanismus vorsehen. Andernfalls können Vergleiche oder Löschkonflikte inkonsistent werden.
- **Vorschlag:** Vor Implementierung der Synchronisation das Schema verbindlich festlegen: `deleted: 0 | 1` verpflichtend machen und Settings entweder ausdrücklich als lokal dokumentieren oder ebenfalls synchronisierbar modellieren. Eine Migration und Sync-Vertragstests vorsehen.

### Mittel – Abhängigkeitsprüfung meldet sechs Schwachstellen

- **Datei:** `package-lock.json` (transitive Abhängigkeiten von `vite-plugin-pwa`/Workbox).
- **Beobachtung:** `npm audit` meldet 6 Schwachstellen: 2 niedrig, 4 mittel. Betroffen sind `deepmerge`, `glob` und `minimatch` über den Build-/PWA-Werkzeugpfad. Der angebotene automatische Fix würde `vite-plugin-pwa` auf 1.1.0 zurücksetzen und wird als Breaking Change ausgewiesen.
- **Auswirkung:** Die gemeldeten Pfade betreffen nach aktuellem Abhängigkeitsbaum die Entwicklungs-/Build-Werkzeuge, nicht direkt die im Browser laufende Haushaltslogik. Manipulierte oder unkontrollierte Glob-Eingaben sind im vorhandenen Build nicht erkennbar; das unmittelbare Laufzeitrisiko ist deshalb begrenzt, der CI-Build bleibt aber von verwundbaren Paketen abhängig.
- **Vorschlag:** Nicht `npm audit fix --force` verwenden. Upstream-Updates von `vite-plugin-pwa`/Workbox prüfen, kontrolliert aktualisieren und anschließend Tests, Build und PWA-Funktion wiederholen.

### Niedrig – Preis vor dem ersten Eintrag der Historie wird rückwirkend angewendet

- **Datei/Zeilen:** `src/lib/recurring.ts:20-25`.
- **Beobachtung:** `priceFor` initialisiert den Betrag mit dem ersten Preis, auch wenn dessen `from` nach dem abgefragten Monat liegt.
- **Auswirkung:** Bei einer Vorlage, deren `start` vor dem ersten Preiseintrag liegt, wird der zukünftige Preis rückwirkend verwendet. Die aktuellen Seeds beginnen jeweils mit einem passenden Preis, sodass der Fehler dort nicht sichtbar wird.
- **Vorschlag:** Eingaben so validieren, dass spätestens zum Startmonat ein Preis existiert, oder für Monate vor dem ersten Preis einen definierten Fehler/Leerwert liefern; Randfall testen.

### Niedrig – Mehrere klickbare Zeilen sind nicht per Tastatur bedienbar

- **Dateien/Zeilen:** `src/screens/More.tsx:57`, `src/screens/More.tsx:72`, `src/screens/More.tsx:82`, `src/screens/More.tsx:96`, `src/screens/More.tsx:102`, `src/screens/Bills.tsx:18`, `src/screens/Bills.tsx:65`, `src/screens/Overview.tsx:197`, `src/screens/Transactions.tsx:66`.
- **Beobachtung:** Interaktive Zeilen sind `div`-Elemente mit `onClick`, aber ohne Button-/Link-Semantik, `tabIndex` oder Tastaturbehandlung.
- **Auswirkung:** Tastatur- und viele Assistive-Technology-Nutzer können diese Bearbeitungsaktionen nicht zuverlässig erreichen oder auslösen.
- **Vorschlag:** Semantische Buttons/Links verwenden oder vollständige Tastatursemantik mit sichtbarem Fokus ergänzen. Vorzugsweise die ganze Zeile als korrekt gestalteten Button ausführen.

### Niedrig – Dialoge verwalten Fokus und Hintergrundinteraktion nicht vollständig

- **Datei/Zeilen:** `src/components/ui.tsx:7-21`.
- **Beobachtung:** Das Sheet hat `role="dialog"`, aber kein `aria-modal`, keinen Fokusfang, keine Escape-Behandlung und keine dokumentierte Fokus-Rückgabe an den Auslöser.
- **Auswirkung:** Screenreader- und Tastaturnutzer können in den Hintergrund navigieren oder verlieren beim Schließen ihre Position.
- **Vorschlag:** Modale Semantik, initialen Fokus, Escape, Fokusfang und Fokus-Rückgabe ergänzen; automatisiert mit axe und manuell per Tastatur testen.

### Niedrig – Einzelne mobile Tippflächen unterschreiten 40 px

- **Datei/Zeilen:** `src/styles.css:194-195`, `src/styles.css:267`, `src/styles.css:286`.
- **Beobachtung:** Checkboxen sind mobil 34 × 34 px, Schließen-Schaltflächen 34 × 34 px. Die Übergabe fordert mindestens 40 px.
- **Auswirkung:** Die Bedienung ist auf kleinen Touchscreens unnötig fehleranfällig.
- **Vorschlag:** Interaktive Fläche auf mindestens 40 × 40 px erhöhen, ohne zwingend das sichtbare Symbol zu vergrößern.

### Niedrig – Service-Worker-Updates erfolgen ohne sichtbaren Versionshinweis

- **Datei/Zeilen:** `vite.config.ts:8-10`.
- **Beobachtung:** `registerType: 'autoUpdate'` aktualisiert den Service Worker automatisch. Es gibt keine sichtbare Update-/Reload-Steuerung in der App.
- **Auswirkung:** Ein neuer Stand kann bei nächster Navigation oder neuem App-Start aktiv werden, ohne dass der Nutzer die Versionsänderung nachvollziehen kann. IndexedDB-Daten bleiben grundsätzlich getrennt davon erhalten, doch zukünftige Schemaänderungen benötigen besondere Sorgfalt.
- **Vorschlag:** Für spätere datenmodelländernde Releases einen Update-Hinweis und getestete Dexie-Migrationen vorsehen. Für den aktuellen MVP ist die Konfiguration grundsätzlich funktionsfähig.

## Positiv geprüft

- Keine Verwendung von `dangerouslySetInnerHTML`, `eval`, `new Function` oder unsicheren HTTP-Endpunkten im Anwendungscode gefunden.
- Beträge werden als ganze Cent verarbeitet; deutsche/englische Eingaben und negative Gutschriften sind getestet.
- Monatsende und Jahreswechsel sind für Datumsfunktionen getestet.
- Gelöschte Transaktionen werden in Auswertungen ignoriert; gelöschte deterministische Fixkosteninstanzen werden nicht neu erzeugt.
- Fixkosten-IDs (`rec:<vorlage>:<monat>`) und Topf-IDs (`pot:<topf>:<monat>`) sind deterministisch.
- Preisänderungen aktualisieren nur offene Instanzen; bezahlte Instanzen bleiben unverändert.
- TypeScript läuft mit `strict`, `noUnusedLocals`, `noUnusedParameters` und `noEmit`.
- Manifest enthält Name, Kurzname, Sprache, Start-URL, Standalone-Modus, Theme/Background und 192-/512-px-Icons einschließlich maskable-Deklaration.
- iOS-Metadaten, Apple-Touch-Icon, `viewport-fit=cover`, Safe-Area-Abstände, Dark Mode, sichtbarer Fokus und `prefers-reduced-motion` sind vorhanden.

## Ausgeführte Prüfungen

| Prüfung | Ergebnis |
|---|---|
| `npm ci` | erfolgreich; 424 Pakete installiert |
| `npm test` | erfolgreich; 1 Testdatei, 12/12 Tests bestanden |
| `npm run build` | erfolgreich; TypeScript und Vite-Build, Manifest und Service Worker erzeugt |
| `npm audit --audit-level=low` | 6 Schwachstellen: 2 niedrig, 4 mittel |
| Lokaler Browser-Smoke-Test des Produktions-Builds | App und Manifest-Link laden; 0 Konsolenfehler, 0 Warnungen; Startdaten werden sichtbar in IndexedDB/UI angelegt |
| Suche nach riskanten Browsermustern | keine Treffer für `dangerouslySetInnerHTML`, `eval`, `new Function` |
| Datenschutzsuche | nicht bestanden; reale Startbeträge/-termine und Personenbezug in versionierbaren Quelldateien gefunden |

## Nicht durchgeführt

- Kein Push und keine öffentliche GitHub-Pages-Veröffentlichung, weil die verpflichtende Datenschutzprüfung fehlgeschlagen ist.
- Kein Live-Test der GitHub-Pages-URL, des ausgelieferten Manifests oder des produktiven Service Workers, da keine Veröffentlichung erfolgt ist.
- Keine Funktions-, Berechnungs-, Design- oder Abhängigkeitsänderung im Rahmen dieses Reviews.

## Umsetzung (Claude, 14.11.2026)

| Befund | Status | Umsetzung |
|---|---|---|
| Hoch – persönliche Daten im Code | ✅ behoben | `seed.ts` enthält nur neutrale Konten/Kategorien/Läden. Persönliche Fixkosten, Töpfe, Namen und Läden liegen in `privat/startdaten.json` (gitignored) und werden in der App über **Mehr → Startdaten hinzufügen** (`mergeImport`) eingelesen. Tests nutzen frei erfundene Werte (Jahr 2030). Platzhaltertext und Kommentare bereinigt. Projektweite Suche nach Namen/Beträgen: keine Treffer. |
| Mittel – Umbuchung behält alten Monat | ✅ behoben | `updateTx` leitet den Budgetmonat für Ausgaben **und** Umbuchungen aus dem neuen Datum ab (außer ein Monat wird ausdrücklich übergeben). Test über Jahreswechsel ergänzt. |
| Mittel – Kategorien-Merge unvollständig | ✅ behoben | `mergeCategory` hängt in einer Transaktion Buchungen, Unterkategorien, Fixkosten-Vorlagen, Händlerregeln und Pläne um (Pläne werden in der Zielkategorie addiert). Integrationstest ergänzt. |
| Mittel – Sync-Metadaten | ✅ behoben | `stamp()` setzt `deleted: 0` standardmäßig, Seed und Import ebenso. `settings` ausdrücklich als gerätebezogen/nicht synchronisiert dokumentiert. Test prüft alle Tabellen auf id/updatedAt/deviceId/deleted. |
| Mittel – npm audit | ✅ teilweise | Über `overrides` auf `glob@14.0.6` und `minimatch@11.0.8` angehoben → die 4 mittleren Befunde sind weg. Verbleibend: 4 **niedrig** (`deepmerge` über `@rollup/plugin-node-resolve` in `workbox-build`), ohne verfügbare Upstream-Korrektur; betrifft nur den Build-Schritt, nicht die ausgelieferte App. Build und Service Worker erneut geprüft. |
| Niedrig – Preis vor erstem Eintrag | ✅ behoben | `priceFor` liefert vor dem ersten Preiseintrag 0 €, nie rückwirkend. Test ergänzt. |
| Niedrig – Tastaturbedienung Zeilen | ✅ behoben | Klickbare Zeilen über `pressable()` mit `role="button"`, `tabIndex=0`, Enter/Leertaste und sichtbarem Fokus. |
| Niedrig – Dialog-Fokus | ✅ behoben | `aria-modal`, initialer Fokus, Fokusfang (Tab/Shift+Tab), Escape (war bereits vorhanden), Fokus-Rückgabe an den Auslöser, Hintergrund-Scroll gesperrt. |
| Niedrig – Tippflächen < 40 px | ✅ behoben | Häkchen und Schließen-Knopf 40 × 40 px. |
| Niedrig – Update ohne Hinweis | ✅ behoben | `registerType: 'prompt'` + Hinweisleiste „Neue Version verfügbar – Aktualisieren/Später“; Prüfung auf Updates beim Zurückkehren in die App. |

## Nachprüfung durch Codex (2. Runde, 14.11.2026)

Die Umsetzung wurde anhand des geänderten Codes, der erweiterten Tests und einer erneuten Datenschutzprüfung kontrolliert. Die oben aufgeführten funktionalen, Synchronisations-, Barrierefreiheits- und PWA-Befunde sind aus meiner Sicht erledigt. Persönliche Startdaten befinden sich nur in `privat/startdaten.json`; der gesamte Ordner `privat/` wird durch `.gitignore` ausgeschlossen und ist nicht Bestandteil der Veröffentlichung. Die öffentlich vorgesehenen Seed-Daten sind neutral, die Testwerte sind frei erfunden und verwenden das Jahr 2030.

Erneute Prüfergebnisse: `npm ci` erfolgreich; `npm test` mit 18/18 bestandenen Tests; `npm run build` erfolgreich einschließlich Manifest und Service Worker. `npm audit` meldet noch 4 Schwachstellen niedriger Schwere in transitiven Build-/PWA-Abhängigkeiten (`deepmerge` über Workbox/`vite-plugin-pwa`); der angebotene automatische Fix wäre ein Breaking Change. Der frühere Audit-Befund ist damit reduziert, aber abhängigkeitsseitig noch nicht vollständig beseitigt und sollte weiter über kontrollierte Upstream-Updates beobachtet werden.

Prüfungen danach: `npm test` 18/18 bestanden, `npm run build` erfolgreich (Service Worker erzeugt und im Browser registriert), Browser-Test ohne Konsolenfehler, Start ohne persönliche Daten bestätigt, Import der Startdatei bestätigt.

## Umsetzung Sync-Review (Phase 6, 14.11.2026, Claude)

| Befund | Status | Umsetzung |
|---|---|---|
| Hoch – Änderungen mit gleichem Millisekunden-Zeitstempel können vom Upload übersprungen werden | ✅ behoben | `nowIso()` (src/db/meta.ts) ist jetzt streng steigend: nie zwei gleiche Zeitstempel, auch nicht bei zurückgestellter Geräteuhr (Untergrenze wird mit `initClock()` beim App-Start geladen). Zusätzlich prüft der Upload ein 10-Sekunden-Sicherheitsfenster vor dem Cursor; bereits gesendete Fassungen werden über `sync:recent` erkannt und nicht doppelt gesendet. So werden auch Änderungen erfasst, die vor dem Upload gestempelt, aber erst danach gespeichert wurden. |
| Mittel – Geräteuhren entscheiden über Konflikte | ✅ entschärft | Hybride logische Uhr: Beim Empfang merkt sich jedes Gerät den höchsten gesehenen Zeitstempel (`sync:clock`); jede eigene spätere Änderung liegt garantiert dahinter. Eine vorgehende Uhr auf einem anderen Gerät kann damit keine Änderung mehr überstimmen, die in Kenntnis ihres Stands gemacht wurde. Nur wirklich gleichzeitige Änderungen (ohne Abgleich dazwischen) entscheidet weiter die Uhrzeit – die unterlegene Fassung bleibt im Konfliktprotokoll und kann zurückgeholt werden. |

Neue Tests in src/sync/sync.test.ts: gleiche Millisekunde mit Upload dazwischen (eingefrorene Uhr), verspätet gespeicherte Änderung mit älterem Zeitstempel, iPhone-Uhr eine Stunde vor. Gegenprobe: Ohne die jeweilige Korrektur schlägt der passende Test fehl. Ergebnis: 38/38 Tests, fünf Durchläufe hintereinander stabil; Build ok; Browser-Test mit zwei Geräten gegen simuliertes Drive ohne Fehler.

## Umsetzung 2. Sync-Review (14.11.2026, Claude)

| Befund | Status | Umsetzung |
|---|---|---|
| Mittel bis hoch – gleichzeitige Uploads verlieren die unterlegene Fassung ohne Konfliktprotokoll | ✅ behoben | Jede Änderungs- und Gesamtstand-Datei enthält jetzt den Kenntnisstand des Absenders (`seen`: je Gerät der höchste bereits empfangene Zeitstempel, gespeichert als `sync:seen`). Beim Zusammenführen gilt eine eigene Fassung als gleichzeitig geändert, wenn sie noch nicht hochgeladen ist **oder** der Absender sie noch nicht kannte. Damit landet die unterlegene Fassung auch dann im Konfliktprotokoll, wenn beide Geräte schon hochgeladen hatten. Kein Fehlalarm für automatisch erzeugte Einträge (GENESIS) und für ältere eigene Fassungen, die ein anderes Gerät in einem Gesamtstand weiterreicht. |

Neue Tests: paralleler Upload (beide Geräte lesen dieselbe Dateiliste, dann laden beide hoch → Konflikt protokolliert, Zurückholen funktioniert auf beiden Geräten), Änderungen nacheinander mit Abgleich (kein Konflikt), veralteter Gesamtstand mit eigener alter Fassung (kein Konflikt). Gegenprobe: mit der alten Erkennung bzw. ohne Autor-Prüfung schlägt jeweils der passende Test fehl. Ergebnis: 41/41 Tests, drei Durchläufe stabil; Build ok; Browser-Test mit zwei Geräten gegen simuliertes Drive ohne Fehler.

Bekannte Grenze: Bei mehr als zwei Geräten kann ein Konflikt zwischen Gerät A und B, der nur über einen Gesamtstand von Gerät C ankommt, unprotokolliert bleiben (Ergebnis ist trotzdem einheitlich „neuer gewinnt“). Für PC + iPhone tritt das nicht auf.

## Review Version 0.9

Ergebnis: Veröffentlichung zurückgestellt. Migration und Löschen können Kategorieverweise beziehungsweise Planwerte verlieren; die vorhandenen Tests decken diese Fälle nicht ab.

1. **Hoch – Versionskennung ist eine löschbare Kategorie** (`src/db/seed.ts:60`, `src/db/categories.ts:19`, `src/db/categories.ts:123`): Die Kategorie `exp-essen` dient als einzige Erkennung für die durchgeführte Umstellung, kann aber wie andere Kategorien gelöscht werden. Danach hält `hasCategoryV2` die Datenbank für nicht umgestellt und `repairCategoryRefs` überspringt später vom alten Gerät synchronisierte Verweise. Buchungen können dadurch auf bereits gelöschte Kategorien zeigen. Zudem kann die Oberfläche die Umstellung erneut anbieten. Empfehlung: einen eigenständigen, synchronisierten und nicht über die Kategorieverwaltung löschbaren Migrationszustand verwenden; Löschung und nachträglichen Pull testen.
2. **Hoch – Löschen berücksichtigt Planwerte nicht** (`src/db/categories.ts:111`, `src/db/categories.ts:123`): `categoryUsage` zählt Buchungen und Fixkosten, aber keine Budgets. Hat eine Kategorie oder Unterkategorie nur Planwerte, wird sie ohne Übertragung gelöscht; ihre Budgets bleiben auf gelöschten IDs. Auch ein angegebenes Ziel wird in diesem Fall nicht zum Übertragen der Budgets verwendet. Empfehlung: Budgets in die Nutzungsprüfung aufnehmen und alle betroffenen Verweise einschließlich Planwerten innerhalb einer Transaktion übertragen oder das Löschen verhindern.
3. **Mittel – nachgelieferte Planwerte bleiben auf alter Kategorie** (`src/db/categories.ts:89`, `src/db/categories.ts:94`): Die Reparatur zählt Buchungen, Vorlagen, Händler und Unterkategorien, aber keine Budgets. Kommt nach der Umstellung nur ein Budget für eine bereits gelöschte alte Kategorie von einem anderen Gerät an, wird `mergeCategory` nicht aufgerufen und der Planwert bleibt auf der alten ID. Empfehlung: Budgets bei der Erkennung berücksichtigen und einen Test mit nachgeliefertem Budget ohne weitere Referenzen ergänzen.
4. **Hoch – nachträgliche Buchungen auf gelöschte eigene Kategorien werden nicht übertragen** (`src/db/categories.ts:123`, `src/db/categories.ts:88`): Beim Löschen mit Ziel wird die Zuordnung vom alten zum neuen Kategorienamen nicht dauerhaft gespeichert. Ein noch nicht synchronisiertes Gerät kann anschließend eine Buchung auf die alte Kategorie hochladen; die Reparatur kennt nur die festen Standard-Zuordnungen und überträgt diese Buchung nicht. Empfehlung: Lösch- und Zielzuordnungen synchronisierbar speichern und auch bei später eintreffenden Referenzen anwenden.

Weitere Prüfung: `addSplit` und `addTrip` erzeugen für gültige Eingaben einzelne Buchungen mit gemeinsamer Kennung; bei der kurzen Prüfung kein zusätzlicher belastbarer Befund. Ein erfolgreicher Testlauf allein schließt Datenverlust bei der Migration nicht aus.

### Umsetzung (Claude, 20.12.2026)

| Befund | Status | Umsetzung |
|---|---|---|
| 1 – Versionskennung löschbar | ✅ behoben | Kennzeichen sind die synchronisierten Löschvermerke der fünf übergegangenen alten Kategorien mit `mergedInto` (`retiredV2Categories`, auch bei neuer Installation). „Essen gehen“ ist frei löschbar. Einspielen einer älteren Sicherung entfernt das Ziel bei nicht enthaltenen Datensätzen → wieder „nicht umgestellt“, keine automatische Umstellung. Tests: Löschen + nachträglicher Pull, neue Installation, Sicherung vor/nach Umstellung. |
| 2 – Löschen ohne Planwerte | ✅ behoben | `categoryUsage` zählt Planwerte (`budgets`, `total`); `deleteCategory` verlangt dann ein gültiges, lebendes Ziel und überträgt alles über `mergeCategory` (Planwerte werden im Zielmonat addiert). Test. |
| 3 – nachgelieferte Planwerte | ✅ behoben | `refCount` in `repairCategoryRefs` zählt Planwerte. Test mit Budget ohne weitere Verweise. |
| 4 – Ziel eigener Löschungen nicht gespeichert | ✅ behoben | `deleteCategory` speichert `mergedInto` am Löschvermerk (ohne Ziel: Hauptkategorie bzw. Sonstiges); `repairCategoryRefs` wendet alle gespeicherten Ziele an und folgt Ketten. Test mit zwei aufeinanderfolgenden Löschungen und einer leer gelöschten Unterkategorie. |

Bekannte Grenze: Bearbeitet ein noch nicht aktualisiertes Gerät genau eine eigene, inzwischen gelöschte Kategorie (z. B. Umbenennen), gewinnt diese neuere Änderung und die Kategorie erscheint wieder – ohne Datenverlust; die Buchungen bleiben sichtbar. Für die fünf Übergänge der Umstellung wird das automatisch wieder bereinigt.

Lokal geprüft: 77/77 Tests, `tsc`, Build, Browser-Test mit Umstellung, Sync-Test mit zwei Geräten. Testwerte gegen Startdaten und Sicherung abgeglichen.

### Nachprüfung durch Codex

Die vier ursprünglich beschriebenen Fälle sind in den getesteten Standardfällen adressiert: Löschvermerke tragen Übertragungsziele, die Reparatur folgt Zielketten und berücksichtigt Planwerte; vorhandene Planwerte werden bei Löschung als Nutzung erkannt. Die Tests für Sicherungen vor und nach der Umstellung bestehen. Für die Versionskennung und Weiterleitung bleibt jedoch folgender Randfall offen:

**Hoch – Auffangkategorie kann auf sich selbst verweisen** (`src/db/categories.ts`, `fallbackFor` und `deleteCategory`): Wird die unbenutzte Ausgabenkategorie `exp-sonstiges` gelöscht, wählt der zielpflichtfreie Löschpfad dieselbe ID als Ersatz und speichert `mergedInto: 'exp-sonstiges'`. Eine später vom anderen Gerät eintreffende Buchung auf diese Kategorie kann `resolveTarget` wegen der Schleife nicht auf eine lebende Kategorie umhängen. Auch andere Löschvermerke, die auf diese Auffangkategorie zeigen, können dann nicht aufgelöst werden. Ein entsprechender Fall gilt für die Einkommens-Auffangkategorie, sofern sie leer gelöscht wird. Empfehlung: Auffangkategorien schützen oder beim Löschen stets ein anderes lebendes Ziel verlangen; Selbstverweise und nicht auflösbare Zielketten abweisen und durch Tests mit nachträglich synchronisierten Buchungen und Planwerten absichern.

77 Tests bestanden, Build erfolgreich, `npm audit` ohne Befund. Veröffentlichung bis zur Behebung zurückgestellt.

### Umsetzung Nachprüfung (Claude, 20.12.2026)

| Befund | Status | Umsetzung |
|---|---|---|
| Hoch – Auffangkategorie verweist auf sich selbst | ✅ behoben | `PROTECTED_CATEGORIES` („Sonstiges“, „Sonstige Einnahmen“): `deleteCategory` lehnt das Löschen ab, die Oberfläche zeigt keinen Löschknopf. Ein Ersatzziel ist nie die Kategorie selbst oder eine ihrer Unterkategorien. `repairCategoryRefs` stellt eine (z. B. von einem anderen Gerät) gelöschte Auffangkategorie wieder her, sodass Ketten dorthin aufgelöst werden. Ist ein Ziel dennoch nicht auflösbar, wird die gelöschte Kategorie mit ihren nachgelieferten Verweisen wieder sichtbar, statt ins Leere zu zeigen. |

Neue Tests: Auffangkategorien nicht löschbar; Selbstverweis aus älterem Stand + nachgelieferte Buchungen und Planwerte (direkt und über eine Kette) landen in „Sonstiges“; nicht auflösbares Ziel → Kategorie wieder sichtbar. Lokal: 80/80 Tests, `tsc`, Build, Browser-Test, Sync-Test mit zwei Geräten; Testwerte gegen Startdaten und Sicherung abgeglichen.

### Erneute Nachprüfung durch Codex

`PROTECTED_CATEGORIES` verhindert das direkte Löschen der beiden Auffangkategorien; der Ersatzzielpfad verhindert den zuvor beanstandeten unmittelbaren Selbstverweis. Eine gelöschte vorhandene Auffangkategorie wird bei der Reparatur wiederhergestellt. Die Tests bestehen; die Behandlung nicht auflösbarer Ziele ist jedoch noch nicht in allen Fällen sicher:

**Hoch – wiederhergestellte Migrationskategorie wird unmittelbar erneut gelöscht** (`src/db/categories.ts`, `repairCategoryRefs`): Ist bei einem festen Übergang der Kategorieumstellung das Ziel nicht auflösbar und gibt es nachgelieferte Verweise auf die alte Kategorie, stellt der `else if`-Zweig die alte Kategorie zunächst wieder her. Der folgende, unabhängig ausgeführte Zweig `if (from in fixed)` markiert sie sofort wieder als gelöscht. Die Verweise bleiben damit auf einer gelöschten Kategorie. Beispiel: Ein fester Übergang zeigt auf eine fehlende oder über eine defekte Kette nicht auflösbare Zielkategorie. Empfehlung: Den Löschvermerk nur setzen, wenn ein lebendes Ziel tatsächlich aufgelöst und die Verweise übertragen wurden; den Fall mit festem Übergang, fehlendem Ziel und nachgelieferter Buchung beziehungsweise Planwert testen.

**Mittel – wiederhergestellte eigene Kategorie kann ausgeblendet bleiben** (`src/db/categories.ts`, `repairCategoryRefs`): Beim Wiederherstellen eines nicht auflösbaren eigenen Löschvermerks wird `deleted` zurückgesetzt, ein eventuell vorhandenes `archived: 1` aber beibehalten. Die Kategorie erscheint damit weiterhin nicht in der normalen Auswahl, obwohl der Kommentar eine sichtbare Wiederherstellung verspricht. Empfehlung: den Sichtbarkeitsstatus ausdrücklich behandeln und einen Test mit archiviertem Löschvermerk ergänzen.

80/80 Tests bestanden, Build erfolgreich, `npm audit` ohne Befund. Veröffentlichung bis zur Behebung zurückgestellt.

### Umsetzung zweite Nachprüfung (Claude, 20.12.2026)

| Befund | Status | Umsetzung |
|---|---|---|
| Fester Übergang: wiederherstellen und sofort wieder löschen | ✅ behoben | Ist das Ziel nicht auflösbar, bleibt die alte Kategorie sichtbar (`keep`); der Übergang wird erst gelöscht, wenn alle Verweise umgehängt werden konnten. Reihenfolge in `repairCategoryRefs`: erst gelöschte Kategorien (ein Ziel mit eigenen Verweisen wird dabei wiederhergestellt), dann die festen Übergänge – so wird ein wiederhergestelltes Ziel im selben Durchlauf genutzt. |
| Wiederhergestellte Kategorie bleibt ausgeblendet | ✅ behoben | Wiederherstellen setzt `deleted: 0` und `archived: 0` (auch bei Auffangkategorien). |

Zusätzlich: Löschvermerke der Umstellung (`retiredV2Categories`) tragen lesbare Namen („Spende (alt)“), falls sie je wieder sichtbar werden. Neue Tests: fester Übergang mit verschwundenem Ziel (stabil über zwei Durchläufe, Buchung und Planwert bleiben sichtbar), wiederhergestelltes Ziel nimmt den Übergang in einem Durchlauf auf, wiederhergestellte Kategorie eingeblendet. Lokal: 83/83 Tests, `tsc`, Build, Browser-Test, Sync-Test mit zwei Geräten.

### Nachprüfung der zweiten Umsetzung durch Codex

Die beiden zuletzt gemeldeten Befunde sind für die geprüften Fälle behoben: Bei Verweisen und einem nicht auflösbaren Ziel verhindert `keep` das anschließende Löschen auch bei festen Übergängen; wiederhergestellte Kategorien werden mit `archived: 0` eingeblendet. Die Reihenfolge behandelt zunächst eigene Löschvermerke und danach feste Übergänge; ein dabei wiederhergestelltes Ziel ist für den folgenden Übergang verfügbar. Die zugehörigen Tests sowie die Tests zur Wiederherstellung vor und nach der Umstellung bestanden.

Erneut geprüft: 83/83 Tests bestanden, Build erfolgreich, `npm audit` ohne Befund. Der Abgleich der Testbeträge mit den privaten Startdaten ergab keine Treffer; ausgeschlossene Dateien sind nicht Bestandteil des vorgesehenen Commits.

## Review Version 0.10

**Hoch – echte Ausgaben aus einem zweiten Tab können als Beispiele gelöscht werden** (`src/db/actions.ts:68`, `src/db/actions.ts:103`): Die laufende Einführung wird in einer gemeinsamen IndexedDB-Einstellung markiert. `addExpense` und `addSplit` tragen währenddessen jede neue Ausgabe in diese Liste ein, unabhängig davon, ob sie aus der Einführung stammt. Wird im selben Browserprofil parallel in einem zweiten Tab eine echte Ausgabe erfasst, entfernt `clearExamples` sie beim Ende oder Abbruch der Einführung. Empfehlung: Beispielbuchungen ausdrücklich und nur vom Einführungsschritt kennzeichnen; Tests mit zwei parallel geöffneten App-Instanzen ergänzen.

**Mittel – Aufräumen kann mit dem Speichern einer Beispielbuchung kollidieren** (`src/db/actions.ts:69`, `src/db/actions.ts:75`, `src/db/actions.ts:103`): Eintrags-ID und Buchung werden in getrennten Datenbankoperationen gespeichert. Räumt ein anderer Tab oder ein Neustart nach dem Eintragen der ID, aber vor dem Schreiben der Buchung auf, findet `clearExamples` die Buchung noch nicht und leert die Liste. Die anschließend gespeicherte Beispielbuchung bleibt dauerhaft erhalten. Empfehlung: Registrierung, Buchung und Aufräumen transaktional und mit eindeutigem Einführungszustand koordinieren; den Zwischenzustand gezielt testen.

**Mittel – Sparquote kann trotz Entnahme verschwinden** (`src/screens/Overview.tsx`, `show.save`): Die Sichtbarkeit berücksichtigt Einzahlungen und Topfraten der letzten sechs Monate, aber keine Rücküberweisungen (`withdrawals`). Gibt es in diesem Zeitraum nur eine Entnahme, ist der zurückgelegte Wert negativ, die zugehörige Sparquoten-Kachel und deren Detailzugang erscheinen aber nicht. Empfehlung: auch Entnahmen für die Sichtbarkeit berücksichtigen und einen Test für einen Monat mit ausschließlicher Rücküberweisung ergänzen.

Prüfergebnis: 92/92 Tests bestanden; Build erfolgreich; `npm audit` ohne Befund. Die oben beschriebenen Parallelitätsfälle sind in den vorhandenen Tests nicht abgedeckt. Veröffentlichung zurückgestellt.

### Umsetzung Version 0.10 (Claude, 23.12.2026)

| Befund | Status | Umsetzung |
|---|---|---|
| Hoch – echte Ausgaben aus zweitem Tab werden als Beispiel gelöscht | ✅ behoben | Die gemeinsame ID-Liste ist entfallen. Die Beispielbuchung trägt selbst das Feld `example` (Kennung des Durchlaufs). Gesetzt wird es nur vom Formular des Tabs, in dem die Einführung läuft (`App` → `EntrySheet` → `addExpense`/`addSplit`). `clearExamples` löscht ausschließlich Buchungen mit diesem Feld. |
| Mittel – Aufräumen kollidiert mit Speichern | ✅ behoben | Speichern (`putExpenses`) prüft in derselben Transaktion, ob der Durchlauf (`tour:run`) noch läuft; `clearExamples` beendet ihn und löscht in einer Transaktion über dieselben Tabellen. Entweder wird erst gespeichert und dann gelöscht, oder gar nicht mehr gespeichert. Zusätzlich räumt jeder App-Start markierte Buchungen auf. |
| Mittel – Sparquote fehlt bei reiner Entnahme | ✅ behoben | Sichtbarkeit zentral in `overviewShows` (`src/lib/calc.ts`): zählt vorhandene Buchungen statt Summen. Gleiche Lücke mitbehoben: Kauf und Erstattung in gleicher Höhe, „Tagesgeld & Töpfe“ bei ausschließlicher Entnahme. |

Neue Tests: zweite Datenbankverbindung während der Einführung, Aufräumen vor dem Speichern, beides gleichzeitig in wechselnder Reihenfolge (20 Durchläufe), Neustart mittendrin, Sichtbarkeit bei reiner Entnahme und bei ausgeglichenen Beträgen. Außerdem im Browser mit zwei Tabs durchgespielt. Lokal: 98/98 Tests, `tsc`, Build, Handy-Browser-Test, echte Sicherung, Sync-Test mit zwei Geräten.

### Nachprüfung Version 0.10 durch Codex

Die drei zuvor gemeldeten Fälle sind in der geprüften Umsetzung adressiert: Echte Ausgaben erhalten die Beispielkennung nicht; Aufräumen und Speichern markierter Ausgaben verwenden dieselben IndexedDB-Tabellen in Transaktionen; die Sparquoten-Sichtbarkeit berücksichtigt Entnahmen. Die zugehörigen Tests bestehen.

**Mittel – zweiter App-Start beendet laufende Einführung ohne Hinweis** (`src/App.tsx:61`, `src/db/actions.ts:81`, `src/db/actions.ts:92`, `src/components/EntrySheet.tsx:229`): Läuft die Einführung in einem Tab und wird ein zweiter Tab desselben Browserprofils neu geöffnet, ruft dessen App-Start `clearExamples` auf und beendet damit den gemeinsamen Durchlauf des ersten Tabs. Dieser behält seine alte Durchlaufkennung. Beim anschließenden Speichern verwirft `putExpenses` die Beispielbuchung wegen der abgelaufenen Kennung stillschweigend; `addExpense` beziehungsweise `addSplit` meldet dennoch Erfolg und das Formular zeigt „gespeichert“. Die erste Einführung kann dadurch ein Beispiel als gespeichert darstellen, obwohl keine Buchung angelegt wurde. Empfehlung: einen aktiven Durchlauf vom Neustart in einem weiteren Tab unterscheiden oder den abgelaufenen Durchlauf als Fehler zurückgeben und im ersten Tab verständlich behandeln; den Ablauf mit zwei vollständigen App-Starts testen.

98/98 Tests bestanden, Build erfolgreich, `npm audit` ohne Befund. Veröffentlichung bis zur Klärung dieses Falles zurückgestellt.

### Umsetzung Nachprüfung Version 0.10 (Claude, 23.12.2026)

| Befund | Status | Umsetzung |
|---|---|---|
| Mittel – zweiter App-Start beendet laufende Einführung, Formular meldet trotzdem „gespeichert“ | ✅ behoben | Beide Empfehlungen umgesetzt. (1) Durchläufe sind je Tab getrennt (`tour:run:<Kennung>`), der offene Tab hält eine gleichnamige Browser-Sperre (Web Locks), die der Browser beim Schließen oder Absturz freigibt. `clearAbandonedTours` beim App-Start räumt nur Durchläufe ohne Sperre auf. (2) Ist ein Durchlauf doch beendet, wirft `putExpenses` `ExampleEnded`; das Formular meldet „Beispiel nicht gespeichert – die Einführung wurde beendet.“ |

Gleiche Ursache mitbehoben: „Später“ oder „Beenden“ in einem zweiten Tab beendete ebenfalls den Durchlauf des ersten; `endTour` beendet jetzt nur den eigenen. Läuft eine Einführung, bietet ein weiterer Tab sie nicht zusätzlich an.

Neue Tests: zweiter Start bei laufendem und abgebrochenem Durchlauf, zwei gleichzeitige Durchläufe, sichtbarer Fehler bei beendetem Durchlauf. Im Browser mit zwei vollständigen App-Starts geprüft: Einführung läuft weiter und speichert; nach Schließen des ersten Tabs räumt der Neustart auf; fremd beendeter Durchlauf zeigt die ehrliche Meldung. 100/100 Tests unter Node 22 und 24, `tsc`, Build, Handy-Browser-Test, echte Sicherung, Sync-Test.

### Erneute Nachprüfung Version 0.10 durch Codex

Der zuletzt gemeldete Fall ist im normalen Ablauf mit verfügbaren Web Locks behoben: Jeder Durchlauf hat eine eigene Kennung und Sperre; das Beenden betrifft nur diesen Durchlauf. Ein beendeter Durchlauf führt beim Speichern zu `ExampleEnded` und einer entsprechenden Meldung. Die Markierung wird vom Einführungs-Tab bis zur transaktionalen Speicherung weitergereicht. Die 100 Tests, der Build und `npm audit` bestanden; der Testbetragsabgleich ergab keine Treffer.

**Niedrig – mögliches Zeitfenster beim gleichzeitigen App-Start:** `clearAbandonedTours` ermittelt die gehaltenen Sperren vor seiner Datenbanktransaktion. Startet genau dazwischen ein neuer Durchlauf und wird dessen Einstellung vor der Aufräumtransaktion geschrieben, fehlt seine Kennung noch in der Momentaufnahme und er kann als abgebrochen beendet werden. Die anschließende Beispielbuchung wird nicht gespeichert und das Formular meldet dies durch `ExampleEnded`; echte Buchungen sind nicht betroffen. Empfehlung: die Entscheidung über das Aufräumen je Durchlauf mit der zugehörigen Sperre koordinieren und diesen zeitlichen Ablauf testen. Browser ohne Web Locks verwenden den dokumentierten Rückfall mit derselben Fehlermeldung. Entsprechend der Vorgabe ist dies kein Veröffentlichungsblocker.

## Review Version 0.11

**Hoch – einmalig angezeigter Wiederherstellungsschlüssel kann bei Navigation verloren gehen** (`src/App.tsx:115`, `src/screens/More.tsx:181`, `src/screens/SyncCard.tsx:67`): Innerhalb von „Mehr“ bleibt `SyncCard` beim Zurückgehen zwar eingebunden. Beim Wechsel zu einer anderen Hauptseite oder erneutem Antippen von „Mehr“ wird `More` jedoch ausgehängt beziehungsweise durch den veränderten React-Schlüssel neu aufgebaut. Der nur im Komponentenstatus gehaltene Schritt `showKey` und sein Schlüssel gehen dabei verloren, auch während die Tresoreinrichtung noch läuft. Der Tresor kann bereits angelegt sein; der Schlüssel wird laut Anzeige nur einmal ausgegeben. Vergisst der Nutzer später das Tresor-Passwort, fehlt dadurch die vorgesehene Wiederherstellungsmöglichkeit und der Zugriff auf verschlüsselte Daten kann verloren gehen. Empfehlung: den Einrichtungsvorgang und die Schlüsselanzeige über Hauptnavigation und Remount hinweg sicher erhalten oder Navigation bis zur bestätigten Sicherung verhindern; außerdem einen Test mit Seitenwechsel während und nach `setupVault` ergänzen. Nicht durch tatsächliches Anlegen eines Google-Tresors getestet; Befund anhand des Zustands- und Navigationscodes.

Handy-Browsertest (isoliertes lokales Profil): Einführung mit Einnahme, Ausgabe und eigenhändigem Löschen bis zum Glückwunsch durchlaufen; Buchungsliste danach leer. Einführung nach erfasster Beispieleinnahme abgebrochen; Buchungsliste danach leer. Alle acht Unterbereiche von „Mehr“ geöffnet und jeweils mit Browser-Zurück verlassen. Zwei erfundene Ausgaben über „Speichern und nächster Laden“/„Speichern“ ergaben zusammen 14,50 €. Kein Google-Login oder echter Tresor verwendet.

104/104 Tests bestanden, Build erfolgreich (Hinweis auf Hauptpaket knapp über 500 kB), `npm audit` ohne Befund. Veröffentlichung wegen des möglichen Verlusts der Wiederherstellungsmöglichkeit zurückgestellt.

### Umsetzung Version 0.11 (Claude, 23.12.2026)

| Befund | Status | Umsetzung |
|---|---|---|
| Hoch – Wiederherstellungsschlüssel geht bei Navigation verloren | ✅ behoben | Der Schlüssel hängt nicht mehr am Bildschirmzustand. `setupVault` vermerkt ihn als gerätebezogene Einstellung `sync:pendingKey`, noch bevor der Tresor hochgeladen wird. `SyncCard` zeigt ihn, bis `confirmRecoveryKey` nach dem Häkchen die lokale Kopie löscht. Solange er offen ist, erscheint auf jeder anderen Hauptseite ein Hinweis mit „Anzeigen“. Das deckt auch Neuladen, Schließen der App und einen Abbruch direkt nach dem Hochladen ab. Nach dem Entsperren eines anderen Tresors wird ein nicht passender Schlüssel verworfen (Vergleich über `byRecovery`). |

Abwägung: Bis zur Bestätigung liegt der Schlüssel lesbar auf dem Gerät. Dort sind auch die Buchungen selbst nicht verschlüsselt, der Schutz gilt den Dateien in Drive. In Sicherungsdateien und Drive gelangt er nicht (Test).

Neue Tests: Neustart und Synchronisation vor der Bestätigung, Sicherungsdatei und Drive ohne Schlüssel, Abbruch direkt nach dem Hochladen samt Passwortänderung, fremder Tresor. Im Browser mit simuliertem Drive: Wechsel der Hauptseite, erneutes „Mehr“, Neuladen, Bestätigen. 108/108 Tests, `tsc`, Build, Sync-Test mit zwei Geräten, Einführung und „Mehr“ erneut durchgespielt. Kein echter Google-Tresor angelegt.

Hinweis zur Paketgröße (knapp über 500 kB): nur eine Empfehlung des Build-Werkzeugs, für 0.11 nicht geändert.

### Nachprüfung Version 0.11 durch Codex

Der zuletzt gemeldete Navigationsbefund ist für die geprüften Abläufe behoben: `setupVault` speichert den offenen Wiederherstellungsschlüssel vor dem Upload gerätebezogen; die Anzeige wird aus dieser Einstellung gespeist und bleibt bei Seitenwechsel und erneutem Laden erhalten. Erst die bestätigte Aktion entfernt die lokale Kopie. Nach einem unterbrochenen Upload behält `unlock` den passenden Schlüssel und verwirft den eines anderen Tresors. Die Tests decken unter anderem Neustart, Unterbrechung, Passwortänderung und fremden Tresor ab.

Die lokale Einstellung ist durch den `sync:`-Ausschluss nicht in exportierten Sicherungen enthalten; die Drive-Synchronisation überträgt die synchronisierten Datentabellen, nicht die Einstellungen. Der entsprechende Test prüft Sicherung und simuliertes Drive. Die bewusst bis zur Bestätigung lesbare lokale Speicherung ist oben dokumentiert. Ein echter Google-Tresor wurde bei dieser Nachprüfung nicht angelegt.

108/108 Tests bestanden, Build erfolgreich, `npm audit` ohne Befund. Der Abgleich der Testbeträge ergab keine Treffer; Textüberschneidungen waren allgemeine Begriffe. Der Build weist weiterhin auf das Hauptpaket knapp über 500 kB hin.

## Nachprüfung Version 0.11.1 durch Codex

`centre` ermittelt die Lage von Ziel und Hinweis und scrollt den umgebenden Dialog beziehungsweise die Seite; die Änderung greift nicht in Buchungen oder Synchronisation ein. Die Version in „Mehr“ wurde auf 0.11.1 angepasst.

Darstellungshinweis: Die Position wird einmal beim Wechsel zum Ziel berechnet. Ändert sich der sichtbare Bereich erst danach, etwa während sich eine Bildschirmtastatur öffnet, erfolgt keine erneute Berechnung anhand eines `visualViewport`-Ereignisses. Ob dies auf dem betreffenden iPhone sichtbar stört, wurde nicht auf einem echten Gerät geprüft. Dies ist eine Darstellungsfrage und gemäß Auftrag kein Veröffentlichungsblocker.

108/108 Tests bestanden, Build erfolgreich, `npm audit` ohne Befund. Der Testbetragsabgleich ergab keine Treffer; ausgeschlossene Dateien waren nicht für den Commit vorgesehen. Der Build meldet weiterhin das Hauptpaket knapp über 500 kB.

## Review Version 0.11.2 durch Codex

**Mittel – Hauptbeschreibung geht bei vollständig aufgeteiltem Betrag verloren** (`src/components/EntrySheet.tsx:229`): Ist die Summe der extra aufgeführten Posten genau gleich dem Gesamtbetrag, ist der Rest null. Beim Speichern wird dann kein Restposten erzeugt, und der Text aus dem oberen Feld „Wofür?“ wird ausschließlich für diesen nicht erzeugten Restposten weitergegeben. Beispiel: Gesamtbetrag 10 €, oben „Wocheneinkauf“, zusätzlicher Posten 10 € „Klopapier“. Der Betrag wird korrekt gespeichert, aber „Wocheneinkauf“ verschwindet ohne Hinweis. Empfehlung: Die Hauptbeschreibung auch bei Rest null eindeutig erhalten oder vor dem Speichern darauf hinweisen und eine bewusste Entscheidung verlangen; einen Test für diesen Fall ergänzen.

Die rechnerische Prüfung in `splitResult` und die Übergabe der Beträge erhalten bei gültigen Eingaben Gesamtbetrag = Rest + Posten; unvollständige oder überhöhte Posten verhindern das Speichern. Bei der statischen Prüfung der weiteren Einführungsschritte wurde keine weitere belastbare Sackgasse festgestellt; ein vollständiger Test auf einem echten Mobilgerät wurde nicht durchgeführt.

112/112 Tests bestanden, Build erfolgreich, `npm audit` ohne Befund. Der Testbetragsabgleich ergab keine Treffer; ausgeschlossene Dateien waren nicht für den Commit vorgesehen. Veröffentlichung bis zur Klärung der Beschreibung zurückgestellt.

### Umsetzung Version 0.11.2 (Claude, 23.12.2026)

| Befund | Status | Umsetzung |
|---|---|---|
| Mittel – Hauptbeschreibung geht bei vollständig aufgeteiltem Betrag verloren | ✅ behoben | `splitBookings` in `src/lib/split.ts` erzeugt die Buchungen: Mit Rest trägt der Rest die Hauptbeschreibung. Ohne Rest steht sie bei den Posten („Klopapier (Wocheneinkauf)“), Posten ohne Namen übernehmen sie. Das Formular kündigt das vor dem Speichern an. |

Drei neue Tests, darunter für mehrere Beträge und mit/ohne Postennamen: Summe = Gesamtbetrag, und jede Beschreibung kommt vor. Fall im Browser (Chromium und WebKit) nachgestellt. 115/115 Tests, `tsc`, Build.

### Nachprüfung Version 0.11.2 durch Codex

Der gemeldete Beschreibungsverlust ist für die geprüften Fälle behoben: Bei positivem Rest trägt dieser die Hauptbeschreibung; bei Rest null wird sie an die Posten angehängt beziehungsweise von namenlosen Posten übernommen. `EntrySheet` verwendet `splitBookings` nur nach erfolgreicher Prüfung und übergibt die erzeugten Posten an `addSplit`; die Summe bleibt erhalten. Der Hinweis im Formular kündigt die Behandlung bei Rest null an. Die neuen Tests decken Rest, vollständige Verteilung und verschiedene Postennamen ab.

Ergebnis: 115/115 Tests bestanden, Build erfolgreich, `npm audit` ohne Befund. Der Testbetragsabgleich ergab keine Treffer; ausgeschlossene Dateien waren nicht für den Commit vorgesehen. Der Build weist weiterhin auf das Hauptpaket knapp über 500 kB hin. Ein eigener interaktiver Browsertest wurde bei dieser Nachprüfung nicht durchgeführt.

## Review Version 0.12 durch Codex

**Mittel – Hilfe empfiehlt eine doppelte Berücksichtigung von Jahresbeiträgen** (`src/lib/help.ts`, Thema „Beitrag nur einmal im Jahr“): Die Antwort empfiehlt zunächst, den Beitrag als wiederkehrende Fixkosten anzulegen, und anschließend für denselben Beitrag einen Rücklagen-Topf zu nutzen und die Rechnung daraus zu bezahlen. Die App berücksichtigt aber sowohl die fällige Fixkostenbuchung als auch die Topf-Raten bei den Fixkosten (`src/lib/calc.ts`, `summarizeMonth`). Eine zusätzlich aus dem Topf erfasste Ausgabe reduziert den Topfstand, entfernt aber die Fixkostenbuchung nicht. Beispiel: Ein Jahresbeitrag von 120 € und zwölf Topf-Raten zu 10 € belasten das verfügbare Jahresbudget insgesamt mit 240 €, obwohl die Rechnung nur 120 € beträgt. Die Hilfe sollte zwei alternative Vorgehensweisen eindeutig beschreiben oder die Umsetzung passend verknüpfen. Veröffentlichung bis zur Korrektur zurückgestellt.

Die statische Prüfung der Rückzahlung ergab: Eine Rückzahlung wird als negative Ausgabenbuchung neu angelegt; der ursprüngliche Kauf wird dabei nicht geändert. Die bestehenden Schutzmechanismen gegen wiederholtes Speichern bleiben verwendet. Reguläre Ausgaben und Fixkosten werden getrennt behandelt. Kein interaktiver Browsertest durchgeführt.

`useAppData` verwendet im Hintergrund nach einem ersten erfolgreichen Laden den zuletzt gelesenen Stand und stößt beim Sichtbarwerden eine neue Abfrage an. Ein zunächst im Hintergrund geöffneter Tab ohne gespeicherten Stand liest allerdings einmal; ein bereits laufender Lesevorgang wird beim Verbergen nicht abgebrochen. Kein geräteübergreifender Praxistest durchgeführt.

Die Einführungsbereinigung markiert nur ausdrücklich mit einer Durchlaufkennung versehene Beispiele als gelöscht; echte Buchungen werden dabei nicht ausgewählt. Randfall: Ohne Web Locks liefert `openTours` eine leere Liste, sodass ein zweiter App-Start eine noch laufende Einführung fälschlich als abgebrochen behandeln kann. Auch zwischen Sperrenabfrage und Bereinigung kann sich die Liste laufender Durchläufe ändern. Betroffen sind die Einführung und ihre Beispielbuchungen, nicht echte Buchungen. Bei einer fehlgeschlagenen oder zeitüberschrittenen Sperrenabfrage wird hingegen nicht bereinigt.

Prüfungen: `npm ci` erfolgreich, 142/142 Tests bestanden, Build erfolgreich, `npm audit` ohne Schwachstellen. Der Build meldet weiterhin ein Hauptpaket über 500 kB. Datenschutzprüfung: ausgeschlossene Verzeichnisse und Dateitypen nicht zum Commit vorgesehen, kein Client-Secret gefunden; Abgleich der Testbeträge mit den privaten Startdaten ohne personenbezogenen Betragstreffer. Übereinstimmungen bei Texten waren allgemeine Begriffe; ein numerischer Treffer war eine Browser-Versionsnummer. Keine privaten Werte wurden in diesen Bericht übernommen.

### Umsetzung Version 0.12 (Claude, 23.12.2026)

| Befund | Status | Umsetzung |
|---|---|---|
| Mittel – Hilfe empfiehlt doppelte Berücksichtigung von Jahresbeiträgen | ✅ behoben | Die Antwort beschreibt jetzt zwei Wege als Entweder-oder und warnt ausdrücklich davor, beide zu nutzen. Beim Thema „Für Größeres zurücklegen“ steht derselbe Hinweis. Die übrigen Antworten wurden auf doppeltes Zählen durchgesehen. |
| Randfall – Einführung ohne Web Locks bzw. beim gleichzeitigen Start | bekannt | Unverändert, betrifft nur Beispielbuchungen. |

Zwei neue Tests rechnen die Ratschläge über ein ganzes Jahr nach: Jahresbeitrag 120 € als Fixkosten = 120 €, über den Topf = 120 €, beides zusammen = 240 € (davor warnt die Hilfe). Kauf und Retoure heben sich auf. 144/144 Tests, `tsc`, Build.

### Nachprüfung Version 0.12 durch Codex

Der Befund zu Jahresbeitrag und Rücklagen-Topf ist behoben: Die Hilfe beschreibt die beiden Wege ausdrücklich als Alternativen und warnt in beiden Themen vor einer zusätzlichen Erfassung derselben Rechnung als Fixkosten. Die neuen Tests rechnen die Jahresbelastung für beide Wege und für die Doppelzählung nach; ein weiterer Test prüft die Verrechnung von Kauf und Rückzahlung. Die Tests prüfen die Berechnung, nicht automatisch jede Formulierung der Hilfe.

`npm ci` erfolgreich, 144/144 Tests bestanden, Build erfolgreich, `npm audit` ohne Schwachstellen. Der Build weist weiterhin auf das Hauptpaket über 500 kB hin. Datenschutzprüfung: Keine ausgeschlossenen Dateien für den Commit vorgesehen, kein Client-Secret gefunden; Abgleich der geänderten Testwerte und Beispieltexte mit den privaten Startdaten ohne personenbezogenen Treffer. Numerische Überschneidungen betrafen Bildschirmbreiten und eine Zeilennummer. Die zuvor dokumentierten Randfälle zur Einführung und zu Hintergrund-Tabs bleiben unverändert. Kein eigener interaktiver Browsertest bei dieser Nachprüfung.
