// Ein anderes Linus-Add-in bittet den Viewer, einen Anhang zu zeigen (Linus-Suche tut das beim
// Doppelklick auf einen Anhang in ihrer Vorschau). Geprüft im echten Thunderbird, mit einer
// Attrappe, die einmal die Kennung von Linus-Suche trägt und einmal eine fremde.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { PNG, text } from '../support/files'
import { bytesAttachment } from '../support/mail-source'
import { ARTIFACTS_DIR, type RunningThunderbird, startThunderbird } from './thunderbird'
import { ViewerClient } from './viewer-client'

const ASKER = path.join(import.meta.dirname, 'frager')
const SEARCH_ID = 'search-addin@lod911'
const VERSION = JSON.parse(fs.readFileSync('package.json', 'utf8')).version as string
const FOREIGN_ID = 'fremd@beispiel.example'

let thunderbird: RunningThunderbird
let client: ViewerClient
let foreignDir: string

/** Dieselbe Attrappe unter fremder Kennung: Ihr antwortet der Viewer nicht */
function foreignCopy(): string {
  // Im Projektordner: Thunderbird sieht den Ordner für Vorläufiges des Systems nicht.
  fs.mkdirSync(ARTIFACTS_DIR, { recursive: true })
  const dir = fs.mkdtempSync(path.join(ARTIFACTS_DIR, 'fremd-'))
  fs.copyFileSync(path.join(ASKER, 'background.js'), path.join(dir, 'background.js'))
  const manifest = fs.readFileSync(path.join(ASKER, 'manifest.json'), 'utf8')
  fs.writeFileSync(path.join(dir, 'manifest.json'), manifest.replace(SEARCH_ID, FOREIGN_ID))
  return dir
}

const button = (id: string) =>
  `mainWindow().document.querySelector('#unifiedToolbarContent button[extension="${id}"]')`

/** Klickt den Knopf der Attrappe und gibt ihre nächste Antwort zurück */
async function ask(id: string, number: number): Promise<unknown> {
  await client.waitFor(`Knopf von ${id}`, () =>
    client.chrome<boolean>(`const b = ${button(id)}; b?.click(); return Boolean(b);`),
  )
  const title = await client.waitFor(`Antwort ${number}`, async () => {
    const now = await client.chrome<string>(`return ${button(id)}?.title ?? '';`)
    return now.startsWith(`Antwort ${number}:`) ? now : null
  })
  return JSON.parse(title.replace(/^Antwort \d+: /, ''))
}

beforeAll(async () => {
  foreignDir = foreignCopy()
  thunderbird = await startThunderbird({ extraAddons: [ASKER, foreignDir] })
  client = new ViewerClient(thunderbird)
  await client.spyOnOpen()
  await client.addMail({
    messageId: 'zeigen-1@beispiel.example',
    subject: 'Gemischt',
    from: 'Anna Beispiel <anna@beispiel.example>',
    date: new Date(Date.now() - 3_600_000),
    body: 'Im Anhang die Unterlagen.',
    attachments: [
      bytesAttachment('Notiz.txt', 'text/plain', text('Erste Zeile')),
      bytesAttachment('Zahlen.xlsx', 'application/octet-stream', text('kennt der Viewer nicht')),
      bytesAttachment('Foto.png', 'image/png', PNG),
    ],
  })
})

afterAll(async () => {
  await thunderbird?.stop()
  if (foreignDir) fs.rmSync(foreignDir, { recursive: true, force: true })
})

beforeEach(async () => {
  await client.closeOverlays()
})

describe('«Anhang zeigen» auf Bitte eines anderen Linus-Add-ins', () => {
  it('zeigt den Anhang im Overlay über dem Hauptfenster, ohne dass die Mail offen ist', async () => {
    expect(await ask(SEARCH_ID, 1)).toEqual({ handled: true })

    const shown = await client.waitForOverlay('pane')
    expect(shown.url).toMatch(/viewer\/viewer\.html\?message=\d+&part=1\.2$/)
    expect(shown.coversWindow).toBe(true)
    expect(await client.waitForPageText('pane', '[data-role="file-name"]')).toBe('Notiz.txt')
    expect(await client.opened()).toEqual([])
    await client.screenshot('zeigen-auf-bitte.png')
  })

  it('sagt Nein zu einem Anhang, den der Viewer nicht zeigt: Dann öffnet ihn, wer gefragt hat', async () => {
    expect(await ask(SEARCH_ID, 2)).toEqual({ handled: false })
    expect(await client.overlayCount()).toBe(0)
  })

  it('sagt Nein, wenn es die Mail im genannten Ordner nicht gibt', async () => {
    expect(await ask(SEARCH_ID, 3)).toEqual({ handled: false })
    expect(await client.overlayCount()).toBe(0)
  })

  it('zeigt auch ein Bild', async () => {
    expect(await ask(SEARCH_ID, 4)).toEqual({ handled: true })
    await client.waitForOverlay('pane')
    expect(await client.waitForPageText('pane', '[data-role="file-name"]')).toBe('Foto.png')
  })

  it('nennt sich ohne Einstellungen: So zeigen ihn die anderen in ihrem Dialog «Einstellungen»', async () => {
    expect(await ask(SEARCH_ID, 5)).toEqual({ name: 'Linus-Mail-Viewer', sections: [] })
  })

  it('sagt, was unter «Über» zu ihm steht: Change-Log, Pakete, Vermerk und Lizenz', async () => {
    expect(await ask(SEARCH_ID, 6)).toEqual({
      name: 'Linus-Mail-Viewer',
      version: VERSION,
      newest: VERSION,
      checksNewer: true,
      packages: expect.arrayContaining(['pdfjs-dist', 'preact']),
      hasNotice: true,
      hasLicense: true,
    })
  })

  it('antwortet einem fremden Add-in nicht und zeigt ihm nichts', async () => {
    expect(await ask(FOREIGN_ID, 1)).toBeNull()
    expect(await client.overlayCount()).toBe(0)
  })
})
