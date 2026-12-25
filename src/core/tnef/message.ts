// Was der Viewer aus einem `winmail.dat` zeigt: die Nachricht, wie der Absender sie gestaltet
// hat, und die Dateien, die Outlook hineingepackt hat. Reine Logik.
import { decodeBytes } from './codepage'
import { rtfToText, unpackRtf } from './rtf'
import { htmlFromRtf, rtfToHtml } from './rtf-html'
import {
  bytesOf,
  flagOf,
  type MapiProps,
  numberOf,
  propKey,
  type TnefAttachment,
  type TnefFile,
  textOf,
  timeOf,
} from './tnef'

const PR_SUBJECT = propKey(0x0037)
const PR_CLIENT_SUBMIT_TIME = propKey(0x0039)
const PR_SENDER_NAME = propKey(0x0c1a)
const PR_SENDER_EMAIL_ADDRESS = propKey(0x0c1f)
const PR_BODY = propKey(0x1000)
const PR_RTF_COMPRESSED = propKey(0x1009)
const PR_BODY_HTML = propKey(0x1013)
const PR_INTERNET_CPID = propKey(0x3fde)
const PR_DISPLAY_NAME = propKey(0x3001)
const PR_ATTACH_DATA = propKey(0x3701)
const PR_ATTACH_FILENAME = propKey(0x3704)
const PR_ATTACH_LONG_FILENAME = propKey(0x3707)
const PR_ATTACH_MIME_TAG = propKey(0x370e)
const PR_ATTACH_CONTENT_ID = propKey(0x3712)
/** Ein Bild im Text der Nachricht, kein Anhang für den Leser */
const PR_ATTACHMENT_HIDDEN = propKey(0x7ffe)
const ATT_BODY = 0x0002_800c
/** Vor einer eingebetteten Nachricht steht ihre Kennung */
const IID_LENGTH = 16

export const TNEF_TYPE = 'application/ms-tnef'

export type TnefBody =
  /** `origin`: `html` hat der Absender so geschrieben, `rtf` ist aus formatiertem Text umgesetzt */
  { kind: 'html'; origin: 'html' | 'rtf'; html: string } | { kind: 'text'; text: string }

export interface ContainedFile {
  name: string
  /** Ein Ausschnitt der gelesenen Datei */
  data: Uint8Array
  /** Vom Absender genannt; leer, wenn die Angabe fehlt */
  contentType: string
  /** Kennung, unter der der Text der Nachricht die Datei als Bild nennt (`cid:`) */
  contentId: string | null
  /** Im Text der Nachricht gezeigt, nicht als Anhang */
  isInline: boolean
}

export interface TnefMessage {
  subject: string
  from: string
  /** Zeit des Versands, in Millisekunden seit 1970 */
  date: number | null
  /** `null`: Die Datei enthält keinen Text der Nachricht */
  body: TnefBody | null
  files: ContainedFile[]
}

function bodyFromRtf(props: MapiProps): TnefBody | null {
  const packed = bytesOf(props, PR_RTF_COMPRESSED)
  const rtf = packed && unpackRtf(packed)
  if (!rtf) return null
  const html = htmlFromRtf(rtf)
  if (html?.trim()) return { kind: 'html', origin: 'html', html }
  // `\fromtext`: Die Nachricht war reiner Text; Gestaltung gibt es keine
  const converted = html === null && !/\\fromtext\b/.test(rtf.slice(0, 2000)) ? rtfToHtml(rtf) : ''
  if (converted) return { kind: 'html', origin: 'rtf', html: converted }
  const text = rtfToText(rtf)
  return text ? { kind: 'text', text } : null
}

function bodyFromHtml(file: TnefFile): TnefBody | null {
  const bytes = bytesOf(file.props, PR_BODY_HTML)
  const html = bytes
    ? decodeBytes(bytes, numberOf(file.props, PR_INTERNET_CPID) ?? file.codepage)
    : textOf(file.props, PR_BODY_HTML)
  return html?.trim() ? { kind: 'html', origin: 'html', html } : null
}

function bodyFromText(file: TnefFile): TnefBody | null {
  const line = file.attributes.get(ATT_BODY)
  const text =
    textOf(file.props, PR_BODY) ??
    (line ? decodeBytes(line, file.codepage).replace(/\0[\s\S]*$/, '') : '')
  return text.trim() ? { kind: 'text', text: text.replace(/\r\n?/g, '\n').trim() } : null
}

function containedFile(attachment: TnefAttachment, number: number): ContainedFile | null {
  const { props, title, embedded } = attachment
  const name =
    (
      textOf(props, PR_ATTACH_LONG_FILENAME) ||
      textOf(props, PR_ATTACH_FILENAME) ||
      title ||
      textOf(props, PR_DISPLAY_NAME) ||
      ''
    ).trim() || `Datei ${number}`
  // Eine eingebettete Nachricht ist selbst wieder so aufgebaut wie die Datei
  const data = embedded
    ? bytesOf(props, PR_ATTACH_DATA)?.subarray(IID_LENGTH)
    : (attachment.data ?? bytesOf(props, PR_ATTACH_DATA))
  if (!data || data.length === 0) return null
  return {
    name,
    data,
    contentType: embedded ? TNEF_TYPE : (textOf(props, PR_ATTACH_MIME_TAG) ?? '').trim(),
    contentId: textOf(props, PR_ATTACH_CONTENT_ID)?.trim() || null,
    isInline: flagOf(props, PR_ATTACHMENT_HIDDEN) === true,
  }
}

export function tnefMessage(file: TnefFile): TnefMessage {
  const name = textOf(file.props, PR_SENDER_NAME)?.trim() ?? ''
  const address = textOf(file.props, PR_SENDER_EMAIL_ADDRESS)?.trim() ?? ''
  return {
    subject: textOf(file.props, PR_SUBJECT)?.trim() ?? '',
    from: name && address && name !== address ? `${name} <${address}>` : name || address,
    date: timeOf(file.props, PR_CLIENT_SUBMIT_TIME),
    body: bodyFromRtf(file.props) ?? bodyFromHtml(file) ?? bodyFromText(file),
    files: file.attachments.flatMap(
      (attachment, index) => containedFile(attachment, index + 1) ?? [],
    ),
  }
}
