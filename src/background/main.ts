// Hintergrundskript. Den Doppelklick auf einen Anhang fängt das Experiment `viewerHook` selbst
// ab; hier kommt nur an, was ein anderes Linus-Add-in erbittet: einen Anhang im Overlay zeigen
// und die Angaben für die Gruppe «Linus-Mail-Viewer» in seinem Dialog «Einstellungen».
import { parseShowAttachment, type ShowAttachment } from '../core/show-attachment'
import { describeAbout } from './about'
import { loadPublishedChangelog } from './published-changelog'
import { answerSibling, type Self } from './siblings'

interface Messenger {
  runtime: {
    getManifest(): { version: string }
    onMessageExternal: {
      addListener(
        listener: (message: unknown, sender: { id?: string }) => Promise<unknown> | undefined,
      ): void
    }
  }
  i18n: { getMessage(key: string): string }
  viewerHook: { showAttachment(target: ShowAttachment): Promise<boolean> }
}

const messenger = (globalThis as unknown as { messenger: Messenger }).messenger

const name = (): string => messenger.i18n.getMessage('extensionName')
const self: Self = {
  name,
  about: () =>
    describeAbout(name(), messenger.runtime.getManifest().version, loadPublishedChangelog),
}

messenger.runtime.onMessageExternal.addListener((message, sender) => {
  const target = parseShowAttachment(message, sender.id)
  // Keine Antwort an Fremde und auf andere Fragen
  if (!target) return answerSibling(self, message, sender.id)
  return messenger.viewerHook.showAttachment(target).then(
    (handled) => ({ handled }),
    () => ({ handled: false }),
  )
})
