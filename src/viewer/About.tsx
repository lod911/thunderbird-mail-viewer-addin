/** Lizenz und Urhebervermerke; die Datei NOTICE verlangt sie in der Oberfläche. */
const BASED_ON = [
  ['Linus-Mail-Viewer', 'https://github.com/lod911/thunderbird-mail-viewer-addin'],
  ['Linus-Mail', 'https://github.com/lod911/thunderbird-mail-addin'],
  ['Linus-Kalender', 'https://github.com/lod911/thunderbird-calendar-addin'],
] as const

const PACKAGES = [
  ['preact', 'MIT'],
  ['pdfjs-dist', 'Apache-2.0'],
] as const

export function About({ version }: { version?: string }) {
  return (
    <section class="about" aria-label="Über Linus-Mail-Viewer">
      <h2>Linus-Mail-Viewer{version ? ` ${version}` : ''}</h2>
      <p>
        Freie Software unter der GNU General Public License, Version 3 oder später. Ohne jede
        Gewähr. Der Wortlaut liegt dem Add-in als Datei LICENSE bei.
      </p>
      <ul>
        {BASED_ON.map(([name, url]) => (
          <li key={name}>
            Based on {name}, Copyright (C) 2026 Li.O.
            <br />
            <span class="preview-muted">{url}</span>
          </li>
        ))}
      </ul>
      <p>
        Mitgelieferte Pakete, je unter ihrer eigenen Lizenz:{' '}
        {PACKAGES.map(([name, license]) => `${name} (${license})`).join(', ')}.
      </p>
    </section>
  )
}
