import { type Rgba } from "../CheckContext.js";
import { type ChapterChecks } from "./TaskChecks.PerApi.js";
import { at } from "./TaskChecks.AdvancedOpenGL.js";

// In Practice, the game's second round: the ball, collision detection and resolution, particles – at the screenshot
// time each tasks.md names (frame t × 60 of the deterministic game) and its points of the 800×600 window, the same in
// every API. Tasks that change nothing at those times are checked in the code: by what the step brings (a bounce, a clamp, 500
// particles), never by the names the learner gives the ball, its functions and its fields.
// At(c, t, x, y, test) – the pixel at window coordinates of the frame at time t – is an overload of at in
// TaskChecks.AdvancedOpenGL.

/** The pale green glass ball (192, 230, 180). */

export function glassBall(p: Rgba): boolean {
  return p[1] > 0.8 && p[0] > 0.6 && p[2] > 0.55 && p[1] > p[0];
}

/** The paddle's surroundings at the bottom of the garden (30, 40, 46): dark, nothing drawn there. */

export function darkGround(p: Rgba): boolean {
  return p[0] < 0.2 && p[1] < 0.25 && p[2] < 0.25;
}

/** The night sky behind a destroyed brick of the top rows (24, 30, 64): dark blue. */

export function nightSky(p: Rgba): boolean {
  return p[0] < 0.2 && p[2] > p[0] + 0.08 && p[2] < 0.35;
}

/** The background's moon (255, 255, 233). */

export function moon(p: Rgba): boolean {
  return p[0] > 0.9 && p[1] > 0.9 && p[2] > 0.8;
}

/** A solid stone (132, 132, 116): grey, a little less blue. */

export function stone(p: Rgba): boolean {
  return p[0] > 0.4 && p[0] < 0.62 && Math.abs(p[0] - p[1]) < 0.04 && p[2] < p[0];
}

/** An orange brick (158–209, 79–105, 0). */

export function orangeBrick(p: Rgba): boolean {
  return p[0] > 0.55 && p[1] > 0.25 && p[1] < 0.5 && p[2] < 0.1;
}

/** A blue brick (40, 121, 201). */

export function blueBrick(p: Rgba): boolean {
  return p[2] > 0.7 && p[1] > 0.35 && p[0] < 0.25;
}

