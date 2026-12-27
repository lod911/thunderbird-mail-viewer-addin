// Was die Seite «Einstellungen» von Thunderbird braucht: die Fragen an die anderen Linus-Add-ins
// (deren Einstellungen und «Über») und das Schliessen ihres Tabs. Gespeichert wird hier nichts:
// Der Viewer hat keine Einstellungen, die der anderen liegen bei ihnen.
import { type AboutRequest, parseSiblingAbout } from '../linus-common/about'
import { addonOf, LINUS_VIEWER_ID } from '../linus-common/addons'
import type { SiblingAccess } from '../linus-common/SettingsDialog'
import { parseSiblingSettings, type SettingsRequest } from '../linus-common/settings'

const isSibling = (addonId: string): boolean =>
  addonId !== LINUS_VIEWER_ID && addonOf(addonId) !== undefined

/** `null`: Das Add-in ist nicht installiert oder abgeschaltet */
const ask = (addonId: string, request: SettingsRequest | AboutRequest): Promise<unknown> =>
  messenger.runtime.sendMessage(addonId, request).catch(() => null)

export function siblingAccess(): SiblingAccess {
  return {
    settings: async (addonId) =>
      isSibling(addonId)
        ? parseSiblingSettings(addonId, await ask(addonId, { type: 'settings' }))
        : null,
    setSetting: async (addonId, key, value) =>
      isSibling(addonId)
        ? parseSiblingSettings(addonId, await ask(addonId, { type: 'setSetting', key, value }))
        : null,
    about: async (addonId) =>
      isSibling(addonId) ? parseSiblingAbout(addonId, await ask(addonId, { type: 'about' })) : null,
  }
}

/** Als Tab geöffnet, stünde über dem Dialog eine Zeile mit der Adresse der Seite */
export async function hideAddressBar(): Promise<boolean> {
  const { viewerHook } = messenger as unknown as {
    viewerHook?: { hideAddressBar(): Promise<boolean> }
  }
  return (await viewerHook?.hideAddressBar()) ?? false
}

/** Schliesst den Tab, in dem die Seite steht: nach «Schliessen» im Dialog */
export async function closeTab(): Promise<void> {
  const current = await messenger.tabs.getCurrent()
  if (current?.id !== undefined) await messenger.tabs.remove(current.id)
}
