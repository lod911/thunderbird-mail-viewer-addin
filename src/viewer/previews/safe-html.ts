// Macht aus dem HTML einer Nachricht ein Dokument für den abgeschotteten Rahmen: nichts, was
// ausgeführt wird, und nichts, was aus dem Netz lädt. Drei Riegel hintereinander: Hier fällt weg,
// was gefährlich ist; die Regeln im Kopf des Dokuments verbieten Skripte und das Netz; und der
// Rahmen selbst führt nichts aus.

/** Verbietet alles ausser Gestaltung im Dokument und Bildern, die schon darin stecken */
const POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'"

/** Die Nachricht steht wie auf Papier: dunkel auf hell, auch im dunklen Thunderbird */
const BASE_CSS =
  'html{color-scheme:light}' +
  'body{margin:12px;font:14px/1.45 "Segoe UI",system-ui,sans-serif;color:#1b1b1b;background:#fff;' +
  'overflow-wrap:anywhere}' +
  'img{max-width:100%;height:auto}a{color:#1f6feb}'

const REMOVED =
  'script,noscript,iframe,frame,frameset,object,embed,applet,link,meta,base,title,svg,math,audio,video,source,track,template,portal,dialog'
const REMOVED_ATTRIBUTES = new Set([
  'srcset',
  'background',
  'poster',
  'ping',
  'target',
  'action',
  'formaction',
  'data',
  'xlink:href',
  'srcdoc',
  'lowsrc',
  'dynsrc',
  'usemap',
])
const LINK = /^\s*(https?:\/\/|mailto:|#)/i
const REMOTE = /^\s*(https?:)?\/\//i
const INLINE_IMAGE = /^\s*data:image\/(png|jpeg|gif|bmp|webp);base64,[a-z\d+/=\s]*$/i

/** Nimmt aus der Gestaltung, was etwas von aussen lädt */
function cleanCss(css: string): string {
  const cleaned = css
    .replace(/@import[^;]*(;|$)/gi, '')
    .replace(/(url|image-set|src)\s*\((\s*"[^"]*"\s*|\s*'[^']*'\s*|[^)]*)\)/gi, 'none')
  // Bleibt ein Verweis stehen, den die Regel oben nicht erkennt, fällt alles weg
  return /(url|image-set)\s*\(|@import|expression\s*\(/i.test(cleaned) ? '' : cleaned
}

/** Kennung eines Bilds der Nachricht, so wie die Tabelle der Bilder sie führt */
export const contentIdKey = (value: string): string => {
  let id = value.trim().replace(/^cid:/i, '')
  try {
    id = decodeURIComponent(id)
  } catch {
    // So lassen
  }
  return id.replace(/^<|>$/g, '').toLowerCase()
}

export interface SafeOptions {
  /** Bilder der Nachricht: Kennung (siehe `contentIdKey`) und Inhalt als `data:`-Adresse */
  images?: ReadonlyMap<string, string>
  /** Eigene Gestaltung, z. B. für Text, der aus RTF umgesetzt ist */
  css?: string
}

export interface SafeDocument {
  /** Das ganze Dokument für `srcdoc` */
  document: string
  /** So viele Bilder aus dem Netz wurden nicht geladen */
  blockedImages: number
}

export function safeDocument(html: string, { images, css = '' }: SafeOptions = {}): SafeDocument {
  // Der Leser des Browsers lädt und führt dabei nichts aus
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  let blockedImages = 0
  for (const element of parsed.querySelectorAll(REMOVED)) element.remove()
  for (const element of parsed.querySelectorAll('*')) {
    for (const { name, value } of [...element.attributes]) {
      const lower = name.toLowerCase()
      if (lower.startsWith('on') || REMOVED_ATTRIBUTES.has(lower)) element.removeAttribute(name)
      else if (lower === 'href' && !LINK.test(value)) element.removeAttribute(name)
      else if (lower === 'style') element.setAttribute(name, cleanCss(value))
      else if (lower === 'src') {
        const known = /^\s*cid:/i.test(value) ? images?.get(contentIdKey(value)) : undefined
        if (element.localName !== 'img') element.removeAttribute(name)
        else if (known) element.setAttribute(name, known)
        else if (!INLINE_IMAGE.test(value)) {
          if (REMOTE.test(value)) blockedImages += 1
          element.removeAttribute(name)
        }
      }
    }
  }
  const styles = [...parsed.querySelectorAll('style')].map((style) => {
    const text = cleanCss(style.textContent ?? '')
    style.remove()
    // Kein Ende der Marke im Text, sonst stünde der Rest als HTML da
    return text.replace(/<\/?style/gi, '')
  })
  const head =
    '<meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${POLICY}">` +
    [BASE_CSS, css, ...styles]
      .filter(Boolean)
      .map((each) => `<style>${each}</style>`)
      .join('')
  return {
    document: `<!DOCTYPE html><html><head>${head}</head>${parsed.body.outerHTML}</html>`,
    blockedImages,
  }
}
