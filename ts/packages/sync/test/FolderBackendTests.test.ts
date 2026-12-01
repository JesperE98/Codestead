import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FolderBackend, readable, revisionOf, SyncFolderMissing } from "../src/FolderBackend.js";
import { NodeFolder } from "../src/NodeFolder.js";
import { MemoryFolder } from "../src/SyncFolder.js";
import { SyncEngine } from "../src/SyncEngine.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function tempDir(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "codestead-folder-"));
  dirs.push(d);
  return d;
}

/** A computer: the tool's folder, its bases and backups, all on disk. */
function computer(root: string, tool: string) {
  return {
    tool,
    files: new NodeFolder(path.join(root, "data", tool)),
    bases: new NodeFolder(path.join(root, "sync", tool, "base")),
    backups: new NodeFolder(path.join(root, "sync", tool, "backup")),
  };
}

describe("FolderBackendTests", () => {
  it("skriver filerna indenterade i <mapp>/<verktyg>/<namn>.json, med en revision av texten", async () => {
    const folder = tempDir();
    const backend = new FolderBackend(folder);
    expect(await backend.list("codestead-gp")).toEqual([]);

    const pretty = '{\n  "lang": "sv",\n  "done": [\n    "a"\n  ]\n}\n';
    const put = await backend.put("codestead-gp", "state", '{"lang":"sv","done":["a"]}', null);
    expect(put).toMatchObject({ ok: true, revision: revisionOf(pretty) });
    expect(fs.readFileSync(path.join(folder, "codestead-gp", "state.json"), "utf8")).toBe(pretty);
    // No temporary file is left for the cloud service.
    expect(fs.readdirSync(path.join(folder, "codestead-gp"))).toEqual(["state.json"]);

    const [info] = await backend.list("codestead-gp");
    expect(info).toMatchObject({ name: "state", revision: revisionOf(pretty) });
    expect((await backend.get("codestead-gp", "state"))?.text).toBe(pretty);
  });

  it("skriver text som inte är JSON som den är", () => {
    expect(readable("inte json")).toBe("inte json");
    expect(readable("[1,2]")).toBe("[\n  1,\n  2\n]\n");
  });

  it("skriver inte över en fil som ändrats sedan den lästes, och låter molntjänstens konfliktkopior vara", async () => {
    const folder = tempDir();
    const backend = new FolderBackend(folder);
    await backend.put("codestead-linux", "state", "{}", null);
    // Another computer's version arrives through the cloud service.
    fs.writeFileSync(path.join(folder, "codestead-linux", "state.json"), '{"progress":{"a":true}}');
    fs.writeFileSync(path.join(folder, "codestead-linux", "state (1).json"), "{}");

    const put = await backend.put("codestead-linux", "state", '{"lang":"en"}', revisionOf("{}"));
    expect(put).toMatchObject({ ok: false, current: { text: '{"progress":{"a":true}}' } });
    expect((await backend.list("codestead-linux")).map((f) => f.name)).toEqual(["state"]);
    expect(await backend.put("codestead-linux", "state", "{}", null)).toMatchObject({ ok: false });
  });

  it("säger till när mappen inte går att nå, och skriver då ingenting", async () => {
    const folder = path.join(tempDir(), "G-drive-not-connected");
    const backend = new FolderBackend(folder);
    await expect(backend.list("codestead-gp")).rejects.toBeInstanceOf(SyncFolderMissing);
    await expect(backend.put("codestead-gp", "state", "{}", null)).rejects.toBeInstanceOf(SyncFolderMissing);
    expect(fs.existsSync(folder)).toBe(false);
  });

  it("tar inte emot namn som kunde peka ut ur mappen", async () => {
    const backend = new FolderBackend(tempDir());
    await expect(backend.put("codestead-gp", "../state", "{}", null)).rejects.toThrow(/file name/);
    await expect(backend.put("../codestead-gp", "state", "{}", null)).rejects.toThrow(/tool id/);
  });

  it("två datorer med samma mapp får samma framsteg", async () => {
    const shared = tempDir();
    const a = computer(tempDir(), "codestead-linux");
    const b = computer(tempDir(), "codestead-linux");
    a.files.write("state", JSON.stringify({ progress: { "basics/ls": true } }));
    b.files.write("state", JSON.stringify({ progress: { "basics/cd": true } }));

    await new SyncEngine(new FolderBackend(shared)).syncTool(a);
    const reports = await new SyncEngine(new FolderBackend(shared)).syncTool(b);
    expect(reports).toMatchObject([{ name: "state", pulled: true, pushed: true, error: null }]);
    await new SyncEngine(new FolderBackend(shared)).syncTool(a);

    const both = { "basics/cd": true, "basics/ls": true };
    expect(JSON.parse(a.files.read("state")!.text).progress).toEqual(both);
    expect(JSON.parse(b.files.read("state")!.text).progress).toEqual(both);
    // Nothing changed since: the next sync reads and writes nothing.
    expect(await new SyncEngine(new FolderBackend(shared)).syncTool(a)).toMatchObject([{ pulled: false, pushed: false }]);
  });

  it("en dator som synkar för första gången mot en tom mapp laddar upp sina filer", async () => {
    const shared = tempDir();
    const tool = { tool: "codestead-gp", files: new MemoryFolder(), bases: new MemoryFolder(), backups: new MemoryFolder() };
    tool.files.write("state", "{}");
    tool.files.write("project.opengl.hello-window", '{"code":"int main() {}"}');
    tool.files.write("profile", "{}"); // belongs to this computer: not synced
    await new SyncEngine(new FolderBackend(shared)).syncTool(tool);
    expect(fs.readdirSync(path.join(shared, "codestead-gp")).sort()).toEqual(["project.opengl.hello-window.json", "state.json"]);
  });
});
