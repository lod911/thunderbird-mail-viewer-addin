import { describe, expect, it } from 'vitest'
import changelog from '../changelog.json'
import { describeAbout, REPOSITORY } from './about'

describe('Was Linus-Mail-Viewer unter «Über» von sich sagt', () => {
  it('nennt Namen, Version, Repository, Vermerk und Lizenz aus dem Paket', () => {
    const about = describeAbout('Linus-Mail-Viewer', '0.3.0')
    expect(about.name).toBe('Linus-Mail-Viewer')
    expect(about.version).toBe('0.3.0')
    expect(about.repository).toBe(REPOSITORY)
    expect(about.copyright).toBe('Copyright (C) 2026 Li.O.')
    expect(about.notice).toContain('Based on Linus-Mail-Viewer')
    expect(about.notice).toContain('Based on Linus-Mail,')
    expect(about.license).toContain('GNU GENERAL PUBLIC LICENSE')
    expect(about.licenseNote).toContain('GNU General Public License')
  })

  it('zeigt den Change-Log bis zur installierten Version, neueste zuerst', () => {
    const versions = describeAbout('Linus-Mail-Viewer', '0.2.0').changelog.map(
      (entry) => entry.version,
    )
    expect(versions[0]).toBe('0.2.0')
    expect(versions).not.toContain('0.3.0')
    expect(describeAbout('Linus-Mail-Viewer', '99.0.0').changelog).toHaveLength(changelog.length)
  })

  it('listet die Pakete aus package.json', () => {
    const { bundled, tools } = describeAbout('Linus-Mail-Viewer', '0.3.0').libraries
    expect(bundled.map((library) => library.name)).toEqual(
      expect.arrayContaining(['pdfjs-dist', 'preact']),
    )
    expect(tools.map((library) => library.name)).toContain('vitest')
  })

  it('sagt nichts zu neueren Versionen: Der Viewer geht dafür nicht ins Netz', () => {
    expect('newer' in describeAbout('Linus-Mail-Viewer', '0.3.0')).toBe(false)
  })
})
