// A task solved in another way than the course's own solution must pass its check too: the same picture, GPU state
// or behaviour written with other names, other spellings of the same numbers, another order of independent calls, or
// an equivalent API call. Each case solves the chapter up to the task with the course's edits, then rewrites the
// result the way a learner might have written it, and asks the task's check.
import { Simulator } from "@codestead/gp-gpu";
import { describe, expect } from "vitest";
import { CheckContext, Edits, GpCourse, TaskChecks } from "../src/index.js";
import { itNeeds } from "./Repo.js";

/** A rewrite of one file: a regular expression (every match) or a literal text (the first one) and what replaces it. */
type Rewrite = [file: string, find: RegExp | string, replace: string];

interface Case {
  api: string;
  chapter: string;
  task: string;
  /** What the learner did differently (the test's name). */
  what: string;
  rewrites: Rewrite[];
}

/** A word everywhere in a file: a variable or function the learner named differently. */
const rename = (file: string, from: string, to: string): Rewrite => [file, new RegExp(`\\b${from}\\b`, "g"), to];

const cases: Case[] = [
  // OpenGL: Creating a window, Hello Window
  { api: "opengl", chapter: "creating-a-window", task: "create-window", what: "fönstret heter wnd", rewrites: [rename("main.cpp", "window", "wnd")] },
  { api: "opengl", chapter: "creating-a-window", task: "glad", what: "reinterpret_cast i stället för en C-cast", rewrites: [["main.cpp", "(GLADloadproc)glfwGetProcAddress", "reinterpret_cast<GLADloadproc>(glfwGetProcAddress)"]] },
  { api: "opengl", chapter: "creating-a-window", task: "terminate", what: "main slutar utan return 0", rewrites: [["main.cpp", /glfwTerminate\(\);\s*return 0;\s*\}\s*$/, "glfwTerminate();\n}\n"]] },
  { api: "opengl", chapter: "hello-window", task: "viewport", what: "egna namn på callbacken och parametrarna", rewrites: [rename("main.cpp", "framebuffer_size_callback", "onResize"), ["main.cpp", /int width, int height\)\s*\{([\s\S]*?)glViewport\(0, 0, width, height\)/, "int w, int h)\n{$1glViewport(0, 0, w, h)"]] },
  { api: "opengl", chapter: "hello-window", task: "input", what: "GLFW_TRUE och en egen funktion för tangenterna", rewrites: [rename("main.cpp", "processInput", "handleKeys"), ["main.cpp", "glfwSetWindowShouldClose(window, true)", "glfwSetWindowShouldClose(window, GLFW_TRUE)"]] },
  // OpenGL: Hello Triangle
  { api: "opengl", chapter: "hello-triangle", task: "vertex-buffer", what: "bufferten och arrayen har egna namn", rewrites: [rename("main.cpp", "VBO", "vbo"), rename("main.cpp", "vertices", "corners")] },
  { api: "opengl", chapter: "hello-triangle", task: "vertex-shader", what: "shadern heter vs", rewrites: [rename("main.cpp", "vertexShader", "vs")] },
  { api: "opengl", chapter: "hello-triangle", task: "fragment-shader", what: "shadern heter fs", rewrites: [rename("main.cpp", "fragmentShader", "fs")] },
  { api: "opengl", chapter: "hello-triangle", task: "shader-program", what: "programmet heter program", rewrites: [rename("main.cpp", "shaderProgram", "program"), rename("main.cpp", "vertexShader", "vs")] },
  { api: "opengl", chapter: "hello-triangle", task: "vertex-attributes", what: "vertex array-objektet heter vao och 3 floats skrivs som sizeof(float) * 3", rewrites: [rename("main.cpp", "VAO", "vao"), ["main.cpp", "3 * sizeof(float)", "sizeof(float) * 3"]] },
  { api: "opengl", chapter: "hello-triangle", task: "element-buffer", what: "indexbufferten och indexen har egna namn", rewrites: [rename("main.cpp", "EBO", "ibo"), rename("main.cpp", "indices", "quadIndices")] },
  { api: "opengl", chapter: "hello-triangle", task: "rectangle", what: "talen skrivs som double utan f", rewrites: [["main.cpp", /(\d\.\d)f/g, "$1"]] },
  // OpenGL: Textures, Coordinate systems, Lighting
  { api: "opengl", chapter: "textures", task: "create-texture", what: "texturen heter crate", rewrites: [rename("main.cpp", "texture1", "crate")] },
  { api: "opengl", chapter: "coordinate-systems", task: "rotate-every-third", what: "villkoret skrivs (i % 3) == 0", rewrites: [["main.cpp", "i % 3 == 0", "(i % 3) == 0"]] },
  { api: "opengl", chapter: "colors", task: "lamp-shader", what: "lampans färg skrivs vec4(vec3(1.0), 1.0)", rewrites: [["shaders/light_cube.fs", "vec4(1.0)", "vec4(vec3(1.0), 1.0)"]] },
  { api: "opengl", chapter: "basic-lighting", task: "ambient", what: "ambientstyrkan heter ka", rewrites: [rename("shaders/basic_lighting.fs", "ambientStrength", "ka")] },
  { api: "opengl", chapter: "camera", task: "circle", what: "radien heter r", rewrites: [rename("main.cpp", "radius", "r")] },
  { api: "opengl", chapter: "camera", task: "free-camera", what: "kamerans vektorer har egna namn", rewrites: [rename("main.cpp", "cameraPos", "eye"), rename("main.cpp", "cameraFront", "forward"), rename("main.cpp", "cameraUp", "camUp")] },
  // OpenGL: Model loading, Advanced OpenGL, Guest articles
  { api: "opengl", chapter: "model", task: "draw-model", what: "modellen och shadern har egna namn", rewrites: [rename("main.cpp", "ourModel", "planet"), rename("main.cpp", "ourShader", "lit")] },
  { api: "opengl", chapter: "stencil-testing", task: "write-stencil", what: "maskerna skrivs decimalt", rewrites: [["main.cpp", /glStencilMask\(0x00\)/g, "glStencilMask(0)"], ["main.cpp", /glStencilFunc\(GL_ALWAYS, 1, 0xFF\)/g, "glStencilFunc(GL_ALWAYS, 1, 255)"]] },
  { api: "opengl", chapter: "blending", task: "grass", what: "grässtråna ligger i en vektor med eget namn", rewrites: [rename("main.cpp", "vegetation", "tufts")] },
  { api: "opengl", chapter: "dsa", task: "vertex-buffer", what: "bufferten heter vbo", rewrites: [rename("main.cpp", "VBO", "vbo")] },
  // Vulkan
  { api: "vulkan", chapter: "coordinate-systems", task: "rotate-every-third", what: "villkoret skrivs !(i % 3)", rewrites: [["main.cpp", "i % 3 == 0", "!(i % 3)"]] },
  { api: "vulkan", chapter: "creating-a-window", task: "instance", what: "create info-strukturen heter info", rewrites: [rename("main.cpp", "createInfo", "info")] },
  { api: "vulkan", chapter: "creating-a-window", task: "logical-device", what: "enheterna heter gpu och logicalDevice", rewrites: [rename("main.cpp", "physicalDevice", "gpu"), rename("main.cpp", "device", "logicalDevice"), rename("main.cpp", "createInfo", "info")] },
  { api: "vulkan", chapter: "hello-window", task: "record-commands", what: "clear-färgen sätts fält för fält", rewrites: [["main.cpp", "VkClearValue clearColor = {{{0.2f, 0.3f, 0.3f, 1.0f}}};", "VkClearValue clearColor{};\n        clearColor.color = {{0.2f, 0.3f, 0.3f, 1.0f}};"]] },
  { api: "vulkan", chapter: "hello-triangle", task: "shaders", what: "färgen skrivs utan decimaler där det går", rewrites: [["shaders/shader.frag", "vec4(1.0, 0.5, 0.2, 1.0)", "vec4(1, .5, .2, 1)"]] },
  { api: "vulkan", chapter: "hello-triangle", task: "rectangle", what: "talen skrivs som double utan f", rewrites: [["main.cpp", /(\d\.\d)f/g, "$1"]] },
  // Direct3D 12
  { api: "d3d12", chapter: "creating-a-window", task: "device", what: "adaptern heter adapter0 och funktionsnivån är 12_0", rewrites: [rename("main.cpp", "hardwareAdapter", "adapter0"), ["main.cpp", "adapter0.Get(),\n        D3D_FEATURE_LEVEL_11_0", "adapter0.Get(),\n        D3D_FEATURE_LEVEL_12_0"]] },
  { api: "d3d12", chapter: "hello-window", task: "clear", what: "clear-färgen ligger i en array med eget namn", rewrites: [rename("main.cpp", "clearColor", "teal")] },
  { api: "d3d12", chapter: "hello-triangle", task: "vertex-buffer", what: "steget mellan hörnen skrivs sizeof(float) * 3", rewrites: [["main.cpp", "StrideInBytes = sizeof(Vertex)", "StrideInBytes = sizeof(float) * 3"]] },
  { api: "d3d12", chapter: "hello-triangle", task: "rectangle-vertices", what: "hörnen skrivs med XMFLOAT3-konstruktorn", rewrites: [["main.cpp", /\{ \{ (-?0\.5f, -?0\.5f, 0\.0f) \} \}/g, "{ XMFLOAT3($1) }"]] },
  { api: "d3d12", chapter: "coordinate-systems", task: "constant-buffer", what: "konstantbuffertens struct heter Matrices", rewrites: [rename("main.cpp", "SceneConstantBuffer", "Matrices")] },
  { api: "d3d12", chapter: "camera", task: "free-camera", what: "kamerans vektorer har egna namn", rewrites: [rename("main.cpp", "cameraPos", "eye"), rename("main.cpp", "cameraFront", "forward"), rename("main.cpp", "cameraUp", "camUp")] },
  { api: "d3d12", chapter: "textures", task: "second-texture", what: "den andra texturen heter m_face", rewrites: [rename("main.cpp", "m_texture2", "m_face")] },
];

