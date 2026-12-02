// The Electron main process of a learning app (Codestead Linux, Codestead GP) – C#'s Program.cs and AppHost: answers
// --version, keeps to one app per data folder, starts the window (the size, minimum size and icon of the C#
// LearningWindow) and serves the window's LearningApi (LearningBridge.ts): the tool's files in the C# app's data folder,
// web links, file pickers, the app's own updates, quitting and the --smoke-test result. An app adds its own channels
// with `serve`.

import { createHash } from "node:crypto";
import * as path from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, shell, type IpcMainEvent, type WebContents } from "electron";
import { appSelfUpdate, detectNativeInstall, electronGet, launcherOf, type NativeInstall, runVelopackHooks, serveSelfUpdate } from "./AppSelfUpdate.js";
import { FileStorage } from "./FileStorage.js";
import { type FileFilter, type LearningAppInfo, LearningChannels } from "./LearningBridge.js";
import { SingleInstance } from "./SingleInstance.js";

/** The smoke test may not hang an installation test: it fails after this long. */
const SmokeTimeoutMs = 5 * 60_000;

/** What an app's own channels get. */
export interface LearningAppContext {
  readonly storage: FileStorage;
  /** True when the IPC message comes from the app's window (not from anything else). */
  fromOurWindow(e: { sender: WebContents }): boolean;
}

export interface LearningAppOptions {
  /** The app's ProductInfo. */
  product: { readonly name: string; readonly version: string; readonly toolId: string; readonly releasesRepo: string };
  /** The window's icon, as a data URL. */
  icon: string;
  /** The built-in public key of the signed catalog (the native package update), or null. */
  catalogPublicKey: string | null;
  /** The folder of the bundled main process (its __dirname): preload.cjs is there, the page in ../dist. */
  appDirectory: string;
  /** More of AppInfo than {@link LearningAppInfo}. */
  info?: Record<string, unknown>;
  /** The app's own channels; what it returns is called when the window has closed. */
  serve?(context: LearningAppContext): (() => void) | void;
}

