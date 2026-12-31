// `winmail.dat` im Overlay: die Nachricht, wie der Absender sie gestaltet hat, und die Dateien
// darin als eigene Zeilen der Liste. Alle Dateien sind erfunden und hier gebaut.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { PNG, text } from '../../../tests/support/files'
import { fileAttachment, PT, prop, winmail } from '../../../tests/support/tnef'
import { attachmentEntry, closeApp, openWithFiles } from '../../../tests/support/viewer'

const tnef = (bytes: Uint8Array, name = 'winmail.dat') =>
  new File([bytes as BlobPart], name, { type: 'application/ms-tnef' })

/** HTML, wie Outlook es in formatierten Text verpackt: jede Marke in ihrer eigenen Gruppe */
const fromHtml = (...parts: (string | { tag: string })[]) =>
  '{\\rtf1\\ansi\\ansicpg1252\\fromhtml1 \\deff0{\\fonttbl{\\f0\\fswiss Arial;}}\r\n' +
  parts
    .map((part) =>
      typeof part === 'string'
        ? part
        : `{\\*\\htmltag64 ${part.tag.replace(/[\\{}]/g, (char) => `\\${char}`)}}`,
    )
    .join('') +
  '}'
const tag = (value: string) => ({ tag: value })

const MESSAGE = fromHtml(
  tag('<html>'),
  tag('<body>'),
  tag('<p style="color:#cc0000">'),
  "Gr\\'fcsse aus ",
  tag('<b>'),
  "Z\\'fcrich",
  tag('</b>'),
  tag('</p>'),
  tag('<script>document.title = "ausgeführt"</script>'),
  tag('<img id="logo" src="cid:logo@beispiel.example">'),
  tag('<img id="fern" src="https://beispiel.example/zaehler.png">'),
  tag('<a id="link" href="https://beispiel.example/seite">'),
  'Zur Seite',
  tag('</a>'),
  tag('</body>'),
  tag('</html>'),
)

const withMessage = () =>
  tnef(
    winmail({
      rtf: MESSAGE,
      subject: 'Offerte',
      props: [prop(PT.unicode, 0x0c1a, 'Anna Beispiel')],
      files: [
        fileAttachment('Bericht.txt', {
          data: text('Der Bericht im Anhang'),
          mimeType: 'text/plain',
        }),
        fileAttachment('logo.png', {
          data: PNG,
          hidden: true,
          contentId: 'logo@beispiel.example',
          mimeType: 'image/png',
        }),
      ],
    }),
  )

const frame = () => document.querySelector<HTMLIFrameElement>('.html-frame')
/** Das Dokument im Rahmen, sobald es geladen ist */
const frameDocument = () =>
  vi.waitFor(() => {
    const loaded = frame()?.contentDocument
    if (!loaded?.body?.textContent || !frame()?.hasAttribute('data-loaded')) {
      throw new Error('Rahmen noch leer')
    }
    return loaded
  })
const head = () => document.querySelector('[data-role="file-name"]')?.textContent
const info = () => document.querySelector('.preview-info')?.textContent ?? ''

beforeEach(async () => {
  await page.viewport(1100, 700)
})
afterEach(closeApp)

