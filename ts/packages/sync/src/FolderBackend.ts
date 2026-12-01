// The synced files in a folder the student chose, such as one that Google Drive, OneDrive or Dropbox keeps in step
// between their computers (docs/PLAN-SYNK.md): <folder>/<tool>/<name>.json, each file as the tool wrote it but indented,
// so that a student who opens one can read it (the sync engine compares the files as JSON, not as text).
// The cloud service moves the files; the sync engine merges what another computer wrote.
//
// A plain folder has no revisions, so a file's revision is a hash of its text: it changes when another computer's
// version arrives, and a write checks it first, so a file that changed since it was read is merged again rather than
// overwritten. Two computers writing at the very same moment are left to the cloud service; each computer still has its
// own files, so the next sync merges them again.

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { PutResult, RemoteFile, RemoteInfo, SyncBackend } from "./SyncBackend.js";

/** A file name the folder uses (as NodeFolder): the cloud services' conflict copies, "state (1).json", are left alone. */
const safeName = /^(?!\.)[A-Za-z0-9._-]{1,100}$/;
const safeTool = /^[a-z0-9-]{1,64}$/;

/** The chosen folder cannot be reached: a drive that is not connected, or a folder that was moved or deleted. */
export class SyncFolderMissing extends Error {
  constructor(readonly folder: string) {
    super(`The sync folder cannot be reached: ${folder}`);
    this.name = "SyncFolderMissing";
  }
}

/** A number from the text's SHA-256 (52 bits, so it stays an exact integer). */
export function revisionOf(text: string): number {
  return Number.parseInt(createHash("sha256").update(text, "utf8").digest("hex").slice(0, 13), 16);
}

/** JSON indented by two spaces, one value per line; text that is not JSON is kept as it is. */
export function readable(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2) + "\n";
  } catch {
    return text;
  }
}

export class FolderBackend implements SyncBackend {
  constructor(readonly folder: string) {}

  private toolDir(tool: string): string {
    if (!safeTool.test(tool)) throw new Error(`Not a tool id: ${tool}`);
    return path.join(this.folder, tool);
  }

  private fileFor(tool: string, name: string): string {
    if (!safeName.test(name) || name.includes("..")) throw new Error(`Not a file name the sync may use: ${name}`);
    return path.join(this.toolDir(tool), name + ".json");
  }

  /** Throws SyncFolderMissing unless the chosen folder is there. */
  private checkFolder(): void {
    let ok = false;
    try {
      ok = fs.statSync(this.folder).isDirectory();
    } catch {
      ok = false;
    }
    if (!ok) throw new SyncFolderMissing(this.folder);
  }

  async list(tool: string): Promise<RemoteInfo[]> {
    this.checkFolder();
    let entries: string[];
    try {
      entries = fs.readdirSync(this.toolDir(tool));
    } catch {
      return []; // nothing synced for this tool yet
    }
    const infos: RemoteInfo[] = [];
    for (const entry of entries) {
      if (!entry.endsWith(".json")) continue;
      const name = entry.slice(0, -".json".length);
      if (!safeName.test(name) || name.includes("..")) continue;
      const file = await this.get(tool, name);
      if (file !== null) infos.push({ name, revision: file.revision, updatedAt: file.updatedAt });
    }
    return infos;
  }

  async get(tool: string, name: string): Promise<RemoteFile | null> {
    const file = this.fileFor(tool, name);
    try {
      const text = fs.readFileSync(file, "utf8");
      return { name, text, revision: revisionOf(text), updatedAt: fs.statSync(file).mtimeMs };
    } catch {
      return null;
    }
  }

  async put(tool: string, name: string, text: string, expected: number | null): Promise<PutResult> {
    this.checkFolder();
    const current = await this.get(tool, name);
    if ((current?.revision ?? null) !== expected) return { ok: false, current };
    const file = this.fileFor(tool, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // A hidden temporary file, renamed into place: the cloud service never sees half a file.
    // Its own name, so that no other writer's half-written file is ever renamed into place; none is left behind.
    const tmp = path.join(path.dirname(file), `.${name}.json.${process.pid}-${Math.random().toString(36).slice(2, 10)}.tmp`);
    const written = readable(text);
    try {
      fs.writeFileSync(tmp, written, "utf8");
      fs.renameSync(tmp, file);
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      throw e;
    }
    return { ok: true, revision: revisionOf(written), updatedAt: fs.statSync(file).mtimeMs };
  }
}
