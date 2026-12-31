import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { isProgram, previewKind } from '../core/attachments/preview-kind'
import { formatBytes } from '../core/format/format'
import type { ViewerServices } from '../platform/services'
import { About } from './About'
import type { App } from './app'
import { useDraggable } from './drag-dialog'
import { type Entry, mailEntries } from './entries'
import { isFindKey } from './find-key'
import { Icon } from './Icon'
import { loadViewer, type Viewer } from './previews/viewers'

export interface ViewerAppProps {
  services: ViewerServices
  /** Teil der Mail, der zuerst gezeigt wird */
  part: string
  /** Version des Add-ins, für «Über» */
  version?: string
}

/**
 * Der Doppelklick auf den Anhang öffnet das Overlay. Wer dabei ein drittes Mal klickt, trifft
 * schon das Overlay. So lange gilt ein Klick neben das Fenster darum nicht als «schliessen».
 */
const DOUBLE_CLICK_MS = 500
/** So lange steht eine Meldung */
const MESSAGE_MS = 6000

interface Message {
  text: string
  isError: boolean
}

/** Das Overlay: abgedunkelter Grund, darin das Fenster mit Kopf, Liste und Vorschau. */
export function ViewerApp({ services, part, version }: ViewerAppProps) {
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [currentKey, setCurrentKey] = useState(part)
  const [hasFailed, setFailed] = useState(false)
  const [message, setMessage] = useState<Message | null>(null)
  const [isAboutOpen, setAboutOpen] = useState(false)
  const [findRequests, setFindRequests] = useState(0)
  const dialog = useRef<HTMLElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLElement>(null)
  const openedAt = useRef(performance.now())
  useDraggable(dialog)

  const app = useMemo<App>(
    () => ({
      services,
      showMessage: (text, isError = false) => setMessage({ text, isError }),
    }),
    [services],
  )

  useEffect(() => {
    let isCurrent = true
    mailEntries(services).then(
      (loaded) => isCurrent && setEntries(loaded),
      (error: unknown) => {
        console.error('[Linus-Mail-Viewer] Anhänge nicht gelesen', error)
        if (isCurrent) setFailed(true)
      },
    )
    return () => {
      isCurrent = false
    }
  }, [services])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isFindKey(event)) {
        event.preventDefault()
        setFindRequests((count) => count + 1)
        return
      }
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      services.close()
    }
    // Ein Klick neben das Fenster schliesst, wie Esc
    const onClick = (event: MouseEvent) => {
      if (event.target !== backdrop.current) return
      if (performance.now() - openedAt.current > DOUBLE_CLICK_MS) services.close()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('click', onClick)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('click', onClick)
    }
  }, [services])

  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(null), MESSAGE_MS)
    return () => clearTimeout(timer)
  }, [message])

  // Ein Strg+F gilt nur dem Anhang, der dabei zu sehen war
  useEffect(() => setFindRequests(0), [currentKey, isAboutOpen])

  const current = entries?.find(({ key }) => key === currentKey) ?? entries?.[0] ?? null
  const hasList = (entries?.length ?? 0) > 1

  // Mit mehreren Anhängen wirken die Pfeiltasten gleich nach dem Öffnen
  useEffect(() => {
    if (!entries) return
    const row = list.current?.querySelector<HTMLElement>('[aria-current="true"]')
    ;(row ?? dialog.current)?.focus()
  }, [entries])

  const select = (entry: Entry) => {
    setCurrentKey(entry.key)
    setAboutOpen(false)
    setMessage(null)
  }

  const onListKey = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (!step || !entries || !current) return
    event.preventDefault()
    const next = entries[entries.indexOf(current) + step]
    if (!next) return
    select(next)
    const rows = list.current?.querySelectorAll<HTMLElement>('.file-row')
    rows?.[entries.indexOf(next)]?.focus()
  }

  const act = async (kind: 'save' | 'open') => {
    if (!current) return
    const { name } = current
    try {
      const file = await current.load()
      if (kind === 'save') {
        if (await services.saveFile?.(file)) app.showMessage(`«${name}» ist gespeichert.`)
      } else if ((await services.openFile?.(file)) === 'blocked') {
        app.showMessage(
          `«${name}» ist ein Programm oder Skript. Zur Sicherheit öffnet der Viewer es nicht.`,
          true,
        )
      } else {
        app.showMessage(`«${name}» geht im passenden Programm auf.`)
      }
    } catch (error) {
      console.error('[Linus-Mail-Viewer] Anhang nicht verarbeitet', error)
      app.showMessage(
        `«${name}» liess sich nicht ${kind === 'save' ? 'speichern' : 'öffnen'}.`,
        true,
      )
    }
  }

  const isBlocked = current ? isProgram(current.name) : false

  return (
    <div class="backdrop" ref={backdrop}>
      <section
        class="window"
        role="dialog"
        aria-label={current ? `Linus-Mail-Viewer: ${current.name}` : 'Linus-Mail-Viewer'}
        tabIndex={-1}
        ref={dialog}
      >
        <header class="window-head" data-grip>
          <span class="file-name" data-role="file-name">
            {current?.name}
          </span>
          {current && (
            <span class="file-size" data-role="file-size">
              {formatBytes(current.size)}
            </span>
          )}
          <div class="head-actions">
            {current && !isBlocked && services.saveFile && (
              <button
                type="button"
                class="tool"
                data-act="save"
                title="Kopie speichern"
                onClick={() => void act('save')}
              >
                <Icon name="save" />
                Speichern
              </button>
            )}
            {current && !isBlocked && services.openFile && (
              <button
                type="button"
                class="tool"
                data-act="open"
                title="Im Standardprogramm öffnen"
                onClick={() => void act('open')}
              >
                <Icon name="open" />
                Öffnen
              </button>
            )}
            <button
              type="button"
              class={isAboutOpen ? 'tool active' : 'tool'}
              data-act="about"
              title="Über Linus-Mail-Viewer"
              aria-label="Über Linus-Mail-Viewer"
              aria-pressed={isAboutOpen}
              onClick={() => setAboutOpen(!isAboutOpen)}
            >
              <Icon name="info" />
            </button>
            <button
              type="button"
              class="tool"
              data-act="close"
              title="Schliessen (Esc)"
              aria-label="Schliessen"
              onClick={() => services.close()}
            >
              <Icon name="close" />
            </button>
          </div>
        </header>
        {message && (
          <p class={message.isError ? 'message error' : 'message'} role="status">
            {message.text}
          </p>
        )}
        <div class="window-body">
          {hasList && (
            <nav
              class="file-list"
              aria-label="Anhänge dieser Mail"
              ref={list}
              onKeyDown={onListKey}
            >
              {entries?.map((entry) => (
                <button
                  key={entry.key}
                  type="button"
                  class={entry.depth ? 'file-row inner' : 'file-row'}
                  data-name={entry.name}
                  aria-current={entry === current ? 'true' : undefined}
                  title={entry.name}
                  onClick={() => select(entry)}
                >
                  <span class="row-name">{entry.name}</span>
                  <span class="row-size">{formatBytes(entry.size)}</span>
                </button>
              ))}
            </nav>
          )}
          {isAboutOpen ? (
            <About version={version} />
          ) : hasFailed ? (
            <Note text="Die Anhänge dieser Mail lassen sich nicht lesen." />
          ) : !current ? (
            <Note text={entries ? 'Diese Mail hat keinen Anhang.' : 'Wird geladen …'} />
          ) : isBlocked ? (
            <Note text="Das ist ein Programm oder Skript. Zur Sicherheit zeigt und öffnet der Viewer es nicht." />
          ) : (
            <AttachmentPreview
              key={current.key}
              app={app}
              entry={current}
              findRequests={findRequests}
            />
          )}
        </div>
      </section>
    </div>
  )
}

