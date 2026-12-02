import { type ChildProcess } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { isAbsolute, join, relative, resolve } from "node:path";
import { appSelfUpdate, detectNativeInstall, electronGet, launcherOf, type NativeInstall, runVelopackHooks, serveSelfUpdate } from "@codestead/ui/electron-main";
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, shell } from "electron";
import iconData from "../../../../src/Hub/Codestead.Hub/Assets/icon.png?inline";
import { FolderBackend, NodeFolder, SyncFolderMissing } from "@codestead/sync/node";
import { Catalog } from "../src/core/Catalog.js";
import { CatalogClient } from "../src/core/CatalogClient.js";
import { CatalogVerifier } from "../src/core/CatalogVerifier.js";
import { Autostart } from "../src/core/Autostart.js";
import { messageOf } from "../src/core/Errors.js";
import { fetchHttpClient } from "../src/core/Http.js";
import { HubSync } from "../src/core/HubSync.js";
import { Platform } from "../src/core/Platform.js";
import { isSafeId } from "../src/core/SafeId.js";
import { enableSandbox, processSandboxEnvironment, sandboxStatus } from "../src/core/SandboxProfile.js";
import { KeyedQueue } from "@codestead/common";
import { SingleInstance } from "@codestead/ui/single-instance";
import { ToolStore } from "../src/core/ToolStore.js";
import { TraySupport } from "../src/core/TraySupport.js";
import type { CatalogLoad, HubStartInfo, Outcome, SyncChoice, TrayMenu } from "../src/HubApi.js";
import { HubInfo } from "../src/HubInfo.js";
import { HubOptions } from "../src/HubOptions.js";
import { type Args, emit, type HubEvents, serveIpc } from "../src/ipc.js";
import { FileStorage } from "@codestead/ui/file-storage";
import { HubTray } from "./HubTray.js";

// The hub's main process: Program.cs (--version, one hub per user, the options), App.axaml.cs (the window, starting in
// the background) and the parts of MainWindow that need the file system, the network or processes – the ToolStore,
// the CatalogClient, starting tools, the tray (MainWindow.Background.cs) and the smoke test's end.

// Velopack's install/update hooks first (C#: VelopackApp.Build().Run() first in Program.Main); it ends the process
// when Setup.exe or an update started the hub for one of them.
runVelopackHooks();

// The built-in public key for catalog.json (build/catalog-signing.pub.pem), when the repository has one (HubInfo.cs's
// CatalogPublicKey; only the main process has it). The hub's own native update always uses this key, never
// --public-key.
const catalogKeys = import.meta.glob<string>("../../../../build/catalog-signing.pub.pem", { query: "?raw", import: "default", eager: true });
const catalogPublicKey: string | null = Object.values(catalogKeys)[0] ?? null;

const args = process.argv.slice(1);
/** CODESTEAD_HUB_E2E=1: the end-to-end tests give their own catalog (see HubOptions.parse). */
const options = HubOptions.parse(args, process.cwd(), process.env.CODESTEAD_HUB_E2E === "1");

const dataRoot = Platform.dataRoot();
const rid = Platform.rid();
const store = new ToolStore(dataRoot);
/** Each tool's install, uninstall, roll-back and launch, one at a time: two of them never touch its folder at once. */
const toolWork = new KeyedQueue();
/** C#: new HttpClient { Timeout = 10 minutes }; Electron's net.fetch uses the system's proxy settings. */
const http = fetchHttpClient((url, init) => net.fetch(url, init), 10 * 60 * 1000);
const verifier = new CatalogVerifier(options.publicKeyFile !== null ? readFileSync(options.publicKeyFile, "utf8") : catalogPublicKey);
const catalogClient = new CatalogClient(http, verifier, join(dataRoot, "hub", "catalog"), options.catalog ?? CatalogClient.defaultUrl(HubInfo.releasesRepo));
const autostart = new Autostart(HubInfo.id);
const traySupported = !options.smokeTest && TraySupport.available();

/** Syncing the tools' files with the folder the student chose (core/HubSync.ts; docs/PLAN-SYNK.md). */
let hubSync: HubSync | null = null;
/** The chosen sync folder (saved in the hub's folder as sync.json), or null. */
let syncFolder: string | null = null;

