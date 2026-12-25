import { describe, expect, it } from 'vitest'
import { PREVIEW_EXTENSIONS, previewKind } from '../core/attachments/preview-kind'
import source from './viewer-hook.js?raw'

// Das Experiment kann keine Module laden und führt darum seine eigene Liste. Hier wird der
// Abschnitt zwischen den Marken ausgeführt und mit `previewKind` verglichen.
const block = /\/\/ <viewable>[^\n]*\n([\s\S]*?)\/\/ <\/viewable>/.exec(source)?.[1] ?? ''
const { isViewable, VIEWABLE_EXTENSIONS } = new Function(
  `${block}; return { isViewable, VIEWABLE_EXTENSIONS }`,
)() as { isViewable(name: string, type: string): boolean; VIEWABLE_EXTENSIONS: Set<string> }

describe('Was das Experiment abfängt', () => {
  it('kennt dieselben Endungen wie die Vorschau', () => {
    expect([...VIEWABLE_EXTENSIONS].toSorted()).toEqual([...PREVIEW_EXTENSIONS].toSorted())
  })

  it.each([
    ['Plan.PDF', 'application/octet-stream'],
    ['bild.jpeg', ''],
    ['brief.docx', ''],
    ['seite.html', 'text/html'],
    ['programm.exe', 'application/pdf'],
    ['ohne-endung', 'application/pdf'],
    ['ohne-endung', 'APPLICATION/PDF; name="x"'],
    ['ohne-endung', 'image/svg+xml'],
    ['ohne-endung', 'image/tiff'],
    ['ohne-endung', 'text/plain; charset=utf-8'],
    ['ohne-endung', 'text/html'],
    ['ohne-endung', 'text/csv'],
    ['ohne-endung', 'text/calendar'],
    ['ohne-endung', 'text/vcard'],
    ['ohne-endung', 'text/x-vcard'],
    ['ohne-endung', 'message/rfc822'],
    ['ohne-endung', 'application/zip'],
    ['ohne-endung', 'application/x-zip-compressed'],
    ['ohne-endung', 'application/octet-stream'],
    ['ohne-endung', ''],
    ['Weitergeleitete Mail', 'message/rfc822'],
    ['winmail.dat', 'application/ms-tnef'],
    ['Winmail.DAT', ''],
    ['ATT00001.dat', 'application/ms-tnef'],
    ['ATT00001.dat', 'application/vnd.ms-tnef; name="x"'],
    ['daten.dat', 'application/octet-stream'],
    ['mein-winmail.dat', ''],
    ['setup.exe', 'application/ms-tnef'],
    ['ohne-endung', 'application/ms-tnef'],
    ['ohne-endung', 'application/vnd.ms-tnef'],
  ])('%s (%s) wie die Vorschau', (name, type) => {
    expect(isViewable(name, type)).toBe(previewKind(name, type) !== null)
  })
})
