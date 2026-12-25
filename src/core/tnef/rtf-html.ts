// Die Nachricht in `winmail.dat` so, wie der Absender sie gestaltet hat. Outlook verpackt eine
// HTML-Nachricht in formatierten Text (RTF) und legt die Marken des HTML in eigene Gruppen
// ([MS-OXRTFEX]): Daraus lässt sich das HTML zurückgewinnen. Ist der Text von Anfang an RTF,
// wird er in einfaches HTML umgesetzt. Reine Logik, ohne Paket; endet bei jedem Inhalt.
import { decodeBytes } from './codepage'
import { isDigit, isLetter, MAX_TEXT, NOT_TEXT, SIGNS } from './rtf'

interface Handler {
  open(): void
  close(): void
  word(name: string, value: number | null): void
  /** Ein Zeichen des Textes; im ausgepackten Text steht jedes für ein Byte */
  char(code: number): void
  /** `\~`, `\_`, `\-` und `\*` */
  symbol(char: string): void
}

/** Zerlegt den Quelltext in Gruppen, Steuerwörter und Zeichen */
function walk(source: string, handler: Handler): void {
  const rtf = source.length > MAX_TEXT ? source.slice(0, MAX_TEXT) : source
  let index = 0
  while (index < rtf.length) {
    const char = rtf[index] ?? ''
    index += 1
    if (char === '{') handler.open()
    else if (char === '}') handler.close()
    else if (char === '\r' || char === '\n') {
      // Zeilenwechsel im Quelltext bedeuten nichts
    } else if (char !== '\\') handler.char(char.charCodeAt(0))
    else {
      const next = rtf[index]
      if (next === undefined) break
      if (isLetter(next)) {
        let end = index
        while (isLetter(rtf[end])) end += 1
        const name = rtf.slice(index, end)
        let digits = end
        if (rtf[digits] === '-') digits += 1
        while (isDigit(rtf[digits])) digits += 1
        const hasValue = isDigit(rtf[digits - 1])
        const value = hasValue ? Number(rtf.slice(end, digits)) : null
        index = hasValue ? digits : end
        if (rtf[index] === ' ') index += 1
        if (name === 'bin') index += Math.max(0, value ?? 0)
        else handler.word(name, value)
      } else {
        index += 1
        if (next === "'") {
          const hex = rtf.slice(index, index + 2)
          index += 2
          if (/^[0-9a-f]{2}$/i.test(hex)) handler.char(Number.parseInt(hex, 16))
        } else if (next === '\\' || next === '{' || next === '}') handler.char(next.charCodeAt(0))
        else if (next === '\r' || next === '\n') handler.word('par', null)
        else handler.symbol(next)
      }
    }
  }
}

/** Sammelt Text; Bytes werden erst am Stück gelesen, weil ein Zeichen aus mehreren bestehen kann */
class Text {
  private readonly parts: string[] = []
  private pending: number[] = []

  constructor(private readonly codepage: () => number) {}

  char(code: number): void {
    if (code <= 0xff) this.pending.push(code)
    else this.add(String.fromCharCode(code))
  }

  add(text: string): void {
    if (this.pending.length > 0) {
      this.parts.push(decodeBytes(Uint8Array.from(this.pending), this.codepage()))
      this.pending = []
    }
    this.parts.push(text)
  }

  done(): string {
    this.add('')
    return this.parts.join('')
  }
}

const unicode = (value: number): string => String.fromCharCode(value < 0 ? value + 0x1_0000 : value)

const SYMBOLS: Record<string, string> = { '~': '\u00a0', _: '\u2011' }

/**
 * Gewinnt das HTML zurück, das Outlook in formatierten Text verpackt hat. Liefert `null`, wenn
 * der Text nicht aus HTML entstand.
 */
export function htmlFromRtf(rtf: string): string | null {
  interface Group {
    /** Gruppe mit einer Marke des HTML: Ihr Inhalt gilt Zeichen für Zeichen */
    isTag: boolean
    isSkipped: boolean
    /** Zwischen `\htmlrtf` und `\htmlrtf0` steht, was nur ein RTF-Leser braucht */
    isRtfOnly: boolean
    replacements: number
  }
  const stack: Group[] = []
  let group: Group = { isTag: false, isSkipped: false, isRtfOnly: false, replacements: 1 }
  let codepage = 1252
  let isFromHtml = false
  /** `\*` gelesen: Das nächste Wort nennt, wofür die Gruppe steht */
  let isStarred = false
  let toSkip = 0
  const out = new Text(() => codepage)
  const isQuiet = () => group.isSkipped || group.isRtfOnly

  walk(rtf, {
    open() {
      stack.push(group)
      group = { ...group }
      isStarred = false
    },
    close() {
      group = stack.pop() ?? group
      toSkip = 0
      isStarred = false
    },
    symbol(char) {
      if (char === '*') isStarred = true
      else if (!isQuiet() && SYMBOLS[char]) out.add(SYMBOLS[char])
    },
    word(name, value) {
      if (isStarred) {
        isStarred = false
        if (name === 'htmltag') group.isTag = true
        else group.isSkipped = true
      } else if (name === 'htmlrtf') group.isRtfOnly = value !== 0
      else if (name === 'fromhtml') isFromHtml ||= stack.length === 1
      else if (name === 'ansicpg' && value !== null) codepage = value
      else if (name === 'uc') group.replacements = Math.max(0, value ?? 1)
      else if (!group.isTag && NOT_TEXT.has(name)) group.isSkipped = true
      else if (isQuiet()) return
      else if (name === 'u' && value !== null) {
        out.add(unicode(value))
        toSkip = group.replacements
      } else if (name === 'par' || name === 'line') out.add('\r\n')
      else if (name === 'tab') out.add('\t')
      else if (!group.isTag && SIGNS[name] !== undefined) out.add(SIGNS[name])
    },
    char(code) {
      if (isQuiet()) return
      if (toSkip > 0) toSkip -= 1
      else out.char(code)
    },
  })
  return isFromHtml ? out.done() : null
}

