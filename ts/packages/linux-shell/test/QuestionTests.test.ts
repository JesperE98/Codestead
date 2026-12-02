// A question in the middle of a command line (apt's "Do you want to continue?", read): what comes after it on the
// line runs once it has been answered – after && and ||, after ;, and in the rest of a pipeline.

import { describe, expect, it } from "vitest";
import { TestShell } from "./TestShell.js";

describe("QuestionTests", () => {
  it("sudo dnf install tree && tree: tree körs när frågan har besvarats", () => {
    const t = new TestShell("fedora");
    const asked = t.run("sudo dnf install tree && tree");
    expect(asked.pending).toBe(true);
    const answered = t.run("y");
    expect(answered.pending).toBe(false);
    // tree's summary line: "N directories, M files".
    expect(answered.out).toMatch(/\d+ director(y|ies), \d+ files?/);
    expect(answered.exitCode).toBe(0);
  });

  it("&& hoppas över och || körs när svaret blir nej", () => {
    const t = new TestShell("ubuntu");
    t.run("sudo apt update");
    t.run("sudo apt install tree");
    expect(t.run("sudo apt remove tree && echo borttagen || echo avbruten").pending).toBe(true);
    const r = t.run("n");
    expect(r.out).not.toContain("borttagen");
    expect(r.out).toContain("avbruten");
  });

  it("read med && och ; : resten av raden körs med svaret, i ordning", () => {
    const t = new TestShell("ubuntu");
    expect(t.run("read namn && echo hej $namn; echo klart").pending).toBe(true);
    const r = t.run("Kim");
    expect(r.out).toBe("hej Kim\nklart\n");
  });

  it("två frågor efter varandra: båda ställs, och resten körs efter den sista", () => {
    const t = new TestShell("ubuntu");
    expect(t.run("read a && read b && echo $a-$b; echo slut").pending).toBe(true);
    expect(t.run("ett").pending).toBe(true);
    expect(t.run("två").out).toBe("ett-två\nslut\n");
  });

  it("en fråga i en pipeline: stegen efter den får hela utdatan, efter svaret", () => {
    const t = new TestShell("ubuntu");
    t.run("sudo apt update");
    t.run("sudo apt install tree");
    const asked = t.run("sudo apt remove tree | grep -c Removing");
    expect(asked.pending).toBe(true);
    // Nothing of the pipeline's end yet: grep has not run.
    expect(asked.out).not.toMatch(/^\d+$/m);
    const r = t.run("y");
    // apt's "Removing tree …" line reached grep, which counted it (it ran once, after the answer).
    expect(r.out.trim()).toBe("1");
    expect(t.run("which tree").exitCode).not.toBe(0);
  });
});
