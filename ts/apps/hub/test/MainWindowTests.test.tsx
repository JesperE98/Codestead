import { MemoryStorage, type SelfUpdate, type Storage } from "@codestead/ui";
import { afterEach, describe, expect, it } from "vitest";
import { Catalog } from "../src/core/Catalog.js";
import { CatalogAsset } from "../src/core/CatalogAsset.js";
import { CatalogChange } from "../src/core/CatalogChange.js";
import { CatalogTool } from "../src/core/CatalogTool.js";
import { type InstalledTool, installedTool } from "../src/core/InstalledTool.js";
import type { SandboxStatus } from "../src/core/SandboxProfile.js";
import type { SyncStatus } from "../src/core/HubSync.js";
import type { HubApi, HubStartInfo, Outcome, SyncChoice, TrayMenu } from "../src/HubApi.js";
import { MainWindow } from "../src/MainWindow.js";
import { MainWindowView } from "../src/MainWindow.Layout.js";
import { noSelfUpdate } from "../src/SelfUpdate.js";
import { setUpDocument } from "./jsdomRepoEnvironment.js";

// jsdom, set up here (see jsdomRepoEnvironment.ts), then the testing library. The file's worker ends with it.
await setUpDocument();
const { act, cleanup, fireEvent, render, screen, within } = await import("@testing-library/react");

// Not a port of a C# test (the C# window has none): the window's logic against a fake main process.

afterEach(cleanup);

const asset = new CatalogAsset({ url: "https://example.org/a.tar.gz", sha256: "0".repeat(64), size: 10, executable: "tool" });
const tool = (id: string, name: string, version: string, versions: string[] = []) =>
  new CatalogTool({
    id,
    name,
    version,
    description: { en: `${name} in English`, sv: `${name} på svenska` },
    changes: versions.map((v) => new CatalogChange({ version: v, date: "2026-11-01", changes: { en: [`${name} ${v} news`] } })),
    assets: { "linux-x64": asset },
  });