interface Style {
  isBold: boolean
  isItalic: boolean
  isUnderlined: boolean
  isStruck: boolean
  /** Schriftgrösse in halben Punkten; null: wie vorgegeben */
  size: number | null
  /** Nummer in der Farbtabelle; 0: wie vorgegeben */
  color: number
  href: string | null
}

const PLAIN: Omit<Style, 'href'> = {
  isBold: false,
  isItalic: false,
  isUnderlined: false,
  isStruck: false,
  size: null,
  color: 0,
}

type Piece = { style: Style; key: string; text: Text } | 'break'

interface Paragraph {
  align: string
  list: 'ul' | 'ol' | null
  pieces: Piece[]
}

const escapeText = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

const escapeAttribute = (text: string): string => escapeText(text).replaceAll('"', '&quot;')

const styleKey = (style: Style): string =>
  [
    style.isBold,
    style.isItalic,
    style.isUnderlined,
    style.isStruck,
    style.size,
    style.color,
    style.href,
  ].join('|')

const ALIGN: Record<string, string> = { qc: 'center', qr: 'right', qj: 'justify', ql: '' }
const PARAGRAPH_ENDS = new Set(['par', 'sect', 'page', 'row'])
/** Der Text vor einem Punkt einer Aufzählung: Zahl oder Buchstabe mit Punkt oder Klammer */
const NUMBERED = /^\(?(\d+|[a-z]|[ivxlc]+)[.)]/i
const LINK_TARGET = /^(https?:\/\/|mailto:)/i

/**
 * Setzt formatierten Text in einfaches HTML um: Absätze, Zeilenwechsel, fett, kursiv,
 * unterstrichen, durchgestrichen, Schriftgrösse, Farbe, Ausrichtung, Listen und Links. Bilder,
 * Tabellen und Schriftarten fallen weg. Der Text ist maskiert; im Ergebnis stehen nur diese Marken.
 */
