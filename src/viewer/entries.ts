import { previewKind } from '../core/attachments/preview-kind'
import { tnefMessage } from '../core/tnef/message'
import { readTnef } from '../core/tnef/tnef'
import type { ViewerServices } from '../platform/services'

/** Eine Zeile der Liste links: ein Anhang der Mail oder eine Datei, die in einem steckt */
export interface Entry {
  key: string
  name: string
  size: number
  contentType: string
  /** 0: Anhang der Mail, 1: Datei in einem Anhang */
  depth: 0 | 1
  /** Der Inhalt; wird nur einmal geholt */
  load(): Promise<File>
}

/** Ruft `load` höchstens einmal auf; nach einem Fehler versucht der nächste Aufruf es wieder */
export function once<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null
  return () => {
    pending ??= load().catch((error: unknown) => {
      pending = null
      throw error
    })
    return pending
  }
}

/** Die Dateien, die Outlook in ein `winmail.dat` gepackt hat; leer bei jeder anderen Datei */
async function containedEntries(entry: Entry): Promise<Entry[]> {
  if (previewKind(entry.name, entry.contentType) !== 'tnef') return []
  try {
    const file = await entry.load()
    const parsed = readTnef(new Uint8Array(await file.arrayBuffer()))
    if (!parsed) return []
    return tnefMessage(parsed).files.map(({ name, data, contentType }, index) => ({
      key: `${entry.key}#${index + 1}`,
      name,
      size: data.length,
      contentType,
      depth: 1,
      load: async () => new File([data as BlobPart], name, { type: contentType }),
    }))
  } catch (error) {
    console.error('[Linus-Mail-Viewer] winmail.dat nicht gelesen', error)
    return []
  }
}

/** Die Anhänge der Mail als Zeilen der Liste; unter einem `winmail.dat` stehen die Dateien darin */
export async function mailEntries(services: ViewerServices): Promise<Entry[]> {
  const attachments = await services.attachments()
  const entries = attachments.map(
    (attachment): Entry => ({
      key: attachment.partName,
      name: attachment.name,
      size: attachment.size,
      contentType: attachment.contentType,
      depth: 0,
      load: once(() => services.file(attachment)),
    }),
  )
  const contained = await Promise.all(entries.map(containedEntries))
  return entries.flatMap((entry, index) => [entry, ...(contained[index] ?? [])])
}
