import { useEffect, useRef } from 'preact/hooks'
import { isFindKey } from '../find-key'

interface HtmlFrameProps {
  /** Das ganze Dokument, schon entschärft (`safeDocument`) */
  document: string
  title: string
  /** Ein Klick auf einen Link ins Netz */
  onLink(url: string): void
}

/**
 * Zeigt HTML in einem Rahmen, der nichts ausführt (`sandbox` ohne Skripte). Die Herkunft bleibt
 * dieselbe, damit das Overlay Klicks auf Links und die Taste Esc abfangen kann: Der Rahmen selbst
 * folgt keinem Link.
 */
export function HtmlFrame({ document: html, title, onLink }: HtmlFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    const element = frame.current
    if (!element) return
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('a[href]')
      const href = link?.getAttribute('href') ?? ''
      if (!link || href.startsWith('#')) return
      event.preventDefault()
      if (/^https?:\/\//i.test(href)) onLink(href)
    }
    const onKey = (event: KeyboardEvent) => {
      if (isFindKey(event)) event.preventDefault()
      if (event.key !== 'Escape') return
      // Tasten im Rahmen erreichen das Overlay sonst nicht
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      )
    }
    let watched: Document | null = null
    const detach = () => {
      watched?.removeEventListener('click', onClick)
      // Die mittlere Maustaste öffnete den Link sonst in einem neuen Tab
      watched?.removeEventListener('auxclick', onClick)
      watched?.removeEventListener('keydown', onKey)
    }
    const attach = () => {
      detach()
      watched = element.contentDocument
      watched?.addEventListener('click', onClick)
      watched?.addEventListener('auxclick', onClick)
      watched?.addEventListener('keydown', onKey)
      // Erst jetzt ist das Dokument der Nachricht da und wird abgehört (vorher: ein leeres)
      const isLoaded = watched?.URL === 'about:srcdoc' && watched.readyState === 'complete'
      element.toggleAttribute('data-loaded', isLoaded)
    }
    attach()
    element.addEventListener('load', attach)
    return () => {
      element.removeEventListener('load', attach)
      detach()
    }
  }, [onLink])

  return (
    <iframe
      ref={frame}
      class="html-frame"
      title={title}
      sandbox="allow-same-origin"
      srcdoc={html}
    />
  )
}