export function rtfToHtml(rtf: string): string {
  interface Group extends Style {
    isSkipped: boolean
    replacements: number
    target: 'text' | 'colors' | 'marker' | 'field'
  }
  const stack: Group[] = []
  let group: Group = { ...PLAIN, href: null, isSkipped: false, replacements: 1, target: 'text' }
  let codepage = 1252
  let isStarred = false
  let toSkip = 0
  const newText = () => new Text(() => codepage)

  const colors: (string | null)[] = []
  let color: { red?: number; green?: number; blue?: number } = {}

  const paragraphs: Paragraph[] = []
  let pieces: Piece[] = []
  let align = ''
  /** Der Text vor dem Punkt einer Aufzählung; null: Der Absatz gehört zu keiner */
  let marker: Text | null = null
  let instruction = newText()
  let pendingLink: string | null = null

  const endParagraph = () => {
    const mark = marker?.done().trim()
    const list = mark === undefined ? null : NUMBERED.test(mark) ? 'ol' : 'ul'
    paragraphs.push({ align, list, pieces })
    pieces = []
    marker = null
  }
  const textPiece = (): Text => {
    const key = styleKey(group)
    const last = pieces.at(-1)
    if (last && last !== 'break' && last.key === key) return last.text
    const piece = { style: { ...group }, key, text: newText() }
    pieces.push(piece)
    return piece.text
  }
  /** Wohin der Text gerade gehört; null: nirgends */
  const sink = (): Text | null => {
    if (group.isSkipped || group.target === 'colors') return null
    if (group.target === 'marker') return marker
    if (group.target === 'field') return instruction
    return textPiece()
  }

  walk(rtf, {
    open() {
      stack.push(group)
      group = { ...group }
      isStarred = false
    },
    close() {
      const closed = group
      group = stack.pop() ?? group
      toSkip = 0
      isStarred = false
      if (closed.target === 'field' && group.target !== 'field') {
        const target = /HYPERLINK\s+"([^"]+)"/i.exec(instruction.done())?.[1] ?? ''
        pendingLink = LINK_TARGET.test(target) ? target : null
        instruction = newText()
      }
    },
    symbol(char) {
      if (char === '*') isStarred = true
      else if (SYMBOLS[char]) sink()?.add(SYMBOLS[char])
    },
    word(name, value) {
      const isOn = value !== 0
      if (isStarred) {
        isStarred = false
        if (name === 'fldinst') group.target = 'field'
        else group.isSkipped = true
        return
      }
      if (name === 'ansicpg' && value !== null) codepage = value
      else if (name === 'uc') group.replacements = Math.max(0, value ?? 1)
      else if (name === 'colortbl') group.target = 'colors'
      else if (name === 'fldinst') group.target = 'field'
      else if (name === 'listtext' || name === 'pntext') {
        group.target = 'marker'
        marker = newText()
      } else if (NOT_TEXT.has(name)) group.isSkipped = true
      else if (group.isSkipped) return
      else if (group.target === 'colors') {
        if (name === 'red' || name === 'green' || name === 'blue') color[name] = value ?? 0
      } else if (name === 'u' && value !== null) {
        sink()?.add(unicode(value))
        toSkip = group.replacements
      } else if (name === 'tab' || name === 'cell') sink()?.add('\t')
      else if (SIGNS[name] !== undefined) sink()?.add(SIGNS[name])
      // Was folgt, gilt dem Absatz und seiner Gestaltung, nicht dem Punkt einer Aufzählung
      else if (group.target !== 'text') return
      else if (PARAGRAPH_ENDS.has(name)) endParagraph()
      else if (name === 'line') pieces.push('break')
      else if (name === 'pard') align = ''
      else if (ALIGN[name] !== undefined) align = ALIGN[name]
      else if (name === 'plain') Object.assign(group, PLAIN)
      else if (name === 'b') group.isBold = isOn
      else if (name === 'i') group.isItalic = isOn
      else if (name === 'strike') group.isStruck = isOn
      else if (name === 'ulnone') group.isUnderlined = false
      else if (/^ul[a-z]*$/.test(name)) group.isUnderlined = isOn
      else if (name === 'v') group.isSkipped = isOn
      else if (name === 'fs' && value !== null) group.size = value > 0 ? value : null
      else if (name === 'cf') group.color = Math.max(0, value ?? 0)
      else if (name === 'field') pendingLink = null
      else if (name === 'fldrslt') group.href = pendingLink
    },
    char(code) {
      if (group.target === 'colors') {
        if (code !== 0x3b) return
        const { red, green, blue } = color
        const hex = (part = 0) => Math.min(255, Math.max(0, part)).toString(16).padStart(2, '0')
        const isSet = red !== undefined || green !== undefined || blue !== undefined
        colors.push(isSet ? `#${hex(red)}${hex(green)}${hex(blue)}` : null)
        color = {}
        return
      }
      const target = sink()
      if (!target) return
      if (toSkip > 0) toSkip -= 1
      else target.char(code)
    },
  })
  if (pieces.length > 0 || marker) endParagraph()

  const pieceHtml = (piece: Piece): string => {
    if (piece === 'break') return '<br>'
    const text = piece.text.done()
    if (!text) return ''
    const { style } = piece
    let html = escapeText(text)
    if (style.isStruck) html = `<s>${html}</s>`
    if (style.isUnderlined) html = `<u>${html}</u>`
    if (style.isItalic) html = `<i>${html}</i>`
    if (style.isBold) html = `<b>${html}</b>`
    const css = [
      style.size === null ? '' : `font-size:${style.size / 2}pt`,
      colors[style.color] ? `color:${colors[style.color]}` : '',
    ].filter(Boolean)
    if (css.length > 0) html = `<span style="${css.join(';')}">${html}</span>`
    if (style.href) html = `<a href="${escapeAttribute(style.href)}">${html}</a>`
    return html
  }
  const rendered = paragraphs.map(({ align: side, list, pieces: parts }) => ({
    side,
    list,
    html: parts.map(pieceHtml).join(''),
  }))
  // Leere Absätze am Rand sagen nichts
  while (rendered.length > 0 && !rendered[0]?.html && !rendered[0]?.list) rendered.shift()
  while (rendered.length > 0 && !rendered.at(-1)?.html && !rendered.at(-1)?.list) rendered.pop()

  const out: string[] = []
  let openList: 'ul' | 'ol' | null = null
  for (const { side, list, html } of rendered) {
    if (openList && openList !== list) out.push(`</${openList}>`)
    if (list && openList !== list) out.push(`<${list}>`)
    openList = list
    if (list) out.push(`<li>${html}</li>`)
    else out.push(`<p${side ? ` style="text-align:${side}"` : ''}>${html || '<br>'}</p>`)
  }
  if (openList) out.push(`</${openList}>`)
  return out.join('')
}