class FakeApi implements HubApi {
  readonly selfUpdate = noSelfUpdate;
  readonly storages = new Map<string, MemoryStorage>();
  installedList: InstalledTool[] = [installedTool("codestead-linux", "0.6.3", "Codestead.Linux", null, "/x")];
  catalog = new Catalog({ schema: 1, generated: "2026", tools: [tool("codestead-gp", "Codestead GP", "0.2.5", ["0.2.5"]), tool("codestead-hub", "Codestead", "9.9.9"), tool("codestead-linux", "Codestead Linux", "0.6.5", ["0.6.5", "0.6.4", "0.6.3"])] });
  launched: string[] = [];
  hidden: TrayMenu[] = [];
  closeToTray: boolean | null = null;
  info = (): Promise<HubStartInfo> => Promise.resolve(startInfo);
  storage = (id: string): Storage => {
    if (!this.storages.has(id)) this.storages.set(id, new MemoryStorage());
    return this.storages.get(id)!;
  };
  loadCatalog = () => Promise.resolve({ catalogJson: new TextDecoder().decode(Catalog.serialize(this.catalog)), fromCache: false, problem: null });
  installedTools = () => Promise.resolve([...this.installedList]);
  install = async (id: string, progress: (f: number) => void): Promise<Outcome<InstalledTool>> => {
    progress(0.5);
    progress(1);
    const t = this.catalog.find(id)!;
    const before = this.installedList.find((x) => x.id === id);
    const done = installedTool(id, t.version, "tool", before?.version ?? null, "/x");
    this.installedList = [...this.installedList.filter((x) => x.id !== id), done];
    return { value: done };
  };
  rollBack = () => Promise.resolve(null);
  uninstall = async (id: string): Promise<Outcome<null>> => {
    this.installedList = this.installedList.filter((x) => x.id !== id);
    return { value: null };
  };
  launch = async (id: string): Promise<Outcome<null>> => {
    this.launched.push(id);
    return { value: null };
  };
  smokeLaunch = () => Promise.resolve({ error: "not here" });
  hideToBackground = async (menu: TrayMenu) => void this.hidden.push(menu);
  showFromBackground = () => Promise.resolve();
  onShown = () => {};
  onOpenRequested = () => {};
  onHideRequested = () => {};
  setCloseToTray = (v: boolean) => void (this.closeToTray = v);
  setTrayToolTip = () => {};
  startsWithComputer = () => Promise.resolve(false);
  setStartsWithComputer = () => Promise.resolve();
  sandbox: SandboxStatus = { state: "not-needed" };
  sandboxResult: Outcome<SandboxStatus> = { value: { state: "on", profile: "/etc/apparmor.d/codestead-user-1000" } };
  sandboxCalls = 0;
  sandboxStatus = () => Promise.resolve(this.sandbox);
  enableSandbox = async (): Promise<Outcome<SandboxStatus>> => {
    this.sandboxCalls++;
    if ("value" in this.sandboxResult) this.sandbox = this.sandboxResult.value;
    return this.sandboxResult;
  };
  sync: SyncStatus = { state: "off", folder: null, lastSynced: null, notice: false };
  private readonly syncListeners: ((s: SyncStatus) => void)[] = [];
  syncNowCalls = 0;
  noticesShown = 0;
  syncStatus = () => Promise.resolve(this.sync);
  onSyncStatus = (listener: (s: SyncStatus) => void) => void this.syncListeners.push(listener);
  syncNow = async () => {
    this.syncNowCalls++;
    return this.sync;
  };
  syncNoticeShown = () => {
    this.noticesShown++;
    this.sync = { ...this.sync, notice: false };
  };
  /** What the folder dialog gives, in turn: a folder, Cancel or the hub's data folder. */
  choices: { choice: SyncChoice; folder?: string }[] = [];
  syncChooseFolder = async (): Promise<SyncChoice> => {
    const next = this.choices.shift() ?? { choice: "cancelled" };
    if (next.choice === "chosen") this.emitSync({ state: "synced", folder: next.folder ?? null, lastSynced: null, notice: false });
    return next.choice;
  };
  syncStopCalls = 0;
  syncStop = async () => {
    this.syncStopCalls++;
    this.emitSync({ state: "off", folder: null, lastSynced: null, notice: false });
  };
  /** The main process tells the window the sync's status. */
  emitSync(status: SyncStatus): void {
    this.sync = status;
    for (const l of this.syncListeners) l(status);
  }
  openExternal = () => Promise.resolve();
  pickFile = () => Promise.resolve(null);
  pickFolder = () => Promise.resolve(null);
  smokeTestDone = () => {};
  quit = () => {};
}

const startInfo: HubStartInfo = { smokeTest: false, background: false, catalog: null, install: null, rid: "linux-x64", dataRoot: "/data/codestead", traySupported: true, autostartSupported: true, sync: false };

async function open(api = new FakeApi(), selfUpdate: SelfUpdate = noSelfUpdate, info: HubStartInfo = startInfo) {
  const w = new MainWindow(api, info, selfUpdate);
  render(<MainWindowView w={w} />);
  await act(() => w.start());
  w.dispose();
  return { w, api };
}

const card = (id: string) => within(document.querySelector<HTMLElement>(`[data-tool="${id}"]`)!);

