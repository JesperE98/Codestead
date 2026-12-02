import { Apis } from "@codestead/gp-gpu";
import { type CheckContext, type Rgba } from "../CheckContext.js";
import { type ChapterChecks } from "./TaskChecks.PerApi.js";
import { at, grey } from "./TaskChecks.AdvancedOpenGL.js";
import { likeCourse } from "./CourseState.js";
import { black, teal } from "./TaskChecks.InPractice.js";

// Guest Articles, round 1: weighted blended OIT (the three quads), the scene graph and frustum culling (the ringed
// planets, at 2.0 s), cascaded shadow maps, OpenGL's DSA rectangle and the physically based bloom – at the named points
// of the 800×600 window each tasks.md lists, the same in every API. Tasks that change nothing visible are checked in the
// code, every API's spelling. (OIT Introduction has no tasks; DSA has tasks only in OpenGL.)
// ---- Weighted blended OIT: red (opaque), green (near, half transparent) and blue (far, half transparent) quads.

export function oitRed(p: Rgba): boolean {
  return p[0] > 0.9 && p[1] < 0.1 && p[2] < 0.1;
}

/** A half transparent quad over black: one channel at about 128. */

export function half(p: Rgba, channel: number): boolean {
  return p[channel]! > 0.4 && p[channel]! < 0.6 && [0, 1, 2].filter((i) => i !== channel).every((i) => p[i]! < 0.05);
}

/** The ordinary blending of the start: red alone, green over the background, green over red. */

export function oitScene(c: CheckContext): boolean {
  return c.drew && at(c, 620, 300, oitRed) && at(c, 200, 450, p => half(p, 1)) && at(c, 450, 400, p => p[0] > 0.4 && p[0] < 0.6 && p[1] > 0.4 && p[1] < 0.6 && p[2] < 0.05);
}
// ---- Scene graph and frustum culling: the course's planet on the clear colour 13,13,13.

/** A planet (its texture, whatever the colour): not the clear colour (0.05, 0.05, 0.05). */

export function planet(p: Rgba): boolean {
  return Math.abs(p[0] - 0.051) > 0.04 || Math.abs(p[1] - 0.051) > 0.04 || Math.abs(p[2] - 0.051) > 0.04;
}

export function space(p: Rgba): boolean {
  return !planet(p);
}

/** The 10 × 10 grid around the root at 2.0 s (turned 40°), also its far back (far42). */

export function planetGrid(c: CheckContext): boolean {
  return at(c, 2.0, 680, 459, planet) && at(c, 2.0, 429, 327, planet) && at(c, 2.0, 396, 76, planet) && at(c, 2.0, 600, 560, space);
}

/** The frustum culling demo's title: "… drawn: 37 / 101". */

export function drawnInTitle(c: CheckContext, drawn: number): boolean {
  return new RegExp(`\\b${drawn}\\s*/\\s*101\\b`).test(c.windowTitleAt(2.0));
}
// ---- Cascaded shadow maps: the wooden floor and the ten cubes, the light from above right in front.

/** The lit wood (60,41,25 here): brown, red over green over blue. */

export function csmWood(p: Rgba): boolean {
  return p[0] > 0.17 && p[0] < 0.35 && p[0] > p[1] + 0.04 && p[1] > p[2] + 0.03;
}

/** The wood in shadow: only the ambient term (15,10,6), still brown. */

export function csmShadow(p: Rgba): boolean {
  return p[0] < 0.1 && p[0] > p[1] && p[1] >= p[2];
}

/** The shadows of the cubes in cascades 1 and 2, the floor lit beside them. */

export function csmShadows(c: CheckContext): boolean {
  return c.drew && at(c, 490, 475, csmShadow) && at(c, 290, 273, csmShadow) && at(c, 405, 221, csmShadow) && at(c, 155, 335, csmShadow)
    && at(c, 650, 470, csmWood) && at(c, 200, 280, csmWood) && at(c, 480, 230, csmWood) && at(c, 400, 40, p => grey(p) && p[0] > 0.07 && p[0] < 0.14);
}
// ---- DSA (OpenGL): Hello Triangle's orange rectangle on teal.

