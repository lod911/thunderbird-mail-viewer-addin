// Das Overlay für die Tests der Oberfläche: mit erfundenen Anhängen statt Thunderbird.
import { render } from 'preact'
import { type Mock, vi } from 'vitest'
import type { MailAttachment, OpenedAs, ViewerServices } from '../../src/platform/services'
import { ViewerApp } from '../../src/viewer/ViewerApp'
import '../../src/viewer/viewer.css'

let host: HTMLElement | null = null

export interface FakeServices extends ViewerServices {
  attachments: Mock<() => Promise<MailAttachment[]>>
  file: Mock<(attachment: MailAttachment) => Promise<File>>
  close: Mock<() => void>
  openLink: Mock<(url: string) => void>
  openFile?: Mock<(file: File) => Promise<OpenedAs>>
  saveFile?: Mock<(file: File) => Promise<boolean>>
  printFrame?: Mock<(frameName: string) => Promise<void>>
}

export interface OpenOptions {
  /** Welche Datei zuerst gezeigt wird (Stelle in der Liste) */
  first?: number
  /** Ohne das Experiment gibt es weder Öffnen noch Speichern noch Drucken */
  withoutTools?: boolean
}

const partOf = (index: number) => `1.${index + 2}`

/** Öffnet das Overlay mit diesen Dateien als Anhänge der Mail. */
export async function openWithFiles(files: File[], options: OpenOptions = {}) {
  closeApp()
  const list: MailAttachment[] = files.map((file, index) => ({
    partName: partOf(index),
    name: file.name,
    contentType: file.type,
    size: file.size,
  }))
  const services: FakeServices = {
    attachments: vi.fn(async () => list),
    file: vi.fn(async ({ partName }: MailAttachment) => {
      const found = files[list.findIndex((each) => each.partName === partName)]
      if (!found) throw new Error('Anhang fehlt')
      return found
    }),
    close: vi.fn(),
    openLink: vi.fn(),
    ...(!options.withoutTools && {
      openFile: vi.fn(async (): Promise<OpenedAs> => 'app'),
      saveFile: vi.fn(async () => true),
      printFrame: vi.fn(async () => undefined),
    }),
  }
  host = document.createElement('div')
  host.id = 'app'
  document.body.append(host)
  render(<ViewerApp services={services} part={partOf(options.first ?? 0)} />, host)
  await vi.waitFor(() => {
    if (!document.querySelector('[data-role="file-name"]')?.textContent) {
      throw new Error('Overlay noch nicht bereit')
    }
  })
  return { services }
}

export function closeApp(): void {
  if (!host) return
  render(null, host)
  host.remove()
  host = null
}

/** Zeile eines Anhangs in der Liste links */
export const attachmentEntry = (name: string): HTMLButtonElement => {
  const entry = [...document.querySelectorAll<HTMLButtonElement>('.file-row')].find(
    (row) => row.dataset.name === name,
  )
  if (!entry) throw new Error(`Kein Anhang ${name}`)
  return entry
}

export const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

/** Das Fenster im Overlay */
export const viewerWindow = () => document.querySelector('.window') as HTMLElement

/** Text der Meldungszeile; leer, wenn keine steht */
export const messageText = () => document.querySelector('.message')?.textContent ?? ''
