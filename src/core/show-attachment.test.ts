import { describe, expect, it } from 'vitest'
import { parseShowAttachment } from './show-attachment'

const SEARCH = 'search-addin@lod911'
const ask = {
  type: 'showAttachment',
  folderId: 'account1://Projekte/2026',
  headerMessageId: 'offerte-1@reisewerk.example',
  partName: '1.2',
  name: 'Offerte.pdf',
}

describe('parseShowAttachment: ein anderes Linus-Add-in bittet, einen Anhang zu zeigen', () => {
  it('zerlegt die Frage in Konto, Pfad, Mail, Teil und Dateiname', () => {
    expect(parseShowAttachment(ask, SEARCH)).toEqual({
      accountId: 'account1',
      path: '/Projekte/2026',
      headerMessageId: 'offerte-1@reisewerk.example',
      partName: '1.2',
      name: 'Offerte.pdf',
    })
  })

  it('antwortet jedem Linus-Add-in, aber keinem fremden und nicht sich selbst', () => {
    for (const id of ['mail-addin@lod911', 'calendar-addin@lod911', SEARCH]) {
      expect(parseShowAttachment(ask, id)).not.toBeNull()
    }
    expect(parseShowAttachment(ask, 'fremd@example.org')).toBeNull()
    expect(parseShowAttachment(ask, 'mail-viewer-addin@lod911')).toBeNull()
    expect(parseShowAttachment(ask, undefined)).toBeNull()
  })

  it('gilt nur für diese Frage', () => {
    expect(parseShowAttachment({ ...ask, type: 'settings' }, SEARCH)).toBeNull()
    expect(parseShowAttachment('showAttachment', SEARCH)).toBeNull()
    expect(parseShowAttachment(null, SEARCH)).toBeNull()
  })

  it.each([
    ['ohne Ordner', { folderId: '' }],
    ['Ordner ohne Konto', { folderId: '/Projekte' }],
    ['Ordner in fremder Form', { folderId: 'mailbox://nobody@Local/Projekte' }],
    ['ohne Mail', { headerMessageId: '' }],
    ['Mail als Zahl', { headerMessageId: 42 }],
    ['überlange Mail-Kennung', { headerMessageId: 'x'.repeat(1000) }],
    ['Teil in fremder Form', { partName: '1.2; rm' }],
    ['ohne Teil', { partName: undefined }],
  ])('weist Unbrauchbares ab: %s', (_label, change) => {
    expect(parseShowAttachment({ ...ask, ...change }, SEARCH)).toBeNull()
  })

  it('ein fehlender Dateiname ist erlaubt; ob sich der Anhang zeigen lässt, entscheidet dann der Viewer', () => {
    const { name: _name, ...withoutName } = ask
    expect(parseShowAttachment(withoutName, SEARCH)?.name).toBe('')
    expect(parseShowAttachment({ ...ask, name: 7 }, SEARCH)?.name).toBe('')
  })
})
