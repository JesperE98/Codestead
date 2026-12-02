// The readers see what a program does, not how it is written: a course program rewritten the way a learner might
// write it – other names, other spellings of the same numbers, independent calls in another order, an equivalent API
// call – gives the same frame. The task checks of @codestead/gp-course rely on this when they look at the picture or
// the GPU state instead of the code.
import { describe, expect, it } from "vitest";
import { Rasterizer, Simulator, type GpuProject } from "../src/index.js";
import { solutionProject } from "./CourseProjects.js";

/** A rewrite of one file: a regular expression (every match) or a literal text (the first one) and what replaces it. */
type Rewrite = [file: string, find: RegExp | string, replace: string];

function rewritten(api: string, chapter: string, rewrites: Rewrite[]): GpuProject {
  const p = solutionProject(api, chapter);
  for (const [file, find, replace] of rewrites) {
    const before = p.files.get(file);
    expect(before, `${file} is not in ${api}/${chapter}`).toBeDefined();
    const after = before!.replace(find, replace);
    expect(after, `the rewrite of ${file} changes nothing: ${String(find)}`).not.toBe(before);
    p.files.set(file, after);
  }
  return p;
}

/** The frame at 1 s, 160 pixels wide; fails the test when the program does not build or show frames. */
function frame(api: string, p: GpuProject): Uint8Array {
  const build = Simulator.build(p, api);
  expect(build.succeeded, build.diagnostics.map((d) => d.toString()).join("\n")).toBe(true);
  expect(build.scene?.showsFrames).toBe(true);
  return Rasterizer.render(build.scene!, 160).pixels;
}

/** The largest difference of a colour channel between two frames (0–255). */
function largestDifference(a: ArrayLike<number>, b: ArrayLike<number>): number {
  expect(a.length).toBe(b.length);
  let d = 0;
  for (let i = 0; i < a.length; i++) d = Math.max(d, Math.abs(a[i]! - b[i]!));
  return d;
}

const word = (from: string, to: string): [RegExp, string] => [new RegExp(`\\b${from}\\b`, "g"), to];

const cases: { api: string; chapter: string; what: string; rewrites: Rewrite[] }[] = [
  // OpenGL
  { api: "opengl", chapter: "hello-triangle", what: "glDrawArrays med sex hörn i stället för glDrawElements med index", rewrites: [
    ["main.cpp", /float vertices\[\] = \{[\s\S]*?\};/, "float vertices[] = {\n 0.5f, 0.5f, 0.0f,  0.5f, -0.5f, 0.0f,  -0.5f, 0.5f, 0.0f,\n 0.5f, -0.5f, 0.0f,  -0.5f, -0.5f, 0.0f,  -0.5f, 0.5f, 0.0f\n };"],
    ["main.cpp", "glDrawElements(GL_TRIANGLES, 6, GL_UNSIGNED_INT, 0);", "glDrawArrays(GL_TRIANGLES, 0, 6);"],
  ] },
  { api: "opengl", chapter: "hello-triangle", what: "andra namn och tal utan f", rewrites: [
    ["main.cpp", ...word("shaderProgram", "program")], ["main.cpp", ...word("VAO", "vao")], ["main.cpp", ...word("window", "wnd")],
    ["main.cpp", "glClearColor(0.2f, 0.3f, 0.3f, 1.0f)", "glClearColor(.2, .3, .3, 1)"],
  ] },
  { api: "opengl", chapter: "hello-triangle", what: "bufferten skapas före vertex array-objektet", rewrites: [
    ["main.cpp", "glGenVertexArrays(1, &VAO);\n    glGenBuffers(1, &VBO);", "glGenBuffers(1, &VBO);\n    glGenVertexArrays(1, &VAO);"],
  ] },
  { api: "opengl", chapter: "coordinate-systems", what: "villkoret för var tredje kub skrivs !(i % 3)", rewrites: [["main.cpp", "i % 3 == 0", "!(i % 3)"]] },
  // Vulkan
  { api: "vulkan", chapter: "hello-triangle", what: "clear-färgen sätts fält för fält", rewrites: [
    ["main.cpp", "VkClearValue clearColor = {{{0.2f, 0.3f, 0.3f, 1.0f}}};", "VkClearValue clearColor{};\n        clearColor.color = {{0.2f, 0.3f, 0.3f, 1.0f}};"],
  ] },
  { api: "vulkan", chapter: "hello-triangle", what: "fragmentshaderns färg skrivs vec4(vec3(…), 1)", rewrites: [["shaders/shader.frag", "vec4(1.0, 0.5, 0.2, 1.0)", "vec4(vec3(1, .5, .2), 1)"]] },
  // Direct3D 12
  { api: "d3d12", chapter: "hello-triangle", what: "clear-färgen i en array med eget namn", rewrites: [["main.cpp", ...word("clearColor", "teal")]] },
  { api: "d3d12", chapter: "hello-triangle", what: "hörnen skrivs med XMFLOAT3-konstruktorn", rewrites: [["main.cpp", /\{ \{ (-?0\.5f, -?0\.5f, 0\.0f) \} \}/g, "{ XMFLOAT3($1) }"]] },
];

describe("EquivalentCodeTests", () => {
  for (const k of cases)
    it(`samma bild av likvärdig kod: ${k.what} (${k.api}, ${k.chapter})`, () => {
      const course = frame(k.api, solutionProject(k.api, k.chapter));
      const learner = frame(k.api, rewritten(k.api, k.chapter, k.rewrites));
      expect(largestDifference(course, learner)).toBeLessThanOrEqual(1);
    });
});