describe("MainWindowTests", () => {
  it("lists the catalog's tools with their state, without the hub, and offers the hub's update", async () => {
    await open();
    expect(card("codestead-linux").getByText("Installed: 0.6.3 · Latest version: 0.6.5")).toBeTruthy();
    expect(card("codestead-gp").getByText("Latest version: 0.2.5")).toBeTruthy();
    expect(document.querySelector('[data-tool="codestead-hub"]')).toBeNull();
    expect(screen.getByText("A new version of Codestead is available: 9.9.9")).toBeTruthy();
    expect(screen.getByText("Download the new version")).toBeTruthy();
  });

  it("installed as a native package: the update button, the password note, and the download page when it fails", async () => {
    const seen: number[] = [];
    let fail = true;
    const native: SelfUpdate = {
      canUpdateItself: true,
      asksForPassword: true,
      check: () => Promise.resolve("9.9.9"),
      downloadAndRestart: async (progress) => {
        for (const p of [0, 100, -1]) progress(p), seen.push(p);
        if (fail) throw new Error("The password dialog was closed, so the update was not installed.");
      },
    };
    const { w } = await open(new FakeApi(), native);
    expect(screen.getByText("A new version of Codestead is available: 9.9.9")).toBeTruthy();
    expect(screen.getByText("Your system will ask for your password to install the update.")).toBeTruthy();
    expect(screen.queryByText("Download the new version")).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Update and restart" })));
    expect(seen).toEqual([0, 100, -1]);
    expect(screen.getByText(/^The update was not installed: The password dialog was closed/)).toBeTruthy();
    expect(screen.getByText("Download the new version")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Update and restart" })).toBeNull();
    // While the system installs it.
    fail = false;
    w.hubUpdateFailed = null;
    w.hubUpdateProgress = -1;
    act(() => w.render());
    expect(screen.getByText("Installing the update – your system asks for your password …")).toBeTruthy();
  });

  it("installs, shows the news of an update and tells the tool they were seen", async () => {
    const { api } = await open();
    await act(async () => fireEvent.click(card("codestead-linux").getByRole("button", { name: /Update to 0.6.5/ })));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("What's new in Codestead Linux")).toBeTruthy();
    expect(within(dialog).queryByText("Codestead Linux 0.6.4 news")).toBeTruthy();
    expect(within(dialog).queryByText("Codestead Linux 0.6.3 news")).toBeNull();
    expect(api.storages.get("codestead-linux")!.loadText("whatsnew")).toBe('{"seen":"0.6.5"}');
    act(() => fireEvent.keyDown(window, { key: "Escape" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(card("codestead-linux").getByText("Installed: 0.6.5 · up to date")).toBeTruthy();
  });

  it("opens a tool and hides in the tray while it runs", async () => {
    const { api } = await open();
    await act(async () => fireEvent.click(card("codestead-linux").getByRole("button", { name: /Open/ })));
    expect(api.launched).toEqual(["codestead-linux"]);
    expect(api.hidden[0]).toEqual({ show: "Show Codestead", tools: [{ id: "codestead-linux", label: "Open Codestead Linux" }], quit: "Quit" });
  });

  it("uninstalls after asking", async () => {
    const { api } = await open();
    act(() => fireEvent.click(card("codestead-linux").getByText("Uninstall")));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Uninstall Codestead Linux?")).toBeTruthy();
    await act(async () => fireEvent.click(within(dialog).getAllByText("Uninstall").at(-1)!));
    expect(api.installedList).toEqual([]);
    expect(card("codestead-linux").getByText("Latest version: 0.6.5")).toBeTruthy();
  });

  it("medan ett verktyg öppnas väntar dess andra knappar, och två klick öppnar det en gång", async () => {
    const api = new FakeApi();
    let started: () => void = () => {};
    api.launch = async (id: string) => {
      api.launched.push(id);
      await new Promise<void>((r) => (started = r)); // its sync, then the start
      return { value: null };
    };
    const { w } = await open(api);
    await act(async () => fireEvent.click(card("codestead-linux").getByRole("button", { name: /Open/ })));
    const button = (name: RegExp) => card("codestead-linux").getByRole("button", { name }) as HTMLButtonElement;
    expect(button(/Open/).disabled).toBe(true);
    expect(button(/Uninstall/).disabled).toBe(true);
    expect(button(/Update to 0.6.5/).disabled).toBe(true);
    await act(() => w.open("codestead-linux", "Codestead Linux"));
    await act(() => w.install(api.catalog.find("codestead-linux")!, asset));
    expect(api.launched).toEqual(["codestead-linux"]);
    expect(api.installedList[0]!.version).toBe("0.6.3");
    await act(async () => started());
    expect(button(/Open/).disabled).toBe(false);
  });

  it("automatiska uppdateringar: en omgång i taget, även när två uppdateringar av katalogen överlappar", async () => {
    const api = new FakeApi();
    api.installedList = [...api.installedList, installedTool("codestead-gp", "0.2.4", "Codestead.GP", null, "/x")];
    const { w } = await open(api);
    const installs: string[] = [];
    const install = api.install;
    // Codestead Linux downloads slowly, Codestead GP fast.
    api.install = async (id, progress) => {
      installs.push(id);
      await new Promise((r) => setTimeout(r, id === "codestead-linux" ? 30 : 1));
      return install(id, progress);
    };
    w.state.autoInstallUpdates = true;
    // A second refresh starts a round while the first one still downloads Codestead Linux.
    const first = w.installUpdatesByItself();
    await new Promise((r) => setTimeout(r, 5));
    const second = w.installUpdatesByItself();
    await act(() => Promise.all([first, second]).then(() => {}));
    expect(installs.sort()).toEqual(["codestead-gp", "codestead-linux"]);
    expect(card("codestead-linux").getByText("Installed: 0.6.5 · up to date")).toBeTruthy();
    expect(card("codestead-gp").getByText("Installed: 0.2.5 · up to date")).toBeTruthy();
    // The next round sees the versions installed now, and has nothing to do.
    await act(() => w.installUpdatesByItself());
    expect(installs).toHaveLength(2);
  });

  it("saves the settings in the C# hub's state.json", async () => {
    const { api } = await open();
    act(() => fireEvent.click(screen.getByLabelText("Settings")));
    act(() => fireEvent.click(screen.getByRole("switch", { name: "The close button hides the hub in the system tray" })));
    expect(api.closeToTray).toBe(true);
    act(() => fireEvent.click(screen.getByText("Svenska")));
    expect(screen.getByText("Dina verktyg")).toBeTruthy();
    expect(JSON.parse(api.storages.get("codestead-hub")!.loadText("state")!)).toEqual({
      lang: "sv",
      hideOnToolOpen: true,
      closeToTray: true,
      autoCheckUpdates: true,
      autoInstallUpdates: false,
      sandboxOfferDismissed: false,
    });
  });

  it("offers Chromium's sandbox for the tools where AppArmor restricts it, until it is on or turned down", async () => {
    // Not needed (or the hub's package profile covers the tools): nothing is shown.
    await open();
    expect(screen.queryByText("Turn on Chromium's sandbox for your tools?")).toBeNull();
    cleanup();

    const api = new FakeApi();
    api.sandbox = { state: "off", profile: "/etc/apparmor.d/codestead-user-1000" };
    api.sandboxResult = { error: "The password dialog was closed, so nothing was changed." };
    const { w } = await open(api);
    expect(screen.getByText("Turn on Chromium's sandbox for your tools?")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Turn on" })));
    expect(api.sandboxCalls).toBe(1);
    expect(screen.getByText("Chromium's sandbox was not turned on: The password dialog was closed, so nothing was changed.")).toBeTruthy();
    // Again, and it works: the offer goes, the settings say so.
    api.sandboxResult = { value: { state: "on", profile: "/etc/apparmor.d/codestead-user-1000" } };
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Turn on" })));
    expect(api.sandboxCalls).toBe(2);
    expect(w.sandbox).toBe("on");
    expect(screen.queryByText("Turn on Chromium's sandbox for your tools?")).toBeNull();
    act(() => fireEvent.click(screen.getByLabelText("Settings")));
    expect(screen.getByText("On: an AppArmor profile lets your tools use Chromium's sandbox.")).toBeTruthy();
  });

  it("“Not now” hides the offer for good; the settings still have it", async () => {
    const api = new FakeApi();
    api.sandbox = { state: "off" };
    await open(api);
    act(() => fireEvent.click(screen.getByRole("button", { name: "Not now" })));
    expect(screen.queryByText("Turn on Chromium's sandbox for your tools?")).toBeNull();
    expect(JSON.parse(api.storages.get("codestead-hub")!.loadText("state")!).sandboxOfferDismissed).toBe(true);
    cleanup();
    // The next start: not offered on the page again, but in the settings.
    await open(api);
    expect(screen.queryByText("Turn on Chromium's sandbox for your tools?")).toBeNull();
    act(() => fireEvent.click(screen.getByLabelText("Settings")));
    expect(screen.getByText(/^Your tools run without Chromium's sandbox/)).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Turn on (asks for your password)" })));
    expect(api.sandboxCalls).toBe(1);
    // No tool installed yet: nothing to offer on the page.
    cleanup();
    const empty = new FakeApi();
    empty.sandbox = { state: "off" };
    empty.installedList = [];
    await open(empty);
    expect(screen.queryByText("Turn on Chromium's sandbox for your tools?")).toBeNull();
  });

  it("shows no sync in the settings unless syncing is offered", async () => {
    await open();
    await act(async () => fireEvent.click(screen.getByLabelText("Settings")));
    expect(screen.getByText("Appearance")).toBeTruthy();
    expect(screen.queryByText("Sync")).toBeNull();
    expect(document.querySelector(".hub-sync")).toBeNull();
  });

  it("chooses a sync folder, refuses the hub's data folder, and stops syncing", async () => {
    const api = new FakeApi();
    api.choices = [{ choice: "cancelled" }, { choice: "data-folder" }, { choice: "chosen", folder: "G:\My Drive\Codestead" }];
    await open(api, noSelfUpdate, { ...startInfo, sync: true });
    expect(document.querySelector(".hub-sync")).toBeNull();
    await act(async () => fireEvent.click(screen.getByLabelText("Settings")));
    expect(screen.getByText("Sync")).toBeTruthy();
    expect(screen.getByText(/^Keep the same progress on all your computers/)).toBeTruthy();

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Choose folder …" })));
    expect(screen.queryByText(/hub's own data folder/)).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Choose folder …" })));
    expect(screen.getByText("That is the hub's own data folder. Choose a folder in your cloud service instead.")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Choose folder …" })));
    expect(screen.getByText("Syncing with the folder")).toBeTruthy();
    expect(screen.getByText("G:\My Drive\Codestead")).toBeTruthy();
    expect(screen.getByText("Not synced yet.")).toBeTruthy();
    expect(screen.queryByText(/hub's own data folder/)).toBeNull();
    expect(document.querySelector(".hub-sync")).not.toBeNull();

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Stop syncing" })));
    expect(api.syncStopCalls).toBe(1);
    expect(screen.getByRole("button", { name: "Choose folder …" })).toBeTruthy();
    expect(document.querySelector(".hub-sync")).toBeNull();
  });

  it("shows the sync's status, says once that progress came from other computers, and syncs on request", async () => {
    const api = new FakeApi();
    api.sync = { state: "syncing", folder: "/home/a/Dropbox/Codestead", lastSynced: null, notice: false };
    await open(api, noSelfUpdate, { ...startInfo, sync: true });
    expect(screen.getByRole("button", { name: "Syncing …" }).getAttribute("data-sync")).toBe("syncing");

    const at = new Date(2026, 10, 30, 14, 5).getTime();
    act(() => api.emitSync({ state: "synced", folder: "/home/a/Dropbox/Codestead", lastSynced: at, notice: true }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Your progress is here")).toBeTruthy();
    expect(api.noticesShown).toBe(1);
    act(() => fireEvent.click(within(dialog).getByRole("button", { name: "OK" })));
    expect(screen.queryByRole("dialog")).toBeNull();
    const time = new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    expect(screen.getByRole("button", { name: `Last synced ${time}.` })).toBeTruthy();

    // The settings: the same line and Sync now.
    await act(async () => fireEvent.click(screen.getByLabelText("Settings")));
    expect(within(screen.getByRole("dialog")).getByText(`Last synced ${time}.`)).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sync now" })));
    expect(api.syncNowCalls).toBe(1);
    act(() => fireEvent.keyDown(document, { key: "Escape" }));

    act(() => api.emitSync({ state: "unreachable", folder: "/home/a/Dropbox/Codestead", lastSynced: at, notice: false }));
    expect(screen.getByRole("button", { name: "The sync folder cannot be reached. Is the drive connected and the cloud service running?" })).toBeTruthy();
    act(() => api.emitSync({ state: "off", folder: null, lastSynced: null, notice: false }));
    expect(document.querySelector(".hub-sync")).toBeNull();
    expect(api.noticesShown).toBe(1);
  });
});