/** Only http and https links leave the app (C#'s LinkOpener). */
export function isWebLink(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export { runVelopackHooks };

/**
 * Runs the app. The main process calls {@link runVelopackHooks} before it, as its very first statement (C#:
 * VelopackApp.Build().Run() first in Program.Main): Velopack ends the process when Setup.exe or an update started the
 * app for one of its hooks (SelfUpdateTests checks it).
 */
export function runLearningApp(options: LearningAppOptions): void {
  const args = process.argv.slice(1);
  if (args.includes("--version")) {
    process.stdout.write(options.product.version + "\n");
    app.exit(0);
    return;
  }
  // --smoke-test: start the real window, load every chapter, solve a task, print "SMOKE OK" and exit with code 0. Used
  // by the installation tests in the release pipeline.
  start(options, args.includes("--smoke-test"));
}

function start(options: LearningAppOptions, smokeTest: boolean): void {
  const { product } = options;
  app.setName(product.name);
  const storage = FileStorage.forTool(product.toolId);
  let window: BrowserWindow | null = null;
  // One app per data folder, decided before anything else: two would write over each other's saved progress. A second
  // start brings the first one's window to the front and exits (not in the installation tests).
  const instance = smokeTest ? null : new SingleInstance(`${product.toolId}-${createHash("sha256").update(storage.directory).digest("hex").slice(0, 16)}`);
  const alone = instance === null
    ? Promise.resolve(true)
    : instance.claim(() => {
        if (window === null) return; // still starting: its window comes to the front anyway
        if (window.isMinimized()) window.restore();
        window.focus();
      });
  app.on("will-quit", () => instance?.dispose());
  /** Installed as a .deb/.rpm/Arch package: asked of the package manager before the window asks about updates. */
  let nativeInstall: NativeInstall | null = null;
  const nativeDetected = detectNativeInstall(product.toolId);

  const info: LearningAppInfo = { ...options.info, name: product.name, version: product.version, smokeTest, storageDirectory: storage.directory };
  const fromOurWindow = (e: { sender: WebContents }) => window !== null && e.sender === window.webContents;
  const c = LearningChannels;

  ipcMain.on(c.info, (e) => void (e.returnValue = info));
  ipcMain.on(c.storageLoad, (e, name: unknown) => void (e.returnValue = fromOurWindow(e) && typeof name === "string" ? storage.loadText(name) : null));
  ipcMain.on(c.storageSave, (e: IpcMainEvent, name: unknown, json: unknown) => {
    if (fromOurWindow(e) && typeof name === "string" && typeof json === "string") storage.saveText(name, json);
    e.returnValue = null;
  });
  ipcMain.on(c.storageRemove, (e: IpcMainEvent, name: unknown) => {
    if (fromOurWindow(e) && typeof name === "string") storage.remove(name);
    e.returnValue = null;
  });
  ipcMain.on(c.openExternal, (_e, url: unknown) => {
    if (typeof url === "string" && isWebLink(url)) void shell.openExternal(url);
  });
  const text = (v: unknown) => (typeof v === "string" ? v : undefined);
  const startIn = (folder: unknown) => (typeof folder === "string" && folder !== "" ? folder : undefined);
  ipcMain.handle(c.pickFile, async (_e, title: unknown, filters: unknown, folder: unknown) => {
    if (window === null) return null;
    const r = await dialog.showOpenDialog(window, {
      title: text(title),
      defaultPath: startIn(folder),
      properties: ["openFile"],
      filters: Array.isArray(filters) ? (filters as FileFilter[]) : undefined,
    });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  });
  ipcMain.handle(c.pickFolder, async (_e, title: unknown, folder: unknown) => {
    if (window === null) return null;
    const r = await dialog.showOpenDialog(window, { title: text(title), defaultPath: startIn(folder), properties: ["openDirectory", "createDirectory"] });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  });
  // The app's own updates (C#: the learning window's SelfUpdate): installed with Setup.exe or as an AppImage (Velopack),
  // or as a .deb/.rpm/Arch package (the package manager, with the version and the package's SHA-256 from the signed
  // catalog, checked with the built-in key).
  serveSelfUpdate(ipcMain, () =>
    appSelfUpdate({
      releasesRepo: product.releasesRepo,
      packageId: product.toolId,
      currentVersion: product.version,
      nativeInstall,
      catalogPublicKey: options.catalogPublicKey,
      exit: () => app.exit(0),
      get: electronGet(net),
      relaunch: { executable: launcherOf(process.execPath) },
    }),
  );
  ipcMain.on(c.quit, (_e, code: unknown) => app.exit(typeof code === "number" ? code : 0));
  ipcMain.on(c.smokeResult, (_e, ok: unknown, result: unknown) => {
    if (!smokeTest) return;
    if (ok === true) process.stdout.write(`SMOKE OK ${product.name} ${product.version} (${String(result)})\n`);
    else process.stderr.write(`SMOKE FAILED: ${String(result)}\n`);
    app.exit(ok === true ? 0 : 1);
  });
  const closed = options.serve?.({ storage, fromOurWindow });

  const failSmoke = (why: string) => {
    if (!smokeTest) return;
    process.stderr.write(`SMOKE FAILED: ${why}\n`);
    app.exit(1);
  };

  void Promise.all([alone, app.whenReady(), nativeDetected]).then(([first, , native]) => {
    if (!first) return app.exit(0);
    nativeInstall = native;
    // No menu bar (the window has its own top bar); macOS needs its app and edit menus for quitting and copy/paste.
    Menu.setApplicationMenu(
      process.platform === "darwin" ? Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]) : null,
    );
    window = new BrowserWindow({
      width: 1440,
      height: 900,
      minWidth: 900,
      minHeight: 560,
      title: product.name,
      icon: nativeImage.createFromDataURL(options.icon),
      show: false,
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(options.appDirectory, "preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        devTools: !app.isPackaged,
      },
    });
    const w = window;
    w.once("ready-to-show", () => w.show());
    // Web links open in the browser; the app never navigates away from its own page.
    w.webContents.setWindowOpenHandler(({ url }) => {
      if (isWebLink(url)) void shell.openExternal(url);
      return { action: "deny" };
    });
    w.webContents.on("will-navigate", (e, url) => {
      if (!url.startsWith("file://") && url !== process.env["VITE_DEV_SERVER_URL"]) e.preventDefault();
    });
    w.webContents.on("render-process-gone", (_e, d) => failSmoke(`the renderer is gone (${d.reason})`));
    w.webContents.on("did-fail-load", (_e, _code, description) => failSmoke(`the page did not load (${description})`));
    w.on("closed", () => {
      window = null;
      closed?.();
    });
    if (smokeTest) setTimeout(() => failSmoke("no result in time"), SmokeTimeoutMs).unref();

    // During development the renderer can come from Vite's server: VITE_DEV_SERVER_URL=http://localhost:5173
    const devUrl = app.isPackaged ? undefined : process.env["VITE_DEV_SERVER_URL"];
    if (devUrl) void w.loadURL(devUrl);
    else void w.loadFile(path.join(options.appDirectory, "..", "dist", "index.html"));
  });

  app.on("window-all-closed", () => app.quit());
}
