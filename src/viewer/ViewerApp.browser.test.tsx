// Das Overlay: Kopf mit Name, Grösse und Knöpfen, Liste der Anhänge, Vorschau, Schliessen.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { PNG } from '../../tests/support/files'
import { dragTo, release } from '../../tests/support/pointer'
import {
  attachmentEntry,
  closeApp,
  messageText,
  openWithFiles,
  viewerWindow,
} from '../../tests/support/viewer'

const find = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const element = document.querySelector<T>(selector)
  if (!element) throw new Error(`Nicht gefunden: ${selector}`)
  return element
}
const text = (selector: string) => find(selector).textContent?.trim()
const note = () => new File(['Erste Zeile\nZweite Zeile'], 'Notiz.txt', { type: 'text/plain' })
const image = () => new File([PNG as BlobPart], 'Bild.png', { type: 'image/png' })
const sheet = () => new File(['PK'], 'Zahlen.xlsx')
const shown = (selector: string) =>
  vi.waitFor(() => expect(document.querySelector(selector)).not.toBeNull())
/** Der Klick neben das Fenster zählt erst nach der Frist für den Doppelklick */
const afterDoubleClickTime = () => new Promise((resolve) => setTimeout(resolve, 550))

beforeEach(async () => {
  await page.viewport(1100, 700)
})
afterEach(closeApp)

describe('Kopf und Vorschau', () => {
  it('nennt Name und Grösse und zeigt den Anhang in der passenden Vorschau', async () => {
    await openWithFiles([note()])

    expect(text('[data-role="file-name"]')).toBe('Notiz.txt')
    expect(text('[data-role="file-size"]')).toBe('1 KB')
    await shown('.preview-text')
    expect(text('.preview-text')).toContain('Zweite Zeile')
  })

  it('zeigt ein Bild als Bild', async () => {
    await openWithFiles([image()])

    await shown('.preview-image img')
    expect(find<HTMLImageElement>('.preview-image img').alt).toBe('Bild.png')
  })

  it('sagt es, wenn es für die Datei keine Vorschau gibt, und bietet Öffnen und Speichern', async () => {
    await openWithFiles([sheet()])

    expect(text('.preview-note')).toContain('keine Vorschau')
    expect(find('[data-act="save"]')).toBeTruthy()
    expect(find('[data-act="open"]')).toBeTruthy()
  })

  it('zeigt und öffnet Programme und Skripte nicht', async () => {
    await openWithFiles([new File(['echo'], 'start.bat')])

    expect(text('.preview-note')).toContain('Programm oder Skript')
    expect(document.querySelector('[data-act="open"]')).toBeNull()
  })
})

describe('Liste der Anhänge', () => {
  it('fehlt bei einem einzigen Anhang', async () => {
    await openWithFiles([note()])

    expect(document.querySelector('.file-list')).toBeNull()
  })

  it('steht links bei mehreren Anhängen; der gezeigte ist markiert', async () => {
    await openWithFiles([note(), image(), sheet()], { first: 1 })

    expect([...document.querySelectorAll('.file-row')].map((row) => row.textContent)).toEqual([
      'Notiz.txt1 KB',
      'Bild.png1 KB',
      'Zahlen.xlsx1 KB',
    ])
    expect(attachmentEntry('Bild.png').getAttribute('aria-current')).toBe('true')
    expect(text('[data-role="file-name"]')).toBe('Bild.png')
    await shown('.preview-image img')
  })

  it('wechselt mit einem Klick', async () => {
    await openWithFiles([note(), image()])

    await userEvent.click(attachmentEntry('Bild.png'))

    expect(text('[data-role="file-name"]')).toBe('Bild.png')
    await shown('.preview-image img')
    expect(attachmentEntry('Notiz.txt').getAttribute('aria-current')).toBeNull()
  })

  it('wechselt mit den Pfeiltasten, ohne über die Enden hinauszugehen', async () => {
    await openWithFiles([note(), image(), sheet()])
    await vi.waitFor(() => expect(document.activeElement).toBe(attachmentEntry('Notiz.txt')))

    await userEvent.keyboard('{ArrowDown}')
    expect(text('[data-role="file-name"]')).toBe('Bild.png')
    expect(document.activeElement).toBe(attachmentEntry('Bild.png'))

    await userEvent.keyboard('{ArrowDown}{ArrowDown}')
    expect(text('[data-role="file-name"]')).toBe('Zahlen.xlsx')

    await userEvent.keyboard('{ArrowUp}')
    expect(text('[data-role="file-name"]')).toBe('Bild.png')
  })

  it('holt jede Datei nur einmal', async () => {
    const { services } = await openWithFiles([note(), image()])
    await shown('.preview-text')

    await userEvent.click(attachmentEntry('Bild.png'))
    await shown('.preview-image img')
    await userEvent.click(attachmentEntry('Notiz.txt'))
    await shown('.preview-text')

    expect(services.file).toHaveBeenCalledTimes(2)
  })
})

