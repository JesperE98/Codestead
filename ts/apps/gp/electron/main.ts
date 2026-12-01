// The Electron main process of Codestead GP – C#'s Program.cs and AppHost: answers --version, starts the window (the
// size, minimum size and icon of the C# LearningWindow) and serves the preload's small API: the tool's files in the C#
// app's data folder, paths and whether files exist, the course's work in worker threads (CourseWorkers: "Check my
// code", the expected results, saving files), web links, file pickers, quitting and the --smoke-test result.

import * as fs from "node:fs";
import { createHash } from "node:crypto";
import * as os from "node:os";
import * as path from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, shell, type IpcMainEvent } from "electron";
import { storageDirectory } from "@codestead/ui";
import { SingleInstance } from "@codestead/ui/single-instance";
import {
  appSelfUpdate,
  detectNativeInstall,
  electronGet,
  launcherOf,
  type NativeInstall,
  runVelopackHooks,
  serveSelfUpdate,
} from "@codestead/ui/electron-main";
import iconDataUrl from "../../../../src/GP/Codestead.GP/Assets/icon.png";
import { ProductInfo } from "../src/ProductInfo.js";
import { type AppInfo, Channels, type FileFilter, type PathOp } from "./api.js";
import type { CourseOp } from "./CourseService.js";
import { CourseWorkers } from "./CourseWorkers.js";
import { FileStorage } from "./FileStorage.js";

// Velopack's install/update hooks first (C#: VelopackApp.Build().Run() first in Program.Main); it ends the process
// when Setup.exe or an update started the app for one of them.
runVelopackHooks();

// The public key of the signed catalog (build/catalog-signing.pub.pem), built in as in the hub: the native update takes
// its version and the package's SHA-256 only from a catalog signed with it. Nothing can give the app another key.
const catalogKeys = import.meta.glob<string>("../../../../build/catalog-signing.pub.pem", { query: "?raw", import: "default", eager: true });
const catalogPublicKey: string | null = Object.values(catalogKeys)[0] ?? null;

const args = process.argv.slice(1);

/**
 * --smoke-test: start the real window, load every chapter, solve a task with the simulated GPU, print "SMOKE OK" and
 * exit with code 0. Used by the installation tests in the release pipeline.
 */
const smokeTest = args.includes("--smoke-test");

/** The smoke test may not hang an installation test: it fails after this long. */
const SmokeTimeoutMs = 5 * 60_000;

/** What the window may ask the course worker to do (CourseHost; cancelCheck has a channel of its own). */
const courseOps: readonly CourseOp[] = ["check", "draw", "conflicts", "save", "smokePrepare", "smokeBuilds", "smokeAssets", "smokeCleanup"];

if (args.includes("--version")) {
  process.stdout.write(ProductInfo.version + "\n");
  app.exit(0);
} else {
  start();
}

