/* Synthetic notes and PDFs only, dispatched by zotero-smoke-rdp.py. */
const settings = __TEST_SETTINGS__;
const folder = PathUtils.parent(settings.profile);
const resultPath = PathUtils.join(folder, "result.json");
const stage = settings.packages[0];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function runSmokeTest() {
  const result = { scenario: settings.scenario, status: "running", checks: [],
    version: Zotero.version, processID: Services.appinfo.processID, startedAt: new Date().toISOString() };
  let safeToQuit = false;
  function check(name, condition) {
    result.checks.push({ name, passed: !!condition });
    if (!condition) throw new Error("Failed: " + name);
  }
  async function waitFor(test, label) {
    const until = Date.now() + 30000;
    while (Date.now() < until) {
      const value = test();
      if (value) return value;
      await delay(100);
    }
    throw new Error("Timeout: " + label);
  }
  async function ready(handle, owner) {
    await waitFor(() => handle?.toolsWindow?.ReadingFlowApp && !handle.opening
      && handle.getState()?.item.key === owner.key && handle.editor.getCurrentInstance(), "tools for " + owner.key);
    await handle.editor.getCurrentInstance()._initPromise;
    check("native editor and pyramid bound to " + owner.key, handle.deck.selectedPanel === handle.panel
      && handle.note?.key === handle.getState().noteKey && handle.editor.item?.id === handle.note.id
      && (owner.isNote() ? handle.note.id === owner.id : handle.note.parentID === owner.id));
    return handle;
  }
  async function select(view, owner) {
    const pane = view.ownerDocument.defaultView.ZoteroPane;
    await pane.selectItems([owner.id], { libraryView: view, noWindowRestore: true });
    await waitFor(() => pane.libraryView === view && view.itemsView.getSelectedItems()[0]?.id === owner.id,
      "library selection " + owner.key);
  }
  async function clickRail(handle, owner) {
    const button = await waitFor(() => {
      const node = handle.button;
      return node?.isConnected && !node.hasAttribute("disabled") && !node.parentElement.hidden
        && node.getBoundingClientRect().width > 0 && node;
    }, "visible rail for " + owner.key);
    button.click();
    await waitFor(() => handle.deck.selectedPanel === handle.panel, "rail opened for " + owner.key);
    return ready(handle, owner);
  }
  async function draft(owner) {
    const path = PathUtils.join(settings.data, "reading-flow", owner.libraryID + "-" + owner.key + ".json");
    return JSON.parse(await IOUtils.readUTF8(path));
  }
  async function edit(handle, owner, text) {
    const win = handle.toolsWindow;
    if (win.document.getElementById("pyramid-area").hidden) win.document.getElementById("pyramid-toggle").click();
    const root = win.document.querySelector('.node[data-node-id="root"] .node-text');
    root.textContent = text;
    root.dispatchEvent(new win.Event("input", { bubbles: true }));
    await win.ReadingFlowApp.flushPendingSave();
    const saved = await draft(owner);
    check("local pyramid saved for " + owner.key, saved.item.key === owner.key
      && saved.noteKey === handle.note.key && saved.pyramid.text === text && saved.readingFlowSync.pending);
  }
  async function article(title) {
    const item = new Zotero.Item("journalArticle");
    item.libraryID = Zotero.Libraries.userLibraryID;
    item.setField("title", title);
    await item.saveTx();
    return item;
  }
  try {
    await Zotero.initializationPromise;
    check("verified disposable profile and library",
      PathUtils.normalize(Zotero.Profile.dir) === PathUtils.normalize(settings.profile)
      && PathUtils.normalize(Zotero.DataDirectory.dir) === PathUtils.normalize(settings.data));
    safeToQuit = true;
    check("Zotero 11 with no sync account", /^11\./.test(Zotero.version) && !Zotero.Users.getCurrentUserID());
    const host = await waitFor(() => Zotero.getMainWindow(), "main window");
    const pane = host.ZoteroPane, tabs = host.Zotero_Tabs;
    const viewA = await waitFor(() => pane.libraryView?.loaded && pane.libraryView, "initial library view");
    await viewA.itemsView.waitForLoad();
    const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
    const install = await AddonManager.getInstallForFile(Zotero.File.pathToFile(stage.path));
    check("current XPI accepted", !install.error);
    await install.install();
    const api = await waitFor(() => Zotero.ReadingFlow?.openItem && Zotero.ReadingFlow, "plugin startup");
    const addon = await AddonManager.getAddonByID("reading-flow@local");
    result.pluginVersion = addon.version;
    const installed = await IOUtils.read(PathUtils.join(settings.profile, "extensions", addon.id + ".xpi"));
    const expected = await IOUtils.read(stage.path);
    check("active package matches current build", addon.isActive && addon.version === stage.version
      && installed.length === expected.length && installed.every((byte, i) => byte === expected[i]));

    const first = await article("Library A"), second = await article("Library B");
    await select(viewA, first);
    const a = await ready(await api.openItem(first.id, host), first);
    const noteA = a.note.id;
    check("first tab owns its library sidebar", a.kind === "library" && a.libraryView === viewA
      && viewA.contains(a.panel) && viewA.contains(a.button));
    await edit(a, first, "Draft in A");

    const idB = tabs.addLibraryTab({ select: true });
    const viewB = await pane.waitForLibraryView(idB);
    await viewB.itemsView.waitForLoad();
    await select(viewB, second);
    const b = await waitFor(() => api.inspect(host).find(h => h.libraryView === viewB), "secondary tab sidebar");
    await clickRail(b, second);
    const noteB = b.note.id;
    check("second tab owns a separate sidebar and note", tabs.selectedID === idB && viewB !== viewA
      && b.kind === "library" && viewB.contains(b.panel) && viewB.contains(b.button) && noteB !== noteA);
    check("library sidebar element IDs are unique", ["panel", "frame", "editor"].every(name =>
      a[name].id && b[name].id && a[name].id !== b[name].id
      && host.document.getElementById(a[name].id) === a[name] && host.document.getElementById(b[name].id) === b[name]));
    await edit(b, second, "Draft in B");
    check("hidden first tab retains its own selection and draft", viewA.itemsView.getSelectedItems()[0]?.id === first.id
      && a.note.id === noteA && a.getState().pyramid.text === "Draft in A");

    const note = new Zotero.Item("note");
    note.libraryID = first.libraryID;
    note.setNote('<div data-schema-version="9"><p>Independent prose</p></div>');
    await note.saveTx();
    b.hide();
    await select(viewB, note);
    await clickRail(b, note);
    check("standalone note uses the second view without adding a template", tabs.selectedID === idB
      && !b.note.parentID && note.getNote().includes("Independent prose") && !note.getNote().includes("阅读时间"));
    await edit(b, note, "Standalone draft");
    b.hide();
    await select(viewB, second);
    const restored = await ready(await api.openItem(second.id, host), second);
    check("programmatic reopen stays in second tab and restores its own draft", tabs.selectedID === idB
      && restored === b && b.note.id === noteB && b.getState().pyramid.text === "Draft in B");
    b.hide();
    await select(viewB, first);
    await clickRail(b, first);
    check("opening the same paper in another tab leaves only one editable copy",
      a.deck.selectedPanel !== a.panel && b.note.id === noteA && b.getState().pyramid.text === "Draft in A");
    await edit(b, first, "Revised in B");
    tabs.close(idB);
    await waitFor(() => tabs.selectedID === viewA.tabID && !viewB.isConnected
      && !api.inspect(host).includes(b), "secondary sidebar cleanup");
    await clickRail(a, first);
    check("first sidebar survives closing the second tab", a.note.id === noteA && a.getState().pyramid.text === "Revised in B"
      && (await draft(second)).pyramid.text === "Draft in B" && (await draft(note)).pyramid.text === "Standalone draft");

    // A second attachment is necessary because openInWindow reuses any tab already displaying that item.
    for (const [owner, noteID, text, openInWindow] of [[first, noteA, "Revised in B", false], [second, noteB, "Draft in B", true]]) {
      const attachment = await Zotero.Attachments.importFromFile({
        file: PathUtils.join(folder, "reader-fixture.pdf"), parentItemID: owner.id
      });
      const reader = await Zotero.Reader.open(attachment.id, null, { openInWindow, window: host });
      await reader._initPromise;
      const win = reader._window;
      check(openInWindow ? "reader-only window has no library tab" : "PDF opens in original window",
        openInWindow ? win !== host && !win.ZoteroPane.libraryView : win === host);
      const handle = await ready(await api.openItem(attachment.id, win), owner);
      check("PDF uses parent note, draft and native annotation target for " + owner.key,
        handle.kind === "reader" && handle.hostWindow === win && win.Zotero_Tabs.selectedID === reader.tabID
        && handle.note.id === noteID && handle.getState().pyramid.text === text
        && win.ZoteroContextPane.activeEditor === handle.editor);
      if (openInWindow) check("opening tools in reader-only window creates no library view", !win.ZoteroPane.libraryView);
    }
    result.status = "passed";
  }
  catch (error) {
    result.status = "failed";
    result.error = { message: error.message || String(error), stack: error.stack || null };
    Zotero.logError(error);
  }
  finally {
    if (safeToQuit) {
      result.finishedAt = new Date().toISOString();
      try { await IOUtils.writeUTF8(resultPath, JSON.stringify(result, null, 2), { tmpPath: resultPath + ".tmp" }); }
      finally {
        delete Zotero.__readingFlowSmokePromise;
        delete Zotero.__readingFlowSmokeSandbox;
        Services.startup.quit(Components.interfaces.nsIAppStartup.eAttemptQuit);
      }
    }
  }
}