export function inPractice2(): ChapterChecks {
  return [
    ["ball", {
        // The ball: a game object with a radius and a flag that keeps it on the paddle (true at first). Nothing uses it
        // yet, so the code – a struct of any name, its own or deriving from the game object.
        "ball-object": c => c.shows && c.has("struct \\w+ (?:: (?:public )?\\w+ )?\\{[^}]*\\bfloat \\w+[^}]*\\bbool \\w+ = true\\b|struct \\w+ (?:: (?:public )?\\w+ )?\\{[^}]*\\bbool \\w+ = true\\b[^}]*\\bfloat \\w+"),
        // Moving and bouncing off the left, right and top edges (a velocity's x and y turned around): not called yet.
        "move-reset": c => c.shows && c.has("\\. x = - [\\w.]+ \\. x\\b|\\. x \\*= - ?1") && c.has("\\. y = - [\\w.]+ \\. y\\b|\\. y \\*= - ?1"),
        // The ball drawn on the paddle (at 1.0 s still stuck: nothing moves it).
        "draw-ball": c => c.drew && at(c, 1.0, 400, 567, glassBall) && at(c, 1.0, 400, 557, glassBall) && at(c, 1.0, 358, 588, p => p[0] > 0.7),
        // The moving function (the one that bounces) called every frame: no visible change while the ball is stuck.
        "update": c => c.shows && c.callsFunctionWith("\\. x = - [\\w.]+ \\. x\\b|\\. x \\*= - ?1") && at(c, 1.0, 400, 567, glassBall),
        // SPACE releases it (frame 30): at 1.0 s it flies up to the right, the paddle empty again.
        "launch": c => c.drew && at(c, 1.0, 451, 386, glassBall) && at(c, 1.0, 400, 567, darkGround) && at(c, 1.0, 396, 141, blueBrick),
    }],
    ["collision-detection", {
        // AABB – AABB, not called yet: a function comparing both boxes' edges on both axes.
        "aabb": c => c.shows && c.functionsWith("(?:>=|<=)[^;]*(?:>=|<=)[^}]*(?:>=|<=)[^;]*(?:>=|<=)").length > 0
            && c.has("\\bbool \\w+ \\([^)]*&[^)]*,[^)]*&[^)]*\\) (?:const )?\\{"),
        // The collisions checked after moving: at 3.0 s a channel of 10 bricks is gone (the moon shows through it); the
        // bricks the ball never touched and the solid stone are there.
        "do-collisions": c => c.drew && at(c, 3.0, 560, 18, nightSky) && at(c, 3.0, 506, 141, nightSky)
            && at(c, 3.0, 615, 110, moon) && at(c, 3.0, 506, 29, orangeBrick) && at(c, 3.0, 506, 206, stone) && at(c, 3.0, 651, 333, glassBall),
        // AABB – circle: the box's closest point to the ball's centre (a clamp) within the radius. The picture at the
        // course's times is the same as with boxes, so the code.
        "circle": c => c.shows && c.functionsWith("(?i)clamp[^}]*(?:length|dot \\(|\\* [\\w.]+ \\+)").length > 0,
    }],
    ["collision-resolution", {
        // Four directions and the one a vector points most along (dot products with the four): not used yet.
        "direction": c => c.shows && c.has("enum (?:class )?\\w+ (?:: \\w+ )?\\{ \\w+ , \\w+ , \\w+ , \\w+ ,? \\}") && c.functionsWith("(?i)dot").length > 0,
        // The circle test returns whether, where and how deep (a tuple, or a struct of the learner's): the same detection.
        "collision-tuple": c => c.shows && (c.has("std :: tuple < bool ,") || c.has("struct \\w+ \\{ bool \\w+ ;[^}]*(?:glm :: vec2|XMFLOAT2) \\w+ ;[^}]*\\}")),
        // The resolution: the ball bounces off the stone (5, 9) in frame 86 – at 2.0 s it comes down, no brick destroyed.
        "resolve": c => c.drew && at(c, 2.0, 551, 435, glassBall) && at(c, 2.0, 560, 18, orangeBrick)
            && at(c, 2.0, 506, 141, blueBrick) && at(c, 2.0, 506, 206, stone),
        // The paddle bounce: never reached with the course's input, so the code – the new x velocity from where the ball
        // hit the paddle, the y velocity made upwards (negative, from its absolute value).
        "paddle": c => c.shows && c.has("\\. y = [^;]*\\babs \\(|\\. y = - ?(?:std :: )?f?abs \\(") && c.has("\\. x = [^;]*\\. x \\* \\w+"),
        // Losing the ball resets the level and the player: at 3.0 s the ball is stuck on the paddle again, all bricks there.
        "lose-ball": c => c.drew && at(c, 3.0, 400, 567, glassBall) && at(c, 3.0, 506, 141, blueBrick)
            && at(c, 3.0, 651, 333, p => !glassBall(p)),
    }],
    ["particles", {
        // The particle shader (a quad scaled and moved by an offset, texture × colour) and its texture loaded: nothing
        // drawn with them yet.
        "particle-shader": c => c.shows && c.hasInShaders("\\* \\w+ \\) \\+ (?:\\w+ \\. )?\\w+\\b|\\* \\w+ \\+ (?:\\w+ \\. )?\\w+\\b") && c.has("\"textures/particle\\.png\""),
        // The generator with 500 dead particles: nothing visible.
        "particle-generator": c => c.shows && c.has("(?:= |< |\\[ |\\( |, |\\{ )500 (?:;|\\]|\\)|\\})") && c.has("struct \\w+ \\{[^}]*\\bfloat \\w+"),
        // Spawning (at random), ageing and fading: the particles live but are not drawn yet.
        "spawn": c => c.shows && c.has("\\brand \\( \\)") && c.has("\\w+ -= \\w+ ;|-= dt\\b"),
        // The glowing trail behind the ball at 2.0 s: white near the ball, fainter further back, the sky beside it.
        "draw-particles": c => c.drew && at(c, 2.0, 542, 410, p => p[0] > 0.95 && p[1] > 0.95 && p[2] > 0.95)
            && at(c, 2.0, 530, 366, p => p[0] > 0.6 && p[2] > 0.65) && at(c, 2.0, 522, 332, p => p[0] > 0.55 && p[2] > 0.6) && at(c, 2.0, 560, 366, p => p[0] < 0.4)
            && at(c, 2.0, 551, 435, glassBall),
    }],
  ];
}