/** Only http and https links leave the app (C#'s LinkOpener). */
function isWebLink(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function stat(file: string): fs.Stats | undefined {
  try {
    return fs.statSync(file, { throwIfNoEntry: false });
  } catch {
    return undefined;
  }
}

/** The window's questions about paths (System.IO.Path and File/Directory.Exists). */
function answerPath(op: PathOp, a: string, b: string): string | boolean | null {
  switch (op) {
    case "fullPath":
      return path.resolve(a);
    case "directoryName":
      return path.parse(a).root === a ? null : path.dirname(a);
    case "combine":
      // Path.Combine: a rooted second path replaces the first.
      return path.isAbsolute(b) ? b : path.join(a, b);
    case "relative":
      return path.relative(a, b) || ".";
    case "fileExists":
      return stat(a)?.isFile() ?? false;
    case "directoryExists":
      return stat(a)?.isDirectory() ?? false;
  }
}

function start(): void {
  app.setName(ProductInfo.name);
  const storage = new FileStorage(storageDirectory(ProductInfo.toolId, { platform: process.platform, env: process.env, home: os.homedir() }));
  const workers = new CourseWorkers(__dirname);
  let window: BrowserWindow | null = null;
  // One app per data folder, decided before anything else: two would write over each other's saved progress. A second
  // start brings the first one's window to the front and exits (not in the installation tests).
  const instance = smokeTest ? null : new SingleInstance(`${ProductInfo.toolId}-${createHash("sha256").update(storage.directory).digest("hex").slice(0, 16)}`);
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
  const nativeDetected = detectNativeInstall(ProductInfo.toolId);

  const info: AppInfo = {
    name: ProductInfo.name,
    version: ProductInfo.version,
    smokeTest,
    storageDirectory: storage.directory,
    platform: process.platform,
    separator: path.sep,
  };
  const fromOurWindow = (e: { sender: Electron.WebContents }) => window !== null && e.sender === window.webContents;

  ipcMain.on(Channels.info, (e) => void (e.returnValue = info));
  ipcMain.on(Channels.storageLoad, (e, name: unknown) => void (e.returnValue = fromOurWindow(e) && typeof name === "string" ? storage.loadText(name) : null));
  ipcMain.on(Channels.storageSave, (e: IpcMainEvent, name: unknown, json: unknown) => {
    if (fromOurWindow(e) && typeof name === "string" && typeof json === "string") storage.saveText(name, json);
    e.returnValue = null;
  });
  ipcMain.on(Channels.storageRemove, (e: IpcMainEvent, name: unknown) => {
    if (fromOurWindow(e) && typeof name === "string") storage.remove(name);
    e.returnValue = null;
  });
  ipcMain.on(Channels.path, (e: IpcMainEvent, op: unknown, a: unknown, b: unknown) => {
    e.returnValue = fromOurWindow(e) && typeof op === "string" && typeof a === "string" ? answerPath(op as PathOp, a, typeof b === "string" ? b : "") : null;
  });
  ipcMain.handle(Channels.course, (e, op: unknown, ...rest: unknown[]) => {
    if (!fromOurWindow(e) || typeof op !== "string" || !courseOps.includes(op as CourseOp)) return Promise.reject(new Error("Not allowed."));
    return workers.request(op as CourseOp, rest);
  });
  ipcMain.on(Channels.cancelCheck, (e) => {
    if (fromOurWindow(e)) workers.cancelCheck();
  });
  ipcMain.on(Channels.openExternal, (_e, url: unknown) => {
    if (typeof url === "string" && isWebLink(url)) void shell.openExternal(url);
  });
  const startIn = (folder: unknown) => (typeof folder === "string" && folder !== "" ? folder : undefined);
  ipcMain.handle(Channels.pickFile, async (_e, title: unknown, filters: unknown, folder: unknown) => {
    if (window === null) return null;
    const r = await dialog.showOpenDialog(window, {
      title: typeof title === "string" ? title : undefined,
      defaultPath: startIn(folder),
      properties: ["openFile"],
      filters: Array.isArray(filters) ? (filters as FileFilter[]) : undefined,
    });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  });
  ipcMain.handle(Channels.pickFolder, async (_e, title: unknown, folder: unknown) => {
    if (window === null) return null;
    const r = await dialog.showOpenDialog(window, {
      title: typeof title === "string" ? title : undefined,
      defaultPath: startIn(folder),
      properties: ["openDirectory", "createDirectory"],
    });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  });
  // The app's own updates (C#: the learning window's SelfUpdate): installed with Setup.exe or as an AppImage (Velopack),
  // or as a .deb/.rpm/Arch package (the package manager, with the version and the package's SHA-256 from the signed
  // catalog, checked with the built-in key).
  serveSelfUpdate(ipcMain, () =>
    appSelfUpdate({
      releasesRepo: ProductInfo.releasesRepo,
      packageId: ProductInfo.toolId,
      currentVersion: ProductInfo.version,
      nativeInstall,
      catalogPublicKey,
      exit: () => app.exit(0),
      get: electronGet(net),
      relaunch: { executable: launcherOf(process.execPath) },
    }),
  );
  ipcMain.on(Channels.quit, (_e, code: unknown) => app.exit(typeof code === "number" ? code : 0));
  ipcMain.on(Channels.smokeResult, (_e, ok: unknown, text: unknown) => {
    if (!smokeTest) return;
    if (ok === true) process.stdout.write(`SMOKE OK ${ProductInfo.name} ${ProductInfo.version} (${String(text)})\n`);
    else process.stderr.write(`SMOKE FAILED: ${String(text)}\n`);
    app.exit(ok === true ? 0 : 1);
  });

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
      title: ProductInfo.name,
      icon: nativeImage.createFromDataURL(iconDataUrl),
      show: false,
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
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
      workers.stop();
    });
    if (smokeTest) setTimeout(() => failSmoke("no result in time"), SmokeTimeoutMs).unref();

    // During development the renderer can come from Vite's server: VITE_DEV_SERVER_URL=http://localhost:5173
    const devUrl = app.isPackaged ? undefined : process.env["VITE_DEV_SERVER_URL"];
    if (devUrl) void w.loadURL(devUrl);
    else void w.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  });

  app.on("window-all-closed", () => app.quit());
}