export function dsaRectangle(c: CheckContext): boolean {
  return c.drew && at(c, 400, 300, p => p[0] > 0.95 && Math.abs(p[1] - 0.5) < 0.04 && Math.abs(p[2] - 0.2) < 0.04) && at(c, 100, 100, teal);
}
// ---- Physically based bloom: the bloom chapter's scene (the light cubes, the boxes, the floor).

export function bloomWhite(p: Rgba): boolean {
  return p[0] > 0.95 && p[1] > 0.95 && p[2] > 0.95;
}

/** The scene with hard edges: the light cubes, the black background right beside them. */

export function bloomStart(c: CheckContext): boolean {
  return c.drew && at(c, 400, 200, bloomWhite) && at(c, 465, 200, black) && at(c, 400, 262, black) && at(c, 600, 100, black) && at(c, 400, 60, p => p[0] > 0.55 && p[0] > p[2] + 0.15);
}

/** The scene with the bloom mixed in at 0.04: a soft grey glow beside the light cubes, the boxes as before. */

export function bloomCombined(c: CheckContext): boolean {
  return c.drew && at(c, 400, 200, bloomWhite) && at(c, 465, 200, p => grey(p) && p[0] > 0.3 && p[0] < 0.62) && at(c, 400, 262, p => p[0] > 0.3 && p[0] < 0.62)
    && at(c, 290, 55, p => p[1] > p[0] + 0.15 && p[1] > 0.3 && p[1] < 0.65) && at(c, 600, 100, p => p[0] < 0.15) && at(c, 400, 60, p => p[0] > 0.6 && p[0] < 0.8 && p[0] > p[2] + 0.15);
}

/**
 * A dirty flag, by what it does: a bool member set to true in three places (the position, rotation and scale setters)
 * and to false in one (where the matrix is computed), whatever it is called.
 */
function dirtyFlag(c: CheckContext): boolean {
  const set = new Map<string, number>();
  for (const m of c.cpp.matchAll(/(?:\.|->)\s*(\w+)\s*=\s*true\s*;/g)) set.set(m[1]!, (set.get(m[1]!) ?? 0) + 1);
  return [...set].some(([name, n]) => n >= 3 && new RegExp(`(?:\\.|->)\\s*${name}\\s*=\\s*false\\s*;`).test(c.cpp));
}

