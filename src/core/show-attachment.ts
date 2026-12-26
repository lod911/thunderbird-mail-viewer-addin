// Ein anderes Linus-Add-in bittet den Viewer, einen Anhang im Overlay zu zeigen:
//
//   runtime.sendMessage('mail-viewer-addin@lod911',
//     { type: 'showAttachment', folderId, headerMessageId, partName, name? })
//   Antwort: { handled: true | false }
//
// `folderId` ist die Kennung des Ordners, wie Thunderbird sie Add-ins nennt («account1://Pfad»),
// `headerMessageId` die Message-ID der Mail, `partName` der Teil («1.2»). `handled: false` heisst:
// Der Viewer zeigt diesen Anhang nicht; wer fragt, öffnet ihn dann selbst.

/** Nur ihnen antwortet der Viewer */
const LINUS_ADDONS: readonly string[] = [
  'mail-addin@lod911',
  'calendar-addin@lod911',
  'search-addin@lod911',
]

export interface ShowAttachment {
  accountId: string
  /** Pfad des Ordners im Konto, mit führendem «/» */
  path: string
  headerMessageId: string
  partName: string
  /** Dateiname; leer, wenn der Fragende ihn nicht nennt */
  name: string
}

/** Thunderbird nennt seine Konten «account1», «account2», … */
const FOLDER_ID = /^(account\d+):\/(\/.*)$/
const PART_NAME = /^\d+(\.\d+)*$/
/** Länger ist keine Kopfzeile einer Mail (RFC 5322) */
const MAX_HEADER = 998

/** @returns `null`: Die Frage kam von fremder Seite, ist eine andere oder unbrauchbar */
export function parseShowAttachment(message: unknown, senderId: unknown): ShowAttachment | null {
  if (typeof senderId !== 'string' || !LINUS_ADDONS.includes(senderId)) return null
  if (typeof message !== 'object' || message === null) return null
  const ask = message as Record<string, unknown>
  if (ask.type !== 'showAttachment') return null
  const folder = typeof ask.folderId === 'string' ? FOLDER_ID.exec(ask.folderId) : null
  const [, accountId, path] = folder ?? []
  if (!accountId || !path) return null
  const { headerMessageId, partName, name } = ask
  if (typeof headerMessageId !== 'string' || !headerMessageId) return null
  if (headerMessageId.length > MAX_HEADER) return null
  if (typeof partName !== 'string' || !PART_NAME.test(partName)) return null
  return { accountId, path, headerMessageId, partName, name: typeof name === 'string' ? name : '' }
}
