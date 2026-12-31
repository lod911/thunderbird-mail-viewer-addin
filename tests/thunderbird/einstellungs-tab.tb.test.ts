// Der Schraubenschlüssel in Thunderbirds Add-on-Verwaltung öffnet einen eigenen Tab, der nur den
// Dialog «Einstellungen» zeigt (`options_ui`). Der Test nimmt denselben Weg wie die
// Add-on-Verwaltung: die Seite aus den Angaben des Add-ons, als Tab des Hauptfensters.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type RunningThunderbird, startThunderbird } from './thunderbird'
import { ViewerClient } from './viewer-client'

const VIEWER_ID = 'mail-viewer-addin@lod911'
const VERSION = JSON.parse(fs.readFileSync('package.json', 'utf8')).version as string
const MAIL_DIST = process.env.LINUS_MAIL_DIST ?? ''
const hasLinusMail = MAIL_DIST !== '' && fs.existsSync(path.join(MAIL_DIST, 'manifest.json'))

let thunderbird: RunningThunderbird
let client: ViewerClient

/** Adresse der Seite im gezeigten Tab; `tabmail()` stellt der Client jedem Skript voran */
const currentUrl = () =>
  client.chrome<string>(`return tabmail().currentTabInfo.browser?.currentURI?.spec ?? '';`)
const isSettingsTab = async () => (await currentUrl()).endsWith('/settings/settings.html')

/**
 * Skript in der Seite des gezeigten Tabs. Sie läuft in einem eigenen Prozess; hinein führt nur
 * ein Frame-Skript. `content` ist das Fenster der Seite.
 */
const inTab = <T>(body: string) =>
  client.chrome<T>(
    `const [body] = arguments;
     const mm = tabmail().currentTabInfo.browser.messageManager;
     const topic = 'test:' + Math.random().toString(36).slice(2);
     const result = await new Promise((resolve) => {
       const timer = mainWindow().setTimeout(() => resolve({ ok: false, error: 'keine Antwort' }), 10000);
       mm.addMessageListener(topic, function listener(message) {
         mm.removeMessageListener(topic, listener);
         mainWindow().clearTimeout(timer);
         resolve(message.data);
       });
       const code = '(async () => {' + body + '})().then('
         + '(value) => sendAsyncMessage(' + JSON.stringify(topic) + ', { ok: true, value: JSON.stringify(value ?? null) }),'
         + '(error) => sendAsyncMessage(' + JSON.stringify(topic) + ', { ok: false, error: String(error && error.message || error) }))';
       mm.loadFrameScript('data:,' + encodeURIComponent(code), false);
     });
     if (!result.ok) throw new Error('Fehler in der Seite: ' + result.error);
     return JSON.parse(result.value);`,
    [body],
  )
const texts = (selector: string) =>
  inTab<string[]>(
    `return [...content.document.querySelectorAll(${JSON.stringify(selector)})].map((each) => each.textContent);`,
  )
const click = (selector: string) =>
  inTab<boolean>(
    `const found = content.document.querySelector(${JSON.stringify(selector)});
     found?.click();
     return Boolean(found);`,
  )

async function openSettings(): Promise<void> {
  await client.chrome(
    `const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
     const addon = await AddonManager.getAddonByID(arguments[0]);
     const { extension } = WebExtensionPolicy.getByID(arguments[0]);
     mainWindow().switchToTabHavingURI(addon.optionsURL, true, {
       triggeringPrincipal: extension.principal,
     });`,
    [VIEWER_ID],
  )
  await client.waitFor('Tab «Einstellungen»', isSettingsTab)
  await client.waitFor('Dialog', async () =>
    (await texts('.lsd.page .setd h2')).includes('Einstellungen'),
  )
}

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new ViewerClient(thunderbird)
})

afterAll(async () => {
  await thunderbird?.stop()
})

