import { selfUpdateBridge } from "@codestead/ui/electron-bridge";
import { contextBridge, ipcRenderer } from "electron";
import type { Storage } from "@codestead/ui";
import type { HubApi } from "../src/HubApi.js";
import { windowIpc } from "../src/ipc.js";

// The window's small API over IPC (window.codestead), through the typed contract (src/ipc.ts). The window is sandboxed:
// everything that needs the file system, the network or processes is done by the main process.

const ipc = windowIpc(ipcRenderer);

const storage = (toolId: string): Storage => ({
  loadText: (name) => ipc.callSync("storageLoad", toolId, name),
  saveText: (name, json) => void ipc.callSync("storageSave", toolId, name, json),
  remove: (name) => void ipc.callSync("storageRemove", toolId, name),
});

let nextCall = 1;
const progressListeners = new Map<number, (fraction: number) => void>();
const exitListeners = new Map<number, () => void>();
ipc.on("progress", (call, fraction) => progressListeners.get(call)?.(fraction));
ipc.on("exited", (call) => {
  exitListeners.get(call)?.();
  exitListeners.delete(call);
});

const api: HubApi = {
  info: () => ipc.call("info"),
  storage,
  loadCatalog: () => ipc.call("loadCatalog"),
  installedTools: () => ipc.call("installedTools"),
  async install(toolId, progress) {
    const call = nextCall++;
    progressListeners.set(call, progress);
    try {
      return await ipc.call("install", call, toolId);
    } finally {
      progressListeners.delete(call);
    }
  },
  rollBack: (toolId) => ipc.call("rollBack", toolId),
  uninstall: (toolId) => ipc.call("uninstall", toolId),
  async launch(toolId, onExit) {
    const call = nextCall++;
    exitListeners.set(call, onExit);
    const result = await ipc.call("launch", call, toolId);
    if ("error" in result) exitListeners.delete(call);
    return result;
  },
  smokeLaunch: (toolId) => ipc.call("smokeLaunch", toolId),
  hideToBackground: (menu) => ipc.call("hideToBackground", menu),
  showFromBackground: () => ipc.call("showFromBackground"),
  onShown: (listener) => ipc.on("shown", listener),
  onOpenRequested: (listener) => ipc.on("openRequested", listener),
  onHideRequested: (listener) => ipc.on("hideRequested", listener),
  setCloseToTray: (value) => ipc.send("setCloseToTray", value),
  setTrayToolTip: (text) => ipc.send("setTrayToolTip", text),
  startsWithComputer: () => ipc.call("startsWithComputer"),
  setStartsWithComputer: (value) => ipc.call("setStartsWithComputer", value),
  sandboxStatus: () => ipc.call("sandboxStatus"),
  enableSandbox: () => ipc.call("enableSandbox"),
  syncStatus: () => ipc.call("syncStatus"),
  onSyncStatus: (listener) => ipc.on("syncStatusChanged", listener),
  syncNow: () => ipc.call("syncNow"),
  syncNoticeShown: () => ipc.send("syncNoticeShown"),
  syncChooseFolder: () => ipc.call("syncChooseFolder"),
  syncStop: () => ipc.call("syncStop"),
  selfUpdate: selfUpdateBridge(ipcRenderer),
  openExternal: (url) => ipc.call("openExternal", url),
  pickFile: () => ipc.call("pickFile"),
  pickFolder: () => ipc.call("pickFolder"),
  smokeTestDone: (ok, text) => ipc.send("smokeTestDone", ok, text),
  quit: () => ipc.send("quit"),
};

contextBridge.exposeInMainWorld("codestead", api);
