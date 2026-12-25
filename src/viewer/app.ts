import type { ViewerServices } from '../platform/services'

/** Was eine Vorschau vom Overlay braucht: die Wege nach draussen und die Meldungszeile */
export interface App {
  services: ViewerServices
  showMessage(text: string, isError?: boolean): void
}
