// Der Klick auf einen Anhang öffnet das Overlay statt Thunderbirds «Öffnen mit», im echten
// Thunderbird: im Mail-Tab, in der Mail im eigenen Tab und im eigenen Fenster. Die Mails sind
// erfunden; keine verlässt den Rechner.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { PNG, text } from '../support/files'
import { bytesAttachment } from '../support/mail-source'
import { type RunningThunderbird, startThunderbird } from './thunderbird'
import { type MailPlace, ViewerClient } from './viewer-client'

let thunderbird: RunningThunderbird
let client: ViewerClient

const png = (name: string) => bytesAttachment(name, 'image/png', PNG)
const note = (name: string, content: string) => bytesAttachment(name, 'text/plain', text(content))
const unknown = (name: string) =>
  bytesAttachment(name, 'application/octet-stream', text('Inhalt, den der Viewer nicht kennt'))

let counter = 0
async function deliver(subject: string, attachments: ReturnType<typeof png>[]): Promise<void> {
  counter += 1
  await client.addMail({
    messageId: `klick-${counter}@beispiel.example`,
    subject,
    from: 'Anna Beispiel <anna@beispiel.example>',
    date: new Date(Date.now() - 3_600_000 + counter * 1000),
    body: 'Im Anhang die Unterlagen.',
    attachments,
  })
}

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new ViewerClient(thunderbird)
  await client.spyOnOpen()
  await deliver('Ein Bild', [png('Bild.png')])
  await deliver('Gemischt', [
    note('Notiz.txt', 'Erste Zeile'),
    unknown('Zahlen.xlsx'),
    png('Foto.png'),
  ])
  await deliver('Unbekannt', [unknown('Daten.xyz')])
})

afterAll(async () => {
  await thunderbird?.stop()
})

beforeEach(async () => {
  await client.closeOverlays()
  await client.closeMailViews()
  await client.forgetOpened()
})

describe('Klick in der Anhangliste', () => {
  it('wählt beim einfachen Klick nur aus, wie Thunderbird es tut', async () => {
    await client.showMail('Gemischt')

    await client.clickAttachment('pane', 'Notiz.txt')

    expect(await client.overlayCount()).toBe(0)
    expect(await client.opened()).toEqual([])
  })

  it('zeigt beim Doppelklick einen Anhang, den der Viewer kennt, im Overlay über dem Fenster', async () => {
    await client.showMail('Gemischt')

    await client.openAttachment('pane', 'Notiz.txt')

    const shown = await client.waitForOverlay('pane')
    expect(shown.url).toMatch(/^moz-extension:\/\/[^/]+\/viewer\/viewer\.html\?message=\d+&part=/)
    // Über dem ganzen Fenster, damit nichts dahinter anklickbar bleibt
    expect(shown.coversWindow).toBe(true)
    expect(await client.opened()).toEqual([])
  })

  it('öffnet beim Doppelklick genau ein Overlay und kein «Öffnen mit»', async () => {
    await client.showMail('Gemischt')

    await client.clickAttachment('pane', 'Foto.png', 2)

    await client.waitForOverlay('pane')
    expect(await client.overlayCount()).toBe(1)
    expect(await client.opened()).toEqual([])
  })

  it('lässt Anhänge, die der Viewer nicht kennt, wie bisher', async () => {
    await client.showMail('Gemischt')

    await client.clickAttachment('pane', 'Zahlen.xlsx')
    expect(await client.overlayCount()).toBe(0)
    expect(await client.opened()).toEqual([])

    await client.clickAttachment('pane', 'Zahlen.xlsx', 2)
    expect(await client.opened()).toEqual(['Zahlen.xlsx'])
    expect(await client.overlayCount()).toBe(0)
  })

  it('wählt mit Ctrl und Klick nur aus, wie bisher', async () => {
    await client.showMail('Gemischt')

    await client.clickAttachment('pane', 'Notiz.txt', 1, { ctrlKey: true })

    expect(await client.overlayCount()).toBe(0)
  })

  it('öffnet mit Enter auf dem gewählten Anhang', async () => {
    await client.showMail('Gemischt')

    await client.pressEnterOn('pane', 'Foto.png')
    await client.waitForOverlay('pane')
    expect(await client.opened()).toEqual([])

    await client.closeOverlays()
    await client.pressEnterOn('pane', 'Zahlen.xlsx')
    expect(await client.opened()).toEqual(['Zahlen.xlsx'])
  })
})

describe('Klick auf den Namen in der Anhangleiste (ein einziger Anhang)', () => {
  it('tut beim einfachen Klick nichts, wenn der Viewer den Anhang kennt', async () => {
    await client.showMail('Ein Bild')

    await client.clickAttachmentName('pane')

    expect(await client.overlayCount()).toBe(0)
    expect(await client.opened()).toEqual([])
  })

  it('zeigt den Anhang beim Doppelklick im Overlay', async () => {
    await client.showMail('Ein Bild')

    await client.clickAttachmentName('pane', 2)

    await client.waitForOverlay('pane')
    expect(await client.overlayCount()).toBe(1)
    expect(await client.opened()).toEqual([])
  })

  it('öffnet einen unbekannten Anhang wie bisher', async () => {
    await client.showMail('Unbekannt')

    await client.clickAttachmentName('pane')

    expect(await client.opened()).toEqual(['Daten.xyz'])
    expect(await client.overlayCount()).toBe(0)
  })
})