describe('Tab «Einstellungen» über den Schraubenschlüssel', () => {
  it('die Add-on-Verwaltung kennt die Seite als eigenen Tab', async () => {
    const options = await client.chrome<{ url: string; inTab: boolean }>(
      `const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
       const addon = await AddonManager.getAddonByID(arguments[0]);
       return { url: addon.optionsURL, inTab: addon.optionsType === AddonManager.OPTIONS_TYPE_TAB };`,
      [VIEWER_ID],
    )
    expect(options.url).toMatch(/\/settings\/settings\.html$/)
    expect(options.inTab).toBe(true)
  })

  it('öffnet nur den Dialog, mit Linus-Mail-Viewer und seinem «Über»', async () => {
    await openSettings()

    expect(await texts('.setd .setn .grp')).toEqual(['Linus-Mail-Viewer'])
    expect(await texts('.setd .setn [role="tab"]')).toEqual(['Über'])
    const shown = await client.waitFor('«Über» des Viewers', async () => {
      const [panel = ''] = await texts('.setd .abt .apan')
      return panel.includes('Based on Linus-Mail-Viewer') ? panel : null
    })
    expect(shown).toContain(`Version ${VERSION}`)
    expect(shown).toContain('Copyright (C) 2026 Li.O.')
    // Über dem Dialog steht keine Zeile mit der Adresse moz-extension://…
    const isBarShown = await client.waitFor('Adresszeile ausgeblendet', async () => {
      const shown = await client.chrome<boolean>(
        `const toolbox = tabmail().currentTabInfo.browser
           .closest('.contentTabInstance')?.querySelector('.contentTabToolbox');
         return Boolean(toolbox) && toolbox.getBoundingClientRect().height > 0;`,
      )
      return shown ? null : 'weg'
    })
    expect(isBarShown).toBe('weg')
    await client.screenshot('einstellungs-tab.png')
  })

  it('zeigt den Change-Log; ob es Neueres gibt, fragt der Viewer selbst', async () => {
    await click('.setd #about-tab-changelog')
    const panel = await client.waitFor('Change-Log', async () => {
      const [text = ''] = await texts('.setd .abt .apan')
      return text.includes(`Installiert: Version ${VERSION}`) ? text : null
    })
    expect(panel).toContain(VERSION)
    // Ob GitHub erreichbar ist, hängt vom Rechner ab; eine der drei Auskünfte steht da
    const note = await client.waitFor('Auskunft zur neuesten Version', async () => {
      const [text] = await texts('.setd .abt [role="status"]')
      return text && !text.startsWith('Sucht') ? text : null
    })
    expect(note).toMatch(/neueste Version|nicht feststellen|steht bereit/)
  })

  it('schliesst den Tab mit «Schliessen»', async () => {
    await click('.setd .shead .ib')
    await client.waitFor('Tab zu', async () => !(await isSettingsTab()))
  })
})

// Läuft nur, wenn LINUS_MAIL_DIST auf einen Build von Linus-Mail zeigt (dessen Ordner `dist`)
describe.skipIf(!hasLinusMail)('Mit Linus-Mail daneben', () => {
  it('stehen dessen Quick Actions neben «Linus-Editor», je Konto eine Liste', async () => {
    await client.chrome(
      `const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
       const dir = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile);
       dir.initWithPath(arguments[0]);
       await AddonManager.installTemporaryAddon(dir);`,
      [MAIL_DIST],
    )
    await openSettings()
    await client.waitFor('Gruppe von Linus-Mail', async () =>
      (await texts('.setd .setn .grp')).includes('Linus-Mail'),
    )
    expect(await texts('.setd .setn .subgrp')).toEqual(['Linus-Editor'])
    await click('#settings-tab-editor-quick-actions')
    const lists = await client.waitFor('Listen der Konten', async () => {
      const found = await texts('.qas .qacc .none')
      return found.length > 0 ? found : null
    })
    expect(new Set(lists)).toEqual(new Set(['Noch keine Quick Action']))
  })
})
