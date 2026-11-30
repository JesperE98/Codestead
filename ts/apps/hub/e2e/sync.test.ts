import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonKey, FakeSupabase } from "./FakeSupabase.js";
import { appDir, createWorld, electronPath, ensureDisplay, sandboxArgs, type World } from "./setup.js";

// End-to-end: signing in to the built hub with a code and syncing the tools' files (docs/PLAN-KONTON-OCH-SYNK.md),
// against FakeSupabase on 127.0.0.1 – the hub's real requests, its real files on disk. Run with `npm run test:e2e`.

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

describe("the hub's account and sync", () => {
  let world: World;
  let display: Awaited<ReturnType<typeof ensureDisplay>>;
  let app: ElectronApp;
  let page: Page;
  const server = new FakeSupabase();
  // Codestead Linux's progress from another computer; Codestead GP's only on this one.
  const linuxFromElsewhere = JSON.stringify({ progress: { "basics/ls": true }, lang: "sv" });
  const gpHere = JSON.stringify({ progress: { "opengl/hello-window": true } });
  let linuxState: string;

  beforeAll(async () => {
    expect(existsSync(join(appDir, "dist-electron", "main.cjs")), "run npm run build first").toBe(true);
    await server.start();
    server.set("codestead-linux", "state", linuxFromElsewhere);
    display = await ensureDisplay();
    world = createWorld();
    linuxState = join(world.dataDir, "codestead-linux", "state.json");
    mkdirSync(join(world.dataDir, "codestead-gp"), { recursive: true });
    writeFileSync(join(world.dataDir, "codestead-gp", "state.json"), gpHere);
    app = await playwright._electron.launch({
      executablePath: electronPath,
      args: [appDir, ...sandboxArgs, ...world.args],
      env: {
        ...world.env,
        CODESTEAD_SUPABASE_URL: server.url,
        CODESTEAD_SUPABASE_ANON_KEY: anonKey,
        CODESTEAD_HUB_ACCOUNTS: "1",
        ...(display.display ? { DISPLAY: display.display } : {}),
      },
    });
    page = await app.firstWindow();
    await page.locator('[data-tool="codestead-linux"] .hub-status').waitFor();
  });

  afterAll(async () => {
    await app?.close();
    display?.stop();
    await server.stop();
    if (world) rmSync(world.dir, { recursive: true, force: true });
  });

  it("signs in with the code from the mail, fetches the progress from the other computer and says so", async () => {
    // Signed out: no status icon, nothing synced.
    expect(await page.locator(".hub-sync").count()).toBe(0);
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByLabel("E-mail address").fill("student@example.com");
    await page.getByRole("button", { name: "Send code" }).click();
    await page.getByLabel("Code").waitFor();
    expect(server.codesSent).toEqual(["student@example.com"]);

    await page.getByLabel("Code").fill("123456");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByText("Signed in as student@example.com").waitFor();

    // The first sync: Linux's progress comes down, GP's goes up.
    await until("Codestead Linux's state.json", () => read(linuxState) === linuxFromElsewhere);
    await until("Codestead GP's state on the server", () => server.get("codestead-gp", "state") === gpHere);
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
    server.set("codestead-linux", "state", newer);
    const before = server.requests.length;
    await page.locator('[data-tool="codestead-linux"]').getByRole("button", { name: /Open/ }).click();
    await until("the newer state.json", () => read(linuxState) === newer);
    expect(server.requests.slice(before).some((r) => r.startsWith("GET /rest/v1/documents") && r.includes("tool=eq.codestead-linux"))).toBe(true);
  });
});
