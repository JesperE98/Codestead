import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { SingleInstance } from "../src/electron/SingleInstance.js";

const unique = () => `codestead-test-${randomUUID().replace(/-/g, "")}`;

describe("SingleInstanceTests", () => {
  it("en andra start visar den första och avslutas", async () => {
    const name = unique();
    const first = new SingleInstance(name);
    const second = new SingleInstance(name);
    try {
      let shown = 0;
      const asked = new Promise<void>((resolve) => {
        void first.claim(() => (shown++, resolve()));
      });
      // claim resolves once it listens; wait for that before the second start.
      await new Promise((r) => setTimeout(r, 100));
      expect(await second.claim(() => {})).toBe(false);
      await asked;
      expect(shown).toBe(1);
    } finally {
      first.dispose();
      second.dispose();
    }
  });

  it("två starter på samma gång: precis en blir kvar", async () => {
    const name = unique();
    const all = [new SingleInstance(name), new SingleInstance(name), new SingleInstance(name)];
    try {
      const results = await Promise.all(all.map((i) => i.claim(() => {})));
      expect(results.filter((r) => r)).toHaveLength(1);
    } finally {
      for (const i of all) i.dispose();
    }
  });

  it("när den första har slutat kan nästa start bli den enda", async () => {
    const name = unique();
    const first = new SingleInstance(name);
    expect(await first.claim(() => {})).toBe(true);
    first.dispose();
    await new Promise((r) => setTimeout(r, 50));
    const next = new SingleInstance(name);
    try {
      expect(await next.claim(() => {})).toBe(true);
    } finally {
      next.dispose();
    }
  });
});