describe('Knöpfe im Kopf', () => {
  it('speichert die gezeigte Datei und meldet es', async () => {
    const { services } = await openWithFiles([note(), image()])
    await shown('.preview-text')

    await userEvent.click(find('[data-act="save"]'))

    await vi.waitFor(() => expect(messageText()).toBe('«Notiz.txt» ist gespeichert.'))
    expect(services.saveFile?.mock.calls[0]?.[0].name).toBe('Notiz.txt')
  })

  it('meldet nichts, wenn man das Speichern abbricht', async () => {
    const { services } = await openWithFiles([note()])
    services.saveFile?.mockResolvedValue(false)

    await userEvent.click(find('[data-act="save"]'))

    await vi.waitFor(() => expect(services.saveFile).toHaveBeenCalled())
    expect(messageText()).toBe('')
  })

  it('öffnet die Datei im Standardprogramm und meldet es', async () => {
    const { services } = await openWithFiles([note()])

    await userEvent.click(find('[data-act="open"]'))

    await vi.waitFor(() =>
      expect(messageText()).toBe('«Notiz.txt» geht im passenden Programm auf.'),
    )
    expect(services.openFile?.mock.calls[0]?.[0].name).toBe('Notiz.txt')
  })

  it('sagt es, wenn Speichern scheitert', async () => {
    const { services } = await openWithFiles([note()])
    services.saveFile?.mockRejectedValue(new Error('voll'))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)

    await userEvent.click(find('[data-act="save"]'))

    await vi.waitFor(() => expect(messageText()).toBe('«Notiz.txt» liess sich nicht speichern.'))
    expect(find('.message').classList.contains('error')).toBe(true)
    vi.restoreAllMocks()
  })

  it('zeigt Öffnen und Speichern nur, wenn Thunderbird sie anbietet', async () => {
    await openWithFiles([note()], { withoutTools: true })

    expect(document.querySelector('[data-act="save"]')).toBeNull()
    expect(document.querySelector('[data-act="open"]')).toBeNull()
    expect(find('[data-act="close"]')).toBeTruthy()
  })

  it('zeigt unter «Über» die Lizenz und die Urhebervermerke', async () => {
    await openWithFiles([note()])

    await userEvent.click(find('[data-act="about"]'))

    const about = text('.about') ?? ''
    expect(about).toContain('Based on Linus-Mail-Viewer, Copyright (C) 2026 Li.O.')
    expect(about).toContain('Based on Linus-Mail, Copyright (C) 2026 Li.O.')
    expect(about).toContain('Based on Linus-Kalender, Copyright (C) 2026 Li.O.')
    expect(about).toContain('GNU General Public License')
  })
})

describe('Schliessen', () => {
  it('schliesst mit dem Knopf und mit Esc', async () => {
    const { services } = await openWithFiles([note()])

    await userEvent.click(find('[data-act="close"]'))
    expect(services.close).toHaveBeenCalledTimes(1)

    await userEvent.keyboard('{Escape}')
    expect(services.close).toHaveBeenCalledTimes(2)
  })

  it('schliesst mit einem Klick neben das Fenster, nicht mit einem Klick hinein', async () => {
    const { services } = await openWithFiles([note()])
    await shown('.preview-text')
    await afterDoubleClickTime()

    await userEvent.click(find('.preview-text'))
    expect(services.close).not.toHaveBeenCalled()

    find('.backdrop').click()
    expect(services.close).toHaveBeenCalledOnce()
  })

  it('überhört einen Klick gleich nach dem Doppelklick auf den Anhang', async () => {
    const { services } = await openWithFiles([note()])

    find('.backdrop').click()

    expect(services.close).not.toHaveBeenCalled()
  })
})

describe('Verschieben', () => {
  const place = () => {
    const { left, top } = viewerWindow().getBoundingClientRect()
    return { left: Math.round(left), top: Math.round(top) }
  }
  const drag = (selector: string, dx: number, dy: number) => {
    const rect = find(selector).getBoundingClientRect()
    release(dragTo(find(selector), { x: rect.left + 8 + dx, y: rect.top + 6 + dy }))
  }

  it('verschiebt das Fenster an der Kopfzeile', async () => {
    await openWithFiles([note()])
    const before = place()

    drag('.window-head', 120, 40)

    expect(place()).toEqual({ left: before.left + 120, top: before.top + 40 })
    expect(getComputedStyle(find('.window-head')).cursor).toBe('move')
  })

  it('zieht nicht an den Knöpfen und nicht in der Vorschau', async () => {
    await openWithFiles([note()])
    await shown('.preview-text')
    const before = place()

    drag('[data-act="close"]', 80, 80)
    drag('.preview-text', 80, 80)

    expect(place()).toEqual(before)
  })
})
