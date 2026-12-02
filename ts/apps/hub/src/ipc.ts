// The IPC contract between the window (electron/preload.ts) and the main process (electron/main.ts): every channel,
// what it carries and what it answers, in one place. Both sides use the typed helpers below instead of bare channel
// names, so a channel that is renamed, given another argument or another answer no longer compiles on the side that
// was not changed. No Node or Electron imports: the sandboxed preload bundles this file.

import type { SyncStatus } from "./core/HubSync.js";
import type { InstalledTool } from "./core/InstalledTool.js";
import type { SandboxStatus } from "./core/SandboxProfile.js";
import type { CatalogLoad, HubStartInfo, Outcome, SyncChoice, TrayMenu } from "./HubApi.js";

/** Calls the window waits for (ipcRenderer.invoke → ipcMain.handle): the arguments and the answer. */
export interface HubCalls {
  info(): HubStartInfo;
  loadCatalog(): CatalogLoad;
  installedTools(): InstalledTool[];
  /** `call` names the install in its progress events. */
  install(call: number, toolId: string): Outcome<InstalledTool>;
  rollBack(toolId: string): InstalledTool | null;
  uninstall(toolId: string): Outcome<null>;
  /** `call` names the launch in its exited event. */
  launch(call: number, toolId: string): Outcome<null>;
  smokeLaunch(toolId: string): Outcome<{ exitCode: number | null; output: string }>;
  hideToBackground(menu: TrayMenu): void;
  showFromBackground(): void;
  startsWithComputer(): boolean;
  setStartsWithComputer(value: boolean): void;
  sandboxStatus(): SandboxStatus;
  enableSandbox(): Outcome<SandboxStatus>;
  syncStatus(): SyncStatus;
  syncNow(): SyncStatus;
  syncChooseFolder(): SyncChoice;
  syncStop(): void;
  openExternal(url: string): void;
  pickFile(): string | null;
  pickFolder(): string | null;
}

/** Synchronous calls (ipcRenderer.sendSync → returnValue): the Storage, which the window reads while it is built. */
export interface HubSyncCalls {
  storageLoad(toolId: string, name: string): string | null;
  storageSave(toolId: string, name: string, json: string): null;
  storageRemove(toolId: string, name: string): null;
}

/** Messages from the window without an answer (ipcRenderer.send → ipcMain.on). */
export interface HubMessages {
  setCloseToTray(value: boolean): void;
  setTrayToolTip(text: string): void;
  syncNoticeShown(): void;
  smokeTestDone(ok: boolean, text: string): void;
  quit(): void;
}

/** Events from the main process to the window (webContents.send → ipcRenderer.on). */
export interface HubEvents {
  progress(call: number, fraction: number): void;
  exited(call: number): void;
  shown(): void;
  openRequested(toolId: string): void;
  hideRequested(): void;
  syncStatusChanged(status: SyncStatus): void;
}

type Name = keyof HubCalls | keyof HubSyncCalls | keyof HubMessages | keyof HubEvents;

/** The channel of each name: one for every call, message and event of the contract, and nothing else. */
export const Ipc = {
  info: "hub:info",
  storageLoad: "storage:load",
  storageSave: "storage:save",
  storageRemove: "storage:remove",
  loadCatalog: "hub:load-catalog",
  installedTools: "hub:installed-tools",
  install: "hub:install",
  progress: "hub:progress",
  rollBack: "hub:roll-back",
  uninstall: "hub:uninstall",
  launch: "hub:launch",
  exited: "hub:exited",
  smokeLaunch: "hub:smoke-launch",
  hideToBackground: "hub:hide-to-background",
  showFromBackground: "hub:show-from-background",
  shown: "hub:shown",
  openRequested: "hub:open-requested",
  hideRequested: "hub:hide-requested",
  setCloseToTray: "hub:set-close-to-tray",
  setTrayToolTip: "hub:set-tray-tooltip",
  startsWithComputer: "hub:starts-with-computer",
  setStartsWithComputer: "hub:set-starts-with-computer",
  sandboxStatus: "hub:sandbox-status",
  enableSandbox: "hub:enable-sandbox",
  syncStatus: "sync:status",
  syncStatusChanged: "sync:status-changed",
  syncNow: "sync:now",
  syncNoticeShown: "sync:notice-shown",
  syncChooseFolder: "sync:choose-folder",
  syncStop: "sync:stop",
  openExternal: "app:open-external",
  pickFile: "app:pick-file",
  pickFolder: "app:pick-folder",
  smokeTestDone: "app:smoke-test-done",
  quit: "app:quit",
} as const satisfies Record<Name, string>;

