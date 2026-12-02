// "Check my code" reads the learner's project by what the code uses, not only by the course's file names: shaders
// under other names, a header of another name, code split over more files – the same checks pass as for the course's
// own layout.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Apis, Simulator, type GpuProject } from "@codestead/gp-gpu";
import { afterEach, beforeEach, describe, expect } from "vitest";
import { CheckContext, GpCourse, ProjectChecker, ProjectReader, type CheckReport } from "../src/index.js";
import { itNeeds } from "./Repo.js";

/** The tasks' results, in order. */
const passed = (report: { tasks: readonly { taskId: string; passed: boolean }[] }): string[] => report.tasks.map((t) => `${t.taskId}: ${t.passed}`);

/** A text with a part replaced, which must be there. */
function replace(text: string, from: string, to: string): string {
  expect(text.includes(from), from).toBe(true);
  return text.replaceAll(from, to);
}

describe("ProjectLayoutTests", { timeout: 120_000 }, () => {
  let dir = "";

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "codestead-gp-layout-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function write(relative: string, content: string | Uint8Array): string {
    const path = join(dir, relative);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    return path;
  }

  /** The chapter's finished program in the course's layout, under a folder of its own: its main file. */
  function courseLayout(folder: string, chapter: string, api: string): string {
    const solution = GpCourse.solutionProject(chapter, api);
    for (const [path, text] of solution.files) write(`${folder}/${path}`, text);
    for (const [path, bytes] of solution.assets) write(`${folder}/${path}`, bytes);
    return join(dir, folder, solution.mainFile);
  }

  function assets(folder: string, project: GpuProject): void {
    for (const [path, bytes] of project.assets) write(`${folder}/${path}`, bytes);
  }

  /** The tasks pass as for the course's layout (but the ones left out), and most steps pass there. */
  function samePassed(own: CheckReport, course: CheckReport, except: readonly string[] = []): void {
    expect(own.messages.filter((m) => m.isError)).toEqual([]);
    const steps = course.tasks.filter((t) => !GpCourse.isExercise(t.taskId));
    expect(steps.filter((t) => t.passed).length, "the course's layout passes most steps").toBeGreaterThan(steps.length / 2);
    const results = (r: CheckReport): string[] => passed(r).filter((t) => !except.some((e) => t.startsWith(e + ":")));
    expect(results(own)).toEqual(results(course));
  }

  itNeeds([Apis.OpenGL], "egna shadernamn, en egen header och ritandet i renderer.cpp klarar samma kontroller som kursens layout", () => {
    const chapter = "textures";
    const api = Apis.OpenGL;
    const solution = GpCourse.solutionProject(chapter, api);
    const main = solution.mainFile;
    let app = solution.files.get(main)!;
    // The shaders in a folder of their own under the learner's names, learnopengl's Shader class in ShaderProgram.h.
    app = replace(app, '"shader.vs"', '"../shaders/triangle.vert"');
    app = replace(app, '"shader.fs"', '"../shaders/triangle.frag"');
    app = replace(app, '#include "shader_s.h"', '#include "ShaderProgram.h"\n#include "renderer.h"');
    // The drawing in renderer.cpp: main() calls it.
    app = replace(app, "glDrawElements(GL_TRIANGLES, 6, GL_UNSIGNED_INT, 0);", "drawQuad();");
    write("course/src/app.cpp", app);
    write("course/src/renderer.h", "#pragma once\n\nvoid drawQuad();\n");
    write("course/src/renderer.cpp", '#include <glad/glad.h>\n#include "renderer.h"\n\nvoid drawQuad()\n{\n    glDrawElements(GL_TRIANGLES, 6, GL_UNSIGNED_INT, 0);\n}\n');
    write("course/src/ShaderProgram.h", solution.files.get("shader_s.h")!);
    write("course/shaders/triangle.vert", solution.files.get("shader.vs")!);
    write("course/shaders/triangle.frag", solution.files.get("shader.fs")!);
    // Another chapter's shader beside them, which this chapter's code does not name.
    write("course/shaders/lighting.frag", "#version 330 core\nout vec4 FragColor;\nvoid main() { FragColor = vec4(1.0); }\n");
    assets("course", solution);

    const read = ProjectReader.readFrom(join(dir, "course/src/app.cpp"), chapter, api);
    expect(read.missing).toEqual([]);
    const project = read.project;
    expect(project.find("shader.vs")).toBe(solution.files.get("shader.vs"));
    expect(project.find("shaders/triangle.frag")).toBe(solution.files.get("shader.fs"));
    expect(project.find("shader_s.h")).toBe(solution.files.get("shader_s.h"));
    expect(project.find("renderer.cpp")).not.toBeNull();
    expect(project.find("lighting.frag")).toBeNull();
    // The checks find the course's files by the course's names.
    const context = new CheckContext(api, project, Simulator.build(project, api));
    expect(context.hasIn("shader.vs", "gl_Position")).toBe(true);
    expect(context.hasIn("shader.fs", "texture\\(")).toBe(true);
    // The simulator draws what renderer.cpp draws.
    expect(project.mainText()).toContain("void drawQuad()");

    const course = ProjectChecker.check(courseLayout("reference", chapter, api), chapter, api);
    samePassed(ProjectChecker.check(join(dir, "course/src/app.cpp"), chapter, api), course);
    // Without renderer.cpp nothing is drawn: the check sees the difference.
    rmSync(join(dir, "course/src/renderer.cpp"));
    const without = ProjectChecker.check(join(dir, "course/src/app.cpp"), chapter, api);
    expect(passed(without)).not.toEqual(passed(course));
  });

  itNeeds([Apis.OpenGL], "en mapp för sig: alla källfiler läses, även de som koden inte nämner", () => {
    const chapter = "textures";
    const api = Apis.OpenGL;
    const solution = GpCourse.solutionProject(chapter, api);
    let app = solution.files.get(solution.mainFile)!;
    app = replace(app, '"shader.vs"', '"glsl/quad.vs"');
    app = replace(app, '"shader.fs"', '"glsl/quad.fs"');
    write("src/main.cpp", app);
    write("src/shader_s.h", solution.files.get("shader_s.h")!);
    write("src/glsl/quad.vs", solution.files.get("shader.vs")!);
    write("src/glsl/quad.fs", solution.files.get("shader.fs")!);
    write("src/util/math.h", "#pragma once\ninline float twice(float x) { return 2.0f * x; }\n");
    write("src/include/stb_image.h", "// a library");
    write("src/stb_image.h", "// a library beside the code");
    write("src/old/main.cpp", "int main() { return 1; }");
    assets("src", solution);

    const read = ProjectReader.read(join(dir, "src"), chapter, api);
    expect(read.missing).toEqual([]);
    const keys = [...read.project.files.keys()];
    expect(keys).toContain("util/math.h");
    expect(keys).not.toContain("stb_image.h");
    expect(keys).not.toContain("include/stb_image.h");
    expect(keys).not.toContain("old/main.cpp");
    expect(read.project.find("shader.fs")).toBe(solution.files.get("shader.fs"));
    const course = ProjectChecker.check(courseLayout("reference", chapter, api), chapter, api);
    samePassed(ProjectChecker.check(read, chapter, api), course);
  });

  itNeeds([Apis.Vulkan], "Vulkan: SPIR-V-namnen i koden leder till shaderkällorna under egna namn", () => {
    const chapter = "textures";
    const api = Apis.Vulkan;
    const solution = GpCourse.solutionProject(chapter, api);
    const main = solution.mainFile;
    const course = ProjectChecker.check(courseLayout("reference", chapter, api), chapter, api);
    // "shaders/triangle.vert.spv" names shaders/triangle.vert.
    let app = solution.files.get(main)!;
    app = replace(app, '"shaders/vert.spv"', '"shaders/triangle.vert.spv"');
    app = replace(app, '"shaders/frag.spv"', '"shaders/triangle.frag.spv"');
    write("a/main.cpp", app);
    write("a/shaders/triangle.vert", solution.files.get("shaders/shader.vert")!);
    write("a/shaders/triangle.frag", solution.files.get("shaders/shader.frag")!);
    assets("a", solution);
    const a = ProjectReader.readFrom(join(dir, "a/main.cpp"), chapter, api);
    expect(a.missing).toEqual([]);
    expect(a.project.find("shaders/shader.vert")).toBe(solution.files.get("shaders/shader.vert"));
    samePassed(ProjectChecker.check(join(dir, "a/main.cpp"), chapter, api), course);
    // vulkan-tutorial's "shaders/vert.spv" with the sources under other names: the folder's one vertex shader.
    write("b/main.cpp", solution.files.get(main)!);
    write("b/shaders/quad.vert", solution.files.get("shaders/shader.vert")!);
    write("b/shaders/quad.frag", solution.files.get("shaders/shader.frag")!);
    assets("b", solution);
    const b = ProjectReader.readFrom(join(dir, "b/main.cpp"), chapter, api);
    expect(b.missing).toEqual([]);
    expect(b.project.find("shader.frag")).toBe(solution.files.get("shaders/shader.frag"));
    samePassed(ProjectChecker.check(join(dir, "b/main.cpp"), chapter, api), course);
  });

  itNeeds([Apis.D3D12], "Direct3D 12: HLSL-filen som D3DCompileFromFile nämner, under eget namn", () => {
    const chapter = "hello-triangle";
    const api = Apis.D3D12;
    const solution = GpCourse.solutionProject(chapter, api);
    const main = solution.mainFile;
    const app = replace(solution.files.get(main)!, 'L"shaders.hlsl"', 'L"hlsl\\\\triangle.hlsl"');
    write("WinApp.cpp", app);
    write("hlsl/triangle.hlsl", solution.files.get("shaders.hlsl")!);
    write("d3dx12.h", "// the library header");
    const read = ProjectReader.read(dir, chapter, api);
    expect(read.missing).toEqual([]);
    expect(read.project.find("shaders.hlsl")).toBe(solution.files.get("shaders.hlsl"));
    expect([...read.project.files.keys()]).not.toContain("d3dx12.h");
    const course = ProjectChecker.check(courseLayout("reference", chapter, api), chapter, api);
    // "pipeline" looks for D3DCompileFromFile(L"shaders.hlsl") by its name: the checks themselves accept other names elsewhere.
    samePassed(ProjectChecker.check(read, chapter, api), course, ["pipeline"]);
  });
});