export function guestArticles(): ChapterChecks {
  return [
    ["weighted-blended", {
        // The scene drawn into an off-screen 16-bit float target and copied to the window: no visible change.
        "opaque-pass": c => oitScene(c) && at(c, 230, 300, p => half(p, 1)) && likeCourse(c, "weighted-blended", "opaque-pass"),
        // The transparent quads drawn into accumulation and revealage targets nobody shows yet: only the red quad.
        "transparent-pass": c => c.drew && at(c, 620, 300, oitRed) && at(c, 450, 400, oitRed) && at(c, 400, 180, oitRed)
            && at(c, 200, 450, black) && at(c, 250, 120, black) && at(c, 230, 300, black),
        // Composited: the quads back, and where green covers blue both count (0,96,96 – the blue corner shows through).
        "composite": c => oitScene(c) && at(c, 250, 120, p => half(p, 2)) && at(c, 400, 180, oitRed) && at(c, 700, 80, black)
            && at(c, 230, 300, p => p[0] < 0.05 && p[1] > 0.3 && p[1] < 0.45 && p[2] > 0.3 && p[2] < 0.45),
    }],
    ["scene-graph", {
        // A transform of its own (position, three Euler angles, scale) and the model matrix from it; the planet drawn with
        // its (identity) matrix: no visible change, so the code – the rotation from three angles, by any names.
        "transform": c => c.drew && (c.count("(?:glm :: )?rotate \\(") >= 3 || c.count("XMMatrixRotation[XYZ] \\(") >= 3 || c.has("(?i)RollPitchYaw|yawPitchRoll|eulerAngle"))
            && at(c, 238, 320, planet) && at(c, 427, 320, space),
        // The chain of ten ever smaller children to the right of the root.
        "entity": c => c.drew && likeCourse(c, "scene-graph", "entity") && at(c, 238, 320, planet) && at(c, 427, 320, planet) && at(c, 540, 320, planet) && at(c, 456, 250, space),
        // The dirty flag: the same picture, so the code – a flag of any name set where the transform changes (three
        // setters) and cleared where the matrix is computed.
        "dirty-flag": c => c.drew && dirtyFlag(c) && at(c, 427, 320, planet) && at(c, 540, 320, planet),
        // The root turned 20°/s, the graph updated every frame: at 2.0 s the chain points into the screen.
        "animate": c => c.shows && at(c, 2.0, 238, 320, planet) && at(c, 2.0, 385, 273, planet) && at(c, 2.0, 456, 250, planet) && at(c, 2.0, 494, 238, planet)
            && at(c, 2.0, 427, 320, space) && at(c, 2.0, 540, 320, space),
    }],
    ["frustum-culling", {
        // The grid of 10 × 10 planets around the root.
        "grid": c => c.shows && at(c, 2.0, 238, 320, planet) && planetGrid(c),
        // Plane, Frustum and createFrustumFromCamera, not used yet.
        // (Six planes – six members of one type, or an array of six – of any names; not used yet.)
        "frustum": c => c.shows && c.has("\\{ (\\w+) \\w+ ;(?: \\1 \\w+ ;){5}|\\{ (\\w+) \\w+ (?:= [^;]*|\\{[^;]*\\} )?;(?: \\2 \\w+ (?:= [^;]*|\\{[^;]*\\} )?;){5}|\\w+ \\w+ \\[ 6 \\]|std :: array < \\w+ , 6 >") && planetGrid(c),
        // Every entity's bounding sphere, not used yet.
        // (The model's extent from the smallest and largest coordinates; not used yet.)
        "bounding-sphere": c => c.shows && c.has("numeric_limits < float > :: (?:max|lowest) \\(|\\bFLT_MAX\\b") && planetGrid(c),
        // Culled against a frustum whose far plane is 15: the back of the grid gone, 8 of 101 drawn.
        "cull": c => c.shows && drawnInTitle(c, 8) && at(c, 2.0, 680, 459, planet) && at(c, 2.0, 429, 327, planet)
            && at(c, 2.0, 283, 251, space) && at(c, 2.0, 442, 208, space) && at(c, 2.0, 396, 76, space),
        // The projection's own frustum: the whole grid again, but only 37 of 101 drawn.
        "camera-frustum": c => c.shows && drawnInTitle(c, 37) && planetGrid(c) && at(c, 2.0, 283, 251, planet),
        // Axis-aligned boxes: the same picture, 38 of 101 drawn (the turned box is a little larger than the sphere).
        "aabb": c => c.shows && drawnInTitle(c, 38) && planetGrid(c),
    }],
    ["csm", {
        // The five light-space matrices, computed every frame into the uniform buffer: no visible change yet.
        // (The matrices are in the uniform buffer, compared by value; where the simulator does not see them there, the
        // code: the camera's frustum corners from an inverse matrix, an orthographic light projection around them.)
        "light-matrices": c => c.drew && (likeCourse(c, "csm", "light-matrices") || c.functionsWith("(?i)inverse").length > 0 && c.functionsWith("(?i)ortho\\w* \\(").length > 0)
            && at(c, 490, 475, csmWood) && at(c, 290, 273, csmWood),
        // Layer 2 of the shadow maps on the screen: white where nothing is, the floor's corner grey.
        "depth-maps": c => c.drew && at(c, 490, 475, p => grey(p) && p[0] > 0.55 && p[0] < 0.75) && at(c, 100, 560, p => grey(p) && p[0] > 0.55 && p[0] < 0.75)
            && at(c, 650, 470, p => p[0] > 0.97 && grey(p)) && at(c, 400, 40, p => p[0] > 0.97 && grey(p)),
        // The scene tinted by cascade: red near the camera, green in the middle, blue at the back.
        "cascade-layer": c => c.drew && likeCourse(c, "csm", "cascade-layer")
            && at(c, 100, 560, p => p[0] > p[1] + 0.03 && p[0] > p[2] + 0.03) && at(c, 490, 475, p => p[1] > p[0] + 0.05 && p[1] > p[2] + 0.05)
            && at(c, 290, 273, p => p[2] > p[1] + 0.02 && p[0] > p[1]) && at(c, 405, 221, p => p[2] > p[1] + 0.02),
        // One sample of the cascade's layer: the cubes' shadows on the floor in cascades 1 and 2.
        "shadows": c => csmShadows(c),
        // 3 × 3 PCF: soft edges, the named points as before.
        "pcf": c => csmShadows(c) && likeCourse(c, "csm", "pcf"),
    }],
    ["dsa", {
        // OpenGL 4.5 core: no visible change.
        // 4.5 or 4.6. The buffers' steps look at the code on purpose (the picture is the same as before them: the
        // step is to make them the DSA way), but not at their names, nor at which DSA call fills them.
        "context": c => dsaRectangle(c) && c.has("GLFW_CONTEXT_VERSION_MAJOR , 4 \\)") && c.has("GLFW_CONTEXT_VERSION_MINOR , [56] \\)"),
        "vertex-buffer": c => dsaRectangle(c) && c.has("glCreateBuffers \\( @ , @ \\)") && c.has("glNamedBuffer(?:Storage|Data|SubData) \\( @ ,"),
        "element-buffer": c => dsaRectangle(c) && (c.count("glCreateBuffers \\( 1 , @ \\)") >= 2 || c.has("glCreateBuffers \\( [2-9] , @ \\)")) && c.count("glNamedBuffer(?:Storage|Data|SubData) \\( @ ,") >= 2,
        "vertex-array": c => dsaRectangle(c) && c.has("glCreateVertexArrays \\(") && c.has("glVertexArrayAttribFormat \\(") && c.has("glVertexArrayVertexBuffer \\(") && c.has("glVertexArrayElementBuffer \\("),
        // The container through DSA: wood in the middle, the light grey bolt at the top left, teal around it.
        "texture": c => c.drew && c.has("glTextureStorage2D \\(") && c.has("glBindTextureUnit \\(")
            && at(c, 400, 300, p => p[0] > 0.28 && p[0] < 0.45 && p[0] > p[1] + 0.08 && p[1] > p[2] + 0.08)
            && at(c, 300, 220, p => p[0] > 0.45 && p[0] < 0.65 && p[0] > p[2] + 0.2) && at(c, 218, 163, p => p[0] > 0.65 && Math.abs(p[0] - p[1]) < 0.05)
            && at(c, 100, 100, teal),
    }],
    ["physically-based-bloom", {
        // The bloom framebuffer and its six levels: not used yet.
        // (Not used yet, so the code: six levels, each half the size of the one before, whatever they are called.)
        "mip-chain": c => bloomStart(c) && c.has(", 6 \\)|< 6 ;|\\[ 6 \\]") && c.has("\\*= 0.5f|/= 2\\b|\\* 0.5f\\b|/ 2\\b"),
        // The 100 × 75 level on the screen: the scene blurred, the light cubes smeared into their surroundings.
        "downsample": c => c.drew && at(c, 400, 200, bloomWhite) && at(c, 465, 200, p => grey(p) && p[0] > 0.6 && p[0] < 0.97) && at(c, 400, 262, p => p[0] > 0.5 && p[0] < 0.97)
            && at(c, 290, 55, p => p[1] > 0.75 && p[0] < 0.15) && at(c, 600, 100, black),
        // The bloom texture (level 0): everything soft and bright, the background lit too.
        "upsample": c => c.drew && at(c, 465, 200, p => p[0] > 0.95) && at(c, 400, 262, p => p[0] > 0.95) && at(c, 290, 55, p => p[1] > 0.95 && p[0] > 0.4)
            && at(c, 600, 100, p => p[0] > 0.1) && at(c, 200, 450, p => p[0] > 0.6),
        "combine": c => bloomCombined(c) && likeCourse(c, "physically-based-bloom", "combine"),
        // The Karis average on the first downsample: the glow only a little weaker (too little for the check's picture),
        // so the shader's code – each sample weighted by 1 / (1 + its luma), whatever the function is called.
        "karis-average": c => bloomCombined(c) && c.hasInShaders("1.0f? / \\( 1.0f? \\+ "),
    }],
  ];
}
