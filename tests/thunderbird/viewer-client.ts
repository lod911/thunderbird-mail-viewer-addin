// Hilfen für die Prüfungen im echten Thunderbird: Skripte im Innern von Thunderbird und in der
// Seite des Overlays ausführen. Die Skripte sind Text, weil TypeScript Services, Cc, Ci und
// `content` nicht kennt. Nur Test-Werkzeug, nicht Teil des Add-ins.
import fs from 'node:fs'
import path from 'node:path'
import { mailSource, type TestMail } from '../support/mail-source'
import { ADDON_ID, ARTIFACTS_DIR, type RunningThunderbird } from './thunderbird'

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const MAIL_FOLDER = 'Post'
export const OVERLAY_ID = 'linus-mail-viewer-overlay'

/** Wo eine Mail gezeigt wird: im Mail-Tab, in einem eigenen Tab oder in einem eigenen Fenster */
export type MailPlace = 'pane' | 'tab' | 'window'

// Hilfen, die den Skripten im Innern von Thunderbird vorangestellt werden
const PRELUDE = `
  const mainWindow = () => Services.wm.getMostRecentWindow('mail:3pane');
  const tabmail = () => mainWindow().document.getElementById('tabmail');
  const pause = (ms) => new Promise((resolve) => mainWindow().setTimeout(resolve, ms));
  const messageWindow = () => Services.wm.getMostRecentWindow('mail:messageWindow');
  /** Das Fenster mit der Anzeige der Mail (about:message) */
  const aboutMessage = (place) => place === 'window'
    ? messageWindow()?.messageBrowser?.contentWindow
    : tabmail().currentAboutMessage;
  /** Das Fenster von Thunderbird, in dem die Mail steht */
  const chromeWindow = (place) => place === 'window' ? messageWindow() : mainWindow();
  const overlay = (place) => chromeWindow(place)?.document.getElementById(${JSON.stringify(OVERLAY_ID)});
  const overlayBrowser = (place) => overlay(place)?.querySelector('browser');
`

export type { TestMail }

export class ViewerClient {
  constructor(private readonly thunderbird: RunningThunderbird) {}

  /** Skript im Innern von Thunderbird; `body` ist der Körper einer async-Funktion */
  chrome<T>(body: string, args: unknown[] = [], timeoutMs = 30_000): Promise<T> {
    return this.thunderbird.marionette.execute<T>(`${PRELUDE}\n${body}`, args, timeoutMs)
  }

  async waitFor<T>(
    what: string,
    check: () => Promise<T>,
    timeoutMs = 20_000,
  ): Promise<NonNullable<T>> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const value = await check().catch(() => null)
      if (value) return value
      if (Date.now() > deadline) {
        throw new Error(`Zeit abgelaufen: ${what}. Log: ${this.thunderbird.logFile}`)
      }
      await sleep(200)
    }
  }

  /** Bild des Hauptfensters, zum Ansehen nach dem Lauf */
  async screenshot(name: string): Promise<string> {
    const shot = await this.thunderbird.marionette.send<{ value: string }>(
      'WebDriver:TakeScreenshot',
      { full: true },
    )
    const file = path.join(ARTIFACTS_DIR, 'bilder', name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, Buffer.from(shot.value, 'base64'))
    return file
  }

  /** Legt die Mail in den Ordner «Post» der lokalen Ordner; nichts wird gesendet oder empfangen */
  addMail(mail: TestMail): Promise<void> {
    const text = mailSource(mail)
    return this.chrome(
      `
      const [name, text] = arguments;
      const { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs');
      const root = MailServices.accounts.localFoldersServer.rootFolder;
      if (!root.containsChildNamed(name)) root.createSubfolder(name, null);
      const folder = root.getChildNamed(name).QueryInterface(Ci.nsIMsgLocalMailFolder);
      // Der Ordner speichert Bytes: Umlaute als UTF-8. In Stücken, sonst sprengt eine grosse
      // Mail die Zahl der Argumente.
      const bytes = new TextEncoder().encode(text);
      let binary = '';
      for (let at = 0; at < bytes.length; at += 8192) {
        binary += String.fromCharCode(...bytes.subarray(at, at + 8192));
      }
      folder.addMessage(binary);
      `,
      [MAIL_FOLDER, text],
    )
  }

  /** Zeigt im Mail-Tab die Mail mit diesem Betreff aus dem Ordner «Post» */
  async showMail(subject: string): Promise<void> {
    await this.chrome(
      `
      const [name, subject] = arguments;
      const { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs');
      const folder = MailServices.accounts.localFoldersServer.rootFolder.getChildNamed(name);
      tabmail().switchToTab(0);
      const about3Pane = tabmail().currentAbout3Pane;
      about3Pane.displayFolder(folder.URI);
      for (let round = 0; round < 50; round += 1) {
        const view = about3Pane.gDBView;
        const count = view?.rowCount ?? 0;
        for (let row = 0; row < count; row += 1) {
          if (view.getMsgHdrAt(row).mime2DecodedSubject === subject) {
            about3Pane.threadTree.selectedIndex = row;
            return;
          }
        }
        await pause(200);
      }
      throw new Error('Mail nicht gefunden: ' + subject);`,
      [MAIL_FOLDER, subject],
    )
    await this.waitForAttachments('pane', subject)
  }

  /** Öffnet die im Mail-Tab gezeigte Mail in einem eigenen Tab oder Fenster */
  async openShownMailIn(place: 'tab' | 'window'): Promise<void> {
    const subject = await this.chrome<string>(
      `
      const { MailUtils } = ChromeUtils.importESModule('resource:///modules/MailUtils.sys.mjs');
      const header = tabmail().currentAbout3Pane.messageBrowser.contentWindow.gMessage;
      if (arguments[0] === 'tab') {
        tabmail().openTab('mailMessageTab', { messageURI: header.folder.getUriForMsg(header), background: false });
      } else {
        MailUtils.openMessageInNewWindow(header);
      }
      return header.mime2DecodedSubject;`,
      [place],
    )
    await this.waitForAttachments(place, subject)
  }

  /** Wartet, bis die Mail samt ihrer Anhangleiste steht */
  private async waitForAttachments(place: MailPlace, subject: string): Promise<void> {
    await this.waitFor(`Mail «${subject}» gezeigt (${place})`, () =>
      this.chrome<boolean>(
        `
        const about = aboutMessage(arguments[0]);
        return about?.gMessage?.mime2DecodedSubject === arguments[1]
          && about.document.readyState === 'complete'
          && about.document.getElementById('attachmentList').itemCount > 0
          && about.document.getElementById('attachmentList').itemCount === about.currentAttachments.length;`,
        [place, subject],
      ),
    )
  }

  /** Schliesst die Tabs und Fenster, die eine einzelne Mail zeigen */
  closeMailViews(): Promise<void> {
    return this.chrome(
      `
      for (const tab of tabmail().tabInfo.filter((tab) => tab.mode.name === 'mailMessageTab')) {
        tabmail().closeTab(tab);
      }
      for (const win of Services.wm.getEnumerator('mail:messageWindow')) win.close();`,
    )
  }

  /** Version und Zustand des Add-ins in Thunderbird */
  addon(): Promise<{ version: string; isActive: boolean; isTemporary: boolean } | null> {
    return this.chrome(
      `
      const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
      const addon = await AddonManager.getAddonByID(arguments[0]);
      return addon && { version: addon.version, isActive: addon.isActive, isTemporary: addon.temporarilyInstalled };
      `,
      [ADDON_ID],
    )
  }
}
