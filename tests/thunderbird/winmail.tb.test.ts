// `winmail.dat` im echten Thunderbird: Der Klick öffnet das Overlay mit der Nachricht, wie der
// Absender sie gestaltet hat, und den Dateien darin. Die Datei ist erfunden und hier gebaut;
// keine Mail verlässt den Rechner.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { PNG, text } from '../support/files'
import { bytesAttachment } from '../support/mail-source'
import { makePdf } from '../support/pdf'
import { fileAttachment, winmail } from '../support/tnef'
import { type RunningThunderbird, startThunderbird } from './thunderbird'
import { ViewerClient } from './viewer-client'

const DRY_RUN = 'extensions.mail-viewer-addin.attachmentDryRun'
const PLAN = makePdf([['Plan aus winmail.dat']])

const latin1 = (value: string) => Uint8Array.from(value, (char) => char.charCodeAt(0))
const tag = (value: string) => `{\\*\\htmltag64 ${value.replace(/[\\{}]/g, (char) => `\\${char}`)}}`

/** HTML, wie Outlook es in formatierten Text verpackt */
const MESSAGE =
  '{\\rtf1\\ansi\\ansicpg1252\\fromhtml1 \\deff0{\\fonttbl{\\f0\\fswiss Arial;}}\r\n' +
  [
    tag('<html>'),
    tag('<body>'),
    tag('<p style="color:#cc0000">'),
    "Gr\\'fcsse aus ",
    tag('<b>'),
    "Z\\'fcrich",
    tag('</b>'),
    tag('</p>'),
    tag('<script>document.body.dataset.ran = "ja"</script>'),
    tag('<img id="logo" src="cid:logo@beispiel.example">'),
    tag('<img id="fern" src="https://beispiel.example/zaehler.png">'),
    tag('</body>'),
    tag('</html>'),
  ].join('') +
  '}'

const WINMAIL = winmail({
  rtf: MESSAGE,
  subject: 'Offerte',
  files: [
    fileAttachment('Plan.pdf', { data: latin1(PLAN), mimeType: 'application/pdf' }),
    fileAttachment('Notiz.txt', { data: text('Notiz aus winmail.dat'), mimeType: 'text/plain' }),
    fileAttachment('logo.png', {
      data: PNG,
      hidden: true,
      contentId: 'logo@beispiel.example',
      mimeType: 'image/png',
    }),
  ],
})

let thunderbird: RunningThunderbird
let client: ViewerClient

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new ViewerClient(thunderbird)
  await client.spyOnOpen()
  await client.chrome(`Services.prefs.setBoolPref('${DRY_RUN}', true)`)
  const mail = (subject: string, name: string, number: number) =>
    client.addMail({
      messageId: `winmail-${number}@beispiel.example`,
      subject,
      from: 'Anna Beispiel <anna@beispiel.example>',
      date: new Date(Date.now() - 3_600_000 + number * 1000),
      body: 'Diese Nachricht kommt aus Outlook.',
      attachments: [bytesAttachment(name, 'application/ms-tnef', WINMAIL)],
    })
  await mail('Aus Outlook', 'winmail.dat', 1)
  await mail('Aus Outlook, anderer Name', 'ATT00001.dat', 2)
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

async function show(subject: string, name: string): Promise<void> {
  await client.showMail(subject)
  await client.openAttachment('pane', name)
  await client.waitForOverlay('pane')
}

interface Shown {
  text: string
  color: string
  bold: string
  scripts: number
  ran: string
  logo: number
  remoteSrc: string | null
  sandbox: string
}

