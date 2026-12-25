// Was das Overlay im echten Thunderbird zeigt: PDF und Bild, der Wechsel in der Liste, Speichern,
// Öffnen und die Druckvorschau. Die Mails sind erfunden; keine verlässt den Rechner.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { PNG, text } from '../support/files'
import { bytesAttachment } from '../support/mail-source'
import { makePdf } from '../support/pdf'
import { type RunningThunderbird, startThunderbird } from './thunderbird'
import { OVERLAY_ID, ViewerClient } from './viewer-client'

const DRY_RUN = 'extensions.mail-viewer-addin.attachmentDryRun'
const PLAN = makePdf([['Plan Seite eins'], ['Plan Seite zwei'], ['Plan Seite drei']])

let thunderbird: RunningThunderbird
let client: ViewerClient

const latin1 = (value: string) => Uint8Array.from(value, (char) => char.charCodeAt(0))

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new ViewerClient(thunderbird)
  await client.spyOnOpen()
  await client.chrome(`Services.prefs.setBoolPref('${DRY_RUN}', true)`)
  await client.addMail({
    messageId: 'anzeigen-1@beispiel.example',
    subject: 'Unterlagen',
    from: 'Anna Beispiel <anna@beispiel.example>',
    date: new Date(Date.now() - 3_600_000),
    body: 'Im Anhang der Plan und ein Bild.',
    attachments: [
      bytesAttachment('Plan.pdf', 'application/pdf', latin1(PLAN)),
      bytesAttachment('Bild.png', 'image/png', PNG),
      bytesAttachment('Start.exe', 'application/octet-stream', text('kein Programm')),
    ],
  })
})

afterAll(async () => {
  await thunderbird?.stop()
})

beforeEach(async () => {
  await client.closeOverlays()
  await client.closeMailViews()
  await client.forgetOpened()
  await client.chrome(`Services.prefs.clearUserPref('${DRY_RUN}.last')`)
})

/** Öffnet den Anhang im Overlay des Mail-Tabs */
async function show(name: string): Promise<void> {
  await client.showMail('Unterlagen')
  await client.clickAttachment('pane', name)
  await client.waitForOverlay('pane')
}

/** Text der ersten Seite, sobald sie gezeichnet ist, und die Zahl der Seiten */
const firstPage = () =>
  client.waitFor('erste Seite des PDF', () =>
    client.page<{ text: string; pages: number; isDrawn: boolean } | null>(
      'pane',
      `const doc = content.document;
       const canvas = doc.querySelector('[data-page="1"] canvas');
       const layer = doc.querySelector('[data-page="1"] .pdf-text');
       if (!canvas || !layer?.textContent) return null;
       return { text: layer.textContent, pages: doc.querySelectorAll('.pdf-page').length, isDrawn: canvas.width > 0 };`,
    ),
  )

const shownInHead = (name: string) =>
  client.waitFor(`${name} im Kopf`, async () => {
    const shown = await client.waitForPageText('pane', '[data-role="file-name"]')
    return shown === name
  })

const lastCopy = () =>
  client.chrome<string>(`
    const path = Services.prefs.getStringPref('${DRY_RUN}.last', '');
    return path && new TextDecoder('latin1').decode(await IOUtils.read(path));`)

describe('Vorschau im Overlay', () => {
  it('zeichnet ein PDF mit allen Seiten', async () => {
    await show('Plan.pdf')

    const page = await firstPage()

    expect(page.text).toContain('Plan Seite eins')
    expect(page.pages).toBe(3)
    expect(page.isDrawn).toBe(true)
    await client.screenshot('overlay-pdf.png')
  })

  it('zeigt ein Bild', async () => {
    await show('Bild.png')

    const size = await client.waitFor('Bild geladen', () =>
      client.page<number[] | null>(
        'pane',
        `const img = content.document.querySelector('.preview-image img');
         return img?.naturalWidth ? [img.naturalWidth, img.naturalHeight] : null;`,
      ),
    )

    expect(size).toEqual([1, 1])
  })

  it('wechselt mit der Pfeiltaste zum nächsten Anhang der Mail', async () => {
    await show('Plan.pdf')
    await firstPage()

    await client.page(
      'pane',
      `content.document.querySelector('.file-row[aria-current="true"]').focus();`,
    )
    await client.pageKey('pane', 'ArrowDown')

    await shownInHead('Bild.png')
  })
})