/** The last catalog loaded: installs use its packages (C# installs from the catalog the window shows). */
let catalog: Catalog | null = null;
let window: BrowserWindow | null = null;
let tray: HubTray | null = null;
let quitting = false;
let closeToTray = false;
let instance: SingleInstance | null = null;
/** Started at login (--background) and not asked to show itself since. */
let background = options.background;
/** The tools started from the hub that still run. */
const running = new Map<number, ChildProcess>();
/** How many of each tool run (the sync leaves them alone). */
const runningTools = new Map<string, number>();

/** Where the sync keeps its bases and backups for a tool and a sync folder: <data root>/sync/<folder's hash>/<tool>/. */
function syncState(folder: string, ...parts: string[]): string {
  return join(dataRoot, "sync", createHash("sha256").update(folder).digest("hex").slice(0, 16), ...parts);
}

/** The sync folder saved last time, if it still makes sense. */
function loadSyncFolder(): string | null {
  try {
    const v = JSON.parse(FileStorage.forTool(HubInfo.id).loadText("sync") ?? "null") as { folder?: unknown } | null;
    return typeof v?.folder === "string" && isAbsolute(v.folder) ? v.folder : null;
  } catch {
    return null;
  }
}

/** The folder is the data root, inside it or around it: the sync would write the tools' files over themselves. */
function overlapsData(folder: string): boolean {
  const inside = (outer: string, inner: string) => {
    const r = relative(outer, inner);
    return r === "" || (!r.startsWith("..") && !isAbsolute(r));
  };
  const a = resolve(folder), b = resolve(dataRoot);
  return inside(a, b) || inside(b, a);
}

/** Uses this sync folder from now on (null: stop syncing); the bases of the last one are of no use. */
function setSyncFolder(folder: string | null): void {
  syncFolder = folder;
  FileStorage.forTool(HubInfo.id).saveText("sync", JSON.stringify({ folder }));
  // After a sync that is still running with the old folder, which would write its bases again.
  const forget = () => rmSync(join(dataRoot, "sync"), { recursive: true, force: true });
  if (hubSync === null) forget();
  else void hubSync.folderChanged(forget);
}
/** Installed as a .deb/.rpm/Arch package (asked of the package manager before the window asks about updates). */
let nativeInstall: NativeInstall | null = null;

const icon = nativeImage.createFromDataURL(iconData);

/** An event of the IPC contract (src/ipc.ts) to the window, if it is there. */
function send<K extends keyof HubEvents>(name: K, ...args: Args<HubEvents[K]>): void {
  if (window && !window.isDestroyed()) emit(window.webContents, name, ...args);
}

