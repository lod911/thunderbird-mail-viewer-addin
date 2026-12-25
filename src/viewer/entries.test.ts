import { describe, expect, it } from 'vitest'
import { text } from '../../tests/support/files'
import { fileAttachment, winmail } from '../../tests/support/tnef'
import type { MailAttachment, ViewerServices } from '../platform/services'
import { mailEntries } from './entries'

function servicesWith(files: File[], failing: string[] = []): ViewerServices {
  const list: MailAttachment[] = files.map((file, index) => ({
    partName: `1.${index + 2}`,
    name: file.name,
    contentType: file.type,
    size: file.size,
  }))
  return {
    attachments: async () => list,
    file: async ({ partName, name }) => {
      const found = files[list.findIndex((each) => each.partName === partName)]
      if (!found || failing.includes(name)) throw new Error('Anhang fehlt')
      return found
    },
    close: () => undefined,
    openLink: () => undefined,
  }
}

const tnef = (bytes: Uint8Array, name = 'winmail.dat') =>
  new File([bytes as BlobPart], name, { type: 'application/ms-tnef' })

describe('Zeilen der Liste', () => {
  it('führt jeden Anhang der Mail als Zeile', async () => {
    const entries = await mailEntries(
      servicesWith([
        new File(['abc'], 'Notiz.txt', { type: 'text/plain' }),
        new File(['PK'], 'a.zip'),
      ]),
    )

    expect(entries.map(({ key, name, size, depth }) => ({ key, name, size, depth }))).toEqual([
      { key: '1.2', name: 'Notiz.txt', size: 3, depth: 0 },
      { key: '1.3', name: 'a.zip', size: 2, depth: 0 },
    ])
    expect(await (await entries[0]?.load())?.text()).toBe('abc')
  })

  it('stellt die Dateien aus winmail.dat eingerückt unter dieses', async () => {
    const packed = winmail({
      files: [
        fileAttachment('Bericht.txt', { data: text('Der Bericht'), mimeType: 'text/plain' }),
        fileAttachment('logo.png', { data: Uint8Array.of(1, 2), hidden: true }),
      ],
    })
    const entries = await mailEntries(
      servicesWith([new File(['x'], 'Vorher.txt'), tnef(packed), new File(['y'], 'Nachher.txt')]),
    )

    expect(entries.map(({ key, name, size, depth }) => ({ key, name, size, depth }))).toEqual([
      { key: '1.2', name: 'Vorher.txt', size: 1, depth: 0 },
      { key: '1.3', name: 'winmail.dat', size: packed.length, depth: 0 },
      { key: '1.3#1', name: 'Bericht.txt', size: 11, depth: 1 },
      { key: '1.3#2', name: 'logo.png', size: 2, depth: 1 },
      { key: '1.4', name: 'Nachher.txt', size: 1, depth: 0 },
    ])
    const inner = await entries[2]?.load()
    expect(inner?.name).toBe('Bericht.txt')
    expect(inner?.type).toBe('text/plain')
    expect(await inner?.text()).toBe('Der Bericht')
  })

  it('zeigt nur die Datei selbst, wenn sie sich nicht als winmail.dat lesen lässt', async () => {
    const broken = await mailEntries(servicesWith([tnef(text('kein TNEF'))]))
    const unreadable = await mailEntries(servicesWith([tnef(winmail({}))], ['winmail.dat']))

    expect(broken.map(({ name }) => name)).toEqual(['winmail.dat'])
    expect(unreadable.map(({ name }) => name)).toEqual(['winmail.dat'])
  })
})
