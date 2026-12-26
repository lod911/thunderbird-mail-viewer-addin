// Gespräche mit den anderen Linus-Add-ins, Seite Linus-Mail-Viewer. Der Viewer hat keine
// Einstellungen und keine Befehle. Er nennt sich trotzdem, damit er im Dialog «Einstellungen» der
// anderen eine Gruppe bekommt, und sagt dort unter «Über», was es zu ihm zu sagen gibt:
//
//   { type: 'settings' }  →  { name, sections: [] }
//   { type: 'about' }     →  LinusAbout (`linus-common/about.ts`)
//
// Keinem anderen Absender wird geantwortet.
import { answerAbout, type LinusAbout } from '../linus-common/about'
import { addonOf, LINUS_VIEWER_ID } from '../linus-common/addons'

export interface Self {
  /** So heisst das Add-in in Thunderbird */
  name(): string
  about(): Promise<LinusAbout>
}

/** @returns `undefined`: keine Antwort; die Frage kam von fremder Seite oder gehört nicht hierher */
export function answerSibling(
  self: Self,
  message: unknown,
  senderId: string | undefined,
): Promise<unknown> | undefined {
  if (senderId === LINUS_VIEWER_ID || !addonOf(senderId)) return undefined
  if (typeof message !== 'object' || message === null) return undefined
  if ((message as { type?: unknown }).type === 'settings') {
    return Promise.resolve({ name: self.name(), sections: [] })
  }
  return answerAbout(LINUS_VIEWER_ID, self.about, message, senderId)
}
