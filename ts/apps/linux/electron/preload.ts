// The preload script (sandboxed): gives the renderer `window.codestead` (see api.ts) over IPC – nothing else of
// Electron or Node reaches the page.

import { learningBridge } from "@codestead/ui/learning-bridge";
import { contextBridge, ipcRenderer } from "electron";
import type { AppInfo, CodesteadApi } from "./api.js";

const api: CodesteadApi = learningBridge<AppInfo>(ipcRenderer);

contextBridge.exposeInMainWorld("codestead", api);
