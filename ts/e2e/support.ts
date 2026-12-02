// What the apps' end-to-end tests (apps/*/e2e) share, on Linux, Windows and macOS alike.

import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The Playwright version CI installs (.github/workflows/ci.yml, PLAYWRIGHT_VERSION). */
export const playwrightVersion = "1.63.0";

/**
 * The app folder of an e2e test file (the folder above apps/<app>/e2e), without a separator at the end: on Windows a
 * path ending in a backslash escapes the closing quote of the command line, and Electron gets a wrong path.
 */
export function appDirOf(e2eFileUrl: string): string {
  return resolve(fileURLToPath(new URL("..", e2eFileUrl)));
}

/**
 * Builds an app (`npm run build` in its folder). Through the shell: on Windows npm is npm.cmd, which Node only starts
 * with a shell.
 */
export function buildApp(appDir: string): void {
  execSync("npm run build", { cwd: appDir, stdio: "inherit", env: { ...process.env, NODE_ENV: "production" } });
}

/**
 * Playwright, which is not a dependency of the workspace: from NODE_PATH or node_modules as usual, else from npm's
 * global folder (`npm install -g playwright@<version>`, the same on every system).
 */
export function loadPlaywright<T>(): T {
  const require = createRequire(import.meta.url);
  try {
    return require("playwright") as T;
  } catch {
    // Not on NODE_PATH: npm's global folder.
  }
  let globalRoot = "";
  try {
    globalRoot = execSync("npm root -g", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return createRequire(join(globalRoot, "noop.js"))("playwright") as T;
  } catch {
    throw new Error(
      `Playwright is not installed. Install it once with: npm install -g playwright@${playwrightVersion}` +
        (globalRoot !== "" ? ` (looked in ${globalRoot})` : ""),
    );
  }
}
