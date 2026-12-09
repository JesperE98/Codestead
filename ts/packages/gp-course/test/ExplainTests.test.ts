// Why a task did not pass: "Check my code" tells the learner what their program still does differently from the
// course's solution after the task – nothing of the step shows yet, or the picture differs (how much, and where).
import { Simulator } from "@codestead/gp-gpu";
import { describe, expect } from "vitest";
import { CheckContext, Edits, GpCourse } from "../src/index.js";
import { explain } from "../src/Checks/CourseState.js";
import { ProjectChecker } from "../src/Ide/ProjectChecker.js";
import { ProjectRead } from "../src/Ide/ProjectRead.js";
import { itNeeds } from "./Repo.js";

/** The chapter's project with the course's edits of the first n tasks. */
function solvedFirst(api: string, chapter: string, n: number) {
  const project = GpCourse.startProject(chapter, api);
  for (const t of GpCourse.tasks(chapter, api).slice(0, n)) for (const edit of t.edits) Edits.apply(project, edit);
  return project;
}

describe("ExplainTests", () => {
  itNeeds(["opengl"], "ett steg som inte syns än förklaras: bilden ser ut som före steget", () => {
    const tasks = GpCourse.tasks("hello-triangle", "opengl");
    const before = solvedFirst("opengl", "hello-triangle", tasks.findIndex((t) => t.id === "draw"));
    const c = new CheckContext("opengl", before, Simulator.build(before, "opengl"));
    expect(explain(c, "hello-triangle", "draw")?.key).toBe("check.hint.notYetVisible");
  });

  itNeeds(["opengl"], "en bild som skiljer sig förklaras med hur mycket och var", () => {
    const tasks = GpCourse.tasks("hello-triangle", "opengl");
    const project = solvedFirst("opengl", "hello-triangle", tasks.findIndex((t) => t.id === "draw") + 1);
    // The triangle red instead of orange: the same shape, another colour – in the middle of the picture.
    project.files.set("main.cpp", project.files.get("main.cpp")!.replace("vec4(1.0f, 0.5f, 0.2f, 1.0f)", "vec4(1.0f, 0.0f, 0.0f, 1.0f)"));
    const c = new CheckContext("opengl", project, Simulator.build(project, "opengl"));
    const e = explain(c, "hello-triangle", "draw");
    expect(e?.key).toBe("check.hint.pictureDiffers");
    expect(e!.args.get("area")).toBe("check.area.center");
    expect(Number(e!.args.get("percent"))).toBeGreaterThan(5);
  });

  itNeeds(["opengl"], "Kontrollera min kod ger förklaringen vid uppgiften som inte är klar, och ingen vid de klara", () => {
    const tasks = GpCourse.tasks("hello-triangle", "opengl");
    const n = tasks.findIndex((t) => t.id === "draw");
    const project = solvedFirst("opengl", "hello-triangle", n);
    const report = ProjectChecker.check(new ProjectRead(project, []), "hello-triangle", "opengl");
    expect(report.tasks.filter((t) => t.passed).every((t) => t.hint === null)).toBe(true);
    expect(report.tasks.find((t) => t.taskId === "draw")?.hint?.key).toBe("check.hint.notYetVisible");
    // Only the step the learner is on: the later steps and the exercises are not started yet.
    expect(report.tasks.filter((t) => t.hint !== null).map((t) => t.taskId)).toEqual(["draw"]);
  });

  itNeeds(["opengl"], "när alla steg är klara förklaras varje övning som inte är klar", () => {
    const steps = GpCourse.tasks("hello-triangle", "opengl");
    const project = solvedFirst("opengl", "hello-triangle", steps.length);
    const report = ProjectChecker.check(new ProjectRead(project, []), "hello-triangle", "opengl");
    const open = report.tasks.filter((t) => !t.passed && t.checkable);
    expect(open.length).toBeGreaterThan(0);
    expect(open.every((t) => t.hint !== null)).toBe(true);
  });
});
