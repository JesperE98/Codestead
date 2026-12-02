import { type CheckContext } from "../CheckContext.js";
import { cameraOf, distance, matrixOf, placedAt, turnDifference, type Vec3 } from "./SceneValues.js";
import { type Checks } from "./TaskChecks.PerApi.js";

// Transformations: a transform matrix in the vertex shader; the container spinning in the bottom right; orbiting;
// a second container. Checked at time 1 s (the window centre is (0.5, 0.5); NDC (0.5, -0.5) is (0.75, 0.75)).
//
// Coordinate systems and Camera are checked in what the frame draws – the cubes' model matrices, the camera of the
// view matrix – where a step changes them, so the learner's names and the way the code is written do not matter. The
// steps that only build something the picture does not show yet (a uniform buffer, a depth image) and the steps that
// react to keys, the mouse and the scroll wheel (which the check cannot press) look at the code.

export function transformations(): Checks {
  return {
    // Rotated 90° and scaled by 0.5: the rectangle's corners are empty now, its middle drawn.
    "transform-uniform": c => c.drawnAt(0.5, 0.5) && c.isClear(0.3, 0.3) && c.hasInShaders("(?i)transform"),
    // translate(0.5, -0.5) * rotate(time): centred in the bottom-right quarter.
    "translate-rotate": c => c.drawnAt(0.75, 0.75) && c.isClear(0.845, 0.4245) && c.isClear(0.25, 0.25),
    // rotate(time) * translate(0.5, -0.5): it orbits; at 1 s its centre is at (0.845, 0.4245).
    "rotate-first": c => c.drawnAt(0.845, 0.4245) && c.isClear(0.75, 0.75),
    // A second container in the top-left quarter, scaled by sin(time).
    "second-container": c => c.drawnAt(0.25, 0.25) && c.scene!.draws.length >= 2,
  };
}

/** How many of the cubes drawn turn between 1 s and 2.3 s (their model matrices' turning parts differ). */
function turningCubes(c: CheckContext): number {
  const now = placedAt(c, 1.0);
  const later = placedAt(c, 2.3);
  if (now.length !== later.length) return 0;
  return now.filter((p, i) => turnDifference(p.model, later[i]!.model) > 1e-3).length;
}

/** The camera of the frame's first draw with a view matrix at a time, or null. */
function cameraAt(c: CheckContext, time: number): Vec3 | null {
  const scene = c.sceneAt(time);
  if (!c.shows || scene === null) return null;
  for (const d of scene.draws) {
    const view = matrixOf(d, time, "view");
    if (view !== null) return cameraOf(view).position;
  }
  return null;
}

/** The camera goes round the scene: it moves, and stays as far from the centre (in the ground plane). */
function circles(c: CheckContext): boolean {
  const a = cameraAt(c, 1.0);
  const b = cameraAt(c, 2.3);
  if (a === null || b === null || distance(a, b) < 0.1) return false;
  const ra = Math.hypot(a[0], a[2]);
  const rb = Math.hypot(b[0], b[2]);
  return ra > 0.5 && Math.abs(ra - rb) < 0.05 * ra;
}

/** The camera stands still at a point. */
function cameraStillAt(c: CheckContext, x: number, y: number, z: number): boolean {
  const a = cameraAt(c, 1.0);
  const b = cameraAt(c, 2.3);
  return a !== null && b !== null && distance(a, [x, y, z]) < 0.05 && distance(b, [x, y, z]) < 0.05;
}

export function coordinateSystems(): Checks {
  return {
    // Vulkan: the uniform buffer for view and projection, its descriptor, the depth image.
    "uniform-buffer": c => c.built && c.has("VK_BUFFER_USAGE_UNIFORM_BUFFER_BIT") && c.has("vkMapMemory \\("),
    "uniform-descriptor": c => c.built && c.has("VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER") && c.has("pBufferInfo = @"),
    // DirectX 12: the constant buffer view for view and projection (a struct of any name).
    "constant-buffer": c => c.built && c.has("CreateConstantBufferView \\("),
    "view-projection": c => c.built && c.has("(?i)PerspectiveFov") && c.has("memcpy \\("),
    "depth-image": c => c.built && c.has("VK_IMAGE_USAGE_DEPTH_STENCIL_ATTACHMENT_BIT"),
    // Tilted back 55°: its near (bottom) edge reaches y 0.63, its far (top) edge only y 0.4 – (0.5, 0.33) is empty.
    "plane": c => c.drawnAt(0.5, 0.5) && c.isClear(0.5, 0.33) && c.isClear(0.1, 0.5) && c.has("(?i)perspective"),
    "cube": c => c.drew && c.scene!.draws.some((d) => d.count === 36),
    "spin": c => c.drew && c.scene!.animated && c.scene!.draws.some((d) => d.count === 36),
    "depth-test": c => c.drew && c.scene!.draws.some((d) => d.depthTest),
    "ten-cubes": c => c.drew && c.scene!.draws.filter((d) => d.count === 36).length >= 10,
    // Every third cube, the first included, turns with the time: 4 of the 10 (whatever the condition looks like).
    "rotate-every-third": c => c.drew && c.scene!.draws.filter((d) => d.count === 36).length >= 10 && turningCubes(c) === 4,
  };
}

export function camera(): Checks {
  return {
    "look-at": c => c.drew && c.has("(?i)lookAt"),
    // The camera goes round the cubes (radius 10 in the course; any radius will do).
    "circle": c => c.drew && circles(c),
    // A camera of its own position, direction and up vector: it stands at (0, 0, 3) again until the keys move it.
    "free-camera": c => c.drew && c.has("(?i)lookAt") && cameraStillAt(c, 0, 0, 3),
    // W moves the camera, by a speed times the frame's time (deltaTime, or a name of the learner's).
    "wasd": c => c.built && c.has("(?:GLFW_KEY_W|'W')") && c.has("(?i)delta|glfwGetTime \\( \\) - |- \\w*last\\w*"),
    // The mouse turns the camera: a cursor callback (or WM_MOUSEMOVE), and the direction from the two angles.
    "mouse-look": c => c.built && c.has("glfwSetCursorPosCallback \\(|WM_MOUSEMOVE") && c.has("\\bcos \\(|XMScalarCos|cosf \\(") && c.has("\\bsin \\(|XMScalarSin|sinf \\("),
    // The scroll wheel changes the field of view: a variable angle in the projection.
    "zoom": c => c.drew && c.has("glfwSetScrollCallback \\(|WM_MOUSEWHEEL") && c.has("(?i)perspective\\w* \\( (?:glm :: )?(?:radians|XMConvertToRadians) \\( [A-Za-z_]"),
  };
}
