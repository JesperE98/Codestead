import { describe, expect, it } from "vitest";
import { KeyedQueue } from "../src/KeyedQueue.js";

const tick = () => new Promise((r) => setTimeout(r, 5));

describe("KeyedQueue", () => {
  it("arbete för samma nyckel körs ett i taget och i ordning, även när ett misslyckas", async () => {
    const q = new KeyedQueue();
    const log: string[] = [];
    let inFlight = 0;
    let most = 0;
    const job = (name: string, fail = false) => async () => {
      most = Math.max(most, ++inFlight);
      log.push(`start ${name}`);
      await tick();
      log.push(`end ${name}`);
      inFlight--;
      if (fail) throw new Error(name);
      return name;
    };
    const a = q.run("gp", job("install"));
    const b = q.run("gp", job("uninstall", true));
    const c = q.run("gp", job("launch"));
    expect(q.busy("gp")).toBe(true);
    await expect(a).resolves.toBe("install");
    await expect(b).rejects.toThrow("uninstall");
    await expect(c).resolves.toBe("launch");
    expect(most).toBe(1);
    expect(log).toEqual(["start install", "end install", "start uninstall", "end uninstall", "start launch", "end launch"]);
    await tick();
    expect(q.busy("gp")).toBe(false);
  });

  it("olika nycklar väntar inte på varandra", async () => {
    const q = new KeyedQueue();
    let release = () => {};
    const slow = q.run("gp", () => new Promise<void>((r) => (release = r)));
    await expect(q.run("linux", () => "done")).resolves.toBe("done");
    release();
    await slow;
  });
});
