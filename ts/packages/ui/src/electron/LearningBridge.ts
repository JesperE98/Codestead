// What every learning app (Codestead Linux, Codestead GP) gives its window as `window.codestead`: the IPC channels, the
// types and the preload's side of them. The main process's side is LearningApp.ts. This file has no Node imports – the
// sandboxed preload scripts bundle it.

import type { SelfUpdate } from "../SelfUpdate.js";
import { selfUpdateBridge, type SelfUpdateIpcRenderer } from "./SelfUpdateBridge.js";

/** What the main process tells the window at start. */
export interface LearningAppInfo {
  name: string;
  version: string;
  /** --smoke-test: run the checks, report with smokeResult and quit. */
  smokeTest: boolean;
  /** The tool's data folder (storageDirectory(productId, …), the C# app's). */
  storageDirectory: string;
}

/** A file filter of the open dialog, as Electron's. */
export interface FileFilter {
  name: string;
  extensions: string[];
}

/** The part of `window.codestead` every learning app has. */
export interface LearningApi<Info extends LearningAppInfo = LearningAppInfo> {
  readonly info: Info;
  /**
   * The tool's JSON files (`<name>.json` in its data folder) – the {@link import("../Storage.js").Storage} interface.
   * Synchronous like the C# Storage (the window reads them while it is being built).
   */
  readonly storage: {
    loadText(name: string): string | null;
    saveText(name: string, json: string): void;
    remove(name: string): void;
  };
  /** Opens a web link in the browser (http and https only; anything else is ignored). */
  openExternal(url: string): void;
  /** Lets the learner pick a file (starting in a folder, if given); null when cancelled. */
  pickFile(title: string, filters?: FileFilter[], startFolder?: string | null): Promise<string | null>;
  /** Lets the learner pick a folder (starting in a folder, if given); null when cancelled. */
  pickFolder(title: string, startFolder?: string | null): Promise<string | null>;
  /**
   * The app's own updates (in the main process, see @codestead/ui/electron-main): installed with Setup.exe or as an
   * AppImage it updates itself with Velopack, as a .deb/.rpm/Arch package with the system's package manager (pkexec
   * asks for the password); otherwise (installed by the hub) canUpdateItself is false.
   */
  readonly selfUpdate: SelfUpdate;
  /** Ends the app with an exit code. */
  quit(exitCode?: number): void;
  /** The result of --smoke-test: "SMOKE OK …" on stdout (exit 0) or "SMOKE FAILED: …" on stderr (exit 1). */
  smokeResult(ok: boolean, text: string): void;
}

/** The IPC channels (main ⇄ preload) of {@link LearningApi}; an app adds its own. */
export const LearningChannels = {
  info: "codestead:info",
  storageLoad: "codestead:storage-load",
  storageSave: "codestead:storage-save",
  storageRemove: "codestead:storage-remove",
  openExternal: "codestead:open-external",
  pickFile: "codestead:pick-file",
  pickFolder: "codestead:pick-folder",
  quit: "codestead:quit",
  smokeResult: "codestead:smoke-result",
} as const;

/** The part of Electron's ipcRenderer the preload needs. */
export interface LearningIpcRenderer extends SelfUpdateIpcRenderer {
  send(channel: string, ...args: unknown[]): void;
}

/** The preload's {@link LearningApi}, over IPC to the main process (LearningApp.ts). */
export function learningBridge<Info extends LearningAppInfo>(ipc: LearningIpcRenderer): LearningApi<Info> {
  const c = LearningChannels;
  return {
    info: ipc.sendSync(c.info) as Info,
    // Synchronous, like the C# Storage: the learning window reads its state while it is built, and a save is on disk
    // before the next command (and before the window closes).
    storage: {
      loadText: (name) => ipc.sendSync(c.storageLoad, name) as string | null,
      saveText: (name, json) => void ipc.sendSync(c.storageSave, name, json),
      remove: (name) => void ipc.sendSync(c.storageRemove, name),
    },
    openExternal: (url) => ipc.send(c.openExternal, url),
    pickFile: (title, filters, startFolder) => ipc.invoke(c.pickFile, title, filters, startFolder) as Promise<string | null>,
    pickFolder: (title, startFolder) => ipc.invoke(c.pickFolder, title, startFolder) as Promise<string | null>,
    selfUpdate: selfUpdateBridge(ipc),
    quit: (exitCode = 0) => ipc.send(c.quit, exitCode),
    smokeResult: (ok, text) => ipc.send(c.smokeResult, ok, text),
  };
}
