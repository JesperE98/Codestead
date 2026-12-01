import { type SyncBackend, SyncedTools, SyncEngine, type SyncFolder, SupabaseError, type ToolFolders } from "@codestead/sync";
import { AccountError } from "./Account.js";

// When the hub syncs the tools' files (docs/PLAN-KONTON-OCH-SYNK.md): when it starts or the student signs in, just before
// a tool is opened, when it has closed, every 15 minutes, and on "Sync now". The engine (@codestead/sync) reads and
// writes the tools' own files, so a tool that runs is never synced, and a tool started while its sync is still going
// gets no file written under it (the write is refused; the next sync merges it again). One sync runs at a time.

export type SyncState = "off" | "syncing" | "synced" | "offline" | "failed";

/** What the window shows: the status icon, "Last synced …" in the settings, and the notice after the first sync. */
export interface SyncStatus {
  /** off: signed out. failed: some files could not be synced (tried again next time). */
  state: SyncState;
  /** When a sync last finished without problems (ms since 1970), in this run of the hub. */
  lastSynced: number | null;
  /** This computer's first sync brought progress from other computers: the window says so once. */
  notice: boolean;
}

export interface SyncSetup {
  /** The signed-in student's id, or null. */
  userId(): string | null;
  /** The student's files on the server (a fresh one for each sync: it uses the current session). */
  backend(): SyncBackend;
  /** A tool's folder and, for this student, the bases of the last sync and the backups. */
  folders(tool: string, userId: string): ToolFolders;
  /** The tool runs now (started from the hub). */
  running(tool: string): boolean;
  readonly now?: () => number;
}

export class HubSync {
  /** How often the hub syncs while it runs. */
  static readonly IntervalMs = 15 * 60 * 1000;
  /** How long opening a tool waits for its sync. */
  static readonly LaunchWaitMs = 10_000;

  private current: SyncStatus = { state: "off", lastSynced: null, notice: false };
  private readonly listeners: ((status: SyncStatus) => void)[] = [];
  private queue: Promise<void> = Promise.resolve();
  private pending = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly now: () => number;

  constructor(private readonly setup: SyncSetup) {
    this.now = setup.now ?? (() => Date.now());
    if (setup.userId() !== null) this.current = { ...this.current, state: "synced" };
  }

  get status(): SyncStatus {
    return this.current;
  }

  onStatus(listener: (status: SyncStatus) => void): void {
    this.listeners.push(listener);
  }

  /** Syncs these tools (all by default) after the sync that is running, if any; the tools that run are left out. */
  sync(tools: readonly string[] = SyncedTools): Promise<void> {
    this.pending++;
    const run = this.queue.then(() => this.run(tools)).finally(() => this.pending--);
    this.queue = run.catch(() => {});
    return run;
  }

  /** Just before a tool is opened: its sync, but no longer than `maxWait` (a slow network must not stop the tool). */
  async beforeLaunch(tool: string, maxWait = HubSync.LaunchWaitMs): Promise<void> {
    if (this.setup.userId() === null || !SyncedTools.includes(tool)) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, maxWait);
    });
    await Promise.race([this.sync([tool]), waited]);
    clearTimeout(timer);
  }

  /** A tool has closed: what it saved goes up. */
  afterExit(tool: string): void {
    if (this.setup.userId() !== null && SyncedTools.includes(tool)) void this.sync([tool]);
  }

  /** Syncs now and then every {@link IntervalMs} while signed in. */
  start(intervalMs = HubSync.IntervalMs): void {
    void this.signedInChanged();
    this.timer ??= setInterval(() => {
      if (this.setup.userId() !== null && this.pending === 0) void this.sync();
    }, intervalMs);
    (this.timer as { unref?: () => void }).unref?.();
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /** The student signed in or out: sync at once, or show "off". */
  signedInChanged(): Promise<void> {
    if (this.setup.userId() !== null) return this.sync();
    this.set({ state: "off", lastSynced: null, notice: false });
    return Promise.resolve();
  }

  /** The window has shown the notice after the first sync. */
  noticeShown(): void {
    if (this.current.notice) this.set({ ...this.current, notice: false });
  }

  private set(status: SyncStatus): void {
    this.current = status;
    for (const l of this.listeners) l(status);
  }

  private async run(tools: readonly string[]): Promise<void> {
    const user = this.setup.userId();
    if (user === null) return this.set({ state: "off", lastSynced: null, notice: false });
    this.set({ ...this.current, state: "syncing" });
    let state: SyncState = "synced";
    let notice = this.current.notice;
    const engine = new SyncEngine(this.setup.backend(), { now: this.now });
    for (const tool of tools) {
      if (this.setup.running(tool)) continue;
      const folders = this.setup.folders(tool, user);
      // No bases yet: the first sync of this tool for this student on this computer.
      const first = folders.bases.names().length === 0;
      try {
        const reports = await engine.syncTool({ ...folders, files: this.guarded(tool, folders.files) });
        if (reports.some((r) => r.error !== null)) state = "failed";
        if (first && reports.some((r) => r.pulled)) notice = true;
      } catch (e) {
        state = problemOf(e);
        if (state !== "failed") break;
      }
    }
    if (this.setup.userId() === null) state = "off"; // signed out meanwhile
    if (state === "off") return this.set({ state, lastSynced: null, notice: false });
    this.set({ state, lastSynced: state === "synced" ? this.now() : this.current.lastSynced, notice });
  }

  /** The tool's folder, but no writes once the tool runs. */
  private guarded(tool: string, files: SyncFolder): SyncFolder {
    return {
      names: () => files.names(),
      read: (name) => files.read(name),
      write: (name, text) => {
        if (this.setup.running(tool)) throw new Error(`${tool} was opened during the sync`);
        files.write(name, text);
      },
    };
  }
}

function problemOf(e: unknown): SyncState {
  if (e instanceof AccountError) return e.problem === "offline" ? "offline" : e.problem === "signed-out" ? "off" : "failed";
  if (e instanceof SupabaseError) return e.status === 0 ? "offline" : "failed";
  return "failed";
}
