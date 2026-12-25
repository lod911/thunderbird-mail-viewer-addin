import { describe, expect, it } from 'vitest'
import {
  ATT,
  fileAttachment,
  PT,
  packedRtf,
  prop,
  tnefFile,
  winmail,
} from '../../../tests/support/tnef'
import { tnefFile as writeTnef } from '../../../tests/support/tnef-write'
import { type TnefMessage, tnefMessage } from './message'
import { readTnef } from './tnef'

const read = (bytes: Uint8Array): TnefMessage => {
  const file = readTnef(bytes)
  if (!file) throw new Error('kein winmail.dat')
  return tnefMessage(file)
}

const FROM_HTML =
  '{\\rtf1\\ansi\\ansicpg1252\\fromhtml1 \\deff0{\\fonttbl{\\f0 Arial;}}' +
  '{\\*\\htmltag64 <p>}Guten Tag{\\*\\htmltag72 </p>}}'

describe('Die Nachricht in winmail.dat', () => {
  it('gewinnt das HTML des Absenders aus dem formatierten Text zurück', () => {
    expect(read(winmail({ rtf: FROM_HTML })).body).toEqual({
      kind: 'html',
      origin: 'html',
      html: '<p>Guten Tag</p>',
    })
  })

  it('setzt formatierten Text ohne HTML in einfaches HTML um', () => {
    const rtf = '{\\rtf1\\ansi\\pard Guten {\\b Tag}\\par}'

    expect(read(winmail({ rtf })).body).toEqual({
      kind: 'html',
      origin: 'rtf',
      html: '<p>Guten <b>Tag</b></p>',
    })
  })

  it('liest formatierten Text, der aus reinem Text entstand, als Text', () => {
    const rtf = '{\\rtf1\\ansi\\fromtext \\pard Guten Tag\\par Bis bald\\par}'

    expect(read(winmail({ rtf })).body).toEqual({ kind: 'text', text: 'Guten Tag\nBis bald' })
  })

  it('nimmt sonst das HTML, das als eigene Angabe dasteht, im genannten Zeichensatz', () => {
    const html = new TextEncoder().encode('<p>Grüsse</p>')
    const message = read(
      winmail({ props: [prop(PT.binary, 0x1013, html), prop(PT.long, 0x3fde, 65001)] }),
    )

    expect(message.body).toEqual({ kind: 'html', origin: 'html', html: '<p>Grüsse</p>' })
  })

  it('nimmt sonst den reinen Text, als Angabe oder als Zeile der Datei', () => {
    expect(read(winmail({ props: [prop(PT.unicode, 0x1000, 'Nur Text')] })).body).toEqual({
      kind: 'text',
      text: 'Nur Text',
    })
    expect(read(tnefFile({ extra: [{ id: ATT.body, data: [0x48, 0x69, 0] }] })).body).toEqual({
      kind: 'text',
      text: 'Hi',
    })
  })

  it('weicht auf den reinen Text aus, wenn der formatierte Text nichts hergibt', () => {
    const broken = prop(PT.binary, 0x1009, packedRtf('{\\rtf1 }').slice(0, 20))

    expect(read(winmail({ props: [broken, prop(PT.unicode, 0x1000, 'Ersatz')] })).body).toEqual({
      kind: 'text',
      text: 'Ersatz',
    })
    expect(read(winmail({ rtf: '{\\rtf1\\ansi }' })).body).toBeNull()
  })

  it('meldet keinen Text, wenn die Datei keinen enthält', () => {
    expect(read(winmail({})).body).toBeNull()
  })

  it('nennt Betreff, Absender und Zeit, wo die Datei sie führt', () => {
    const sent = new Date(Date.UTC(2027, 3, 13, 8, 30))
    const message = read(
      winmail({
        subject: 'Offerte',
        props: [
          prop(PT.unicode, 0x0c1a, 'Anna Beispiel'),
          prop(PT.unicode, 0x0c1f, 'anna@beispiel.example'),
          prop(PT.time, 0x0039, sent),
        ],
      }),
    )

    expect(message).toMatchObject({
      subject: 'Offerte',
      from: 'Anna Beispiel <anna@beispiel.example>',
      date: sent.getTime(),
    })
    expect(read(tnefFile({}))).toMatchObject({ subject: '', from: '', date: null })
  })
})

describe('Die Dateien in winmail.dat', () => {
  it('führt jede Datei mit Name, Inhalt, Typ und Kennung', () => {
    const message = read(
      winmail({
        files: [
          fileAttachment('Bericht.pdf', {
            data: Uint8Array.of(1, 2, 3),
            mimeType: 'application/pdf',
          }),
          fileAttachment('logo.png', {
            data: Uint8Array.of(9, 8),
            hidden: true,
            contentId: 'logo@beispiel.example',
          }),
        ],
      }),
    )

    expect(message.files).toEqual([
      {
        name: 'Bericht.pdf',
        data: Uint8Array.of(1, 2, 3),
        contentType: 'application/pdf',
        contentId: null,
        isInline: false,
      },
      {
        name: 'logo.png',
        data: Uint8Array.of(9, 8),
        contentType: '',
        contentId: 'logo@beispiel.example',
        isInline: true,
      },
    ])
  })

  it('nimmt den kurzen Namen, den Titel oder eine Nummer, wo der lange Name fehlt', () => {
    const message = read(
      winmail({
        files: [
          fileAttachment('', { short: 'KURZ~1.TXT' }),
          fileAttachment('', { display: 'Anzeige.txt' }),
          fileAttachment(''),
          fileAttachment('  '),
        ],
      }),
    )

    expect(message.files.map(({ name }) => name)).toEqual([
      'KURZ~1.TXT',
      'Anzeige.txt',
      'Datei 3',
      'Datei 4',
    ])
  })

  it('lässt weg, was keinen Inhalt hat', () => {
    const message = read(
      tnefFile({ extra: [{ level: 2, id: ATT.attachRendData, data: new Uint8Array(14) }] }),
    )

    expect(message.files).toEqual([])
  })

  it('führt eine eingebettete Nachricht als winmail.dat, das sich wieder lesen lässt', () => {
    const message = read(
      writeTnef({
        messageClass: 'IPM.Note',
        embedded: [
          {
            title: 'Weitergeleitet',
            message: { messageClass: 'IPM.Note', props: [prop(PT.unicode, 0x0037, 'Innen')] },
          },
        ],
      }),
    )

    expect(message.files).toHaveLength(1)
    const [inner] = message.files
    expect(inner).toMatchObject({ name: 'Weitergeleitet', contentType: 'application/ms-tnef' })
    expect(read(inner?.data ?? new Uint8Array(0)).subject).toBe('Innen')
  })
})
