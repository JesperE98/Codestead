import { MemoryBackend, MemoryFolder, type SyncBackend, type ToolFolders } from "@codestead/sync";
import { describe, expect, it } from "vitest";
import { HubSync, type SyncStatus } from "../src/core/HubSync.js";

/** The sync folder is not there (as FolderBackend's SyncFolderMissing). */
class Missing extends Error {}

/** One computer: the tools' folders, the bases and backups per sync folder, which tools run, and the chosen folder. */
function computer(backend: SyncBackend = new MemoryBackend(() => 5_000)) {
  const clock = { t: 10_000 };
  const files = new Map<string, MemoryFolder>();
  const folder = (key: string) => {
    if (!files.has(key)) files.set(key, new MemoryFolder(() => clock.t));
    return files.get(key)!;
  };
  const tools = { running: new Set<string>() };
  const chosen = { folder: "G:/Drive/Codestead" as string | null };
  const statuses: SyncStatus[] = [];
  const sync = new HubSync({
    folder: () => chosen.folder,
    backend: () => backend,
    folders: (tool, f): ToolFolders => ({ tool, files: folder(tool), bases: folder(`${f}/${tool}/base`), backups: folder(`${f}/${tool}/backup`) }),
    unreachable: (e) => e instanceof Missing,
    running: (tool) => tools.running.has(tool),
    now: () => clock.t,
  });
  sync.onStatus((s) => statuses.push(s));
  return {
    backend,
    clock,
    folder,
    get running() {
      return tools.running;
    },
    set running(s: Set<string>) {
      tools.running = s;
    },
    chosen,
    statuses,
    sync,
  };
}

const state = (progress: string[]) => JSON.stringify({ progress });