describe('Rechtsklick-Menü des Anhangs', () => {
  it('bietet «Mit Linus-Mail-Viewer anzeigen» zuoberst und behält Thunderbirds Zeilen', async () => {
    await client.showMail('Gemischt')

    const menu = await client.openAttachmentMenu('Notiz.txt')
    expect(menu.labels[0]).toBe('Mit Linus-Mail-Viewer anzeigen')
    expect(menu.ids).toContain('context-openAttachment')
    expect(menu.ids).toContain('context-saveAttachment')

    await client.chooseAttachmentMenu('linus-mail-viewer-show')
    await client.waitForOverlay('pane')
  })

  it('zeigt die Zeile nicht bei einem Anhang, den der Viewer nicht kennt', async () => {
    await client.showMail('Gemischt')

    const menu = await client.openAttachmentMenu('Zahlen.xlsx')
    expect(menu.labels).not.toContain('Mit Linus-Mail-Viewer anzeigen')
    await client.closeAttachmentMenu()
  })
})

describe.each<[string, Exclude<MailPlace, 'pane'>]>([
  ['Mail im eigenen Tab', 'tab'],
  ['Mail im eigenen Fenster', 'window'],
])('%s', (_title, place) => {
  it('zeigt den Anhang im Overlay dieses Fensters', async () => {
    await client.showMail('Gemischt')
    await client.openShownMailIn(place)

    await client.openAttachment(place, 'Foto.png')

    const shown = await client.waitForOverlay(place)
    expect(shown.coversWindow).toBe(true)
    expect(await client.opened()).toEqual([])
  })
})

describe('Das Overlay', () => {
  it('holt den Anhang über messages.getAttachmentFile und nennt Name und Grösse', async () => {
    await client.showMail('Gemischt')
    await client.openAttachment('pane', 'Notiz.txt')
    await client.waitForOverlay('pane')

    const title = await client.waitForPageText('pane', '[data-role="file-name"]')
    expect(title).toBe('Notiz.txt')
    expect(await client.waitForPageText('pane', '[data-role="file-size"]')).toBe('1 KB')
  })

  it('nimmt Thunderbirds Titelleiste darunter das Ziehen des Fensters', async () => {
    await client.showMail('Gemischt')
    await client.openAttachment('pane', 'Notiz.txt')

    // Sonst gehen unter Windows die Klicks auf den Kopf des Overlays an das Fenster
    expect((await client.waitForOverlay('pane')).windowDragging).toBe('no-drag')
  })

  it('schliesst mit Esc, auch wenn der Fokus noch in Thunderbird liegt', async () => {
    await client.showMail('Gemischt')
    await client.openAttachment('pane', 'Notiz.txt')
    await client.waitForOverlay('pane')

    await client.pressEscapeInWindow('pane')

    await client.waitFor('Overlay zu', async () => (await client.overlayCount()) === 0)
  })

  it('schliesst mit Esc in der Seite und mit dem Knopf «Schliessen»', async () => {
    await client.showMail('Gemischt')
    await client.openAttachment('pane', 'Notiz.txt')
    await client.waitForOverlay('pane')
    await client.waitForPageText('pane', '[data-role="file-name"]')

    await client.pageKey('pane', 'Escape')
    await client.waitFor('Overlay zu', async () => (await client.overlayCount()) === 0)

    await client.openAttachment('pane', 'Notiz.txt')
    await client.waitForOverlay('pane')
    await client.waitForPageText('pane', '[data-role="file-name"]')
    await client.pageClick('pane', '[data-act="close"]')
    await client.waitFor('Overlay zu', async () => (await client.overlayCount()) === 0)
  })

  it('ist durchsichtig: Die Mail dahinter bleibt abgedunkelt sichtbar', async () => {
    await client.showMail('Gemischt')
    // Ein Punkt in der Ordnerliste links, weit weg vom Fenster des Overlays
    const before = await client.pixel(12, 300)
    await client.openAttachment('pane', 'Notiz.txt')
    await client.waitForOverlay('pane')
    await client.waitForPageText('pane', '[data-role="file-name"]')
    await client.screenshot('overlay.png')

    const after = await client.pixel(12, 300)

    expect(await client.pageBackground('pane')).toBe('transparent')
    // Dunkler als vorher, aber nicht schwarz: Thunderbird scheint durch
    expect(before[0]).toBeGreaterThan(60)
    expect(after[0]).toBeLessThan(before[0] - 20)
    expect(after[0]).toBeGreaterThan(20)
  })
})

describe('Aufräumen', () => {
  it('hinterlässt nach dem Abschalten nichts in Thunderbird und lässt alles wie vorher', async () => {
    await client.showMail('Gemischt')
    await client.openAttachment('pane', 'Notiz.txt')
    await client.waitForOverlay('pane')

    await client.setAddonEnabled(false)

    expect(await client.overlayCount()).toBe(0)
    expect(await client.leftovers('pane')).toEqual([])
    await client.clickAttachment('pane', 'Notiz.txt')
    expect(await client.overlayCount()).toBe(0)
    await client.clickAttachment('pane', 'Notiz.txt', 2)
    expect(await client.opened()).toEqual(['Notiz.txt'])

    // Wieder eingeschaltet, hängt es auch an Mails, die schon gezeigt sind
    await client.forgetOpened()
    await client.setAddonEnabled(true)
    await client.openAttachment('pane', 'Notiz.txt')
    await client.waitForOverlay('pane')
    expect(await client.opened()).toEqual([])
  })
})