/** Was im Rahmen der Nachricht steht, sobald er geladen ist */
const message = () =>
  client.waitFor('Nachricht im Rahmen', () =>
    client.page<Shown | null>(
      'pane',
      `const frame = content.document.querySelector('.html-frame');
       const doc = frame?.contentDocument;
       const logo = doc?.querySelector('#logo');
       if (!doc?.body?.textContent || doc.readyState !== 'complete' || !logo?.complete) return null;
       return {
         text: doc.body.textContent.trim(),
         color: doc.defaultView.getComputedStyle(doc.querySelector('p')).color,
         bold: doc.querySelector('b').textContent,
         scripts: doc.querySelectorAll('script').length,
         ran: doc.body.dataset.ran ?? '',
         logo: logo.naturalWidth,
         remoteSrc: doc.querySelector('#fern').getAttribute('src'),
         sandbox: frame.getAttribute('sandbox'),
       };`,
    ),
  )

const rows = () => client.pageTexts('pane', '.file-row .row-name')
const head = (name: string) =>
  client.waitFor(`${name} im Kopf`, async () => {
    const shown = await client.waitForPageText('pane', '[data-role="file-name"]')
    return shown === name
  })

describe('winmail.dat', () => {
  it('öffnet beim Doppelklick das Overlay und zeigt die Nachricht, wie der Absender sie gestaltet hat', async () => {
    await show('Aus Outlook', 'winmail.dat')

    const shown = await message()

    expect(await client.opened()).toEqual([])
    expect(shown.text).toBe('Grüsse aus Zürich')
    expect(shown.color).toBe('rgb(204, 0, 0)')
    expect(shown.bold).toBe('Zürich')
    await client.screenshot('overlay-winmail.png')
  })

  it('führt im Rahmen nichts aus und lädt nichts aus dem Netz', async () => {
    await show('Aus Outlook', 'winmail.dat')

    const shown = await message()

    expect(shown.scripts).toBe(0)
    expect(shown.ran).toBe('')
    expect(shown.sandbox).toBe('allow-same-origin')
    expect(shown.remoteSrc).toBeNull()
    // Das Bild aus der Datei selbst ist da
    expect(shown.logo).toBe(1)
    expect(await client.waitForPageText('pane', '.preview-info')).toContain(
      '1 Bild aus dem Netz nicht geladen',
    )
  })

  it('führt die Dateien darin in der Liste und zeigt sie in derselben Vorschau', async () => {
    await show('Aus Outlook', 'winmail.dat')
    await message()

    expect(await rows()).toEqual(['winmail.dat', 'Plan.pdf', 'Notiz.txt', 'logo.png'])

    await client.pageClick('pane', '.file-row[data-name="Notiz.txt"]')
    await head('Notiz.txt')
    expect(await client.waitForPageText('pane', '.preview-text')).toBe('Notiz aus winmail.dat')

    await client.pageClick('pane', '.file-row[data-name="Plan.pdf"]')
    await head('Plan.pdf')
    expect(await client.waitForPageText('pane', '[data-page="1"] .pdf-text')).toContain(
      'Plan aus winmail.dat',
    )
  })

  it('speichert eine Datei daraus', async () => {
    await show('Aus Outlook', 'winmail.dat')
    await message()
    await client.pageClick('pane', '.file-row[data-name="Notiz.txt"]')
    await head('Notiz.txt')

    await client.pageClick('pane', '[data-act="save"]')

    const saved = () =>
      client.chrome<{ name: string; content: string } | null>(`
        const path = Services.prefs.getStringPref('${DRY_RUN}.last', '');
        return path
          ? { name: PathUtils.filename(path), content: new TextDecoder().decode(await IOUtils.read(path)) }
          : null;`)
    await expect
      .poll(saved, { timeout: 5000 })
      .toEqual({ name: 'Notiz.txt', content: 'Notiz aus winmail.dat' })
  })

  it('erkennt die Datei auch unter anderem Namen an ihrem Typ', async () => {
    await show('Aus Outlook, anderer Name', 'ATT00001.dat')

    expect((await message()).text).toBe('Grüsse aus Zürich')
    expect(await client.opened()).toEqual([])
    expect(await rows()).toEqual(['ATT00001.dat', 'Plan.pdf', 'Notiz.txt', 'logo.png'])
  })
})