/** The arguments of a call, message or event of the contract. */
export type Args<F> = F extends (...args: infer A) => unknown ? A : never;
type Result<F> = F extends (...args: never[]) => infer R ? R : never;

// ---------- The window's side (electron/preload.ts) ----------

/** The part of Electron's ipcRenderer the window's side needs. */
export interface RendererIpc {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  sendSync(channel: string, ...args: unknown[]): unknown;
  send(channel: string, ...args: unknown[]): void;
  on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): unknown;
}

/** The contract from the window's side. */
export function windowIpc(ipc: RendererIpc) {
  return {
    call: <K extends keyof HubCalls>(name: K, ...args: Args<HubCalls[K]>) => ipc.invoke(Ipc[name], ...args) as Promise<Result<HubCalls[K]>>,
    callSync: <K extends keyof HubSyncCalls>(name: K, ...args: Args<HubSyncCalls[K]>) => ipc.sendSync(Ipc[name], ...args) as Result<HubSyncCalls[K]>,
    send: <K extends keyof HubMessages>(name: K, ...args: Args<HubMessages[K]>) => ipc.send(Ipc[name], ...args),
    on: <K extends keyof HubEvents>(name: K, listener: HubEvents[K]) =>
      void ipc.on(Ipc[name], (_event, ...args) => (listener as (...a: unknown[]) => void)(...(args as unknown[]))),
  };
}

// ---------- The main process's side (electron/main.ts) ----------

/** Who sent a message (Electron's WebContents, as far as the contract needs it). */
export interface IpcSender {
  isDestroyed(): boolean;
  send(channel: string, ...args: unknown[]): void;
}

/** The part of Electron's ipcMain the main process's side needs. */
export interface MainIpc {
  handle(channel: string, listener: (event: { sender: IpcSender }, ...args: unknown[]) => unknown): unknown;
  on(channel: string, listener: (event: { sender: IpcSender; returnValue: unknown }, ...args: unknown[]) => void): unknown;
}

/** Sends an event of the contract to a window (nothing when it is gone). */
export function emit<K extends keyof HubEvents>(to: IpcSender, name: K, ...args: Args<HubEvents[K]>): void {
  if (!to.isDestroyed()) to.send(Ipc[name], ...args);
}

/**
 * The contract from the main process's side. Only the hub's own window may use it (`fromWindow`): a call from anything
 * else is refused, a synchronous call answers null and a message is ignored. The arguments are typed as the window
 * sends them; what becomes a path is still checked where it is used.
 */
export function serveIpc(ipc: MainIpc, fromWindow: (sender: IpcSender) => boolean) {
  return {
    handle<K extends keyof HubCalls>(name: K, handler: (sender: IpcSender, ...args: Args<HubCalls[K]>) => Result<HubCalls[K]> | Promise<Result<HubCalls[K]>>): void {
      ipc.handle(Ipc[name], (event, ...args) => {
        if (!fromWindow(event.sender)) return Promise.reject(new Error("Not allowed."));
        return handler(event.sender, ...(args as unknown as Args<HubCalls[K]>));
      });
    },
    handleSync<K extends keyof HubSyncCalls>(name: K, handler: (...args: Args<HubSyncCalls[K]>) => Result<HubSyncCalls[K]>): void {
      ipc.on(Ipc[name], (event, ...args) => {
        event.returnValue = fromWindow(event.sender) ? handler(...(args as unknown as Args<HubSyncCalls[K]>)) : null;
      });
    },
    on<K extends keyof HubMessages>(name: K, handler: (...args: Args<HubMessages[K]>) => void): void {
      ipc.on(Ipc[name], (event, ...args) => {
        if (fromWindow(event.sender)) handler(...(args as unknown as Args<HubMessages[K]>));
      });
    },
  };
}
