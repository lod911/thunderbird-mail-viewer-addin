// Experiment viewerHook: läuft im Innern von Thunderbird, mit vollen Rechten. Es hängt sich an
// die Anhangleiste jeder gezeigten Mail (about:message im Mail-Tab, im Tab einer Mail und im
// eigenen Fenster einer Mail). Ein Doppelklick auf einen Anhang, den der Viewer zeigen kann, öffnet
// das Overlay statt Thunderbirds «Öffnen mit». Alles andere bleibt, wie es ist.
//
// Das Overlay ist ein <browser> mit der Seite des Add-ins, das über dem ganzen Fenster liegt. Die
// Seite malt den abgedunkelten Hintergrund und das Fenster darin selbst.
//
// Beim Abschalten des Add-ins verschwindet alles wieder: Zuhörer, Menüzeile und Overlays.
/* global ChromeUtils, ExtensionCommon, Services */

{
  const OVERLAY_ID = 'linus-mail-viewer-overlay'
  const MENU_ITEM_ID = 'linus-mail-viewer-show'
  const MENU_LABEL = 'Mit Linus-Mail-Viewer anzeigen'
  const PAGE = 'viewer/viewer.html'
  const XHTML = 'http://www.w3.org/1999/xhtml'

  // <viewable> Steht gleich in `core/attachments/preview-kind.ts`; ein Test vergleicht beide.
  const VIEWABLE_EXTENSIONS = new Set(
    'png jpg jpeg jfif gif webp bmp avif svg ico pdf txt text log md markdown json jsonl xml yaml yml toml ini cfg conf properties env sql css scss ts tsx jsx c h cpp hpp cs java go rs kt swift php lua r tex bib srt vtt diff patch gpx kml geojson asc sig csv tsv tab eml zip ics ical ifb vcs vcf vcard'.split(
      ' ',
    ),
  )
  const VIEWABLE_TYPE =
    /^(image\/(png|jpeg|gif|webp|bmp|avif|svg\+xml|x-icon|vnd\.microsoft\.icon)|application\/(pdf|zip|x-zip-compressed)|text\/(plain|csv|tab-separated-values|calendar|x-vcard|vcard)|message\/rfc822)$/

  /**
   * Der Ordner zu Konto und Pfad, wie Thunderbird sie Add-ins nennt. Ohne Thunderbirds eigene
   * Ordner-Verwaltung für Add-ins: Die gibt es nur mit dem Recht, die Konten zu lesen.
   */
  function findFolder(accountId, path) {
    const { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs')
    const server = MailServices.accounts.getAccount(accountId)?.incomingServer
    const root = server?.rootFolder
    if (!root) return null
    const pathOf = (folder) => {
      const rest = folder.URI.slice(root.URI.length)
      // IMAP nennt die Namen roh, alles andere mit Prozent-Schreibweise
      return server.type === 'imap' ? rest : rest.split('/').map(decodeURIComponent).join('/')
    }
    return root.descendants.find((folder) => pathOf(folder) === path) ?? null
  }

  /** Kann der Viewer eine Datei mit diesem Namen und Inhaltstyp zeigen? */
  function isViewable(name, type) {
    const extension = /\.([a-z\d-]{1,12})$/i.exec(String(name))?.[1]?.toLowerCase()
    const plainType = String(type).split(';')[0].trim().toLowerCase()
    // `winmail.dat` von Outlook: erkannt am Namen oder am Typ, nicht an der Endung
    if (String(name).trim().toLowerCase() === 'winmail.dat') return true
    if ((!extension || extension === 'dat') && /^application\/(vnd\.)?ms-tnef$/.test(plainType)) {
      return true
    }
    if (extension) return VIEWABLE_EXTENSIONS.has(extension)
    return VIEWABLE_TYPE.test(plainType)
  }
  // </viewable>

  /** Jede Anzeige einer Mail, die schon offen ist */
  function* openMessageViews() {
    for (const window of Services.wm.getEnumerator(null)) {
      let contexts = []
      try {
        contexts = window.browsingContext.getAllBrowsingContextsInSubtree()
      } catch {
        continue
      }
      for (const context of contexts) {
        try {
          if (context.window?.document?.documentURI === 'about:message') yield context.window
        } catch {
          // Seiten in anderen Prozessen haben hier kein Fenster
        }
      }
    }
  }

  const isPlainKey = (event) => !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey

  /** Strg+F und Strg+K, auch mit Umschalt: Damit suchen Thunderbird und Linus-Suche */
  const isSearchKey = (event) =>
    (event.ctrlKey || event.metaKey) && !event.altKey && /^[fk]$/i.test(event.key)

  class Hook {
    constructor(extension) {
      this.extension = extension
      // Schlüssel sind Dokumente: Ein Fenster kommt je nach Weg als anderes Objekt daher
      /** Dokument der Anzeige (about:message) → Funktion, die dort alles zurücknimmt */
      this.attached = new Map()
      /** Dokument des Fensters von Thunderbird → Funktion, die das Overlay dort schliesst */
      this.overlays = new Map()
      this.isRunning = false
    }

    start() {
      if (this.isRunning) return
      this.isRunning = true
      Services.obs.addObserver(this, 'chrome-document-loaded')
      for (const about of openMessageViews()) this.attach(about.document)
    }

    stop() {
      if (!this.isRunning) return
      this.isRunning = false
      Services.obs.removeObserver(this, 'chrome-document-loaded')
      for (const detach of [...this.attached.values()]) detach()
      for (const close of [...this.overlays.values()]) close()
    }

    /** Thunderbird meldet jedes eigene Dokument, sobald es geladen ist */
    observe(document) {
      if (document?.documentURI === 'about:message') this.attach(document)
    }

    /** Darf und kann der Viewer diesen Anhang zeigen? */
    canShow(attachment) {
      return Boolean(
        attachment?.partID &&
          !attachment.isExternalAttachment &&
          attachment.hasFile !== false &&
          isViewable(attachment.name, attachment.contentType),
      )
    }

    /** Öffnet das Overlay für diesen Anhang; false, wenn es beim Alten bleiben soll. */
    show(about, attachment) {
      if (!this.canShow(attachment)) return false
      try {
        const message = about.gMessage && this.extension.messageManager.convert(about.gMessage)
        const window = about.browsingContext.topChromeWindow
        if (!message?.id || !window) return false
        const query = `message=${message.id}&part=${encodeURIComponent(attachment.partID)}`
        this.openOverlay(window, `${PAGE}?${query}`)
        return true
      } catch (error) {
        console.error('[Linus-Mail-Viewer] Overlay nicht geöffnet', error)
        return false
      }
    }

    attach(document) {
      const about = document?.defaultView
      if (!about || this.attached.has(document) || document.getElementById(MENU_ITEM_ID)) return
      const list = document.getElementById('attachmentList')
      const menu = document.getElementById('attachmentItemContext')
      // Eine Fassung von Thunderbird, die anders gebaut ist: nichts anfassen
      if (!list || !menu) return

      const abort = new about.AbortController()
      const options = { capture: true, signal: abort.signal }
      const itemOf = (event) => event.target?.closest?.('#attachmentList .attachmentItem')
      const isName = (event) => event.target?.id === 'attachmentName'
      /** Der einzige Anhang, dessen Name in der Leiste steht */
      const single = () => list.getItemAtIndex(0)?.attachment

      // Vom Dokument aus und in der Fangphase: so kommt der Klick hier vorbei, bevor ihn
      // Thunderbirds eigene Zuhörer an der Zeile oder am Namen sehen.
      document.addEventListener(
        'click',
        (event) => {
          if (event.button !== 0 || !isPlainKey(event)) return
          // Thunderbird öffnet am Namen schon beim ersten Klick. Bei einem Anhang, den der
          // Viewer kennt, soll erst der Doppelklick etwas tun; «Öffnen» bleibt im Rechtsklick-Menü.
          // In der Liste wählt der einfache Klick wie bisher nur aus.
          if (!isName(event) || !this.canShow(single())) return
          event.stopPropagation()
          event.preventDefault()
        },
        options,
      )
      document.addEventListener(
        'dblclick',
        (event) => {
          if (event.button !== 0 || !isPlainKey(event)) return
          const attachment = isName(event) ? single() : itemOf(event)?.attachment
          // Zeigt der Viewer den Anhang, öffnet Thunderbird ihn nicht auch noch
          if (!this.show(about, attachment)) return
          event.stopPropagation()
          event.preventDefault()
        },
        options,
      )
      document.addEventListener(
        'keydown',
        (event) => {
          if (!isPlainKey(event)) return
          if (isName(event) && (event.key === 'Enter' || event.key === ' ')) {
            if (!this.show(about, single())) return
          } else if (event.target === list && event.key === 'Enter') {
            const selected = [...list.selectedItems]
            if (selected.length !== 1 || !this.show(about, selected[0].attachment)) return
          } else {
            return
          }
          event.stopPropagation()
          event.preventDefault()
        },
        options,
      )

      const item = document.createXULElement('menuitem')
      item.id = MENU_ITEM_ID
      item.setAttribute('label', MENU_LABEL)
      item.hidden = true
      const chosen = () =>
        menu.attachments ?? [...list.selectedItems].map((each) => each.attachment)
      item.addEventListener('command', () => {
        const [attachment] = chosen()
        if (attachment) this.show(about, attachment)
      })
      menu.addEventListener(
        'popupshowing',
        (event) => {
          if (event.target !== menu) return
          const attachments = chosen()
          item.hidden = !(attachments.length === 1 && this.canShow(attachments[0]))
        },
        { signal: abort.signal },
      )
      menu.prepend(item)

      const detach = () => {
        abort.abort()
        item.remove()
        this.attached.delete(document)
      }
      this.attached.set(document, detach)
      about.addEventListener('unload', () => this.attached.delete(document), { once: true })
    }

    openOverlay(window, path) {
      const { document } = window
      const { extension } = this
      this.overlays.get(document)?.()
      // Wo der Fokus stand, auch tief in der Anzeige der Mail: Dorthin kehrt er zurück
      const hadFocus = Services.focus.focusedElement

      const box = document.createElementNS(XHTML, 'div')
      box.id = OVERLAY_ID
      // no-drag: Unter dem Overlay liegt Thunderbirds Titelleiste, an der sich das Fenster ziehen
      // lässt. Ohne die Angabe nimmt Windows die Klicks dort dem Overlay weg (Kopf, «Schliessen»).
      const NO_DRAG = '-moz-window-dragging:no-drag;'
      box.setAttribute('style', `position:fixed;inset:0;z-index:2147483647;display:flex;${NO_DRAG}`)
      // Thunderbirds Druckvorschau legt sich in einem <stack> über den <browser>
      const stack = document.createXULElement('stack')
      stack.setAttribute('style', `flex:1;min-width:0;min-height:0;${NO_DRAG}`)
      const browser = document.createXULElement('browser')
      browser.setAttribute('type', 'content')
      browser.setAttribute('disableglobalhistory', 'true')
      browser.setAttribute('messagemanagergroup', 'webext-browsers')
      browser.setAttribute('webextension-view-type', 'popup')
      browser.setAttribute('tooltip', 'aHTMLTooltip')
      if (document.getElementById('browserContext'))
        browser.setAttribute('context', 'browserContext')
      // Die Seite malt ihren Hintergrund selbst; dahinter bleibt Thunderbird sichtbar
      browser.setAttribute('transparent', 'true')
      browser.toggleAttribute('nodefaultsrc', true)
      browser.setAttribute('maychangeremoteness', 'true')
      browser.setAttribute('initialBrowsingContextGroupId', extension.policy.browsingContextGroupId)
      if (extension.remote) {
        browser.toggleAttribute('remote', true)
        browser.setAttribute('remoteType', extension.remoteType)
      }
      browser.setAttribute('style', `width:100%;height:100%;background:transparent;${NO_DRAG}`)

      const load = () => {
        const { ExtensionParent } = ChromeUtils.importESModule(
          'resource://gre/modules/ExtensionParent.sys.mjs',
        )
        ExtensionParent.apiManager.emit('extension-browser-inserted', browser)
        browser.fixupAndLoadURIString(extension.baseURI.resolve(path), {
          triggeringPrincipal: extension.principal,
        })
        browser.focus()
      }
      // Das Ereignis kommt mitten im Einfügen; laden lässt sich der <browser> erst danach
      const loadSoon = () => window.setTimeout(() => box.isConnected && load(), 0)
      if (extension.remote) {
        browser.addEventListener('XULFrameLoaderCreated', loadSoon, { once: true })
      }

      // Kommt die Taste bei der Seite des Viewers an? Dann entscheidet sie selbst
      const isPageReady = () =>
        browser.currentURI?.schemeIs('moz-extension') && !browser.webProgress?.isLoadingDocument
      const onKey = (event) => {
        // Die Suche von Thunderbird und anderer Add-ins geht nicht hinter dem Overlay auf.
        // Abfangen kann das nur dieses Fenster: Strg+Umschalt+F löst Thunderbird aus, ohne die
        // Seite zu fragen. Strg+F allein gehört der Seite, für die Suche im PDF.
        const isForPage =
          event.key.toLowerCase() === 'f' &&
          !event.shiftKey &&
          event.target === browser &&
          isPageReady()
        if (isSearchKey(event) && !isForPage) {
          event.stopPropagation()
          event.preventDefault()
          return
        }
        // Esc schliesst auch, solange der Fokus noch in Thunderbird liegt
        if (event.key !== 'Escape') return
        event.stopPropagation()
        event.preventDefault()
        close()
      }
      const close = () => {
        if (this.overlays.get(document) !== close) return
        this.overlays.delete(document)
        window.removeEventListener('keydown', onKey, true)
        window.removeEventListener('unload', close)
        box.remove()
        try {
          if (hadFocus?.isConnected) Services.focus.setFocus(hadFocus, 0)
          else window.focus()
        } catch {
          // Die Stelle gibt es nicht mehr
        }
      }
      this.overlays.set(document, close)
      window.addEventListener('keydown', onKey, true)
      window.addEventListener('unload', close, { once: true })

      stack.append(browser)
      box.append(stack)
      ;(document.body ?? document.documentElement).append(box)
      if (!extension.remote) load()
    }

    /**
     * Zeigt einen Anhang, den ein anderes Linus-Add-in nennt: die Mail über Ordner und Message-ID,
     * den Anhang über seinen Teil. false, wenn es die Mail nicht gibt oder der Viewer den Anhang
     * nicht zeigt; dann öffnet ihn, wer gefragt hat.
     */
    showNamed({ accountId, path, headerMessageId, partName, name }) {
      if (!this.isRunning || !isViewable(name, '')) return false
      try {
        const header = findFolder(accountId, path)?.msgDatabase?.getMsgHdrForMessageID(
          headerMessageId,
        )
        const window = Services.wm.getMostRecentWindow('mail:3pane')
        const message = header && this.extension.messageManager.convert(header)
        if (!message?.id || !window) return false
        const query = `message=${message.id}&part=${encodeURIComponent(partName)}`
        this.openOverlay(window, `${PAGE}?${query}`)
        return true
      } catch (error) {
        console.error('[Linus-Mail-Viewer] Anhang nicht gezeigt', error)
        return false
      }
    }

    /** Schliesst das Overlay, in dem die aufrufende Seite steht */
    closeOverlayOf(browser) {
      const box = browser?.closest?.(`#${OVERLAY_ID}`)
      if (box) this.overlays.get(box.ownerDocument)?.()
    }
  }

  /** Eines je Add-in; das Skript läuft für jedes Add-in in seinem eigenen Bereich */
  let hook = null

  this.viewerHook = class extends ExtensionCommon.ExtensionAPI {
    /** Mit dem Add-in (`events` im Manifest), noch vor dem Hintergrundskript */
    onStartup() {
      hook ??= new Hook(this.extension)
      hook.start()
    }

    onShutdown() {
      hook?.stop()
    }

    getAPI(context) {
      return {
        viewerHook: {
          /** Schliesst das Overlay, aus dem der Aufruf kommt */
          close: async () => {
            hook?.closeOverlayOf(context.xulBrowser)
          },
          /** Zeigt den genannten Anhang im Overlay über dem Hauptfenster */
          showAttachment: async (target) => hook?.showNamed(target) ?? false,
          // Die Zeile mit der Adresse `moz-extension://…` über dem Tab «Einstellungen»:
          // Thunderbirds eigener Schalter am Tab, andere Tabs bleiben unberührt
          async hideAddressBar() {
            const root = context.xulBrowser?.closest('.contentTabInstance')
            if (!root?.querySelector('.contentTabToolbox')) return false
            root.setAttribute('tabtoolbar', 'false')
            return true
          },
        },
      }
    }
  }
}
