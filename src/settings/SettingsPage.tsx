// Der Tab, den der Schraubenschlüssel in Thunderbirds Add-on-Verwaltung öffnet: der Dialog
// «Einstellungen» aller Linus-Add-ins (`src/linus-common`), mit Linus-Mail-Viewer zuoberst. Der
// Viewer selbst hat keine Einstellungen; seine Gruppe zeigt «Über».
import type { LinusAbout } from '../linus-common/about'
import { LINUS_VIEWER_ID } from '../linus-common/addons'
import { SettingsDialog, type SiblingAccess } from '../linus-common/SettingsDialog'
import '../linus-common/settings-dialog.css'

interface SettingsPageProps {
  /** So heisst das Add-in in Thunderbird */
  name: string
  about(): Promise<LinusAbout>
  siblings: SiblingAccess
  /** Öffnet einen Link aus «Über» im Browser des Systems */
  openLink(url: string): void
  /** Schliesst den Tab */
  onClose(): void
}

/** Einstellungen hat der Viewer keine; eine Änderung kann darum nie ankommen */
const noChange = () => {}

export function SettingsPage({ name, about, siblings, openLink, onClose }: SettingsPageProps) {
  return (
    <SettingsDialog
      asPage
      own={{ id: LINUS_VIEWER_ID, name, sections: [], change: noChange, about }}
      siblings={siblings}
      openLink={openLink}
      siblingHint={(_, sibling) =>
        `Diese Einstellungen gehören zum Add-in ${sibling} und gelten sofort.`
      }
      onClose={onClose}
    />
  )
}
