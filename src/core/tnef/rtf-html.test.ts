import { describe, expect, it } from 'vitest'
import { htmlFromRtf, rtfToHtml } from './rtf-html'

/** Kopf, wie Outlook ihn vor eine in RTF verpackte HTML-Nachricht setzt */
const HEAD =
  '{\\rtf1\\ansi\\ansicpg1252\\fromhtml1 \\fbidis \\deff0{\\fonttbl\r\n{\\f0\\fswiss Arial;}}\r\n' +
  '{\\colortbl\\red0\\green0\\blue0;\\red0\\green0\\blue255;}\r\n' +
  '\\uc1\\pard\\plain\\deftab360 \\f0\\fs24 \r\n'

describe('HTML aus formatiertem Text zurückgewinnen (MS-OXRTFEX)', () => {
  it('liefert nichts, wenn der Text kein verpacktes HTML ist', () => {
    expect(htmlFromRtf('{\\rtf1\\ansi Hallo\\par}')).toBeNull()
    expect(htmlFromRtf('')).toBeNull()
    // Im Text der Nachricht zählt das Wort nicht
    expect(htmlFromRtf('{\\rtf1\\ansi {\\b\\fromhtml1 Hallo}}')).toBeNull()
  })

  it('setzt Marken und Text wieder zusammen und lässt weg, was nur für RTF dasteht', () => {
    const rtf =
      `${HEAD}{\\*\\htmltag19 <html>}{\\*\\htmltag34 <head>}{\\*\\htmltag161 <title>}Titel` +
      '{\\*\\htmltag169 </title>}{\\*\\htmltag41 </head>}\r\n' +
      "{\\*\\htmltag50 <body>}{\\*\\htmltag64 <p>}\\htmlrtf {\\htmlrtf0 Gr\\'fcsse " +
      "{\\*\\htmltag84 <b>}\\htmlrtf {\\b \\htmlrtf0 aus Z\\'fcrich{\\*\\htmltag92 </b>}\\htmlrtf }\\htmlrtf0 " +
      '\\htmlrtf\\par}\\htmlrtf0\r\n' +
      '{\\*\\htmltag72 </p>}{\\*\\htmltag58 </body>}{\\*\\htmltag27 </html>}}'

    expect(htmlFromRtf(rtf)).toBe(
      '<html><head><title>Titel</title></head><body><p>Grüsse <b>aus Zürich</b></p></body></html>',
    )
  })

  it('liest Zeilenwechsel, Tabulatoren und maskierte Zeichen in Marken und Text', () => {
    const rtf =
      `${HEAD}{\\*\\htmltag64 <pre\\par  class="a\\{b\\}">}a\\par b\\tab c \\\\ d` +
      '{\\*\\htmltag72 </pre>}}'

    expect(htmlFromRtf(rtf)).toBe('<pre\r\n class="a{b}">a\r\nb\tc \\ d</pre>')
  })

  it('nimmt das Sonderzeichen aus der Marke und nicht ein zweites Mal aus dem Text', () => {
    const rtf = `${HEAD}A{\\*\\htmltag84 &nbsp;}\\htmlrtf \\'a0\\htmlrtf0 B}`

    expect(htmlFromRtf(rtf)).toBe('A&nbsp;B')
  })

  it('liest Unicode-Zeichen und übergeht ihr Ersatzzeichen', () => {
    const rtf = `${HEAD}Preis: \\u8364?5 \\u-10179?\\u-8704? {\\uc2 \\u228??hnlich}}`

    expect(htmlFromRtf(rtf)).toBe('Preis: €5 😀 ähnlich')
  })

  it('liest Zeichen aus mehreren Bytes im Zeichensatz des Textes', () => {
    const rtf =
      '{\\rtf1\\ansi\\ansicpg932\\fromhtml1 \\deff0{\\fonttbl{\\f0 Arial;}}' +
      "{\\*\\htmltag64 <p>}\\'82\\'a0\\'82\\'a2{\\*\\htmltag72 </p>}}"

    expect(htmlFromRtf(rtf)).toBe('<p>あい</p>')
  })

  it('übergeht Marken für MIME und andere Gruppen, die ein Leser übergehen darf', () => {
    const rtf =
      `${HEAD}{\\*\\mhtmltag84 <img src="cid:alt">}{\\*\\htmltag84 <img src="cid:bild">}` +
      '{\\*\\generator Irgendwas;}{\\pict\\wmetafile8 0102}Text}'

    expect(htmlFromRtf(rtf)).toBe('<img src="cid:bild">Text')
  })

  it('endet bei jedem Inhalt', () => {
    expect(htmlFromRtf('{\\rtf1\\fromhtml1 {\\*\\htmltag1 <p')).toBe('<p')
    expect(htmlFromRtf("{\\rtf1\\fromhtml1 a\\'")).toBe('a')
    expect(htmlFromRtf('{\\rtf1\\fromhtml1 }}}}{{\\')).toBe('')
  })
})

