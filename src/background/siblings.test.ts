import { describe, expect, it, vi } from 'vitest'
import type { LinusAbout } from '../linus-common/about'
import { answerSibling, type Self } from './siblings'

const SEARCH = 'search-addin@lod911'
const VIEWER = 'mail-viewer-addin@lod911'

const ABOUT = { name: 'Linus-Mail-Viewer', version: '0.4.0' } as LinusAbout
const self = (): Self => ({ name: () => 'Linus-Mail-Viewer', about: vi.fn(async () => ABOUT) })

describe('Gespräche mit den anderen Linus-Add-ins, Seite Linus-Mail-Viewer', () => {
  it('hat keine Einstellungen, nennt sich aber: So bekommt er dort eine Gruppe mit «Über»', async () => {
    expect(await answerSibling(self(), { type: 'settings' }, SEARCH)).toEqual({
      name: 'Linus-Mail-Viewer',
      sections: [],
    })
  })

  it('sagt auf die Frage «about», was er unter «Über» von sich sagt', async () => {
    const me = self()
    expect(await answerSibling(me, { type: 'about' }, 'calendar-addin@lod911')).toBe(ABOUT)
    expect(me.about).toHaveBeenCalledTimes(1)
  })

  it('antwortet nicht auf anderes, nicht an Fremde und nicht sich selbst', () => {
    const me = self()
    expect(answerSibling(me, { type: 'setSetting', key: 'a', value: true }, SEARCH)).toBeUndefined()
    expect(answerSibling(me, { type: 'showAttachment' }, SEARCH)).toBeUndefined()
    expect(answerSibling(me, 'settings', SEARCH)).toBeUndefined()
    expect(answerSibling(me, { type: 'settings' }, 'fremd@example.com')).toBeUndefined()
    expect(answerSibling(me, { type: 'about' }, undefined)).toBeUndefined()
    expect(answerSibling(me, { type: 'about' }, VIEWER)).toBeUndefined()
    expect(me.about).not.toHaveBeenCalled()
  })
})
