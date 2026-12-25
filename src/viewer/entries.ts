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

/** Die Anhänge der Mail als Zeilen der Liste */
export async function mailEntries(services: ViewerServices): Promise<Entry[]> {
  const attachments = await services.attachments()
  return attachments.map((attachment) => ({
    key: attachment.partName,
    name: attachment.name,
    size: attachment.size,
    contentType: attachment.contentType,
    depth: 0,
    load: once(() => services.file(attachment)),
  }))
}
