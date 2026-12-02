// The small API the preload script gives the renderer as `window.codestead` (contextBridge), and the IPC channel
// names behind it: the learning app's (@codestead/ui/learning-bridge) and GP's own. Types only, shared by the main
// process, the preload and the renderer.

import { type FileFilter, type LearningApi, type LearningAppInfo, LearningChannels } from "@codestead/ui/learning-bridge";
import type { CourseHost } from "../src/CourseHost.js";

export type { FileFilter };

/** What the main process tells the renderer at start. */
export interface AppInfo extends LearningAppInfo {
  /** process.platform of the main process. */
  platform: string;
  /** Path.DirectorySeparatorChar. */
  separator: string;
}

/** The questions about paths and files the window may ask (synchronous, as System.IO's): no reading, no writing. */
export type PathOp = "fullPath" | "directoryName" | "combine" | "relative" | "fileExists" | "directoryExists";

/** `window.codestead`. */
export interface CodesteadApi extends LearningApi<AppInfo> {
  /** Paths and whether files exist (the main file, the pickers' start folder): see {@link PathOp}. */
  path(op: PathOp, ...args: string[]): string | boolean | null;
  /** The course's work in the main process's worker threads: checks, pictures, saving files. */
  readonly course: CourseHost;
}

/** The IPC channels (main ⇄ preload). */
export const Channels = {
  ...LearningChannels,
  path: "codestead:path",
  course: "codestead:course",
  cancelCheck: "codestead:cancel-check",
} as const;
