import { MemoryBackend, MemoryFolder, type SyncBackend, SupabaseError, type ToolFolders } from "@codestead/sync";
import { describe, expect, it } from "vitest";
import { AccountError } from "../src/core/Account.js";
import { HubSync, type SyncStatus } from "../src/core/HubSync.js";

/** One computer: the tools' folders, the bases and backups per student, which tools run, and who is signed in. */
function computer(backend: SyncBackend = new MemoryBackend(() => 5_000)) {
  const clock = { t: 10_000 };
  const files = new Map<string, MemoryFolder>();
  const folder = (key: string) => {
    if (!files.has(key)) files.set(key, new MemoryFolder(() => clock.t));
    return files.get(key)!;
  };
  const tools = { running: new Set<string>() };
  const user = { id: "u1" as string | null };
  const statuses: SyncStatus[] = [];
  const sync = new HubSync({
    userId: () => user.id,
    backend: () => backend,
    folders: (tool, userId): ToolFolders => ({ tool, files: folder(tool), bases: folder(`${userId}/${tool}/base`), backups: folder(`${userId}/${tool}/backup`) }),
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
    user,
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
    expect(c.sync.status).toEqual({ state: "synced", lastSynced: 10_000, notice: true });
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
    expect(c.sync.status).toEqual({ state: "synced", lastSynced: 10_000, notice: false });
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
    expect(c.folder("u1/codestead-linux/base").names()).toEqual([]);
    expect(c.sync.status.state).toBe("failed");
  });

  it("utan nät: offline, och tiden för den senaste lyckade synken finns kvar", async () => {
    let offline = false;
    const memory = new MemoryBackend(() => 5_000);
    const backend: SyncBackend = {
      list: (tool) => (offline ? Promise.reject(new SupabaseError("Could not reach the server", 0)) : memory.list(tool)),
      get: (tool, name) => memory.get(tool, name),
      put: (tool, name, text, expected) => memory.put(tool, name, text, expected),
    };
    const c = computer(backend);
    await c.sync.sync();
    offline = true;
    c.clock.t = 20_000;
    await c.sync.sync();
    expect(c.sync.status).toEqual({ state: "offline", lastSynced: 10_000, notice: false });
  });

  it("en inloggning som inte längre gäller och en utloggning ger off", async () => {
    const backend: SyncBackend = {
      list: () => Promise.reject(new AccountError("signed-out", "Not signed in.")),
      get: () => Promise.resolve(null),
      put: () => Promise.reject(new Error("not used")),
    };
    const c = computer(backend);
    await c.sync.sync();
    expect(c.sync.status.state).toBe("off");

    const d = computer();
    await d.sync.sync();
    d.user.id = null;
    await d.sync.signedInChanged();
    expect(d.sync.status).toEqual({ state: "off", lastSynced: null, notice: false });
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
});
