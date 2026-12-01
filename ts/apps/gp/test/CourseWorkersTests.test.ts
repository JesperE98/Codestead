import { describe, expect, it } from "vitest";
import { workerFor } from "../electron/CourseWorkers.js";

describe("CourseWorkersTests", () => {
  it("kontrollerna körs ensamma i sin worker, så att stoppa en kontroll aldrig stoppar en sparning", () => {
    expect(workerFor("check")).toBe("checks");
    for (const op of ["save", "conflicts", "smokePrepare", "smokeCleanup"] as const) expect(workerFor(op)).toBe("files");
    for (const op of ["draw", "smokeBuilds", "smokeAssets"] as const) expect(workerFor(op)).toBe("pictures");
  });
});
