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

  // ── Thunderbirds eigenes «Öffnen» ─────────────────────────────────────────────────────────

  /** Fängt Thunderbirds «Öffnen» ab: Es geht kein Dialog auf, der Name wird nur vermerkt */
  spyOnOpen(): Promise<void> {
    return this.chrome(
      `
      const { AttachmentInfo } = ChromeUtils.importESModule('resource:///modules/AttachmentInfo.sys.mjs');
      AttachmentInfo.testOpened = [];
      AttachmentInfo.prototype.open = async function () { AttachmentInfo.testOpened.push(this.name); };`,
    )
  }

  /** Namen der Anhänge, die Thunderbird selbst öffnen wollte */
  opened(): Promise<string[]> {
    return this.chrome(
      `
      const { AttachmentInfo } = ChromeUtils.importESModule('resource:///modules/AttachmentInfo.sys.mjs');
      await pause(300);
      return AttachmentInfo.testOpened;`,
    )
  }

  forgetOpened(): Promise<void> {
    return this.chrome(
      `
      const { AttachmentInfo } = ChromeUtils.importESModule('resource:///modules/AttachmentInfo.sys.mjs');
      AttachmentInfo.testOpened = [];`,
    )
  }

  // ── Die Anhangleiste der gezeigten Mail ───────────────────────────────────────────────────

  /**
   * Klickt den Anhang in der Liste an, `count` = 2 für den Doppelklick. Die Ereignisse gehen an
   * die Zeile selbst, wie wenn nichts darüber läge.
   */
  clickAttachment(
    place: MailPlace,
    name: string,
    count = 1,
    modifiers: { ctrlKey?: boolean; shiftKey?: boolean } = {},
  ): Promise<void> {
    return this.chrome(
      `
      const [place, name, count, modifiers] = arguments;
      const about = aboutMessage(place);
      const list = about.document.getElementById('attachmentList');
      const item = [...list.children].find((each) => each.attachment?.name === name);
      if (!item) throw new Error('Anhang nicht gefunden: ' + name);
      const fire = (type, detail) => item.dispatchEvent(new about.MouseEvent(type, {
        bubbles: true, cancelable: true, view: about, button: 0, detail, ...modifiers,
      }));
      // Anklicken lässt sich nur, was aufgeklappt ist; die Maus setzt dabei den Fokus in die Liste
      about.toggleAttachmentList(true);
      chromeWindow(place).focus();
      list.focus();
      list.selectItem(item);
      for (let detail = 1; detail <= count; detail += 1) {
        fire('mousedown', detail);
        fire('mouseup', detail);
        fire('click', detail);
      }
      if (count === 2) fire('dblclick', 2);
      await pause(300);`,
      [place, name, count, modifiers],
    )
  }

  /** Öffnet den Anhang, wie es der Doppelklick in der Liste tut */
  openAttachment(place: MailPlace, name: string): Promise<void> {
    return this.clickAttachment(place, name, 2)
  }

  /** Klickt in der Leiste auf den Namen des einzigen Anhangs, `count` = 2 für den Doppelklick */
  clickAttachmentName(place: MailPlace, count = 1): Promise<void> {
    return this.chrome(
      `
      const [place, count] = arguments;
      const about = aboutMessage(place);
      const label = about.document.getElementById('attachmentName');
      if (label.hidden) throw new Error('Der Name steht nur bei einem einzigen Anhang in der Leiste');
      const fire = (type, detail) => label.dispatchEvent(new about.MouseEvent(type, {
        bubbles: true, cancelable: true, view: about, button: 0, detail,
      }));
      for (let detail = 1; detail <= count; detail += 1) fire('click', detail);
      if (count === 2) fire('dblclick', 2);
      await pause(300);`,
      [place, count],
    )
  }

  /** Wählt den Anhang und drückt Enter in der Liste */
  pressEnterOn(place: MailPlace, name: string): Promise<void> {
    return this.chrome(
      `
      const [place, name] = arguments;
      const about = aboutMessage(place);
      const list = about.document.getElementById('attachmentList');
      const item = [...list.children].find((each) => each.attachment?.name === name);
      if (!item) throw new Error('Anhang nicht gefunden: ' + name);
      about.toggleAttachmentList(true);
      chromeWindow(place).focus();
      list.focus();
      list.selectItem(item);
      list.dispatchEvent(new about.KeyboardEvent('keydown', {
        key: 'Enter', code: 'Enter', bubbles: true, cancelable: true, view: about,
      }));
      await pause(300);`,
      [place, name],
    )
  }

  /** Rechtsklick mit der echten Maus auf den Anhang im Mail-Tab; liefert die sichtbaren Zeilen */
  async openAttachmentMenu(name: string): Promise<{ labels: string[]; ids: string[] }> {
    const point = await this.chrome<{ x: number; y: number }>(
      `
      const about = aboutMessage('pane');
      about.toggleAttachmentList(true);
      await pause(300);
      const list = about.document.getElementById('attachmentList');
      const item = [...list.children].find((each) => each.attachment?.name === arguments[0]);
      if (!item) throw new Error('Anhang nicht gefunden: ' + arguments[0]);
      const win = mainWindow();
      win.focus();
      const rect = item.getBoundingClientRect();
      return {
        x: Math.round(item.screenX - win.mozInnerScreenX + rect.width / 2),
        y: Math.round(item.screenY - win.mozInnerScreenY + rect.height / 2),
      };`,
      [name],
    )
    await this.thunderbird.marionette.send('WebDriver:PerformActions', {
      actions: [
        {
          type: 'pointer',
          id: 'maus',
          parameters: { pointerType: 'mouse' },
          actions: [
            { type: 'pointerMove', x: point.x, y: point.y, duration: 0 },
            { type: 'pointerDown', button: 2 },
            { type: 'pointerUp', button: 2 },
          ],
        },
      ],
    })
    await this.thunderbird.marionette.send('WebDriver:ReleaseActions')
    return this.waitFor('Rechtsklick-Menü des Anhangs', () =>
      this.chrome<{ labels: string[]; ids: string[] } | null>(
        `
        const menu = aboutMessage('pane').document.getElementById('attachmentItemContext');
        if (menu.state !== 'open') return null;
        const shown = [...menu.children].filter((each) => !each.hidden && each.localName !== 'menuseparator');
        return { labels: shown.map((each) => each.label), ids: shown.map((each) => each.id) };`,
      ),
    )
  }

  chooseAttachmentMenu(id: string): Promise<void> {
    return this.chrome(
      `
      const menu = aboutMessage('pane').document.getElementById('attachmentItemContext');
      menu.activateItem(menu.querySelector('#' + arguments[0]));
      await pause(300);`,
      [id],
    )
  }

  closeAttachmentMenu(): Promise<void> {
    return this.chrome(
      `aboutMessage('pane').document.getElementById('attachmentItemContext').hidePopup();
       await pause(200);`,
    )
  }

  // ── Das Overlay ───────────────────────────────────────────────────────────────────────────

  /** Wartet auf das Overlay im Fenster dieser Mail */
  waitForOverlay(
    place: MailPlace,
  ): Promise<{ url: string; coversWindow: boolean; windowDragging: string }> {
    return this.waitFor(`Overlay (${place})`, () =>
      this.chrome<{ url: string; coversWindow: boolean; windowDragging: string } | null>(
        `
        const box = overlay(arguments[0]);
        const url = overlayBrowser(arguments[0])?.currentURI?.spec ?? '';
        if (!box || !url.includes('/viewer/viewer.html')) return null;
        const win = chromeWindow(arguments[0]);
        const rect = box.getBoundingClientRect();
        const coversWindow = Math.abs(rect.left) < 1 && Math.abs(rect.top) < 1
          && Math.abs(rect.width - win.innerWidth) < 2 && Math.abs(rect.height - win.innerHeight) < 2;
        // Einzeln gibt Thunderbird diese Angabe nicht heraus. Im Text der gelesenen Angaben steht
        // sie nur, wenn Thunderbird sie kennt.
        const windowDragging = /-moz-window-dragging:\\s*([\\w-]+)/.exec(box.style.cssText)?.[1] ?? '';
        return { url, coversWindow, windowDragging };`,
        [place],
      ),
    )
  }

  /** Zahl der Overlays in allen Fenstern */
  overlayCount(): Promise<number> {
    return this.chrome(
      `
      await pause(300);
      let count = 0;
      for (const win of Services.wm.getEnumerator(null)) {
        count += win.document.querySelectorAll('#' + ${JSON.stringify(OVERLAY_ID)}).length;
      }
      return count;`,
    )
  }

  /** Schliesst jedes Overlay, wie es Esc im Fenster von Thunderbird tut */
  async closeOverlays(): Promise<void> {
    await this.chrome(
      `
      for (const win of Services.wm.getEnumerator(null)) {
        if (!win.document.getElementById(${JSON.stringify(OVERLAY_ID)})) continue;
        win.document.documentElement.dispatchEvent(new win.KeyboardEvent('keydown', {
          key: 'Escape', code: 'Escape', bubbles: true, cancelable: true, view: win,
        }));
      }`,
    )
  }

  pressEscapeInWindow(place: MailPlace): Promise<void> {
    return this.chrome(
      `
      const win = chromeWindow(arguments[0]);
      win.document.documentElement.dispatchEvent(new win.KeyboardEvent('keydown', {
        key: 'Escape', code: 'Escape', bubbles: true, cancelable: true, view: win,
      }));`,
      [place],
    )
  }

  /**
   * Skript in der Seite des Overlays. `content` ist das Fenster der Seite,
   * `content.wrappedJSObject.messenger` die Schnittstelle des Add-ins.
   */
  page<T>(place: MailPlace, body: string, timeoutMs = 30_000): Promise<T> {
    // Frame-Skripte aus data:-URLs werden nicht als UTF-8 gelesen
    const ascii = body.replace(
      /[\u0080-\uffff]/g,
      (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
    )
    return this.chrome<T>(
      `
      const [body, timeoutMs, place] = arguments;
      const win = mainWindow();
      const browser = overlayBrowser(place);
      if (!browser) throw new Error('Kein Overlay: ' + place);
      const mm = browser.messageManager;
      const topic = 'test:' + Math.random().toString(36).slice(2);
      const result = await new Promise((resolve) => {
        const timer = win.setTimeout(() => resolve({ ok: false, error: 'keine Antwort' }), timeoutMs);
        mm.addMessageListener(topic, function listener(message) {
          mm.removeMessageListener(topic, listener);
          win.clearTimeout(timer);
          resolve(message.data);
        });
        const code = 'const { setTimeout } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");'
          + '(async () => {' + body + '})().then('
          + '(value) => sendAsyncMessage(' + JSON.stringify(topic) + ', { ok: true, value: JSON.stringify(value ?? null) }),'
          + '(error) => sendAsyncMessage(' + JSON.stringify(topic) + ', { ok: false, error: String(error && error.message || error) }))';
        mm.loadFrameScript('data:,' + encodeURIComponent(code), false);
      });
      if (!result.ok) throw new Error('Fehler in der Seite: ' + result.error);
      return JSON.parse(result.value);
      `,
      [ascii, timeoutMs - 2000, place],
      timeoutMs,
    )
  }

  /** Text des ersten Elements auf `selector`, sobald es einen hat */
  waitForPageText(place: MailPlace, selector: string): Promise<string> {
    return this.waitFor(`Text in ${selector}`, () =>
      this.page<string | null>(
        place,
        `return content.document.querySelector(${JSON.stringify(selector)})?.textContent?.trim() || null;`,
      ),
    )
  }

  pageTexts(place: MailPlace, selector: string): Promise<string[]> {
    return this.page(
      place,
      `return [...content.document.querySelectorAll(${JSON.stringify(selector)})].map((el) => el.textContent.trim());`,
    )
  }

  pageClick(place: MailPlace, selector: string): Promise<void> {
    return this.page(
      place,
      `const el = content.document.querySelector(${JSON.stringify(selector)});
       if (!el) throw new Error('Nicht gefunden: ' + ${JSON.stringify(selector)});
       // Erst nach der Antwort: Der Klick kann das Overlay samt dieser Seite schliessen
       setTimeout(() => el.click(), 50);`,
    )
  }

  /** Drückt eine Taste in der Seite des Overlays */
  pageKey(place: MailPlace, key: string): Promise<void> {
    return this.page(
      place,
      `const target = content.document.activeElement ?? content.document.body;
       setTimeout(() => target.dispatchEvent(new content.KeyboardEvent('keydown', {
         key: ${JSON.stringify(key)}, code: ${JSON.stringify(key)}, bubbles: true, cancelable: true,
       })), 50);`,
    )
  }

  /** `transparent`, wenn weder die Seite noch ihr Rumpf einen Hintergrund malt */
  pageBackground(place: MailPlace): Promise<string> {
    return this.page(
      place,
      `const clear = (el) => content.getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)';
       return clear(content.document.documentElement) && clear(content.document.body)
         ? 'transparent' : 'deckend';`,
    )
  }

  /** Farbe eines Punkts im Hauptfenster, so wie Thunderbird ihn zeichnet: [rot, grün, blau] */
  pixel(x: number, y: number): Promise<[number, number, number]> {
    return this.chrome(
      `
      const win = mainWindow();
      const snapshot = await win.browsingContext.currentWindowGlobal.drawSnapshot(
        new win.DOMRect(arguments[0], arguments[1], 1, 1), 1, 'rgb(255,255,255)');
      const canvas = new win.OffscreenCanvas(1, 1);
      const context = canvas.getContext('2d');
      context.drawImage(snapshot, 0, 0);
      return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);`,
      [x, y],
    )
  }

  // ── Das Add-in ────────────────────────────────────────────────────────────────────────────

  /** Schaltet das Add-in ab oder wieder ein, wie in der Add-on-Verwaltung */
  async setAddonEnabled(isEnabled: boolean): Promise<void> {
    await this.chrome(
      `
      const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
      const addon = await AddonManager.getAddonByID(arguments[0]);
      if (arguments[1]) await addon.enable(); else await addon.disable();
      await pause(500);`,
      [ADDON_ID, isEnabled],
    )
    await this.waitFor('Add-in umgeschaltet', async () => {
      const addon = await this.addon()
      return addon?.isActive === isEnabled
    })
  }

  /** Was vom Add-in in Thunderbirds Fenstern und in der Anzeige der Mail steckt */
  leftovers(place: MailPlace): Promise<string[]> {
    return this.chrome(
      `
      const found = [];
      const collect = (doc) => {
        for (const el of doc.querySelectorAll('[id^="linus-mail-viewer"]')) found.push(el.id);
      };
      for (const win of Services.wm.getEnumerator(null)) collect(win.document);
      collect(aboutMessage(arguments[0]).document);
      return found;`,
      [place],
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
