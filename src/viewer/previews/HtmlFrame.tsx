import { useEffect, useRef } from 'preact/hooks'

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
      if (event.key !== 'Escape') return
      // Tasten im Rahmen erreichen das Overlay sonst nicht
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      )
    }
    let watched: Document | null = null
    const attach = () => {
      watched?.removeEventListener('click', onClick)
      watched?.removeEventListener('keydown', onKey)
      watched = element.contentDocument
      watched?.addEventListener('click', onClick)
      watched?.addEventListener('keydown', onKey)
    }
    attach()
    element.addEventListener('load', attach)
    return () => {
      element.removeEventListener('load', attach)
      watched?.removeEventListener('click', onClick)
      watched?.removeEventListener('keydown', onKey)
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
