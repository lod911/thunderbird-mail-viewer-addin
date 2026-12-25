// Was das Overlay von Thunderbird braucht: die Anhänge der Mail, ihren Inhalt und die Wege nach
// draussen (schliessen, im Programm öffnen, speichern, drucken, Link im Browser).

/** Ein Anhang der Mail, wie Thunderbird ihn führt */
export interface MailAttachment {
  /** Teil der Mail, z. B. `1.2`; damit holt man den Inhalt */
  partName: string
  name: string
  contentType: string
  size: number
}

/** Wie eine Datei aufging: im Programm des Systems oder gar nicht (Programm oder Skript) */
export type OpenedAs = 'app' | 'blocked'

export interface ViewerServices {
  attachments(): Promise<MailAttachment[]>
  file(attachment: MailAttachment): Promise<File>
  close(): void
  openLink(url: string): void
  /** Die drei folgenden gibt es nur mit dem Experiment `attachmentViewer` */
  openFile?(file: File): Promise<OpenedAs>
  saveFile?(file: File): Promise<boolean>
  printFrame?(frameName: string): Promise<void>
}

interface AttachmentViewerApi {
  open(file: File, name: string): Promise<OpenedAs>
  save(file: File, name: string): Promise<boolean>
  print(frameName: string): Promise<void>
}

interface OwnApis {
  viewerHook?: { close(): Promise<void> }
  attachmentViewer?: AttachmentViewerApi
}

const own = () => messenger as unknown as OwnApis

/** Welche Mail und welcher Anhang gemeint sind, steht in der Adresse der Seite */
export function readTarget(search: string): { messageId: number; part: string } | null {
  const params = new URLSearchParams(search)
  const messageId = Number(params.get('message') ?? Number.NaN)
  const part = params.get('part')
  return Number.isInteger(messageId) && part ? { messageId, part } : null
}

export function messengerServices(messageId: number): ViewerServices {
  const viewer = own().attachmentViewer
  return {
    async attachments() {
      const list = await messenger.messages.listAttachments(messageId)
      return list.map(({ partName, name, contentType, size }) => ({
        partName,
        name,
        contentType,
        size,
      }))
    },
    async file({ partName, name }) {
      const file = await messenger.messages.getAttachmentFile(messageId, partName)
      // Der Name fehlt im File-Objekt nicht selten; die Vorschau richtet sich nach ihm
      return file.name === name ? file : new File([file], name, { type: file.type })
    },
    close() {
      void own().viewerHook?.close()
    },
    openLink(url) {
      void messenger.windows.openDefaultBrowser(url)
    },
    ...(viewer && {
      openFile: (file: File) => viewer.open(file, file.name),
      saveFile: (file: File) => viewer.save(file, file.name),
      printFrame: (frameName: string) => viewer.print(frameName),
    }),
  }
}
