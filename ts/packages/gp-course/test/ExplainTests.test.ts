// Why a task did not pass: "Check my code" tells the learner what their program still does differently from the
// course's solution after the task – nothing of the step shows yet, or why the picture differs when the simulator can
// tell (a state the step turns on, the number of vertices or draws, a value handed to the shaders, a colour), or else
// how much and where.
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

/** Why the task is not done, for the course's project up to and including the task with one change to a file. */
function explainChanged(api: string, chapter: string, task: string, file: string, find: string, replace: string) {
  const tasks = GpCourse.tasks(chapter, api);
  const project = solvedFirst(api, chapter, tasks.findIndex((t) => t.id === task) + 1);
  const text = project.files.get(file)!;
  expect(text).toContain(find);
  project.files.set(file, text.replace(find, replace));
  return explain(new CheckContext(api, project, Simulator.build(project, api)), chapter, task);
}

describe("ExplainTests", () => {
  itNeeds(["opengl"], "ett steg som inte syns än förklaras: bilden ser ut som före steget", () => {
    const tasks = GpCourse.tasks("hello-triangle", "opengl");
    const before = solvedFirst("opengl", "hello-triangle", tasks.findIndex((t) => t.id === "draw"));
    const c = new CheckContext("opengl", before, Simulator.build(before, "opengl"));
    expect(explain(c, "hello-triangle", "draw")?.key).toBe("check.hint.notYetVisible");
  });

  itNeeds(["opengl"], "en bild som skiljer sig utan känd orsak förklaras med hur mycket och var", () => {
    // The triangle's top higher up than the course's: another shape, nothing else to name – at the top of the picture.
    const e = explainChanged("opengl", "hello-triangle", "draw", "main.cpp", "0.0f,  0.5f, 0.0f  // top", "0.0f,  0.95f, 0.0f  // top");
    expect(e?.key).toBe("check.hint.pictureDiffers");
    expect(e!.args.get("area")).toBe("check.area.top");
    expect(Number(e!.args.get("percent"))).toBeGreaterThan(1);
  });

  for (const [api, file, orange] of [
    ["opengl", "main.cpp", "vec4(1.0f, 0.5f, 0.2f, 1.0f)"],
    ["vulkan", "shaders/shader.frag", "vec4(1.0, 0.5, 0.2, 1.0)"],
  ] as const)
    itNeeds([api], `${api}: en annan färg förklaras med färgen, den egna och kursens`, () => {
      // The triangle red instead of orange: the same shape, another colour.
      const e = explainChanged(api, "hello-triangle", "draw", file, orange, orange.replace(/0\.5f?, 0\.2f?/, (m) => m.replace(/[0-9.]+/g, "0.0")));
      expect(e?.key).toBe("check.hint.colour");
      expect(e!.args.get("yours")).toBe("1.0, 0.0, 0.0");
      expect(e!.args.get("expected")).toBe("1.0, 0.5, 0.2");
    });

  itNeeds(["opengl"], "ett annat värde åt shadern förklaras med det egna namnet och båda värdena", () => {
    // The uniform red where the course's is black (green over time): named by the learner's name for it.
    const e = explainChanged("opengl", "shaders", "uniform", "main.cpp", "glUniform4f(vertexColorLocation, 0.0f,", "glUniform4f(vertexColorLocation, 1.0f,");
    expect(e?.key).toBe("check.hint.value");
    expect(e!.args.get("name")).toBe("ourColor");
    expect(e!.args.get("yours")!.startsWith("1.0, ")).toBe(true);
    expect(e!.args.get("expected")!.startsWith("0.0, ")).toBe(true);
  });

  for (const [api, find, replace] of [
    ["opengl", "glDrawElements(GL_TRIANGLES, 6,", "glDrawElements(GL_TRIANGLES, 3,"],
    ["vulkan", "vkCmdDrawIndexed(commandBuffer, static_cast<uint32_t>(indices.size()),", "vkCmdDrawIndexed(commandBuffer, 3,"],
  ] as const)
    itNeeds([api], `${api}: för få hörn förklaras med antalet, det egna och kursens`, () => {
      const e = explainChanged(api, "hello-triangle", "rectangle", "main.cpp", find, replace);
      expect(e?.key).toBe("check.hint.vertices");
      expect(e!.args.get("yours")).toBe("3");
      expect(e!.args.get("expected")).toBe("6");
    });

  itNeeds(["opengl"], "för få draws av samma föremål förklaras med antalet draws", () => {
    // Five of the ten cubes: each draw as the course's, half as many of them.
    const e = explainChanged("opengl", "coordinate-systems", "ten-cubes", "main.cpp", "i < 10", "i < 5");
    expect(e?.key).toBe("check.hint.draws");
    expect(e!.args.get("yours")).toBe("5");
    expect(e!.args.get("expected")).toBe("10");
  });

  for (const [api, find, replace] of [
    ["opengl", "glEnable(GL_DEPTH_TEST);", ""],
    ["vulkan", "depthStencil.depthTestEnable = VK_TRUE;", "depthStencil.depthTestEnable = VK_FALSE;"],
  ] as const)
    itNeeds([api], `${api}: ett tillstånd som steget slår på och som saknas förklaras med namnet`, () => {
      const e = explainChanged(api, "coordinate-systems", "depth-test", "main.cpp", find, replace);
      expect(e?.key).toBe("check.hint.stateMissing");
      expect(e!.args.get("state")).toBe("check.state.depthTest");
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
