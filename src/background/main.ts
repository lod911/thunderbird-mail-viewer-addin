// Hintergrundskript. Den Doppelklick auf einen Anhang fängt das Experiment `viewerHook` selbst
// ab; hier kommt nur an, was ein anderes Linus-Add-in erbittet: einen Anhang im Overlay zeigen.
import { parseShowAttachment, type ShowAttachment } from '../core/show-attachment'

interface Messenger {
  runtime: {
    onMessageExternal: {
      addListener(
        listener: (message: unknown, sender: { id?: string }) => Promise<unknown> | undefined,
      ): void
    }
  }
  viewerHook: { showAttachment(target: ShowAttachment): Promise<boolean> }
}

const messenger = (globalThis as unknown as { messenger: Messenger }).messenger

messenger.runtime.onMessageExternal.addListener((message, sender) => {
  const target = parseShowAttachment(message, sender.id)
  // Keine Antwort an Fremde und auf andere Fragen
  if (!target) return undefined
  return messenger.viewerHook.showAttachment(target).then(
    (handled) => ({ handled }),
    () => ({ handled: false }),
  )
})
