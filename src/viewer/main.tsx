// Seite des Overlays: zeigt den angeklickten Anhang der Mail.
import { render } from 'preact'
import { messengerServices, readTarget } from '../platform/services'
import { ViewerApp } from './ViewerApp'
import './viewer.css'

const root = document.getElementById('app')
const target = readTarget(location.search)
if (root && target) {
  render(
    <ViewerApp
      services={messengerServices(target.messageId)}
      part={target.part}
      version={messenger.runtime.getManifest().version}
    />,
    root,
  )
}
