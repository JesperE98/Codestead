// The Electron main process of Codestead GP: the learning app's (@codestead/ui/learning-app) – the window, the tool's
// files in the C# app's data folder, web links, file pickers, updates, quitting and the --smoke-test result (which
// solves a task with the simulated GPU) – and GP's own: paths and whether files exist, and the course's work in worker
// threads (CourseWorkers: "Check my code", the expected results, saving files).

import * as fs from "node:fs";
import * as path from "node:path";
import { ipcMain, type IpcMainEvent } from "electron";
import { runLearningApp, runVelopackHooks } from "@codestead/ui/learning-app";
import iconDataUrl from "../../../../src/GP/Codestead.GP/Assets/icon.png";
import { ProductInfo } from "../src/ProductInfo.js";
import { Channels, type PathOp } from "./api.js";
import type { CourseOp } from "./CourseService.js";
import { CourseWorkers } from "./CourseWorkers.js";

// Velopack's install/update hooks first (C#: VelopackApp.Build().Run() first in Program.Main); it ends the process
// when Setup.exe or an update started the app for one of them.
runVelopackHooks();

// The public key of the signed catalog (build/catalog-signing.pub.pem), built in as in the hub: the native update takes
// its version and the package's SHA-256 only from a catalog signed with it. Nothing can give the app another key.
const catalogKeys = import.meta.glob<string>("../../../../build/catalog-signing.pub.pem", { query: "?raw", import: "default", eager: true });

/** What the window may ask the course worker to do (CourseHost; cancelCheck has a channel of its own). */
const courseOps: readonly CourseOp[] = ["check", "draw", "conflicts", "save", "smokePrepare", "smokeBuilds", "smokeAssets", "smokeCleanup"];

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

runLearningApp({
  product: ProductInfo,
  icon: iconDataUrl,
  catalogPublicKey: Object.values(catalogKeys)[0] ?? null,
  appDirectory: __dirname,
  info: { platform: process.platform, separator: path.sep },
  serve({ fromOurWindow }) {
    const workers = new CourseWorkers(__dirname);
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
    return () => workers.stop();
  },
});
