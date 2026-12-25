import { useCallback } from 'preact/hooks'
import { formatDateTime } from '../../core/format/format'
import { type ContainedFile, type TnefMessage, tnefMessage } from '../../core/tnef/message'
import { readTnef } from '../../core/tnef/tnef'
import { HtmlFrame } from './HtmlFrame'
import { Loaded } from './Loaded'
import { Field } from './MailPreview'
import { contentIdKey, type SafeDocument, safeDocument } from './safe-html'
import type { PreviewProps } from './viewers'

/** Grösser ist kein Bild im Text einer Nachricht */
const IMAGE_LIMIT = 5_000_000
const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp',
}

/** Aus RTF umgesetzt: Absätze ohne Abstand, wie in Outlook, und Tabulatoren bleiben */
const RTF_CSS = 'body{white-space:pre-wrap;tab-size:8}p{margin:0}ul,ol{margin:0;padding-left:2em}'

function dataUrl(type: string, bytes: Uint8Array): string {
  let binary = ''
  const step = 0x8000
  for (let start = 0; start < bytes.length; start += step) {
    binary += String.fromCharCode(...bytes.subarray(start, start + step))
  }
  return `data:${type};base64,${btoa(binary)}`
}

/** Die Bilder, die der Text der Nachricht über ihre Kennung nennt */
function inlineImages(files: ContainedFile[]): Map<string, string> {
  const images = new Map<string, string>()
  for (const { name, data, contentId } of files) {
    const type = IMAGE_TYPES[/\.([a-z\d]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '']
    if (contentId && type && data.length <= IMAGE_LIMIT) {
      images.set(contentIdKey(contentId), dataUrl(type, data))
    }
  }
  return images
}

interface Shown {
  message: TnefMessage
  /** Das Dokument für den Rahmen, wenn die Nachricht gestaltet ist */
  safe: SafeDocument | null
}

async function readWinmail(file: File): Promise<Shown | null> {
  const parsed = readTnef(new Uint8Array(await file.arrayBuffer()))
  if (!parsed) return null
  const message = tnefMessage(parsed)
  const { body } = message
  const safe =
    body?.kind === 'html'
      ? safeDocument(body.html, {
          images: inlineImages(message.files),
          css: body.origin === 'rtf' ? RTF_CSS : '',
        })
      : null
  return { message, safe }
}

function infoFor({ message: { body }, safe }: Shown): string {
  if (!body) return 'Nachricht aus winmail.dat'
  if (body.kind === 'text') return 'Nachricht aus winmail.dat, nur als reiner Text enthalten'
  const blocked = safe?.blockedImages ?? 0
  const images =
    blocked === 0
      ? ''
      : ` · ${blocked} ${blocked === 1 ? 'Bild' : 'Bilder'} aus dem Netz nicht geladen`
  return body.origin === 'html'
    ? `Nachricht aus winmail.dat, wie vom Absender gestaltet${images}`
    : 'Nachricht aus winmail.dat, aus formatiertem Text (RTF) umgesetzt; Bilder und Tabellen fehlen'
}

/** `winmail.dat` von Outlook: die Nachricht, wie der Absender sie gestaltet hat. */
export default function TnefPreview({ app, file, name }: PreviewProps) {
  const onLink = useCallback((url: string) => app.services.openLink(url), [app])
  return (
    <Loaded file={file} load={readWinmail} empty="Diese Datei ist kein lesbares winmail.dat.">
      {(shown) => {
        const { message, safe } = shown
        const { body } = message
        return (
          <>
            <div class="preview-tools">
              <span class="preview-info">{infoFor(shown)}</span>
            </div>
            {(message.subject || message.from || message.date !== null) && (
              <dl class="preview-fields tnef-fields">
                <Field label="Von" value={message.from} />
                <Field
                  label="Datum"
                  value={message.date === null ? '' : formatDateTime(new Date(message.date))}
                />
                <Field label="Betreff" value={message.subject} />
              </dl>
            )}
            {safe ? (
              <HtmlFrame document={safe.document} title={`Nachricht aus ${name}`} onLink={onLink} />
            ) : body?.kind === 'text' ? (
              <pre class="preview-text wrapped">{body.text}</pre>
            ) : (
              <p class="preview-note" role="status">
                Diese Datei enthält keinen Text der Nachricht.
                {message.files.length > 0 && ' Die Dateien darin stehen links in der Liste.'}
              </p>
            )}
          </>
        )
      }}
    </Loaded>
  )
}
