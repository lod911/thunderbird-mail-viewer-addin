// Was Linus-Mail-Viewer unter «Über» von sich sagt. Einen eigenen Dialog «Einstellungen» hat er
// nicht: Die anderen Linus-Add-ins zeigen die Angaben in ihrem, in der Gruppe
// «Linus-Mail-Viewer». Die eine Stelle, die Change-Log, Pakete, Vermerk und Lizenz zusammenträgt.
// Ob es Neueres gibt, liest der Viewer aus den veröffentlichten Versionen seines Repositories
// (published-changelog.ts).
import libraries from 'virtual:libraries'
import license from '../../LICENSE?raw'
import notice from '../../NOTICE?raw'
import installed from '../changelog.json'
import { buildAbout, type LinusAbout, publishedWithin } from '../linus-common/about'

export const REPOSITORY = 'https://github.com/lod911/thunderbird-mail-viewer-addin'

const LICENSE_NOTE =
  'Linus-Mail-Viewer ist freie Software unter der GNU General Public License, Version 3 oder später. Du darfst ihn nutzen, weitergeben und ändern, solange dieser Vermerk erhalten bleibt und alles, was darauf aufbaut, unter derselben Lizenz steht. Es gibt keine Gewährleistung.'
const LIBRARY_NOTE =
  'pdfjs-dist bringt selbst noch mit: die Symbolschriften von Foxit und den JBIG2-Entpacker aus PDFium sowie OpenJPEG. Diese Teile haben keine eigene npm-Seite.'

/**
 * @param name So heisst das Add-in in Thunderbird
 * @param version Die installierte Version laut Manifest
 * @param loadPublished Die veröffentlichten Versionen, aus dem Netz
 */
export async function describeAbout(
  name: string,
  version: string,
  loadPublished: () => Promise<unknown>,
): Promise<LinusAbout> {
  return buildAbout({
    name,
    version,
    repository: REPOSITORY,
    licenseNote: LICENSE_NOTE,
    notice,
    license,
    installed,
    published: await publishedWithin(loadPublished),
    libraries,
    libraryNote: LIBRARY_NOTE,
  })
}
