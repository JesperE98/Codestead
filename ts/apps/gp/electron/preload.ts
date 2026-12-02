// The preload script (sandboxed): gives the renderer `window.codestead` (see api.ts) over IPC – nothing else of
// Electron or Node reaches the page.

import { learningBridge } from "@codestead/ui/learning-bridge";
import { contextBridge, ipcRenderer } from "electron";
import type { CheckReportData, CourseHost, DrawnData, FilesToSave, SaveResult } from "../src/CourseHost.js";
import { type AppInfo, Channels, type CodesteadApi, type PathOp } from "./api.js";

const course = (op: keyof CourseHost, ...args: unknown[]) => ipcRenderer.invoke(Channels.course, op, ...args);

const api: CodesteadApi = {
  ...learningBridge<AppInfo>(ipcRenderer),
  path: (op: PathOp, ...args: string[]) => ipcRenderer.sendSync(Channels.path, op, ...args) as string | boolean | null,
  course: {
    check: (mainFile: string, chapter: string, api: string) => course("check", mainFile, chapter, api) as Promise<CheckReportData>,
    cancelCheck: () => ipcRenderer.send(Channels.cancelCheck),
    draw: (chapter: string, api: string, task: number, width: number) => course("draw", chapter, api, task, width) as Promise<DrawnData>,
    conflicts: (folder: string, files: FilesToSave) => course("conflicts", folder, files) as Promise<string[]>,
    save: (folder: string, files: FilesToSave) => course("save", folder, files) as Promise<SaveResult>,
    smokePrepare: (chapter: string, api: string, taskIndex: number) => course("smokePrepare", chapter, api, taskIndex) as Promise<string>,
    smokeBuilds: () => course("smokeBuilds") as Promise<number>,
    smokeAssets: () => course("smokeAssets") as Promise<number>,
    smokeCleanup: () => course("smokeCleanup") as Promise<void>,
  },
};

contextBridge.exposeInMainWorld("codestead", api);
