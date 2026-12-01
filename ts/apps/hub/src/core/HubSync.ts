import { type SyncBackend, SyncedTools, SyncEngine, type SyncFolder, type ToolFolders } from "@codestead/sync";

// When the hub syncs the tools' files with the chosen sync folder (docs/PLAN-SYNK.md): when it starts or a folder is
// chosen, just before a tool is opened, when it has closed, every 15 minutes, and on "Sync now". The engine
// (@codestead/sync) reads and writes the tools' own files, so a tool that runs is never synced, and a tool started while
// its sync is still going gets no file written under it (the write is refused; the next sync merges it again). One sync
// runs at a time.

export type SyncState = "off" | "syncing" | "synced" | "unreachable" | "failed";

/** What the window shows: the status icon, "Last synced …" in the settings, and the notice after the first sync. */
export interface SyncStatus {
  /**
   * off: no sync folder chosen. unreachable: the folder is not there now (a drive that is not connected).
   * failed: some files could not be synced (tried again next time).
   */
  state: SyncState;
  /** The chosen sync folder, or null. */
  folder: string | null;
  /** When a sync last finished without problems (ms since 1970), in this run of the hub. */
  lastSynced: number | null;
  /** This computer's first sync with the folder brought progress from other computers: the window says so once. */
  notice: boolean;
}

export interface SyncSetup {
  /** The chosen sync folder, or null. */
  folder(): string | null;
  /** The files in the sync folder. */
  backend(folder: string): SyncBackend;
  /** A tool's folder and, for this sync folder, the bases of the last sync and the backups. */
  folders(tool: string, folder: string): ToolFolders;
  /** Is the error that the folder cannot be reached (rather than one file failing)? */
  unreachable(error: unknown): boolean;
  /** The tool runs now (started from the hub). */
  running(tool: string): boolean;
  readonly now?: () => number;
}

export class HubSync {
  /** How often the hub syncs while it runs. */
  static readonly IntervalMs = 15 * 60 * 1000;
  /** How long opening a tool waits for its sync. */
  static readonly LaunchWaitMs = 10_000;

  private current: SyncStatus;
  private readonly listeners: ((status: SyncStatus) => void)[] = [];
  private queue: Promise<void> = Promise.resolve();
  private pending = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Tools waiting for their sync before they open (see beforeLaunch). */
  private readonly launching = new Set<string>();
  private readonly now: () => number;

  constructor(private readonly setup: SyncSetup) {
    this.now = setup.now ?? (() => Date.now());
    this.current = this.notYet();
  }

  get status(): SyncStatus {
    return this.current;
  }

  onStatus(listener: (status: SyncStatus) => void): void {
    this.listeners.push(listener);
  }

  /** Syncs these tools (all by default) after the sync that is running, if any; the tools that run are left out. */
  sync(tools: readonly string[] = SyncedTools): Promise<void> {
    return this.enqueue(() => this.run(tools));
  }

  /** Runs after the work queued before it, alone: one sync (or forgetting of bases) at a time. */
  private enqueue(work: () => void | Promise<void>): Promise<void> {
    this.pending++;
    const run = this.queue.then(work).finally(() => this.pending--);
    this.queue = run.catch(() => {});
    return run;
  }

  /** Just before a tool is opened: its sync, but no longer than `maxWait` (a slow cloud drive must not stop the tool). */
  async beforeLaunch(tool: string, maxWait = HubSync.LaunchWaitMs): Promise<void> {
    if (this.setup.folder() === null || !SyncedTools.includes(tool)) return;
    // The hub counts the tool as running already; until the wait is over its files may still be written. That ends in
    // the same step as the wait, so a sync that goes on afterwards writes nothing under the starting tool.
    this.launching.add(tool);
    const over = () => this.launching.delete(tool);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<void>((resolve) => {
      timer = setTimeout(() => (over(), resolve()), maxWait);
    });
    await Promise.race([this.sync([tool]).finally(over), waited]);
    clearTimeout(timer);
    over();
  }

  /** A tool has closed: what it saved goes to the folder. */
  afterExit(tool: string): void {
    if (this.setup.folder() !== null && SyncedTools.includes(tool)) void this.sync([tool]);
  }

  /** Syncs now and then every {@link IntervalMs} while a folder is chosen. */
  start(intervalMs = HubSync.IntervalMs): void {
    void this.folderChanged();
    this.timer ??= setInterval(() => {
      if (this.setup.folder() !== null && this.pending === 0) void this.sync();
    }, intervalMs);
    (this.timer as { unref?: () => void }).unref?.();
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * A sync folder was chosen, or syncing stopped: sync at once, or show "off". `forget` (the bases of the old folder)
   * runs once a sync that is still going with the old folder is over.
   */
  folderChanged(forget?: () => void): Promise<void> {
    this.set(this.notYet());
    const forgotten = forget === undefined ? Promise.resolve() : this.enqueue(forget);
    return this.setup.folder() === null ? forgotten : this.sync();
  }

  /** The window has shown the notice after the first sync. */
  noticeShown(): void {
    if (this.current.notice) this.set({ ...this.current, notice: false });
  }

  /** Before the first sync with the current folder (or without one). */
  private notYet(): SyncStatus {
    const folder = this.setup.folder();
    return { state: folder === null ? "off" : "synced", folder, lastSynced: null, notice: false };
  }

  private set(status: SyncStatus): void {
    this.current = status;
    for (const l of this.listeners) l(status);
  }

  private async run(tools: readonly string[]): Promise<void> {
    const folder = this.setup.folder();
    if (folder === null) return this.set(this.notYet());
    this.set({ ...this.current, folder, state: "syncing" });
    let state: SyncState = "synced";
    let notice = false;
    const engine = new SyncEngine(this.setup.backend(folder), { now: this.now });
    for (const tool of tools) {
      if (this.runs(tool)) continue;
      const folders = this.setup.folders(tool, folder);
      // No bases yet: the first sync of this tool with this folder on this computer.
      const first = folders.bases.names().length === 0;
      try {
        const reports = await engine.syncTool({ ...folders, files: this.guarded(tool, folders.files) });
        if (reports.some((r) => r.error !== null)) state = "failed";
        if (first && reports.some((r) => r.pulled)) notice = true;
      } catch (e) {
        state = this.setup.unreachable(e) ? "unreachable" : "failed";
        if (state === "unreachable") break;
      }
    }
    // Syncing stopped, or another folder was chosen, meanwhile: folderChanged has said so.
    if (this.setup.folder() !== folder) return;
    // The notice as it is now: the window may have shown an earlier one while this sync ran.
    this.set({ state, folder, lastSynced: state === "synced" ? this.now() : this.current.lastSynced, notice: this.current.notice || notice });
  }

  /** The tool runs, or starts and no longer waits for its sync. */
  private runs(tool: string): boolean {
    return this.setup.running(tool) && !this.launching.has(tool);
  }

  /** The tool's folder, but no writes once the tool runs. */
  private guarded(tool: string, files: SyncFolder): SyncFolder {
    return {
      names: () => files.names(),
      read: (name) => files.read(name),
      write: (name, text) => {
        if (this.runs(tool)) throw new Error(`${tool} was opened during the sync`);
        files.write(name, text);
      },
    };
  }
}
