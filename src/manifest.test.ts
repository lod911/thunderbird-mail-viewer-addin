import { describe, expect, it } from 'vitest'
import pkg from '../package.json'
import messagesJson from './_locales/de/messages.json'
import manifestJson from './manifest.json'

const manifest: Record<string, unknown> = manifestJson
const messages: Record<string, { message: string } | undefined> = messagesJson

describe('manifest.json', () => {
  it('ist ein Manifest V3', () => {
    expect(manifest.manifest_version).toBe(3)
  })

  it('hat die feste Add-in-Kennung mail-viewer-addin@lod911', () => {
    expect(manifest).toMatchObject({
      browser_specific_settings: { gecko: { id: 'mail-viewer-addin@lod911' } },
    })
  })

  it('verlangt mindestens Thunderbird 153.0', () => {
    expect(manifest).toMatchObject({
      browser_specific_settings: { gecko: { strict_min_version: '153.0' } },
    })
  })

  it('aktualisiert sich über updates.json im neuesten Release des eigenen Repositories', () => {
    expect(manifest).toMatchObject({
      browser_specific_settings: {
        gecko: {
          update_url:
            'https://github.com/lod911/thunderbird-mail-viewer-addin/releases/latest/download/updates.json',
        },
      },
    })
  })

  it('nennt den Autor wie im Urhebervermerk und das Repository als Webseite', () => {
    expect(manifest.author).toBe('Li.O.')
    expect(manifest.homepage_url).toBe('https://github.com/lod911/thunderbird-mail-viewer-addin')
  })

  it('hat dieselbe Version wie package.json', () => {
    expect(manifest.version).toBe(pkg.version)
  })

  it('heisst in Thunderbird «Linus-Mail-Viewer»', () => {
    expect(messages.extensionName?.message).toBe('Linus-Mail-Viewer')
  })

  it('verlangt nur die Rechte, die es braucht, und keinen Zugriff auf Webseiten', () => {
    // Jedes Recht steht mit seinem Grund im README
    expect(manifest.permissions).toEqual(['messagesRead'])
    expect(manifest.host_permissions).toBeUndefined()
  })

  it('bringt das Experiment mit, das den Klick auf einen Anhang abfängt', () => {
    expect((manifest.experiment_apis as Record<string, unknown>).viewerHook).toEqual({
      schema: 'experiment/viewer-hook.json',
      parent: {
        scopes: ['addon_parent'],
        script: 'experiment/viewer-hook.js',
        // Hängt sich mit dem Add-in an die Anzeige der Mail, ohne Hintergrundskript
        events: ['startup'],
        paths: [['viewerHook']],
      },
    })
  })

  it('bringt das Experiment mit, das Anhänge öffnet, speichert und druckt', () => {
    expect((manifest.experiment_apis as Record<string, unknown>).attachmentViewer).toEqual({
      schema: 'experiment/attachment-viewer.json',
      parent: {
        scopes: ['addon_parent'],
        script: 'experiment/attachment-viewer.js',
        paths: [['attachmentViewer']],
      },
    })
  })

  it('lädt in Add-in-Seiten keine Bilder oder Skripte von aussen; ins Netz geht nur die Frage nach den eigenen Versionen', () => {
    const csp = (manifest.content_security_policy as { extension_pages: string }).extension_pages
    expect(csp).toContain("script-src 'self'")
    expect(csp).toContain("img-src 'self' data: blob:")
    // Der veröffentlichte Change-Log für «Über», siehe background/published-changelog.test.ts
    expect(csp).toContain(
      "connect-src 'self' https://api.github.com/repos/lod911/thunderbird-mail-viewer-addin/;",
    )
    // Ein Rahmen in der Seite kann zu keiner Adresse im Netz wechseln
    expect(csp).toContain("frame-src 'self'")
    expect(csp.match(/https?:|wss?:|\*/g)).toEqual(['https:'])
  })

  it('öffnet über den Schraubenschlüssel der Add-on-Verwaltung einen eigenen Tab mit den Einstellungen', () => {
    expect(manifest.options_ui).toEqual({ page: 'settings/settings.html', open_in_tab: true })
  })

  it('findet jeden __MSG_…__-Schlüssel in _locales/de', () => {
    const keys = [...JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)].map((m) => m[1] ?? '')
    expect(keys.length).toBeGreaterThan(0)
    for (const key of keys) {
      expect(messages[key]?.message, key).toBeTruthy()
    }
  })

  it('nimmt Name und Beschreibung aus _locales/de', () => {
    expect(manifest.default_locale).toBe('de')
    for (const field of ['name', 'description'] as const) {
      const key = String(manifest[field]).match(/^__MSG_(\w+)__$/)?.[1]
      expect(key, field).toBeDefined()
      expect(messages[key ?? '']?.message, field).toBeTruthy()
    }
  })
})
