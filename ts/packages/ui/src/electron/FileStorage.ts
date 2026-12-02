// C#'s Codestead.UI.Storage for the Electron main processes (the hub, Codestead Linux, Codestead GP): small JSON files,
// `<name>.json`, in a tool's data folder (the same folder and names as the C# apps, so progress carries over). Writes
// are atomic (temp file + rename) so a crash never leaves a half-written file. Every method is best effort and never
// throws.

import * as fs from "node:fs";
import { homedir } from "node:os";
import * as path from "node:path";
// The Storage module alone: a main process must not load the React parts of @codestead/ui.
import { type Storage, storageDirectory } from "../Storage.js";

/** A file name the window may use: letters, digits, '.', '-' and '_' (no folders, no "..") – e.g. "shell.ubuntu". */
const safeName = /^(?!\.)[A-Za-z0-9._-]{1,100}$/;

export class FileStorage implements Storage {
  constructor(readonly directory: string) {}

  /** A tool's data folder ({@link storageDirectory}: the C# apps', or CODESTEAD_DATA_DIR's). */
  static forTool(toolId: string, baseDirectory?: string): FileStorage {
    return new FileStorage(
      storageDirectory(toolId, { platform: process.platform, env: process.env, home: homedir(), ...(baseDirectory !== undefined ? { baseDirectory } : {}) }),
    );
  }

  /** The file of a name, or null for a name that could leave the folder. */
  private pathFor(name: string): string | null {
    return safeName.test(name) && !name.includes("..") ? path.join(this.directory, name + ".json") : null;
  }

  loadText(name: string): string | null {
    const file = this.pathFor(name);
    if (file === null) return null;
    try {
      return fs.readFileSync(file, "utf8");
    } catch {
      return null;
    }
  }

  saveText(name: string, json: string): void {
    const file = this.pathFor(name);
    if (file === null) return;
    const tmp = `${file}.${process.pid}-${Math.random().toString(36).slice(2, 10)}.tmp`; // its own: another process may save too
    try {
      fs.mkdirSync(this.directory, { recursive: true });
      fs.writeFileSync(tmp, json, "utf8");
      fs.renameSync(tmp, file);
    } catch {
      // Saving is best effort; the app keeps working without it.
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        // Nothing more to do.
      }
    }
  }

  remove(name: string): void {
    const file = this.pathFor(name);
    if (file === null) return;
    try {
      fs.rmSync(file, { force: true });
    } catch {
      // Best effort.
    }
  }
}
