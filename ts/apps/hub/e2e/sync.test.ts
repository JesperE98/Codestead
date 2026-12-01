import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appDir, createWorld, electronPath, ensureDisplay, sandboxArgs, type World } from "./setup.js";

// End-to-end: choosing a sync folder in the built hub and syncing the tools' files with it (docs/PLAN-SYNK.md) – the
// hub's real files on disk, and a folder standing in for one that Google Drive or Dropbox keeps in step. Run with
// `npm run test:e2e`.

// Playwright is not a dependency of the workspace: it is found where it is installed (NODE_PATH, a global install).
interface Locator {
  click(): Promise<void>;
  fill(value: string): Promise<void>;
  textContent(): Promise<string | null>;
  waitFor(o?: { state?: "visible" | "hidden" | "detached"; timeout?: number }): Promise<void>;
  count(): Promise<number>;
  locator(selector: string): Locator;
  getByRole(role: string, o?: { name?: string | RegExp }): Locator;
}
interface Page {
  locator(selector: string): Locator;
  getByRole(role: string, o?: { name?: string | RegExp }): Locator;
  getByLabel(text: string, o?: { exact?: boolean }): Locator;
  getByText(text: string | RegExp): Locator;
  keyboard: { press(key: string): Promise<void> };
  screenshot(o: { path: string }): Promise<Buffer>;
}
interface ElectronApp {
  firstWindow(): Promise<Page>;
  evaluate<A>(fn: (electron: { dialog: { showOpenDialog: unknown } }, arg: A) => void, arg: A): Promise<void>;
  close(): Promise<void>;
}
const playwright = createRequire(import.meta.url)("playwright") as { _electron: { launch(o: { executablePath: string; args: string[]; env: Record<string, string> }): Promise<ElectronApp> } };

const shots = process.env.CODESTEAD_E2E_SHOTS;

/** Waits until `check` is true (the sync runs in the hub's main process, on its own time). */
async function until(what: string, check: () => boolean, timeout = 20_000): Promise<void> {
  const end = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

const read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : null);
/** The sync folder's files are indented: compare them as JSON. */
const sameJson = (text: string | null, expected: string) => {
  try {
    return text !== null && JSON.stringify(JSON.parse(text)) === JSON.stringify(JSON.parse(expected));
  } catch {
    return false;
  }
};

describe("the hub's sync folder", () => {
  let world: World;
  let display: Awaited<ReturnType<typeof ensureDisplay>>;
  let app: ElectronApp;
  let page: Page;
  // Codestead Linux's progress from another computer; Codestead GP's only on this one.
  const linuxFromElsewhere = JSON.stringify({ progress: { "basics/ls": true }, lang: "sv" });
  const gpHere = JSON.stringify({ progress: { "opengl/hello-window": true } });
  let linuxState: string;
  let shared: string;
  const sharedFile = (tool: string) => join(shared, tool, "state.json");

  beforeAll(async () => {
    expect(existsSync(join(appDir, "dist-electron", "main.cjs")), "run npm run build first").toBe(true);
    display = await ensureDisplay();
    world = createWorld();
    // The cloud drive's folder, with Codestead Linux's progress from the other computer in it.
    shared = join(world.dir, "Google Drive", "Codestead");
    mkdirSync(join(shared, "codestead-linux"), { recursive: true });
    writeFileSync(sharedFile("codestead-linux"), linuxFromElsewhere);
    linuxState = join(world.dataDir, "codestead-linux", "state.json");
    mkdirSync(join(world.dataDir, "codestead-gp"), { recursive: true });
    writeFileSync(join(world.dataDir, "codestead-gp", "state.json"), gpHere);
    app = await playwright._electron.launch({
      executablePath: electronPath,
      args: [appDir, ...sandboxArgs, ...world.args],
      env: {
        ...world.env,
        ...(display.display ? { DISPLAY: display.display } : {}),
      },
    });
    page = await app.firstWindow();
    await page.locator('[data-tool="codestead-linux"] .hub-status').waitFor();
  });

  afterAll(async () => {
    await app?.close();
    display?.stop();
    if (world) rmSync(world.dir, { recursive: true, force: true });
  });

  it("syncs with the chosen folder, fetches the progress from the other computer and says so", async () => {
    // No folder yet: no status icon, nothing synced.
    expect(await page.locator(".hub-sync").count()).toBe(0);
    // The system's folder dialog answers with the cloud drive's folder.
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [folder] });
    }, shared);
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByRole("button", { name: "Choose folder …" }).click();
    await page.getByText("Syncing with the folder").waitFor();

    // The first sync: Linux's progress comes down, GP's goes up.
    await until("Codestead Linux's state.json", () => read(linuxState) === linuxFromElsewhere);
    await until("Codestead GP's state in the folder", () => sameJson(read(sharedFile("codestead-gp")), gpHere));
    // The notice waits for the settings to close.
    await page.keyboard.press("Escape");
    const notice = page.locator('[data-dialog="sync-notice"]');
    await notice.waitFor();
    expect(await notice.textContent()).toContain("Your progress from your other computers has been fetched.");
    if (shots) {
      mkdirSync(shots, { recursive: true });
      await page.screenshot({ path: join(shots, "hub-sync-notice.png") });
    }
    await notice.getByRole("button", { name: "OK" }).click();
    await notice.waitFor({ state: "detached" });
    await page.locator('.hub-sync[data-sync="synced"]').waitFor();
  });

  it("syncs a tool just before it opens", async () => {
    const newer = JSON.stringify({ progress: { "basics/ls": true, "basics/cd": true }, lang: "sv" });
    // The other computer's newer progress arrives in the folder.
    writeFileSync(sharedFile("codestead-linux"), newer);
    await page.locator('[data-tool="codestead-linux"]').getByRole("button", { name: /Open/ }).click();
    await until("the newer state.json", () => read(linuxState) === newer);
  });
});
