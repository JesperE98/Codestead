import { MemoryStorage, type SelfUpdate, type Storage } from "@codestead/ui";
import { afterEach, describe, expect, it } from "vitest";
import { Catalog } from "../src/core/Catalog.js";
import { CatalogAsset } from "../src/core/CatalogAsset.js";
import { CatalogChange } from "../src/core/CatalogChange.js";
import { CatalogTool } from "../src/core/CatalogTool.js";
import { type InstalledTool, installedTool } from "../src/core/InstalledTool.js";
import type { SandboxStatus } from "../src/core/SandboxProfile.js";
import type { AccountStatus } from "../src/core/Account.js";
import type { SyncStatus } from "../src/core/HubSync.js";
import type { AccountOutcome, HubApi, HubStartInfo, Outcome, TrayMenu } from "../src/HubApi.js";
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
  account: AccountStatus = { email: null, remembered: true };
  accountCalls: string[] = [];
  accountStatus = () => Promise.resolve(this.account);
  accountSendCode = async (email: string): Promise<AccountOutcome<null>> => {
    this.accountCalls.push(`send ${email}`);
    return { value: null };
  };
  accountVerifyCode = async (email: string, code: string): Promise<AccountOutcome<AccountStatus>> => {
    this.accountCalls.push(`verify ${email} ${code}`);
    if (code.replace(/\s+/g, "") !== "123456") return { error: "Token has expired or is invalid", problem: "code" };
    this.account = { email, remembered: true };
    return { value: this.account };
  };
  accountSignOut = async () => {
    this.accountCalls.push("signOut");
    return (this.account = { email: null, remembered: true });
  };
  accountDelete = async (): Promise<AccountOutcome<AccountStatus>> => {
    this.accountCalls.push("delete");
    return { value: (this.account = { email: null, remembered: true }) };
  };
  sync: SyncStatus = { state: "off", lastSynced: null, notice: false };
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
  /** The main process tells the window the sync's status. */
  emitSync(status: SyncStatus): void {
    this.sync = status;
    for (const l of this.syncListeners) l(status);
  }
  opened: string[] = [];
  openExternal = (url: string) => {
    this.opened.push(url);
    return Promise.resolve();
  };
  pickFile = () => Promise.resolve(null);
  pickFolder = () => Promise.resolve(null);
  smokeTestDone = () => {};
  quit = () => {};
}

const startInfo: HubStartInfo = { smokeTest: false, background: false, catalog: null, install: null, rid: "linux-x64", dataRoot: "/data/codestead", traySupported: true, autostartSupported: true, accounts: false };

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

  it("shows no account in the settings unless accounts are offered", async () => {
    await open();
    await act(async () => fireEvent.click(screen.getByLabelText("Settings")));
    expect(screen.getByText("Appearance")).toBeTruthy();
    expect(screen.queryByText("Account")).toBeNull();
    expect(document.querySelector(".hub-sync")).toBeNull();
  });

  it("signs in with a code from the mail, and signs out", async () => {
    const { api } = await open(new FakeApi(), noSelfUpdate, { ...startInfo, accounts: true });
    await act(async () => fireEvent.click(screen.getByLabelText("Settings")));
    expect(screen.getByText("Account")).toBeTruthy();
    expect(screen.getByText(/^Sign in with your e-mail/)).toBeTruthy();
    // What is saved, before signing in (docs/PRIVACY.md).
    act(() => fireEvent.click(screen.getByRole("button", { name: "What is saved with an account (privacy)" })));
    expect(api.opened).toEqual(["https://github.com/JesperE98/Codestead/blob/main/docs/PRIVACY.md"]);

    act(() => fireEvent.change(screen.getByLabelText("E-mail address"), { target: { value: "a@example.com" } }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send code" })));
    expect(screen.getByText("We sent a six-digit code to a@example.com. Type it here – it works for 15 minutes.")).toBeTruthy();

    act(() => fireEvent.change(screen.getByLabelText("Code"), { target: { value: "000000" } }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sign in" })));
    expect(screen.getByRole("alert").textContent).toBe("The code is wrong or has run out. Check it, or send a new one.");

    act(() => fireEvent.change(screen.getByLabelText("Code"), { target: { value: "123 456" } }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sign in" })));
    expect(screen.getByText("Signed in as a@example.com")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();

    // Deleting asks first; Cancel keeps the account.
    act(() => fireEvent.click(screen.getByRole("button", { name: "Delete account" })));
    expect(screen.getByText(/^Delete your account and the progress saved with it\?/)).toBeTruthy();
    act(() => fireEvent.click(screen.getByRole("button", { name: "Cancel" })));

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sign out" })));
    expect(screen.getByText(/^Sign in with your e-mail/)).toBeTruthy();
    expect(api.accountCalls).toEqual(["send a@example.com", "verify a@example.com 000000", "verify a@example.com 123 456", "signOut"]);
  });

  it("deletes the account after asking", async () => {
    const api = new FakeApi();
    api.account = { email: "a@example.com", remembered: false };
    await open(api, noSelfUpdate, { ...startInfo, accounts: true });
    await act(async () => fireEvent.click(screen.getByLabelText("Settings")));
    expect(screen.getByText(/^This computer has no safe place for the sign-in/)).toBeTruthy();

    act(() => fireEvent.click(screen.getByRole("button", { name: "Delete account" })));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Delete my account" })));
    expect(api.accountCalls).toEqual(["delete"]);
    expect(screen.getByText(/^Sign in with your e-mail/)).toBeTruthy();
  });

  it("shows the sync's status, says once that progress came from other computers, and syncs on request", async () => {
    const api = new FakeApi();
    api.account = { email: "a@example.com", remembered: true };
    api.sync = { state: "syncing", lastSynced: null, notice: false };
    await open(api, noSelfUpdate, { ...startInfo, accounts: true });
    expect(screen.getByRole("button", { name: "Syncing …" }).getAttribute("data-sync")).toBe("syncing");

    const at = new Date(2026, 10, 30, 14, 5).getTime();
    act(() => api.emitSync({ state: "synced", lastSynced: at, notice: true }));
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

    act(() => api.emitSync({ state: "offline", lastSynced: at, notice: false }));
    expect(screen.getByRole("button", { name: "No connection. Your progress is synced when you are online again." })).toBeTruthy();
    act(() => api.emitSync({ state: "off", lastSynced: null, notice: false }));
    expect(document.querySelector(".hub-sync")).toBeNull();
    expect(api.noticesShown).toBe(1);
  });
});