describe('Knöpfe im Kopf', () => {
  it('speichert eine Kopie des Anhangs', async () => {
    await show('Plan.pdf')
    await firstPage()

    await client.pageClick('pane', '[data-act="save"]')

    await expect.poll(lastCopy, { timeout: 5000 }).toBe(PLAN)
  })

  it('übergibt den Anhang dem Programm des Systems', async () => {
    await show('Plan.pdf')
    await firstPage()

    await client.pageClick('pane', '[data-act="open"]')

    await expect.poll(lastCopy, { timeout: 5000 }).toBe(PLAN)
  })

  it('öffnet kein Programm', async () => {
    await show('Plan.pdf')
    await firstPage()
    await client.page(
      'pane',
      `content.document.querySelector('.file-row[data-name="Start.exe"]').click();`,
    )
    await shownInHead('Start.exe')

    const offered = await client.page<string[]>(
      'pane',
      `return [...content.document.querySelectorAll('[data-act]')].map((button) => button.dataset.act);`,
    )

    expect(offered).toEqual(['about', 'close'])
    expect(await client.waitForPageText('pane', '.preview-note')).toContain('Programm')
    expect(await lastCopy()).toBe('')
  })
})

describe('Drucken', () => {
  it('zeigt die Druckvorschau im Fenster von Thunderbird und gibt es danach wieder frei', async () => {
    await show('Plan.pdf')
    await firstPage()

    await client.pageClick('pane', '.pdf-print')

    const sheets = () =>
      client.chrome<string>(`
        const settings = mainWindow().document.querySelector('#${OVERLAY_ID} .printSettingsBrowser');
        const count = settings?.contentDocument?.querySelector('#sheet-count');
        return count && !count.hasAttribute('loading') ? count.textContent.trim() : '';`)
    await expect.poll(sheets, { timeout: 20_000, interval: 300 }).toMatch(/\b3\b/)
    // Die Vorschau füllt den Platz neben den Einstellungen
    const size = await client.chrome<Record<'preview' | 'stack' | 'dialog', number[]>>(`
      await pause(600);
      const doc = mainWindow().document;
      const sizeOf = (selector) => {
        const box = doc.querySelector('#${OVERLAY_ID} ' + selector).getBoundingClientRect();
        return [Math.round(box.width), Math.round(box.height)];
      };
      return {
        preview: sizeOf('.printPreviewBrowser'),
        stack: sizeOf('.previewStack'),
        dialog: sizeOf('.dialogBox'),
      };`)
    await client.screenshot('overlay-drucken.png')
    expect(size.preview).toEqual(size.stack)
    expect(size.stack[1]).toBeGreaterThan((size.dialog[1] ?? 0) * 0.9)

    await client.chrome(`
      const doc = mainWindow().document;
      doc.querySelector('.printSettingsBrowser').contentDocument.querySelector('button[name="cancel"]').click();
      for (let i = 0; i < 50 && doc.querySelector('.printSettingsBrowser'); i++) await pause(100);
      if (doc.querySelector('.printSettingsBrowser')) throw new Error('Druckvorschau noch offen');`)
    expect((await firstPage()).pages).toBe(3)

    await client.closeOverlays()
    // Vom Overlay bleibt nichts, auch nicht der Rahmen der Druckvorschau
    expect(await client.leftovers('pane')).toEqual(['linus-mail-viewer-show'])
  })
})
