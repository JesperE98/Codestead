// The small API the preload script gives the renderer as `window.codestead` (contextBridge), and the IPC channel
// names behind it: the learning app's (@codestead/ui/learning-bridge), nothing of its own. Types only, shared by the
// main process, the preload and the renderer.

import { type FileFilter, type LearningApi, type LearningAppInfo, LearningChannels } from "@codestead/ui/learning-bridge";

export type { FileFilter };

/** What the main process tells the renderer at start. */
export type AppInfo = LearningAppInfo;

/** `window.codestead`. */
export type CodesteadApi = LearningApi<AppInfo>;

/** The IPC channels (main ⇄ preload). */
export const Channels = LearningChannels;
