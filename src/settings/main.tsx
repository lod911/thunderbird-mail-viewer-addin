// Seite des Tabs «Einstellungen»: Ihn öffnet der Schraubenschlüssel in der Add-on-Verwaltung.
import { render } from 'preact'
import { describeAbout } from '../background/about'
import { loadPublishedChangelog } from '../background/published-changelog'
import { closeTab, hideAddressBar, siblingAccess } from '../platform/settings-page'
import { SettingsPage } from './SettingsPage'
import './settings.css'

const root = document.getElementById('app')
if (root) {
  void hideAddressBar().catch(() => false)
  const name = messenger.i18n.getMessage('extensionName')
  render(
    <SettingsPage
      name={name}
      about={() =>
        describeAbout(name, messenger.runtime.getManifest().version, loadPublishedChangelog)
      }
      siblings={siblingAccess()}
      openLink={(url) => void messenger.windows.openDefaultBrowser(url)}
      onClose={() =>
        void closeTab().catch((error: unknown) => console.error('[Linus-Mail-Viewer] Tab', error))
      }
    />,
    root,
  )
}
