import { afterEach, describe, expect, it, vi } from 'vitest'
import { LINUS_CALENDAR_ID, LINUS_MAIL_ID, LINUS_VIEWER_ID } from '../linus-common/addons'
import { closeTab, hideAddressBar, siblingAccess } from './settings-page'

afterEach(() => vi.unstubAllGlobals())

const SECTIONS = [
  {
    id: 'general',
    title: 'Allgemein',
    fields: [{ key: 'sound', label: 'Ton', kind: 'check', value: true }],
  },
]

function stubMessenger(answer: (id: string, message: unknown) => Promise<unknown>) {
  const sendMessage = vi.fn(answer)
  const removed: number[] = []
  let current: { id?: number } | undefined = { id: 5 }
  vi.stubGlobal('messenger', {
    runtime: { sendMessage },
    tabs: {
      getCurrent: async () => current,
      remove: async (id: number) => void removed.push(id),
    },
  })
  return {
    sendMessage,
    removed,
    leaveTab: () => {
      current = undefined
    },
  }
}

describe('Die Seite «Einstellungen» fragt die anderen Linus-Add-ins', () => {
  it('nach ihren Einstellungen', async () => {
    const { sendMessage } = stubMessenger(async () => ({
      name: 'Linus-Kalender',
      sections: SECTIONS,
    }))
    expect(await siblingAccess().settings(LINUS_CALENDAR_ID)).toEqual({
      addonId: LINUS_CALENDAR_ID,
      name: 'Linus-Kalender',
      sections: SECTIONS,
    })
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith(LINUS_CALENDAR_ID, { type: 'settings' })
  })

  it('gibt eine Änderung weiter und nimmt den Stand danach', async () => {
    const { sendMessage } = stubMessenger(async () => ({
      name: 'Linus-Kalender',
      sections: SECTIONS,
      changed: true,
    }))
    const after = await siblingAccess().setSetting(LINUS_CALENDAR_ID, 'sound', false)
    expect(after?.sections).toEqual(SECTIONS)
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith(LINUS_CALENDAR_ID, {
      type: 'setSetting',
      key: 'sound',
      value: false,
    })
  })

  it('nach dem, was unter «Über» steht', async () => {
    const { sendMessage } = stubMessenger(async () => ({
      name: 'Linus-Kalender',
      version: '1.8.0',
      copyright: 'Copyright (C) 2026 Li.O.',
      changelog: [],
    }))
    const about = await siblingAccess().about?.(LINUS_CALENDAR_ID)
    expect(about).toMatchObject({ name: 'Linus-Kalender', version: '1.8.0' })
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith(LINUS_CALENDAR_ID, { type: 'about' })
  })

  it('Linus-Mail nach den Quick Actions, und gibt eine Änderung dorthin', async () => {
    const state = { accounts: [], actions: [] }
    const { sendMessage } = stubMessenger(async (_id, message) =>
      (message as { type: string }).type === 'quickActions' ? state : { state, problem: 'gone' },
    )
    const { quickActions } = siblingAccess()
    const change = { kind: 'remove', id: 'a-1' } as const
    expect(await quickActions?.load()).toEqual(state)
    expect(await quickActions?.change(change)).toEqual({ state, problem: 'gone' })
    expect(sendMessage.mock.calls).toEqual([
      [LINUS_MAIL_ID, { type: 'quickActions' }],
      [LINUS_MAIL_ID, { type: 'changeQuickActions', change }],
    ])
  })

  it('fragt weder Fremde noch sich selbst', async () => {
    const { sendMessage } = stubMessenger(async () => ({ name: 'Fremd', sections: SECTIONS }))
    const access = siblingAccess()
    expect(await access.settings('fremd@beispiel.example')).toBeNull()
    expect(await access.settings(LINUS_VIEWER_ID)).toBeNull()
    expect(await access.setSetting('fremd@beispiel.example', 'sound', true)).toBeNull()
    expect(await access.about?.('fremd@beispiel.example')).toBeNull()
    expect(sendMessage).not.toHaveBeenCalled()
  })

  it('kommt damit zurecht, dass ein Add-in fehlt oder Unsinn antwortet', async () => {
    stubMessenger(async () => {
      throw new Error('Could not establish connection')
    })
    expect(await siblingAccess().settings(LINUS_CALENDAR_ID)).toBeNull()
    expect(await siblingAccess().about?.(LINUS_CALENDAR_ID)).toBeNull()
    expect(await siblingAccess().quickActions?.load()).toBeNull()
    stubMessenger(async () => 'Unsinn')
    expect(await siblingAccess().settings(LINUS_CALENDAR_ID)).toBeNull()
  })
})

describe('Die Seite blendet die Adresszeile über sich aus', () => {
  it('über das Experiment des Viewers', async () => {
    const hide = vi.fn(async () => true)
    vi.stubGlobal('messenger', { viewerHook: { hideAddressBar: hide } })
    expect(await hideAddressBar()).toBe(true)
    expect(hide).toHaveBeenCalledTimes(1)
  })

  it('und kommt ohne das Experiment zurecht', async () => {
    vi.stubGlobal('messenger', {})
    expect(await hideAddressBar()).toBe(false)
  })
})

describe('Die Seite schliesst ihren Tab', () => {
  it('den Tab, in dem sie steht', async () => {
    const { removed } = stubMessenger(async () => null)
    await closeTab()
    expect(removed).toEqual([5])
  })

  it('nichts, wenn sie in keinem Tab steht', async () => {
    const { removed, leaveTab } = stubMessenger(async () => null)
    leaveTab()
    await closeTab()
    expect(removed).toEqual([])
  })
})
