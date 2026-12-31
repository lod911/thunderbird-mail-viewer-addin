# Linus-Mail-Viewer

Ein Add-in für Thunderbird, das Anhänge einer Mail mit einem Doppelklick in einem Overlay zeigt, ohne ein anderes Programm zu öffnen: PDF, Bilder, Text, Tabellen (CSV), Kontakte, Termine, Mails (`.eml`), ZIP und den Inhalt von `winmail.dat`.

Linus-Mail-Viewer ist ein Schwester-Add-in von [Linus-Mail](https://github.com/lod911/thunderbird-mail-addin) und [Linus-Kalender](https://github.com/lod911/thunderbird-calendar-addin). Die Vorschau stammt aus Linus-Mail, der Leser für `winmail.dat` aus Linus-Kalender.

## Stand

Fassung zum Ausprobieren. Braucht Thunderbird 153 oder neuer; geprüft ist es mit Thunderbird 162 unter Linux.

## Installieren

Auf der Seite [Releases](https://github.com/lod911/thunderbird-mail-viewer-addin/releases) beim neuesten Release die `.xpi` herunterladen und in Thunderbird unter ☰ → *Add-ons und Themes* → ⚙ → *Add-on aus Datei installieren …* wählen. Danach aktualisiert sich Linus-Mail-Viewer selbst.

## Entwickeln

Node 24, danach `npm install`.

| Befehl | Zweck |
|---|---|
| `npm run lint` | Biome und TypeScript |
| `npm test` | Tests in Node |
| `npm run test:browser` | Tests der Oberfläche in Firefox (einmalig `npx playwright install firefox`) |
| `npm run test:tb` | Prüfungen im lokal installierten Thunderbird mit Wegwerf-Profil; anderes Thunderbird über `THUNDERBIRD_BIN` |
| `npm run pack-xpi` | Baut und packt `artifacts/thunderbird-mail-viewer-addin-<version>.xpi` |

Zum Ausprobieren: `npm run build`, dann in Thunderbird unter *Add-ons und Themes* → ⚙ → *Add-ons debuggen* → *Temporäres Add-on laden* die Datei `dist/manifest.json` wählen. Wie eine Version erscheint, steht in [docs/release.md](docs/release.md).

## Grundsätze

- Anhänge werden auf deinem Gerät gelesen und gezeigt; ihr Inhalt geht nirgendwohin. Welche Verbindungen es trotzdem gibt, steht vollständig unter [Verbindungen ins Internet](#verbindungen-ins-internet).
- Ein Anhang wird nur gezeigt, nie ausgeführt: keine Skripte aus PDF, HTML oder SVG.
- Anhänge, die der Viewer nicht kennt, verhalten sich wie bisher.

## Rechte

Thunderbird zeigt bei der Installation, was das Add-in darf. Jedes Recht hat einen Grund:

| Recht | Wozu |
|---|---|
| `messagesRead` | Die Anhänge der gezeigten Mail lesen, um sie anzuzeigen. |
| Vollzugriff (Experiment-Code) | Den Doppelklick auf einen Anhang abfangen und das Overlay über das Fenster legen; eine Kopie speichern, im Standardprogramm öffnen und drucken. Die Schnittstelle für Add-ins kann das nicht. Thunderbird meldet deshalb «Vollzugriff auf Thunderbird und Ihren Computer». |

## Verbindungen ins Internet

Keine Statistik, keine Werbung, kein eigener Server. Das sind alle Verbindungen, die Linus-Mail-Viewer auslöst:

| Ziel | Wann | Was hinausgeht |
|---|---|---|
| Dein Mailserver | Wenn du einen Anhang öffnest, den Thunderbird noch nicht heruntergeladen hat. Das Laden erledigt Thunderbird. | Nur die Anfrage nach dieser Mail |
| `github.com` (Updates) | Thunderbird sucht regelmässig nach einer neuen Version und lädt sie herunter. Abschalten: *Add-ons und Themes* → Linus-Mail-Viewer → *Automatische Updates* → *Aus*. | Nur der Abruf von `updates.json` und der `.xpi` |
| `api.github.com` (Change-Log) | Wenn du oder ein anderes Linus-Add-in «Über» von Linus-Mail-Viewer öffnet. | Nur der Abruf der Liste der Versionen, ohne Cookies |
| Eine Webadresse, die du anklickst | Bei jedem Klick auf einen Link, etwa in einem PDF, öffnet sie sich in deinem Browser. | Was dein Browser sendet |

GitHub sieht bei jedem Abruf wie jede Website deine IP-Adresse und die Kennung von Thunderbird. Angaben aus deinen Mails gehen nicht dorthin.

## Bedienung

- **Doppelklick** auf einen Anhang in der Leiste unter der Mail öffnet ihn im Overlay, ebenso **Enter** auf dem gewählten Anhang. Der einfache Klick wählt wie bisher nur aus.
- Thunderbirds eigene Anzeige oder das Programm des Systems: Rechtsklick, dann «Öffnen».
- **Rechtsklick** zeigt Thunderbirds Menü wie bisher, dazu «Mit Linus-Mail-Viewer anzeigen».
- **Esc**, das Kreuz oder ein Klick neben das Fenster schliessen. Das Fenster lässt sich am Kopf verschieben.
- Hat die Mail mehrere Anhänge, stehen sie links in einer Liste; die Pfeiltasten wechseln.
- `winmail.dat` von Outlook zeigt die Nachricht, wie der Absender sie gestaltet hat, und führt die Dateien darin eingerückt in der Liste. Die Nachricht steht in einem abgeschotteten Rahmen: ohne Skripte, ohne Bilder aus dem Netz.

## Für andere Linus-Add-ins

Linus-Mail, Linus-Kalender und Linus-Suche können den Viewer bitten, einen Anhang zu zeigen, auch wenn die Mail gerade nicht offen ist:

```js
const reply = await messenger.runtime.sendMessage('mail-viewer-addin@lod911', {
  type: 'showAttachment',
  folderId: 'account1://Posteingang', // Kennung des Ordners, wie Thunderbird sie Add-ins nennt
  headerMessageId: 'abc@beispiel.example', // Message-ID der Mail, ohne spitze Klammern
  partName: '1.2', // Teil des Anhangs
  name: 'Offerte.pdf', // Dateiname; daran erkennt der Viewer, ob er den Anhang zeigt
})
// reply: { handled: true }  → das Overlay ist offen
//        { handled: false } → der Viewer zeigt diesen Anhang nicht; öffnen muss ihn, wer gefragt hat
```

Der Viewer liest dabei nichts, was er nicht ohnehin lesen darf, und gibt ausser `handled` nichts zurück.

Der Viewer hat keinen eigenen Dialog «Einstellungen». In den Dialogen der anderen Linus-Add-ins hat er trotzdem eine Gruppe «Linus-Mail-Viewer» mit dem Eintrag «Über» (Über, Change-Log, 3rd-Party Libraries). Der Schraubenschlüssel in Thunderbirds Add-on-Verwaltung öffnet den gemeinsamen Dialog in einem eigenen Tab, die Gruppe des Viewers zuoberst; dort lassen sich auch die Quick Actions von Linus-Mail anlegen, bearbeiten, kopieren und löschen. Dafür beantwortet er zwei weitere Fragen:

| Frage | Antwort |
|---|---|
| `{ type: 'settings' }` | `{ name, sections: [] }`: Er hat keine Einstellungen, nennt sich aber. |
| `{ type: 'about' }` | `{ name, version, copyright, repository, licenseNote, notice, license, changelog, libraries }`: was unter «Über» steht |

Was unter «Über» steht, trägt `src/background/about.ts` zusammen. Die Form der Antworten kommt aus dem gemeinsamen Baustein `src/linus-common`. Das ist ein Abbild; das Original liegt in [Linus-Kalender](https://github.com/lod911/thunderbird-calendar-addin/tree/main/src/linus-common) und wird mit `npm run sync-common` geholt (Linus-Kalender als Nachbarordner). Das Abbild nie von Hand ändern: `scripts/sync-common.test.ts` meldet es.

Der Viewer antwortet nur diesen drei Add-ins. Alle anderen bekommen keine Antwort.

## Lizenz

GNU General Public License, Version 3 oder später. Siehe [LICENSE](LICENSE) und [NOTICE](NOTICE). Jede Kopie muss den Urhebervermerk aus `NOTICE` behalten, auch in der Oberfläche.

Copyright (C) 2026 Li.O.