/** A name everywhere in the project (C++ and shaders): what the learner called a struct, a function, a uniform. */
const everywhere = (from: string, to: string): Rewrite => ["*", new RegExp(`\\b${from}\\b`, "g"), to];

/**
 * Tasks whose check named the course's own structures – its structs, functions, shader functions and uniforms – solved
 * with the learner's names instead, in every API the task has.
 */
type Structure = [chapter: string, task: string, what: string, rewrites: Rewrite[], apis?: string[]];
const structures: Structure[] = [
  // Lighting
  ["basic-lighting", "moving-light", "lampans position heter lampPos", [everywhere("lightPos", "lampPos")]],
  ["materials", "material", "materialets struct heter Surface", [everywhere("Material", "Surface")]],
  ["materials", "light", "ljusets struct heter Lamp", [everywhere("Light", "Lamp")]],
  ["light-casters", "point-light", "dämpningens kvadratiska term heter kq", [everywhere("quadratic", "kq")], ["opengl", "vulkan"]],
  ["light-casters", "spotlight", "konens vinkel heter innerCone", [everywhere("cutOff", "innerCone")]],
  ["light-casters", "soft-edges", "den yttre konen heter outerCone", [everywhere("outerCutOff", "outerCone")]],
  ["multiple-lights", "dir-light", "riktningsljusets funktion heter sun", [everywhere("CalcDirLight", "sun")]],
  ["multiple-lights", "point-lights", "punktljusens funktion heter bulb", [everywhere("CalcPointLight", "bulb")]],
  ["multiple-lights", "spot-light", "spotljusets funktion heter torch", [everywhere("CalcSpotLight", "torch")]],
  // Advanced lighting, PBR
  ["advanced-lighting", "halfway", "halvvägsvektorn heter h", [everywhere("halfwayDir", "h")]],
  ["shadow-mapping", "shadows", "skuggfunktionen heter shadowOf", [everywhere("ShadowCalculation", "shadowOf")]],
  ["normal-mapping", "normal-map", "normalkartan heter bumps", [everywhere("normalMap", "bumps")]],
  ["parallax-mapping", "parallax", "parallaxfunktionen heter displace", [everywhere("ParallaxMapping", "displace")]],
  ["deferred-shading", "lighting-pass", "G-bufferns färg heter gColor", [everywhere("gAlbedoSpec", "gColor")]],
  ["pbr-lighting", "textured", "albedotexturen heter baseColor", [everywhere("albedoMap", "baseColor")]],
  // The game (In Practice)
  ["game-setup", "game-struct", "spelet heter World och tillstånden Phase", [everywhere("Game", "World"), everywhere("Hedgerow", "world"), everywhere("GameState", "Phase")]],
  ["rendering-sprites", "sprite-renderer", "spriteritaren heter Sprites", [everywhere("SpriteRenderer", "Sprites"), everywhere("Renderer", "sprites")]],
  ["rendering-sprites", "draw-sprite", "ritfunktionen heter drawQuad", [everywhere("DrawSprite", "drawQuad")]],
  ["levels", "draw-level", "nivåns ritfunktion heter drawBricks", [everywhere("DrawLevel", "drawBricks")]],
  ["ball", "draw-ball", "bollen heter Orb", [everywhere("Ball", "Orb")]],
  ["ball", "launch", "fastsittandet heter Held", [everywhere("Stuck", "Held")]],
  ["collision-detection", "do-collisions", "kollisionsfunktionen heter collide", [everywhere("DoCollisions", "collide")]],
  ["collision-resolution", "lose-ball", "återställningarna heter restartLevel och restartPlayer", [everywhere("ResetLevel", "restartLevel"), everywhere("ResetPlayer", "restartPlayer")]],
  ["particles", "draw-particles", "partiklarna heter Trail", [everywhere("DrawParticles", "drawTrail"), everywhere("Particles", "Trail")]],
  ["postprocessing", "confuse", "effekten heter Flip", [everywhere("Confuse", "Flip")]],
  ["postprocessing", "chaos", "effekten heter Edges", [everywhere("Chaos", "Edges")]],
  ["postprocessing", "shake", "skakningen heter Wobble", [everywhere("ShakeTime", "WobbleTime"), everywhere("Shake", "Wobble")]],
  ["powerups", "try-powerups", "power-upsen heter Pickups", [everywhere("PowerUps", "Pickups")]],
  ["powerups", "update-powerups", "uppdateringen heter fallPickups", [everywhere("UpdatePowerUps", "fallPickups")]],
  ["powerups", "activate", "aktiveringen heter applyPickup", [everywhere("ActivatePowerUp", "applyPickup")]],
  ["render-text", "render-text", "livet heter Hearts", [["*", /(?<!")\bLives\b/g, "Hearts"]]],
  ["render-text", "menu", "tangentflaggan heter Handled", [everywhere("KeysProcessed", "Handled")]],
  // Guest articles
  ["weighted-blended", "opaque-pass", "målet och skärmshadern har egna namn", [everywhere("opaqueFBO", "sceneFbo"), everywhere("screenShader", "blit")], ["opengl"]],
  ["weighted-blended", "opaque-pass", "målet och skärmpipelinen har egna namn", [everywhere("opaqueFramebuffer", "sceneFramebuffer"), everywhere("screenPipeline", "blitPipeline")], ["vulkan"]],
  ["weighted-blended", "opaque-pass", "målet och skärmpipelinen har egna namn", [everywhere("m_screenPipelineState", "m_blitPso"), everywhere("m_opaqueTexture", "m_sceneTexture")], ["d3d12"]],
  ["scene-graph", "entity", "uppdateringen heter refresh", [everywhere("updateSelfAndChild", "refresh")]],
  ["scene-graph", "dirty-flag", "flaggan heter stale", [everywhere("isDirty", "stale"), everywhere("forceUpdateSelfAndChild", "forceRefresh")]],
  ["frustum-culling", "aabb", "lådan heter Box", [everywhere("AABB", "Box"), everywhere("generateAABB", "makeBox")]],
  ["csm", "cascade-layer", "kaskadfunktionen heter layerOf", [everywhere("CascadeLayer", "layerOf")]],
  ["physically-based-bloom", "combine", "styrkan heter glow", [everywhere("bloomStrength", "glow")]],
  ["physically-based-bloom", "karis-average", "medelvärdet heter karis", [everywhere("KarisAverage", "karis"), everywhere("mipLevel", "level")]],
  // Model loading: the mesh's structs, members and functions with the learner's names
  ...(["vertex-struct", "mesh-data", "setup-mesh", "draw-mesh"].map((task) =>
    ["mesh", task, "hörnet heter Corner och dess fält pos, nrm och uv", [everywhere("Vertex", "Corner"), everywhere("Position", "pos"), everywhere("Normal", "nrm"), everywhere("TexCoords", "uv")], ["opengl"]] as Structure)),
  ...(["vertex", "mesh-data", "vertex-equality", "vertex-buffer", "index-buffer", "draw"].map((task) =>
    ["mesh", task, "hörnet heter Corner och materialindexet mat", [everywhere("Vertex", "Corner"), everywhere("materialIndex", "mat")], ["vulkan"]] as Structure)),
  ...(["vertex", "mesh-class", "setup-mesh", "mesh-textures", "draw-mesh"].map((task) =>
    ["mesh", task, "hörnet heter Corner och nätet Shape", [everywhere("Vertex", "Corner"), everywhere("Mesh", "Shape"), everywhere("SetupMesh", "Init")], ["d3d12"]] as Structure)),
  ["mesh", "mesh-data", "nätet heter Shape och uppsättningen initBuffers", [everywhere("Mesh", "Shape"), everywhere("setupMesh", "initBuffers")], ["opengl"]],
  ["mesh", "mesh-class", "index-listan heter tris", [everywhere("indices", "tris")], ["d3d12"]],
  ["model", "texture-from-file", "texturladdaren heter loadTexture", [everywhere("TextureFromFile", "loadTexture")]],
  ["model", "process-node", "nodgenomgången heter walk", [everywhere("processNode", "walk")]],
  ["model", "draw-model", "ritfunktionerna heter Render", [everywhere("Draw", "Render")]],
  ["model", "lighting", "ritfunktionerna heter render", [everywhere("Draw", "render")], ["opengl", "d3d12"]],
];

/** A blend written out by hand instead of mix() (GLSL) or lerp() (HLSL): a function of the learner's own. */
const handBlend: Rewrite[][] = [
  [["shader.fs", "void main", "vec4 blend(vec4 a, vec4 b, float t) { return a * (1.0 - t) + b * t; }\n\nvoid main"], ["shader.fs", /\bmix\(/g, "blend("]],
  [["shaders/shader.frag", "void main", "vec4 blend(vec4 a, vec4 b, float t) { return a * (1.0 - t) + b * t; }\n\nvoid main"], ["shaders/shader.frag", /\bmix\(/g, "blend("]],
  [["shaders.hlsl", "float4 PSMain", "float4 blend(float4 a, float4 b, float t) { return a * (1.0f - t) + b * t; }\n\nfloat4 PSMain"], ["shaders.hlsl", /\blerp\(/g, "blend("]],
];
["opengl", "vulkan", "d3d12"].forEach((api, i) =>
  cases.push({ api, chapter: "textures", task: "mix-value", what: "blandningen skrivs ut för hand i en egen funktion", rewrites: handBlend[i]! }));

for (const [chapter, task, what, rewrites, apis] of structures)
  for (const api of apis ?? ["opengl", "vulkan", "d3d12"])
    if (GpCourse.tasks(chapter, api).some((t) => t.id === task)) cases.push({ api, chapter, task, what, rewrites });

/** The chapter's project with the course's edits up to and including a task. */
function solvedThrough(api: string, chapter: string, task: string) {
  const project = GpCourse.startProject(chapter, api);
  const tasks = GpCourse.tasks(chapter, api);
  const last = tasks.findIndex((t) => t.id === task);
  if (last < 0) throw new Error(`${api}/${chapter}: no task '${task}'`);
  for (const t of tasks.slice(0, last + 1)) for (const edit of t.edits) if (Edits.apply(project, edit) === null) throw new Error(`${api}/${chapter}/${t.id}: an edit does not apply`);
  return project;
}

// Each case simulates its own and the course's pictures (a deferred-shading frame takes about 2 s on a free core):
// more than the suite's 30 s on a two-core CI runner running every test file at once.
const PictureTimeout = 120_000;

describe("AlternativeSolutionTests", () => {
  for (const k of cases)
    itNeeds([k.api], `en annan korrekt lösning godkänns: ${k.what} (${k.api}, ${k.chapter}/${k.task})`, () => {
      const project = solvedThrough(k.api, k.chapter, k.task);
      for (const [file, find, replace] of k.rewrites) {
        if (file === "*") {
          // Every text file of the project: a name the C++ code and the shaders share (a uniform, a struct's field).
          let changed = false;
          for (const [p, text] of project.files) {
            const after = text.replace(find, replace);
            if (after !== text) [changed] = [true, project.files.set(p, after)];
          }
          expect(changed, `the rewrite changes nothing: ${String(find)}`).toBe(true);
          continue;
        }
        const path = project.pathOf(file);
        expect(path, `${file} is not in the project`).not.toBeNull();
        const before = project.files.get(path!)!;
        const after = typeof find === "string" ? before.replace(find, replace) : before.replace(find, replace);
        expect(after, `the rewrite of ${file} changes nothing: ${String(find)}`).not.toBe(before);
        project.files.set(path!, after);
      }
      const c = new CheckContext(k.api, project, Simulator.build(project, k.api));
      expect(c.built, c.build.diagnostics.map((d) => d.toString()).join("\n")).toBe(true);
      // A correct solution: the same picture as the course's own at the same step (where it shows one), at the times
      // "Check my code" itself looks (CourseState's LookTimes).
      const course = solvedThrough(k.api, k.chapter, k.task);
      const own = new CheckContext(k.api, course, Simulator.build(course, k.api));
      for (const time of [1.0, 3.0]) {
        const a = c.frameAt(time);
        const b = own.frameAt(time);
        expect(a === null, `shows frames at ${time} s like the course's solution`).toBe(b === null);
        if (a === null || b === null) continue;
        let differ = 0;
        for (let i = 0; i < a.pixels.length; i += 4)
          if ([0, 1, 2].some((ch) => Math.abs(a.pixels[i + ch]! - b.pixels[i + ch]!) > 8)) differ++;
        expect(differ / (a.pixels.length / 4), `the picture at ${time} s differs from the course's`).toBeLessThan(0.01);
      }
      expect(TaskChecks.for(k.chapter, k.task)!(c)).toBe(true);
    }, PictureTimeout);
});