function createWindow(): void {
  window = new BrowserWindow({
    title: HubInfo.name,
    width: 980,
    height: 720,
    minWidth: 640,
    minHeight: 480,
    icon,
    show: false,
    backgroundColor: "#f6f7f9",
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.on("page-title-updated", (e) => e.preventDefault());
  // Links open in the browser, never in the hub's window.
  window.webContents.setWindowOpenHandler(({ url }) => {
    void openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (e, url) => {
    if (url !== window?.webContents.getURL()) {
      e.preventDefault();
      void openExternal(url);
    }
  });
  window.once("ready-to-show", () => {
    if (!background) window?.show();
    else if (!traySupported) {
      // Started at login without a tray: minimised.
      window?.showInactive();
      window?.minimize();
    }
    // Started at login with a tray: the window calls hideToBackground once it has its texts.
  });
  // The close button hides the hub in the tray when the setting says so.
  window.on("close", (e) => {
    if (quitting || options.smokeTest || !closeToTray) return;
    e.preventDefault();
    send("hideRequested");
  });
  // The hub can live in the tray with its window hidden, so it ends when the window really closes.
  window.on("closed", () => {
    window = null;
    tray?.dispose();
    app.quit();
  });
  if (options.smokeTest) {
    window.webContents.on("render-process-gone", (_e, details) => smokeTestDone(false, `the window's process ended (${details.reason})`));
    window.webContents.on("preload-error", (_e, _path, error) => smokeTestDone(false, `preload: ${messageOf(error)}`));
    // Never hang an installation test.
    setTimeout(() => smokeTestDone(false, "the smoke test did not finish in 5 minutes"), 5 * 60 * 1000).unref();
  }

  const devServer = process.env.VITE_DEV_SERVER_URL;
  if (devServer) void window.loadURL(devServer);
  else void window.loadFile(join(__dirname, "..", "dist", "index.html"));
}

function hideToBackground(menu: TrayMenu): void {
  if (!window) return;
  if (tray === null) {
    window.minimize();
    return;
  }
  tray.setMenu(menu.show, menu.tools, menu.quit);
  tray.visible = true;
  window.hide();
}

/** Shows the window again (tray click, a second start of the hub, or the last tool closed). */
function showFromBackground(): void {
  if (!window) return;
  window.show();
  if (window.isMinimized()) window.restore();
  window.focus();
  if (tray !== null) tray.visible = false;
  send("shown");
}

function quit(): void {
  quitting = true;
  tray?.dispose();
  window?.close();
}

async function openExternal(url: string): Promise<void> {
  let protocol = "";
  try {
    protocol = new URL(url).protocol;
  } catch {
    return;
  }
  if (protocol === "https:" || protocol === "http:") await shell.openExternal(url);
}

/**
 * The hub's own updates. A native package learns of a new hub, and the SHA-256 of its package, from the signed catalog
 * of the releases repository, checked with the built-in key (not the catalog of --catalog/--public-key, which only the
 * tool list of the smoke tests uses), and starts again as `relaunchArgs`.
 */
function selfUpdate(relaunchArgs: readonly string[], inheritOutput: boolean) {
  return appSelfUpdate({
    releasesRepo: HubInfo.releasesRepo,
    packageId: HubInfo.id,
    currentVersion: HubInfo.version,
    nativeInstall,
    catalogPublicKey,
    exit: () => app.exit(0),
    get: electronGet(net),
    relaunch: { executable: launcherOf(process.execPath), args: relaunchArgs, inheritOutput },
    log: (line) => console.log(`SELF-UPDATE ${line}`),
  });
}

/**
 * --smoke-test --self-update-test (packaging/native-update-test.sh): the update button of a hub installed as a native
 * package, without the window – the signed catalog of the releases repository names a newer hub, which is downloaded
 * from its release, checked against the catalog, installed and started with the same smoke test (its output goes to
 * this one's). The test cannot give it another catalog or key: it answers for github.com and changes the installed key.
 */
async function selfUpdateTest(): Promise<void> {
  const updater = selfUpdate(
    args.filter((a) => a !== "--self-update-test"),
    true,
  );
  console.log(
    `SELF-UPDATE ${HubInfo.version}: installed as ${nativeInstall?.kind ?? "no native package"}, ` +
      `canUpdateItself=${updater.canUpdateItself}, asksForPassword=${updater.asksForPassword === true}`,
  );
  const version = await updater.check();
  if (version === null) throw new Error("no newer hub in the catalog");
  console.log(`SELF-UPDATE available: ${version}`);
  let shown: number | null = null;
  await updater.downloadAndRestart((percent) => {
    const step = percent < 0 ? -1 : Math.floor(percent / 50);
    if (step === shown) return;
    shown = step;
    console.log(percent < 0 ? "SELF-UPDATE installing" : `SELF-UPDATE downloading ${percent} %`);
  });
}

let smokeFinished = false;
function smokeTestDone(ok: boolean, text: string): void {
  if (smokeFinished) return;
  smokeFinished = true;
  if (ok) console.log(`SMOKE OK ${HubInfo.name} ${HubInfo.version} (${text})`);
  else console.error("SMOKE FAILED: " + text);
  app.exit(ok ? 0 : 1);
}

function outcome<T>(action: () => Promise<T>): Promise<Outcome<T>> {
  return action().then(
    (value) => ({ value }),
    (e: unknown) => ({ error: messageOf(e) }),
  );
}

function registerIpc(): void {
  const info: HubStartInfo = {
    smokeTest: options.smokeTest,
    background,
    catalog: options.catalog?.href ?? null,
    install: options.install,
    rid,
    dataRoot: store.root,
    traySupported,
    autostartSupported: Autostart.supported(),
    sync: hubSync !== null,
  };
  // The IPC contract (src/ipc.ts), for the hub's own window only.
  const ipc = serveIpc(ipcMain, (sender) => window !== null && sender === window.webContents);
  ipc.handle("info", () => info);

  // Storage: the hub's own and each tool's data folder (ids and names are checked: they become paths).
  const storageFor = (toolId: unknown, name: unknown) => {
    if (typeof toolId !== "string" || !isSafeId(toolId) || typeof name !== "string" || !/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(name)) return null;
    return FileStorage.forTool(toolId);
  };
  ipc.handleSync("storageLoad", (toolId, name) => storageFor(toolId, name)?.loadText(name) ?? null);
  ipc.handleSync("storageSave", (toolId, name, json: unknown) => {
    if (typeof json === "string") storageFor(toolId, name)?.saveText(name, json);
    return null;
  });
  ipc.handleSync("storageRemove", (toolId, name) => {
    storageFor(toolId, name)?.remove(name);
    return null;
  });

  ipc.handle("loadCatalog", async (): Promise<CatalogLoad> => {
    try {
      const r = await catalogClient.load();
      catalog = r.catalog;
      return { catalogJson: new TextDecoder().decode(Catalog.serialize(r.catalog)), fromCache: r.fromCache, problem: r.problem };
    } catch (e) {
      return { error: messageOf(e) };
    }
  });
  ipc.handle("installedTools", () => store.all());
  ipc.handle("install", (sender, call, toolId) =>
    outcome(async () => {
      const tool = catalog?.find(toolId) ?? null;
      if (tool === null) throw new Error(`${toolId} is not in the catalog.`);
      const asset = rid === null ? null : tool.assetFor(rid);
      if (asset === null) throw new Error(`${toolId} has no package for ${rid}.`);
      return await toolWork.run(toolId, () =>
        store.install(tool, asset, http, (fraction) => {
          emit(sender, "progress", call, fraction);
        }),
      );
    }),
  );
  ipc.handle("rollBack", (_sender, toolId) => toolWork.run(toolId, () => store.rollBack(toolId)));
  ipc.handle("uninstall", (_sender, toolId) => outcome(async () => (await toolWork.run(toolId, () => store.uninstall(toolId)), null)));
  ipc.handle("launch", (sender, call, toolId) =>
    outcome(async () => {
      // Counted as running from now on, so that no sync writes the tool's files while it starts – but for its own
      // sync just before (not for long: a slow network must not stop the tool).
      runningTools.set(toolId, (runningTools.get(toolId) ?? 0) + 1);
      const ended = () => {
        const left = (runningTools.get(toolId) ?? 1) - 1;
        if (left > 0) runningTools.set(toolId, left);
        else {
          runningTools.delete(toolId);
          hubSync?.afterExit(toolId);
        }
      };
      let child;
      try {
        await hubSync?.beforeLaunch(toolId);
        child = await toolWork.run(toolId, () => store.launch(toolId, []));
      } catch (error) {
        ended();
        throw error;
      }
      running.set(call, child);
      child.once("exit", () => {
        running.delete(call);
        ended();
        emit(sender, "exited", call);
      });
      return null;
    }),
  );
  ipc.handle("smokeLaunch", (_sender, toolId) =>
    outcome(async () => {
      const child = await toolWork.run(toolId, () => store.launch(toolId, ["--smoke-test"], true));
      let output = "";
      child.stdout?.setEncoding("utf8").on("data", (d: string) => (output += d));
      const exitCode = await new Promise<number | null>((resolve) => {
        const timer = setTimeout(() => {
          child.kill();
          resolve(null);
        }, 3 * 60 * 1000);
        child.once("close", (code) => {
          clearTimeout(timer);
          resolve(code);
        });
      });
      console.log(output.trim());
      return { exitCode, output };
    }),
  );

  ipc.handle("hideToBackground", (_sender, menu) => hideToBackground(menu));
  ipc.handle("showFromBackground", () => showFromBackground());
  ipc.on("setCloseToTray", (value) => {
    closeToTray = value === true;
  });
  ipc.on("setTrayToolTip", (text) => {
    if (tray !== null) tray.toolTip = String(text);
  });
  ipc.handle("startsWithComputer", () => autostart.isEnabled);
  ipc.handle("setStartsWithComputer", (_sender, value) => {
    if (value) {
      // An AppImage is started by its own file; an unpacked build needs its app folder; a packaged hub on Linux by its
      // launcher script next to Electron (<exe> for <exe>.bin, packaging/ts/launcher.sh), which decides about the sandbox.
      const executable = process.env.APPIMAGE ?? launcherOf(process.execPath);
      autostart.enable(HubInfo.name, executable, app.isPackaged || process.env.APPIMAGE ? "--background" : `"${app.getAppPath()}" --background`);
    } else autostart.disable();
  });

  // Chromium's sandbox for the tools where AppArmor restricts user namespaces (core/SandboxProfile.ts).
  ipc.handle("sandboxStatus", () => sandboxStatus(processSandboxEnvironment(), store.root));
  ipc.handle("enableSandbox", () =>
    outcome(() => enableSandbox(store.root, { makeFolder: (path) => mkdirSync(path, { recursive: true }) })),
  );

  // Syncing the tools' files (core/HubSync.ts).
  const syncOff = { state: "off", folder: null, lastSynced: null, notice: false } as const;
  ipc.handle("syncStatus", () => hubSync?.status ?? syncOff);
  ipc.handle("syncNow", async () => {
    await hubSync?.sync().catch(() => {});
    return hubSync?.status ?? syncOff;
  });
  ipc.handle("syncChooseFolder", async (): Promise<SyncChoice> => {
    if (hubSync === null || window === null) return "cancelled";
    const r = await dialog.showOpenDialog(window, { properties: ["openDirectory", "createDirectory"], defaultPath: syncFolder ?? undefined });
    const folder = r.canceled ? null : (r.filePaths[0] ?? null);
    if (folder === null) return "cancelled";
    if (overlapsData(folder)) return "data-folder";
    setSyncFolder(folder);
    return "chosen";
  });
  ipc.handle("syncStop", () => {
    if (syncFolder !== null) setSyncFolder(null);
  });
  ipc.on("syncNoticeShown", () => hubSync?.noticeShown());

  ipc.handle("openExternal", (_sender, url) => openExternal(url));
  ipc.handle("pickFile", async () => {
    const r = window ? await dialog.showOpenDialog(window, { properties: ["openFile"] }) : null;
    return r && !r.canceled ? (r.filePaths[0] ?? null) : null;
  });
  ipc.handle("pickFolder", async () => {
    const r = window ? await dialog.showOpenDialog(window, { properties: ["openDirectory"] }) : null;
    return r && !r.canceled ? (r.filePaths[0] ?? null) : null;
  });
  // The hub's own updates (C#: MainWindow's SelfUpdate): installed with Setup.exe or as an AppImage (Velopack), or as a
  // native package (the package manager); it starts again without arguments.
  serveSelfUpdate(ipcMain, () => selfUpdate([], false));
  ipc.on("smokeTestDone", (ok, text) => smokeTestDone(ok === true, String(text)));
  ipc.on("quit", () => quit());
}

async function main(): Promise<void> {
  if (args.includes("--version")) {
    console.log(HubInfo.version);
    app.exit(0);
    return;
  }
  const native = detectNativeInstall(HubInfo.id);
  if (options.selfUpdateTest) {
    await app.whenReady();
    nativeInstall = await native;
    await selfUpdateTest().catch((e: unknown) => {
      console.error(`SELF-UPDATE FAILED: ${messageOf(e)}`);
      app.exit(1);
    });
    return;
  }
  // One hub per user, decided before anything else: a second start shows the first one (not in the installation
  // tests). A start that asks before this hub has its window is shown the window when it comes.
  if (!options.smokeTest) {
    // The end-to-end tests' hub is one per test data folder: it never hands over to the user's own hub, nor to
    // another test's.
    const testHub = process.env.CODESTEAD_HUB_E2E === "1" ? `-e2e-${createHash("sha256").update(dataRoot).digest("hex").slice(0, 16)}` : "";
    instance = new SingleInstance(HubInfo.id + testHub);
    if (!(await instance.claim(() => ((background = false), showFromBackground())))) {
      app.exit(0);
      return;
    }
  }
  await app.whenReady();
  Menu.setApplicationMenu(null);
  if (traySupported) {
    tray = new HubTray(icon, HubInfo.name);
    tray.onShowRequested = showFromBackground;
    tray.onQuitRequested = quit;
    tray.onOpenRequested = (id) => send("openRequested", id);
  }
  nativeInstall = await native;
  if (!options.smokeTest) {
    syncFolder = loadSyncFolder();
    hubSync = new HubSync({
      folder: () => syncFolder,
      backend: (folder) => new FolderBackend(folder),
      folders: (tool, folder) => ({
        tool,
        files: new NodeFolder(FileStorage.forTool(tool).directory),
        bases: new NodeFolder(syncState(folder, tool, "base")),
        backups: new NodeFolder(syncState(folder, tool, "backup")),
      }),
      unreachable: (e) => e instanceof SyncFolderMissing,
      running: (tool) => runningTools.has(tool),
    });
    hubSync.onStatus((status) => send("syncStatusChanged", status));
  }
  registerIpc();
  createWindow();
  hubSync?.start();
}

app.on("window-all-closed", () => app.quit());
app.on("will-quit", () => instance?.dispose());

main().catch((e: unknown) => {
  console.error(e);
  app.exit(1);
});