const Note = ({ text }: { text: string }) => (
  <p class="preview-note" role="status">
    {text}
  </p>
)

type Loaded =
  | { state: 'loading' }
  | { state: 'none' }
  | { state: 'unreadable' }
  | { state: 'failed' }
  | { state: 'ready'; file: File; Viewer: Viewer }

const NOTES = {
  loading: 'Wird geladen …',
  none: 'Für diese Art von Datei gibt es keine Vorschau. «Öffnen» oben zeigt sie im passenden Programm.',
  unreadable: 'Dieser Anhang lässt sich nicht lesen.',
  failed: 'Die Vorschau liess sich nicht laden.',
}

/** Holt Inhalt und Betrachter und zeigt die Datei. */
function AttachmentPreview({
  app,
  entry,
  findRequests,
}: {
  app: App
  entry: Entry
  findRequests: number
}) {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' })

  useEffect(() => {
    let isCurrent = true
    const show = (next: Loaded) => {
      if (isCurrent) setLoaded(next)
    }
    const load = async (): Promise<Loaded> => {
      // Beides zugleich: Der Betrachter kann da sein, bis der Inhalt gelesen ist
      const kind = previewKind(entry.name, entry.contentType)
      const viewer = kind && loadViewer(kind)
      const file = await entry.load().catch((error: unknown) => {
        console.error('[Linus-Mail-Viewer] Anhang nicht gelesen', error)
        return null
      })
      if (!file) return { state: 'unreadable' }
      const Viewer = await viewer
      return Viewer ? { state: 'ready', file, Viewer } : { state: 'none' }
    }
    load().then(show, (error: unknown) => {
      console.error('[Linus-Mail-Viewer] Vorschau nicht geladen', error)
      show({ state: 'failed' })
    })
    return () => {
      isCurrent = false
    }
  }, [entry])

  if (loaded.state !== 'ready') return <Note text={NOTES[loaded.state]} />
  return (
    <div class="preview-body">
      <loaded.Viewer app={app} file={loaded.file} name={entry.name} findRequests={findRequests} />
    </div>
  )
}
