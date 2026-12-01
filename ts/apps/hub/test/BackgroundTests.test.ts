import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Autostart } from "../src/core/Autostart.js";

// BackgroundTests.cs

describe("BackgroundTests", () => {
  it.skipIf(process.platform !== "linux")("autostart skriver och tar bort .desktop-filen (Linux)", () => {
    const dir = mkdtempSync(join(tmpdir(), "codestead-autostart-"));
    try {
      const autostart = new Autostart("codestead-hub-test", dir);
      expect(autostart.isEnabled).toBe(false);
      autostart.enable("Codestead", "/opt/my apps/codestead-hub", "--background");
      expect(autostart.isEnabled).toBe(true);
      const text = readFileSync(autostart.desktopFile, "utf8");
      expect(text).toContain('Exec="/opt/my apps/codestead-hub" --background');
      expect(text).toContain("Name=Codestead");
      autostart.disable();
      expect(autostart.isEnabled).toBe(false);
      autostart.disable(); // already off: nothing happens
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
