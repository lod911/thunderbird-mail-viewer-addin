// Attrappe eines anderen Add-ins: Jeder Klick auf den Knopf bittet Linus-Mail-Viewer um den
// nächsten Anhang; die Antwort steht danach im Titel des Knopfs. Ordner, Message-ID und Teil
// holt die Attrappe aus Thunderbirds Schnittstelle für Add-ins, wie Linus-Suche es tut.
const VIEWER = 'mail-viewer-addin@lod911'

/** Je Klick: Betreff der Mail und Name des Anhangs; `lost`: eine Mail, die es nicht gibt */
const CALLS = [
  { subject: 'Gemischt', file: 'Notiz.txt' },
  { subject: 'Gemischt', file: 'Zahlen.xlsx' },
  { subject: 'Gemischt', file: 'Notiz.txt', lost: true },
  { subject: 'Gemischt', file: 'Foto.png' },
]
let next = 0

async function askFor({ subject, file, lost }) {
  const found = await messenger.messages.query({ subject })
  const message = found.messages.find((each) => each.subject === subject)
  if (!message) return 'Mail fehlt'
  const attachments = await messenger.messages.listAttachments(message.id)
  const attachment = attachments.find((each) => each.name === file)
  if (!attachment) return 'Anhang fehlt'
  return messenger.runtime.sendMessage(VIEWER, {
    type: 'showAttachment',
    folderId: message.folder.id ?? `${message.folder.accountId}:/${message.folder.path}`,
    headerMessageId: lost ? 'gibt-es-nicht@beispiel.example' : message.headerMessageId,
    partName: attachment.partName,
    name: attachment.name,
  })
}

messenger.browserAction.onClicked.addListener(async () => {
  const call = CALLS[next % CALLS.length]
  next += 1
  const reply = await askFor(call).catch((error) => `Fehler: ${error?.message ?? error}`)
  await messenger.browserAction.setTitle({
    title: `Antwort ${next}: ${JSON.stringify(reply ?? null)}`,
  })
})