describe("HubSyncTests", () => {
  it("hämtar framstegen från andra datorer vid första synken och säger det en gång", async () => {
    const backend = new MemoryBackend(() => 5_000);
    backend.set("codestead-linux", "state", state(["basics/1", "basics/2"]));
    const c = computer(backend);

    await c.sync.sync();
    expect(c.folder("codestead-linux").read("state")?.text).toBe(state(["basics/1", "basics/2"]));
    expect(c.sync.status).toEqual({ state: "synced", folder: "G:/Drive/Codestead", lastSynced: 10_000, notice: true });
    expect(c.statuses.map((s) => s.state)).toEqual(["syncing", "synced"]);

    c.sync.noticeShown();
    expect(c.sync.status.notice).toBe(false);
    // Later syncs on this computer are not a first sync.
    backend.set("codestead-linux", "state", state(["basics/1", "basics/2", "basics/3"]));
    await c.sync.sync();
    expect(c.folder("codestead-linux").read("state")?.text).toBe(state(["basics/1", "basics/2", "basics/3"]));
    expect(c.sync.status.notice).toBe(false);
  });

  it("laddar upp det som bara finns här, utan ruta", async () => {
    const c = computer();
    c.folder("codestead-gp").write("state", state(["opengl/intro"]));
    await c.sync.sync();
    expect((await c.backend.get("codestead-gp", "state"))?.text).toBe(state(["opengl/intro"]));
    expect(c.sync.status).toEqual({ state: "synced", folder: "G:/Drive/Codestead", lastSynced: 10_000, notice: false });
  });

  it("rör inte ett verktyg som körs", async () => {
    const c = computer();
    c.folder("codestead-linux").write("state", state(["basics/1"]));
    c.running.add("codestead-linux");
    await c.sync.sync();
    expect(await c.backend.get("codestead-linux", "state")).toBeNull();

    // Its sync when it has closed.
    c.running.delete("codestead-linux");
    c.sync.afterExit("codestead-linux");
    await c.sync.sync([]);
    expect((await c.backend.get("codestead-linux", "state"))?.text).toBe(state(["basics/1"]));
  });

  it("skriver ingen fil under ett verktyg som öppnas mitt i synken", async () => {
    const memory = new MemoryBackend(() => 5_000);
    memory.set("codestead-linux", "state", state(["basics/1"]));
    const opened = new Set<string>();
    // The tool is opened while its file is fetched.
    const backend: SyncBackend = {
      list: (tool) => memory.list(tool),
      get: (tool, name) => (opened.add(tool), memory.get(tool, name)),
      put: (tool, name, text, expected) => memory.put(tool, name, text, expected),
    };
    const c = computer(backend);
    c.running = opened;
    // Older than the server's version, which wins: the merge would write the local file.
    c.folder("codestead-linux").put("state", state(["basics/2"]), 1_000);

    await c.sync.sync(["codestead-linux"]);
    expect(c.folder("codestead-linux").read("state")?.text).toBe(state(["basics/2"]));
    expect(c.folder("G:/Drive/Codestead/codestead-linux/base").names()).toEqual([]);
    expect(c.sync.status.state).toBe("failed");
  });

  it("när mappen inte går att nå, och tiden för den senaste lyckade synken finns kvar", async () => {
    let offline = false;
    const memory = new MemoryBackend(() => 5_000);
    const backend: SyncBackend = {
      list: (tool) => (offline ? Promise.reject(new Missing("G: is not connected")) : memory.list(tool)),
      get: (tool, name) => memory.get(tool, name),
      put: (tool, name, text, expected) => memory.put(tool, name, text, expected),
    };
    const c = computer(backend);
    await c.sync.sync();
    offline = true;
    c.clock.t = 20_000;
    await c.sync.sync();
    expect(c.sync.status).toEqual({ state: "unreachable", folder: "G:/Drive/Codestead", lastSynced: 10_000, notice: false });
    // Something else going wrong is "failed".
    const broken: SyncBackend = { list: (tool) => memory.list(tool), get: (tool, name) => memory.get(tool, name), put: () => Promise.reject(new Error("disk full")) };
    const d = computer(broken);
    d.folder("codestead-gp").write("state", "{}");
    await d.sync.sync();
    expect(d.sync.status.state).toBe("failed");
  });

  it("utan mapp: off; en ny mapp synkar direkt och räknas som en första synk", async () => {
    const c = computer();
    c.chosen.folder = null;
    await c.sync.folderChanged();
    expect(c.sync.status).toEqual({ state: "off", folder: null, lastSynced: null, notice: false });
    c.folder("codestead-linux").write("state", state(["basics/1"]));
    await c.sync.sync();
    expect(await c.backend.get("codestead-linux", "state")).toBeNull();

    const other = new MemoryBackend(() => 5_000);
    other.set("codestead-gp", "state", state(["opengl/intro"]));
    const d = computer(other);
    d.chosen.folder = "/home/student/Dropbox/Codestead";
    await d.sync.folderChanged();
    expect(d.sync.status).toMatchObject({ state: "synced", folder: "/home/student/Dropbox/Codestead", notice: true });
    expect(d.folder("/home/student/Dropbox/Codestead/codestead-gp/base").names()).toEqual(["state"]);
  });

  it("slutar synka mitt i en synk: off, och synken säger inget efteråt", async () => {
    let release = () => {};
    const memory = new MemoryBackend(() => 5_000);
    const backend: SyncBackend = {
      list: async (tool) => (await new Promise<void>((r) => (release = r)), memory.list(tool)),
      get: (tool, name) => memory.get(tool, name),
      put: (tool, name, text, expected) => memory.put(tool, name, text, expected),
    };
    const c = computer(backend);
    const running = c.sync.sync(["codestead-linux"]);
    c.chosen.folder = null;
    await c.sync.folderChanged();
    release();
    await running;
    expect(c.sync.status).toEqual({ state: "off", folder: null, lastSynced: null, notice: false });
  });

  it("en sak i taget, och att öppna ett verktyg väntar inte längre än gränsen", async () => {
    let release = () => {};
    let lists = 0;
    let inFlight = 0;
    let most = 0;
    const memory = new MemoryBackend(() => 5_000);
    const backend: SyncBackend = {
      list: async (tool) => {
        lists++;
        most = Math.max(most, ++inFlight);
        if (lists === 1) await new Promise<void>((r) => (release = r));
        inFlight--;
        return memory.list(tool);
      },
      get: (tool, name) => memory.get(tool, name),
      put: (tool, name, text, expected) => memory.put(tool, name, text, expected),
    };
    const c = computer(backend);
    const first = c.sync.sync(["codestead-linux"]);
    const started = Date.now();
    await c.sync.beforeLaunch("codestead-linux", 30);
    expect(Date.now() - started).toBeLessThan(2_000);
    release();
    await first;
    await c.sync.sync([]);
    expect(most).toBe(1);
    expect(lists).toBe(2);
  });

  /** A backend whose list waits until the test releases it (each call once `hold` is set). */
  function held() {
    const gate = { hold: false, release: () => {} };
    const memory = new MemoryBackend(() => 5_000);
    const backend: SyncBackend = {
      list: async (tool) => {
        if (gate.hold) await new Promise<void>((r) => (gate.release = r));
        return memory.list(tool);
      },
      get: (tool, name) => memory.get(tool, name),
      put: (tool, name, text, expected) => memory.put(tool, name, text, expected),
    };
    return { gate, memory, backend };
  }

  it("rutan som visats medan en senare synk pågår visas inte igen", async () => {
    const { gate, memory, backend } = held();
    memory.set("codestead-linux", "state", state(["basics/1"]));
    const c = computer(backend);
    await c.sync.sync(["codestead-linux"]);
    expect(c.sync.status.notice).toBe(true);

    gate.hold = true;
    const later = c.sync.sync(["codestead-linux"]);
    await Promise.resolve();
    c.sync.noticeShown();
    gate.release();
    await later;
    expect(c.sync.status.notice).toBe(false);
  });

  it("ett verktyg som öppnas: dess egen synk får skriva, men inte det som synkas efter att väntan är slut", async () => {
    const { gate, memory, backend } = held();
    const c = computer(backend);
    // The hub counts the tool as running before it waits for its sync (electron/main.ts).
    c.running.add("codestead-linux");
    memory.set("codestead-linux", "state", state(["basics/1"]));
    await c.sync.beforeLaunch("codestead-linux");
    expect(c.folder("codestead-linux").read("state")?.text).toBe(state(["basics/1"]));

    // A slow folder: the wait is over before the sync, which then writes nothing under the starting tool.
    memory.set("codestead-linux", "state", state(["basics/1", "basics/2"]));
    gate.hold = true;
    await c.sync.beforeLaunch("codestead-linux", 20);
    gate.release();
    await c.sync.sync([]);
    expect(c.folder("codestead-linux").read("state")?.text).toBe(state(["basics/1"]));
  });

  it("baserna för den gamla mappen glöms först när synken med den är klar", async () => {
    const { gate, backend } = held();
    const c = computer(backend);
    c.folder("codestead-linux").write("state", state(["basics/1"]));
    gate.hold = true;
    const running = c.sync.sync(["codestead-linux"]);
    const order: string[] = [];
    void running.then(() => order.push("synced"));
    c.chosen.folder = "/home/student/Dropbox/Codestead";
    const changed = c.sync.folderChanged(() => void order.push("forgot"));
    gate.release();
    gate.hold = false;
    await changed;
    expect(order).toEqual(["synced", "forgot"]);
  });
});
