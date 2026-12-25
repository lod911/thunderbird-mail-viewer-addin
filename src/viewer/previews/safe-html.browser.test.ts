// Das HTML einer Nachricht, bevor es in den abgeschotteten Rahmen kommt: nichts, was ausgeführt
// wird, und nichts, was aus dem Netz lädt.
import { describe, expect, it } from 'vitest'
import { safeDocument } from './safe-html'

const DATA_IMAGE = 'data:image/png;base64,AAAA'

const clean = (html: string, images = new Map<string, string>()) => {
  const result = safeDocument(html, { images })
  return { ...result, parsed: new DOMParser().parseFromString(result.document, 'text/html') }
}

describe('HTML einer Nachricht entschärfen', () => {
  it('behält Text und Gestaltung', () => {
    const { parsed } = clean(
      '<html><head><title>T</title><style>p { color: red }</style></head>' +
        '<body bgcolor="#ffffee"><p style="font-size:14pt"><b>Guten</b> Tag</p>' +
        '<table><tr><td>Zelle</td></tr></table></body></html>',
    )

    expect(parsed.body.textContent).toBe('Guten TagZelle')
    expect(parsed.querySelector('p')?.getAttribute('style')).toBe('font-size:14pt')
    expect(parsed.body.getAttribute('bgcolor')).toBe('#ffffee')
    expect(parsed.querySelector('b, table td')).not.toBeNull()
    expect(
      [...parsed.querySelectorAll('style')].some((s) => s.textContent?.includes('color: red')),
    ).toBe(true)
  })

  it('entfernt alles, was ausgeführt wird oder anderes einbettet', () => {
    const { parsed } = clean(
      '<script>alert(1)</script><p onclick="alert(2)" onmouseover="x()">Text</p>' +
        '<iframe src="https://beispiel.example/"></iframe><object data="x"></object><embed src="x">' +
        '<link rel="stylesheet" href="https://beispiel.example/a.css"><base href="https://beispiel.example/">' +
        '<meta http-equiv="refresh" content="0;url=https://beispiel.example/">' +
        '<svg><image href="https://beispiel.example/a.png"/></svg>' +
        '<form action="https://beispiel.example/send"><input formaction="https://beispiel.example/x"></form>',
    )

    expect(
      parsed.querySelector(
        'script, iframe, object, embed, link, base, svg, meta[http-equiv="refresh"]',
      ),
    ).toBeNull()
    expect(parsed.querySelector('p')?.attributes).toHaveLength(0)
    expect(parsed.querySelector('form')?.hasAttribute('action')).toBe(false)
    expect(parsed.querySelector('input')?.hasAttribute('formaction')).toBe(false)
    expect(parsed.body.textContent).toContain('Text')
  })

  it('lädt keine Bilder aus dem Netz und zählt sie', () => {
    const { parsed, blockedImages } = clean(
      '<img src="https://beispiel.example/a.png" alt="A"><img src="//beispiel.example/b.png">' +
        '<img src="http://beispiel.example/c.png" srcset="https://beispiel.example/d.png 2x">' +
        `<img id="ok" src="${DATA_IMAGE}"><table background="https://beispiel.example/e.png"></table>`,
    )

    expect(blockedImages).toBe(3)
    expect([...parsed.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([
      null,
      null,
      null,
      DATA_IMAGE,
    ])
    expect(parsed.querySelector('[srcset], [background]')).toBeNull()
    expect(parsed.querySelector('img')?.alt).toBe('A')
  })

  it('setzt für Bilder der Nachricht die mitgeschickte Datei ein', () => {
    const images = new Map([['logo@beispiel.example', DATA_IMAGE]])
    const { parsed, blockedImages } = clean(
      '<img src="cid:logo@beispiel.example"><img src="CID:Logo@Beispiel.example">' +
        '<img src="cid:fehlt@beispiel.example">',
      images,
    )

    expect([...parsed.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([
      DATA_IMAGE,
      DATA_IMAGE,
      null,
    ])
    expect(blockedImages).toBe(0)
  })

  it('lässt Links ins Netz und an Mail-Adressen stehen, andere nicht', () => {
    const { parsed } = clean(
      '<a href="https://beispiel.example/x" target="_top" ping="https://beispiel.example/p">a</a>' +
        '<a href="mailto:anna@beispiel.example">b</a><a href="javascript:alert(1)">c</a>' +
        '<a href=" JavaScript:alert(1)">d</a><a href="file:///etc/passwd">e</a><a href="#unten">f</a>',
    )

    expect([...parsed.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      'https://beispiel.example/x',
      'mailto:anna@beispiel.example',
      null,
      null,
      null,
      '#unten',
    ])
    expect(parsed.querySelector('[target], [ping]')).toBeNull()
  })

  it('nimmt aus der Gestaltung, was aus dem Netz lädt', () => {
    const { parsed } = clean(
      '<style>@import url("https://beispiel.example/a.css"); ' +
        '@font-face { font-family: X; src: url(https://beispiel.example/x.woff) } ' +
        'p { color: blue; background: url( "https://beispiel.example/b.png" ) }</style>' +
        '<p style="color:red;background-image:url(https://beispiel.example/c.png)">Text</p>',
    )
    const css = [...parsed.querySelectorAll('style')].map((s) => s.textContent).join('\n')

    expect(css).not.toContain('beispiel.example')
    expect(css).not.toContain('@import')
    expect(css).toContain('color: blue')
    expect(parsed.querySelector('p')?.getAttribute('style')).not.toContain('beispiel.example')
    expect(parsed.querySelector('p')?.getAttribute('style')).toContain('color:red')
  })

  it('stellt dem Dokument Regeln voran, die Skripte und das Netz verbieten', () => {
    const { parsed, document: html } = clean('<p>Text</p>')
    const policy = parsed.head.querySelector('meta[http-equiv="Content-Security-Policy"]')

    expect(html.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(policy?.getAttribute('content')).toBe(
      "default-src 'none'; img-src data:; style-src 'unsafe-inline'",
    )
    // Vor allem anderen, damit sie für alles gilt, was folgt
    expect(parsed.head.firstElementChild?.getAttribute('charset')).toBe('utf-8')
    expect(parsed.head.children[1]).toBe(policy)
  })

  it('endet bei jedem Inhalt', () => {
    expect(clean('').parsed.body.textContent).toBe('')
    expect(clean('<p>offen <b>fett').parsed.body.textContent).toBe('offen fett')
    expect(clean('nur Text & mehr').parsed.body.textContent).toBe('nur Text & mehr')
  })
})
