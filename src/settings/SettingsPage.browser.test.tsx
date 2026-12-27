// Der Tab, den der Schraubenschlüssel in Thunderbirds Add-on-Verwaltung öffnet. Der Viewer hat
// keine Einstellungen; der Dialog zeigt sein «Über» und die Gruppen der anderen Linus-Add-ins.
import { render } from 'preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LinusAbout } from '../linus-common/about'
import { LINUS_CALENDAR_ID } from '../linus-common/addons'
import type { SiblingAccess } from '../linus-common/SettingsDialog'
import { SettingsPage } from './SettingsPage'

const ABOUT: LinusAbout = {
  name: 'Linus-Mail-Viewer',
  version: '9.8.7',
  copyright: 'Copyright (C) 2026 Li.O.',
  repository: 'https://github.com/lod911/thunderbird-mail-viewer-addin',
  licenseNote: 'Freie Software.',
  notice: 'NOTICE des Viewers',
  license: 'LICENSE-Text',
  changelog: [{ version: '9.8.7', date: '2026-12-27', changes: ['Neu: Einstellungs-Tab'] }],
  newer: [],
  libraries: { bundled: [], tools: [] },
}

let host: HTMLElement
const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))
const settled = async () => {
  await frame()
  await frame()
  await frame()
}
const $ = <T extends HTMLElement>(selector: string) => host.querySelector<T>(selector)
const $$ = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)]

async function show() {
  const siblings: SiblingAccess = {
    settings: async (addonId) =>
      addonId === LINUS_CALENDAR_ID
        ? {
            addonId,
            name: 'Linus-Kalender',
            sections: [{ id: 'general', title: 'Allgemein', fields: [] }],
          }
        : null,
    setSetting: async () => null,
    about: async () => null,
  }
  const onClose = vi.fn()
  const openLink = vi.fn()
  render(
    <SettingsPage
      name="Linus-Mail-Viewer"
      about={async () => ABOUT}
      siblings={siblings}
      openLink={openLink}
      onClose={onClose}
    />,
    host,
  )
  await settled()
  return { onClose, openLink }
}

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => {
  render(null, host)
  host.remove()
})

describe('Tab «Einstellungen» (Schraubenschlüssel der Add-on-Verwaltung)', () => {
  it('zeigt nur den Dialog, mit Linus-Mail-Viewer zuoberst und den anderen darunter', async () => {
    await show()
    expect($$('[role="dialog"]')).toHaveLength(1)
    expect($('.lsd')?.classList.contains('page')).toBe(true)
    expect($$('.setn .grp').map((each) => each.textContent)).toEqual([
      'Linus-Mail-Viewer',
      'Linus-Kalender',
    ])
  })

  it('öffnet mit «Über» des Viewers: Einstellungen hat er keine', async () => {
    await show()
    expect($('.setn [role="tab"][aria-selected="true"]')?.id).toBe('settings-tab-about')
    expect($('.abt [role="tabpanel"] h3')?.textContent).toBe('Linus-Mail-Viewer')
    expect($('.abt .ver')?.textContent).toBe('Version 9.8.7')
  })

  it('schliesst den Tab mit «Schliessen», nicht mit einem Klick daneben', async () => {
    const { onClose } = await show()
    $('.lsd')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(onClose).not.toHaveBeenCalled()
    $<HTMLButtonElement>('.setd .shead .ib')?.click()
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