describe('Die Nachricht aus winmail.dat', () => {
  it('zeigt das HTML des Absenders in einem Rahmen ohne Skripte', async () => {
    await openWithFiles([withMessage()])

    const shown = await frameDocument()

    expect(shown.body.textContent).toContain('Grüsse aus Zürich')
    expect(shown.querySelector('p')?.style.color).toBe('rgb(204, 0, 0)')
    expect(shown.querySelector('b')?.textContent).toBe('Zürich')
    expect(shown.querySelector('script')).toBeNull()
    expect(document.title).not.toBe('ausgeführt')
    // Nichts darf laufen, und nichts darf die Seite des Viewers ersetzen
    expect(frame()?.getAttribute('sandbox')).toBe('allow-same-origin')
    expect(info()).toContain('wie vom Absender gestaltet')
  })

  it('nennt Betreff und Absender aus der Datei', async () => {
    await openWithFiles([withMessage()])
    await frameDocument()

    const fields = document.querySelector('.preview-fields')?.textContent ?? ''

    expect(fields).toContain('Offerte')
    expect(fields).toContain('Anna Beispiel')
  })

  it('zeigt Bilder, die in der Datei stecken, und lädt keine aus dem Netz', async () => {
    await openWithFiles([withMessage()])
    const shown = await frameDocument()
    const logo = shown.querySelector<HTMLImageElement>('#logo')

    await vi.waitFor(() => expect(logo?.naturalWidth).toBe(1))
    expect(logo?.src.startsWith('data:image/png;base64,')).toBe(true)
    expect(shown.querySelector('#fern')?.hasAttribute('src')).toBe(false)
    expect(info()).toContain('1 Bild aus dem Netz nicht geladen')
  })

  it('öffnet einen Link im Browser, statt ihm im Rahmen zu folgen', async () => {
    const { services } = await openWithFiles([withMessage()])
    const shown = await frameDocument()

    shown.querySelector<HTMLAnchorElement>('#link')?.click()

    expect(services.openLink).toHaveBeenCalledWith('https://beispiel.example/seite')
    expect((await frameDocument()).body.textContent).toContain('Grüsse')
  })

  it('folgt einem Link auch mit der mittleren Maustaste nicht', async () => {
    const { services } = await openWithFiles([withMessage()])
    const shown = await frameDocument()
    const middle = new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true })

    shown.querySelector('#link')?.dispatchEvent(middle)

    expect(middle.defaultPrevented).toBe(true)
    expect(services.openLink).toHaveBeenCalledWith('https://beispiel.example/seite')
  })

  it('schliesst mit Esc auch, wenn der Fokus in der Nachricht steht', async () => {
    const { services } = await openWithFiles([withMessage()])
    const shown = await frameDocument()

    shown.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

    expect(services.close).toHaveBeenCalledTimes(1)
  })

  it('lässt Ctrl+F aus der Nachricht nicht zu Thunderbird durch', async () => {
    await openWithFiles([withMessage()])
    const shown = await frameDocument()
    const event = new KeyboardEvent('keydown', {
      key: 'f',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })

    shown.body.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
  })

  it('setzt formatierten Text ohne HTML in einfaches HTML um und sagt es', async () => {
    const rtf = '{\\rtf1\\ansi\\pard Guten {\\b Tag}\\par{\\pntext 1.\\tab}Erstens\\par}'
    await openWithFiles([tnef(winmail({ rtf }))])

    const shown = await frameDocument()

    expect(shown.querySelector('b')?.textContent).toBe('Tag')
    expect(shown.querySelector('ol li')?.textContent).toBe('Erstens')
    expect(info()).toContain('formatiertem Text')
  })

  it('zeigt reinen Text, wenn die Datei nichts anderes hergibt', async () => {
    await openWithFiles([tnef(winmail({ props: [prop(PT.unicode, 0x1000, 'Nur reiner Text')] }))])

    await vi.waitFor(() =>
      expect(document.querySelector('.preview-text')?.textContent).toBe('Nur reiner Text'),
    )
    expect(frame()).toBeNull()
  })

  it('sagt es, wenn die Datei keinen Text oder gar kein winmail.dat enthält', async () => {
    await openWithFiles([tnef(winmail({}))])
    await vi.waitFor(() =>
      expect(document.querySelector('.preview-note')?.textContent).toContain('keinen Text'),
    )

    await openWithFiles([tnef(text('etwas anderes'))])
    await vi.waitFor(() =>
      expect(document.querySelector('.preview-note')?.textContent).toContain('kein lesbares'),
    )
  })
})

describe('Die Dateien aus winmail.dat', () => {
  it('führt sie eingerückt unter winmail.dat und zeigt zuerst die Nachricht', async () => {
    await openWithFiles([withMessage()])

    const rows = [...document.querySelectorAll<HTMLElement>('.file-row')]

    expect(rows.map((row) => [row.dataset.name, row.classList.contains('inner')])).toEqual([
      ['winmail.dat', false],
      ['Bericht.txt', true],
      ['logo.png', true],
    ])
    expect(head()).toBe('winmail.dat')
    expect(attachmentEntry('winmail.dat').getAttribute('aria-current')).toBe('true')
  })

  it('zeigt eine Datei daraus in derselben Vorschau wie einen Anhang der Mail', async () => {
    await openWithFiles([withMessage()])

    attachmentEntry('Bericht.txt').click()

    await vi.waitFor(() =>
      expect(document.querySelector('.preview-text')?.textContent).toBe('Der Bericht im Anhang'),
    )
    expect(head()).toBe('Bericht.txt')

    attachmentEntry('logo.png').click()
    await vi.waitFor(() => expect(document.querySelector('.preview-image img')).not.toBeNull())
  })

  it('speichert und öffnet die Datei daraus, nicht das winmail.dat', async () => {
    const { services } = await openWithFiles([withMessage()])
    attachmentEntry('Bericht.txt').click()
    await vi.waitFor(() => expect(head()).toBe('Bericht.txt'))

    document.querySelector<HTMLElement>('[data-act="save"]')?.click()
    await vi.waitFor(() => expect(services.saveFile).toHaveBeenCalledTimes(1))
    document.querySelector<HTMLElement>('[data-act="open"]')?.click()
    await vi.waitFor(() => expect(services.openFile).toHaveBeenCalledTimes(1))

    const saved = services.saveFile?.mock.calls[0]?.[0]
    expect(saved?.name).toBe('Bericht.txt')
    expect(await saved?.text()).toBe('Der Bericht im Anhang')
    expect(services.openFile?.mock.calls[0]?.[0]?.name).toBe('Bericht.txt')
  })

  it('zeigt ein winmail.dat ohne Dateien ohne Liste', async () => {
    await openWithFiles([tnef(winmail({ rtf: MESSAGE }))])
    await frameDocument()

    expect(document.querySelector('.file-list')).toBeNull()
  })
})