describe('Formatierten Text als einfaches HTML zeigen', () => {
  const rtf = (body: string, tables = '') =>
    `{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fswiss Arial;}}${tables}\\pard ${body}}`

  it('macht aus Absätzen Absätze und behält fett, kursiv, unterstrichen', () => {
    const html = rtfToHtml(
      rtf('Hallo {\\b fett} und {\\i kursiv} und {\\ul unterstrichen}\\par Zweiter Absatz\\par'),
    )

    expect(html).toBe(
      '<p>Hallo <b>fett</b> und <i>kursiv</i> und <u>unterstrichen</u></p><p>Zweiter Absatz</p>',
    )
  })

  it('schaltet Auszeichnungen im Lauf des Absatzes ein und aus', () => {
    expect(rtfToHtml(rtf('\\b fett\\b0  normal \\i\\ul beides\\plain  wieder normal\\par'))).toBe(
      '<p><b>fett</b> normal <i><u>beides</u></i> wieder normal</p>',
    )
    expect(rtfToHtml(rtf('\\ul an\\ulnone  aus {\\strike weg}\\par'))).toBe(
      '<p><u>an</u> aus <s>weg</s></p>',
    )
  })

  it('übernimmt Schriftgrösse und Farbe', () => {
    const colors = '{\\colortbl ;\\red255\\green0\\blue0;\\red0\\green128\\blue64;}'

    expect(
      rtfToHtml(
        rtf('\\fs32\\cf1 Gross und rot\\cf2\\fs20  klein und grün\\cf0  ohne\\par', colors),
      ),
    ).toBe(
      '<p><span style="font-size:16pt;color:#ff0000">Gross und rot</span>' +
        '<span style="font-size:10pt;color:#008040"> klein und grün</span>' +
        '<span style="font-size:10pt"> ohne</span></p>',
    )
  })

  it('macht aus Aufzählungen Listen', () => {
    const bullets =
      "{\\listtext\\pard\\plain\\'b7\\tab}Eins\\par{\\listtext\\pard\\plain\\'b7\\tab}Zwei\\par\\pard Danach\\par"
    const numbers = '{\\pntext 1.\\tab}Erstens\\par{\\pntext 2.\\tab}Zweitens\\par'

    expect(rtfToHtml(rtf(bullets))).toBe('<ul><li>Eins</li><li>Zwei</li></ul><p>Danach</p>')
    expect(rtfToHtml(rtf(numbers))).toBe('<ol><li>Erstens</li><li>Zweitens</li></ol>')
  })

  it('behält Zeilenwechsel, leere Absätze und die Ausrichtung', () => {
    expect(rtfToHtml(rtf('\\qc Mitte\\line unten\\par\\pard\\par Links\\par'))).toBe(
      '<p style="text-align:center">Mitte<br>unten</p><p><br></p><p>Links</p>',
    )
  })

  it('maskiert, was in HTML eine Bedeutung hätte', () => {
    expect(rtfToHtml(rtf('a < b & c > d "e"\\par'))).toBe('<p>a &lt; b &amp; c &gt; d "e"</p>')
    expect(rtfToHtml(rtf('<script>alert(1)</script>\\par'))).toBe(
      '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>',
    )
  })

  it('macht aus einem Feld mit Adresse einen Link, aber nur ins Netz oder an eine Mail-Adresse', () => {
    const field = (url: string) =>
      rtf(`Siehe {\\field{\\*\\fldinst{HYPERLINK "${url}"}}{\\fldrslt{\\ul Seite}}} dort\\par`)

    expect(rtfToHtml(field('https://beispiel.example/a?b=1&c=2'))).toBe(
      '<p>Siehe <a href="https://beispiel.example/a?b=1&amp;c=2"><u>Seite</u></a> dort</p>',
    )
    expect(rtfToHtml(field('javascript:alert(1)'))).toBe('<p>Siehe <u>Seite</u> dort</p>')
  })

  it('liest Umlaute, Unicode und Sonderzeichen', () => {
    expect(rtfToHtml(rtf("Gr\\'fcsse \\u8364?5 \\endash  \\ldblquote x\\rdblquote\\par"))).toBe(
      '<p>Grüsse €5 – “x”</p>',
    )
  })

  it('lässt Bilder, verborgenen Text und Angaben zum Dokument weg', () => {
    expect(
      rtfToHtml(
        rtf(
          '{\\info{\\author Niemand}}A{\\pict\\wmetafile8 0102}{\\v geheim}{\\*\\generator X;}B\\par',
        ),
      ),
    ).toBe('<p>AB</p>')
  })

  it('zeigt auch Text ohne Absatzende und endet bei jedem Inhalt', () => {
    expect(rtfToHtml(rtf('Nur eine Zeile'))).toBe('<p>Nur eine Zeile</p>')
    expect(rtfToHtml('')).toBe('')
    expect(rtfToHtml('}}}{{{\\')).toBe('')
    expect(rtfToHtml("{\\rtf1 a\\'")).toBe('<p>a</p>')
    expect(rtfToHtml('{\\rtf1 \\par\\par}')).toBe('')
  })
})
