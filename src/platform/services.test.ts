import { afterEach, describe, expect, it, vi } from 'vitest'
import { messengerServices, readTarget } from './services'

afterEach(() => vi.unstubAllGlobals())

const file = (name: string) => new File(['Inhalt'], name, { type: 'text/plain' })

function stubMessenger(extra: Record<string, unknown> = {}) {
  const messages = {
    listAttachments: vi.fn(async () => [
      { partName: '1.2', name: 'Notiz.txt', contentType: 'text/plain', size: 11, contentId: '' },
      { partName: '1.3', name: 'Bild.png', contentType: 'image/png', size: 70 },
    ]),
    getAttachmentFile: vi.fn(async (_id: number, part: string) =>
      file(part === '1.2' ? 'Notiz.txt' : ''),
    ),
  }
  const viewerHook = { close: vi.fn(async () => undefined) }
  vi.stubGlobal('messenger', { messages, viewerHook, ...extra })
  return { messages, viewerHook }
}

describe('Ziel aus der Adresse der Seite', () => {
  it('liest die Nummer der Mail und den Teil des Anhangs', () => {
    expect(readTarget('?message=12&part=1.2')).toEqual({ messageId: 12, part: '1.2' })
  })

  it('liefert null, wenn etwas fehlt oder keine Zahl ist', () => {
    expect(readTarget('?part=1.2')).toBeNull()
    expect(readTarget('?message=x&part=1.2')).toBeNull()
    expect(readTarget('?message=3')).toBeNull()
  })
})

describe('Dienste von Thunderbird für das Overlay', () => {
  it('listet die Anhänge der Mail mit Name, Typ und Grösse', async () => {
    const { messages } = stubMessenger()

    expect(await messengerServices(12).attachments()).toEqual([
      { partName: '1.2', name: 'Notiz.txt', contentType: 'text/plain', size: 11 },
      { partName: '1.3', name: 'Bild.png', contentType: 'image/png', size: 70 },
    ])
    expect(messages.listAttachments).toHaveBeenCalledWith(12)
  })

  it('holt den Inhalt über messages.getAttachmentFile und gibt ihm den Namen des Anhangs', async () => {
    const { messages } = stubMessenger()
    const services = messengerServices(12)
    const [, image] = await services.attachments()

    const loaded = await services.file(image as never)

    expect(messages.getAttachmentFile).toHaveBeenCalledWith(12, '1.3')
    expect(loaded.name).toBe('Bild.png')
    expect(await loaded.text()).toBe('Inhalt')
  })

  it('schliesst das Overlay über das Experiment', () => {
    const { viewerHook } = stubMessenger()

    messengerServices(12).close()

    expect(viewerHook.close).toHaveBeenCalled()
  })

  it('bietet Öffnen, Speichern und Drucken nur mit dem Experiment dafür', async () => {
    stubMessenger()
    expect(messengerServices(12).openFile).toBeUndefined()
    expect(messengerServices(12).saveFile).toBeUndefined()
    expect(messengerServices(12).printFrame).toBeUndefined()

    const attachmentViewer = {
      open: vi.fn(async () => 'app'),
      save: vi.fn(async () => true),
      print: vi.fn(async () => undefined),
    }
    stubMessenger({ attachmentViewer })
    const services = messengerServices(12)
    const plan = file('Plan.pdf')

    expect(await services.openFile?.(plan)).toBe('app')
    expect(attachmentViewer.open).toHaveBeenCalledWith(plan, 'Plan.pdf')
    expect(await services.saveFile?.(plan)).toBe(true)
    expect(attachmentViewer.save).toHaveBeenCalledWith(plan, 'Plan.pdf')
    await services.printFrame?.('druck')
    expect(attachmentViewer.print).toHaveBeenCalledWith('druck')
  })
})
