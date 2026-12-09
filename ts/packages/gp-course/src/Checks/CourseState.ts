import { CullMode, Simulator, type DrawCall, type GpuProject, type Frame, type Scene, type ShaderValue } from "@codestead/gp-gpu";
import { CheckContext } from "../CheckContext.js";
import { Edits } from "../Edits.js";
import { GpCourse } from "../GpCourse.js";

// What a program does that the simulator can observe, compared with the course's own solution before and after a
// task: the frames, the values the draws hand their shaders (uniforms) and their vertex data, the number of draws, the
// window's title and what the program prints. Names play no part: a uniform or vertex attribute is compared by its
// value, never by what the learner called it, so a task solved with other structs, functions and variables than the
// course's passes as long as the program does the same.
//
// A task's check that uses this passes when, in every respect in which the course's solution changes at that task, the
// learner's program is like the course's after it. A task that changes nothing observable cannot be checked this way
// (the check would never pass): there the checks look at the code.

/** What a program does, as far as the simulator can tell. */
interface Observed {
  /** The frame at a time, rendered when first asked (the context keeps it). */
  frame(time: number): Frame | null;
  draws: number;
  /** The scene the draws and values are read from (at the first time looked at), and that time. */
  scene: Scene;
  time: number;
  title: string;
  log: string;
  /** Every number vector the draws hand their shaders, and a checksum of each vertex attribute, in no order. */
  readonly values: number[][];
}

/** A vector of a uniform (recursively: arrays and struct fields in their order), without its name. */
function vectors(v: ShaderValue, into: number[][]): void {
  if (v.v !== null && v.v !== undefined && v.v.length > 0) into.push(v.v.slice());
  for (const item of v.items ?? []) vectors(item, into);
  for (const field of v.fields?.values() ?? []) vectors(field, into);
}

/** The values of a frame's draws at a time: their uniforms' vectors and their vertex attributes' checksums. */
function valuesOf(draws: readonly DrawCall[], time: number): number[][] {
  const list: number[][] = [];
  for (const d of draws) {
    for (const value of d.uniforms(time).values()) vectors(value, list);
    // Each vertex attribute as (count, sum, sum of squares): the data, whatever the attribute is called.
    const sums = new Map<string, number[]>();
    for (const vertex of d.vertices)
      for (const [key, value] of vertex) {
        const s = sums.get(key) ?? [0, 0, 0];
        for (const x of value.v ?? []) [s[0], s[1], s[2]] = [s[0]! + 1, s[1]! + x, s[2]! + x * x];
        sums.set(key, s);
      }
    list.push(...sums.values());
  }
  return list;
}

function observe(c: CheckContext, times: readonly number[]): Observed | null {
  if (!c.built || c.scene === null) return null;
  const first = times[0] ?? 1.0;
  const scene = c.sceneAt(first) ?? c.scene;
  let values: number[][] | null = null;
  return {
    frame: (t) => c.frameAt(t),
    draws: scene.draws.length,
    scene,
    time: first,
    title: c.windowTitleAt(first),
    log: c.output.join("\n"),
    get values() {
      if (values === null)
        try {
          values = valuesOf(scene.draws, first);
        } catch {
          // A uniform the simulator cannot evaluate: the other respects still tell.
          values = [];
        }
      return values;
    },
  };
}

/** The share of pixels (0–1) that differ clearly between two frames (null: one is missing, or their sizes differ). */
function frameDifference(a: Frame | null, b: Frame | null): number | null {
  if (a === null || b === null) return a === b ? 0 : null;
  if (a.width !== b.width || a.height !== b.height) return null;
  let n = 0;
  const p = a.pixels;
  const q = b.pixels;
  for (let i = 0; i < p.length; i += 4)
    if (Math.abs(p[i]! - q[i]!) > 15 || Math.abs(p[i + 1]! - q[i + 1]!) > 15 || Math.abs(p[i + 2]! - q[i + 2]!) > 15) n++;
  return n / (p.length / 4);
}

const sameVector = (a: readonly number[], b: readonly number[]): boolean =>
  a.length === b.length && a.every((x, i) => Math.abs(x - b[i]!) <= 1e-3 * Math.max(1, Math.abs(x), Math.abs(b[i]!)));

/** The vectors of one list that have no equal in another. */
function missingFrom(list: readonly number[][], other: readonly number[][]): number[][] {
  return list.filter((v) => !other.some((w) => sameVector(v, w)));
}

/**
 * The course's chapter step by step, for an API and the times looked at: the state after k steps (0: the start
 * project), observed only when asked and built only as far as asked. Cached: the course does not change, and checking
 * a chapter's tasks in order walks it once. Only for the chapter (and API) checked last: each observed step keeps its
 * scene and frames, and every chapter's would fill the memory of a process that checks many (the TaskTests).
 */
interface Walk {
  project: GpuProject;
  applied: number;
  states: (Observed | null)[];
}

const walks = new Map<string, Walk>();
const exercises = new Map<string, Observed | null>();
let cachedChapter = "";

/** Forgets the cached steps when another chapter or API is checked. */
function useChapter(api: string, chapter: string): void {
  const key = `${api}/${chapter}`;
  if (key === cachedChapter) return;
  cachedChapter = key;
  walks.clear();
  exercises.clear();
  beforeTexts.clear();
}

function observeProject(api: string, project: GpuProject, times: readonly number[]): Observed | null {
  return observe(new CheckContext(api, project.clone(), Simulator.build(project, api)), times);
}

function stateAfter(api: string, chapter: string, steps: number, times: readonly number[]): Observed | null {
  const key = `${api}/${chapter}@${times.join(",")}`;
  let walk = walks.get(key);
  if (walk === undefined) walks.set(key, (walk = { project: GpCourse.startProject(chapter, api), applied: 0, states: [] }));
  const tasks = GpCourse.tasks(chapter, api);
  while (walk.states.length <= steps) {
    const k = walk.states.length;
    for (; walk.applied < k; walk.applied++) for (const edit of tasks[walk.applied]!.edits) Edits.apply(walk.project, edit);
    walk.states.push(observeProject(api, walk.project, times));
  }
  return walk.states[steps]!;
}

/** The course's solution before and after a task – a step, or an exercise (which changes the chapter's finished program). */
function courseStates(api: string, chapter: string, task: string, times: readonly number[]): { before: Observed | null; after: Observed | null } {
  useChapter(api, chapter);
  const tasks = GpCourse.tasks(chapter, api);
  const step = tasks.findIndex((t) => t.id === task);
  if (step >= 0) return { before: stateAfter(api, chapter, step, times), after: stateAfter(api, chapter, step + 1, times) };
  const exercise = GpCourse.exercises(chapter, api).find((t) => t.id === task);
  if (exercise === undefined) return { before: null, after: null };
  const key = `${api}/${chapter}/${task}@${times.join(",")}`;
  if (!exercises.has(key)) {
    const project = GpCourse.solutionProject(chapter, api);
    for (const edit of exercise.edits) Edits.apply(project, edit);
    exercises.set(key, observeProject(api, project, times));
  }
  return { before: stateAfter(api, chapter, tasks.length, times), after: exercises.get(key)! };
}

/** A project's text: its files and their contents (what decides what it does, as the course's assets are the same). */
function signature(project: GpuProject): string {
  return [...project.files].map(([k, v]) => `${k}\u0000${v}`).sort().join("\u0001");
}

const beforeTexts = new Map<string, string>();

/**
 * The course's program before a task, as text: the edits only, nothing built (cheap). A learner's program that is
 * exactly that has not done the task – the comparison needs no simulation to say so (the TaskTests ask it for every
 * task's state before its solution).
 */
function courseTextBefore(api: string, chapter: string, task: string): string | null {
  useChapter(api, chapter);
  const key = `${api}/${chapter}/${task}`;
  const known = beforeTexts.get(key);
  if (known !== undefined) return known;
  const tasks = GpCourse.tasks(chapter, api);
  const step = tasks.findIndex((t) => t.id === task);
  let project: GpuProject;
  if (step >= 0) {
    project = GpCourse.startProject(chapter, api);
    for (const t of tasks.slice(0, step)) for (const edit of t.edits) Edits.apply(project, edit);
  } else if (GpCourse.exercises(chapter, api).some((t) => t.id === task)) project = GpCourse.solutionProject(chapter, api);
  else return null;
  const text = signature(project);
  beforeTexts.set(key, text);
  return text;
}

/** A chapter's checks that compare with the course: `like("spotlight")` is the check of that task. */
export function courseChapter(chapter: string, times: readonly number[] = [1.0]): (task: string, extra?: (c: CheckContext) => boolean) => (c: CheckContext) => boolean {
  return (task, extra) => (c) => likeCourse(c, chapter, task, times) && (extra?.(c) ?? true);
}

/**
 * The program does what the course's solution does after a task, in every respect in which that task changes it: the
 * frames at the times (1 s unless given), the values handed to the shaders, the number of draws, the window's title,
 * the printed lines. Names do not matter. False when the task changes nothing observable.
 */
export function likeCourse(c: CheckContext, chapter: string, task: string, times: readonly number[] = [1.0]): boolean {
  return compare(c, chapter, task, times, false);
}

/** The times the general comparison looks at: early in the program, and later for what moves or happens over time. */
export const LookTimes: readonly number[] = [1.0, 3.0];

/**
 * The general second chance of every task's check ({@link TaskChecks}): the program looks or prints like the course's
 * solution after the task, in every respect in which that task changes them – the frame at 1 s (at 3 s for a task that
 * shows only later), the window's
 * title, the printed lines. A check written for the course's way of solving the task then cannot fail a learner whose
 * program does the same in another way. Uniforms and vertex data are left out here: equal numbers elsewhere in a
 * learner's program would say too little without the task's own check. False when the task changes none of these.
 */
export function looksLikeCourse(c: CheckContext, chapter: string, task: string): boolean {
  return compare(c, chapter, task, LookTimes, true);
}

function compare(c: CheckContext, chapter: string, task: string, times: readonly number[], seenOnly: boolean): boolean {
  // The course's own program before the task, unchanged: not done (nothing to build or compare).
  if (signature(c.project) === courseTextBefore(c.api, chapter, task)) return false;
  const { before, after } = courseStates(c.api, chapter, task, times);
  if (before === null || after === null) return false;
  const own = observe(c, times);
  if (own === null) return false;
  // The picture first: where the task changes it, the picture is what counts (drawn with instancing or draw by draw,
  // with any uniforms – the same picture is the same result).
  let visible = false;
  for (const t of times) {
    const step = frameDifference(before.frame(t), after.frame(t));
    if (step === null || step < 0.0005) continue;
    visible = true;
    const off = frameDifference(own.frame(t), after.frame(t));
    if (off === null || off > Math.min(0.005, step / 3)) return false;
    // The general comparison: the first time the task shows decides (a later time only for a task that shows later).
    if (seenOnly) return true;
  }
  if (visible) return true;
  // Nothing visible changes: the state the task changes instead.
  let observable = false;
  if (!seenOnly && before.draws !== after.draws) {
    observable = true;
    if (own.draws !== after.draws) return false;
  }
  if (before.title !== after.title) {
    observable = true;
    if (own.title !== after.title) return false;
  }
  if (before.log !== after.log) {
    observable = true;
    if (own.log !== after.log) return false;
  }
  if (seenOnly) return observable;
  const changed = missingFrom(after.values, before.values);
  if (changed.length > 0) {
    observable = true;
    if (missingFrom(changed, own.values).length > 0) return false;
  }
  return observable;
}

/** Where in the picture most of a difference is: one of nine areas (a third of the width and height each). */
const Areas = ["topLeft", "top", "topRight", "left", "center", "right", "bottomLeft", "bottom", "bottomRight"] as const;

function differenceArea(a: Frame, b: Frame): (typeof Areas)[number] {
  const counts = new Array<number>(9).fill(0);
  const p = a.pixels;
  const q = b.pixels;
  for (let i = 0; i < p.length; i += 4) {
    if (Math.abs(p[i]! - q[i]!) <= 15 && Math.abs(p[i + 1]! - q[i + 1]!) <= 15 && Math.abs(p[i + 2]! - q[i + 2]!) <= 15) continue;
    const pixel = i / 4;
    const x = Math.min(2, Math.floor(((pixel % a.width) * 3) / a.width));
    // Frames are stored top row first.
    const y = Math.min(2, Math.floor((Math.floor(pixel / a.width) * 3) / a.height));
    counts[y * 3 + x]!++;
  }
  return Areas[counts.indexOf(Math.max(...counts))]!;
}

/** Why a task did not pass, as a user-interface text key and its arguments (for the learner, next to the task). */
export interface Explanation {
  key: string;
  args: Map<string, string>;
}

const explanation = (key: string, args: [string, string][]): Explanation => ({ key, args: new Map(args) });

/** A number as the learner would write it: at most two decimals, and a whole number with ".0" (1.0, 0.5, 0.25). */
function number(x: number): string {
  const r = Math.round(x * 100) / 100;
  return Number.isInteger(r) ? r.toFixed(1) : String(r);
}

const numbers = (v: readonly number[]): string => v.map(number).join(", ");

/**
 * The fixed-function states a draw can turn on, as the text key of their name: compared over all draws of a frame
 * (on when any draw has it), so that the order or number of draws does not matter.
 */
const States: readonly [string, (d: DrawCall) => boolean][] = [
  ["check.state.depthTest", (d) => d.depthTest],
  ["check.state.blending", (d) => d.blend !== null || (d.attachmentBlends?.some((b) => b !== null) ?? false)],
  ["check.state.culling", (d) => d.cull !== CullMode.None],
  ["check.state.stencil", (d) => d.stencil !== null],
  ["check.state.wireframe", (d) => d.wireframe],
];

/**
 * A state the task turns on or off that the learner's program does not (yet): the depth test, blending … Only states
 * the course's step changes: one the learner set otherwise earlier on (a pipeline with culling in Vulkan …) may well
 * not be why the picture differs.
 */
function stateCause(own: Observed, before: Observed, after: Observed): Explanation | null {
  // The step that makes the first draw turns on what its draw needs: nothing in particular is missing there.
  if (before.draws === 0) return null;
  for (const [state, on] of States) {
    const a = after.scene.draws.some(on);
    if (before.scene.draws.some(on) === a || own.scene.draws.some(on) === a) continue;
    return explanation(a ? "check.hint.stateMissing" : "check.hint.stateExtra", [["state", state]]);
  }
  return null;
}

/** The vertices a frame's draws hand the vertex shader, instances included (indexed or not: the same count). */
const verticesOf = (o: Observed): number => o.scene.draws.reduce((n, d) => n + d.count * Math.max(1, d.instances), 0);

/**
 * Another number of vertices or draws than the course's. The vertices first: a program that draws the same with
 * instancing, or with indices, makes other draws but as many vertices. The draws only when each draws as many
 * vertices as the course's do on average (the same object drawn too few or too many times).
 */
function countCause(own: Observed, after: Observed): Explanation | null {
  const mine = verticesOf(own);
  const theirs = verticesOf(after);
  if (mine === theirs) return null;
  if (own.draws > 0 && after.draws > 0 && own.draws !== after.draws && mine * after.draws === theirs * own.draws)
    return explanation("check.hint.draws", [["yours", String(own.draws)], ["expected", String(after.draws)]]);
  return explanation("check.hint.vertices", [["yours", String(mine)], ["expected", String(theirs)]]);
}

/** A uniform's vectors with the learner's own name for each (an array's item as name[i], a struct's field as name.f). */
function namedVectors(name: string, v: ShaderValue, into: [string, number[]][]): void {
  if (v.v !== null && v.v !== undefined && v.v.length > 0) into.push([name, v.v.slice()]);
  (v.items ?? []).forEach((item, i) => namedVectors(`${name}[${i}]`, item, into));
  for (const [field, value] of v.fields ?? []) namedVectors(`${name}.${field}`, value, into);
}

/**
 * A value the draws hand their shaders that differs from the course's: draw by draw (when there are as many), the
 * one vector of the course's draw that the learner's lacks, and the one vector of the same size the learner's draw
 * has instead. Named by the learner's name for it (the course's names play no part). Scalars and vectors only: a
 * matrix's sixteen numbers would say little.
 */
function valueCause(own: Observed, after: Observed): Explanation | null {
  if (own.draws !== after.draws) return null;
  try {
    for (let i = 0; i < own.draws; i++) {
      const mine: [string, number[]][] = [];
      for (const [name, value] of own.scene.draws[i]!.uniforms(own.time)) namedVectors(name, value, mine);
      const theirs: number[][] = [];
      for (const value of after.scene.draws[i]!.uniforms(after.time).values()) vectors(value, theirs);
      const lacking = theirs.filter((v) => !mine.some(([, w]) => sameVector(v, w)));
      if (lacking.length !== 1 || lacking[0]!.length > 4) continue;
      const expected = lacking[0]!;
      const instead = mine.filter(([, w]) => w.length === expected.length && !theirs.some((v) => sameVector(v, w)));
      if (instead.length !== 1) continue;
      const [name, yours] = instead[0]!;
      return explanation("check.hint.value", [["name", name], ["yours", numbers(yours)], ["expected", numbers(expected)]]);
    }
  } catch {
    // A uniform the simulator cannot evaluate: no value to name.
  }
  return null;
}

/** The most common colour (0xRRGGBB) of a frame's pixels where it differs from another, and its share of them. */
function commonColour(a: Frame, b: Frame): { colour: number; share: number } | null {
  const counts = new Map<number, number>();
  let n = 0;
  const p = a.pixels;
  const q = b.pixels;
  for (let i = 0; i < p.length; i += 4) {
    if (Math.abs(p[i]! - q[i]!) <= 15 && Math.abs(p[i + 1]! - q[i + 1]!) <= 15 && Math.abs(p[i + 2]! - q[i + 2]!) <= 15) continue;
    // The pixels are BGRA.
    const colour = (p[i + 2]! << 16) | (p[i + 1]! << 8) | p[i]!;
    counts.set(colour, (counts.get(colour) ?? 0) + 1);
    n++;
  }
  if (n === 0) return null;
  let best = 0;
  let most = -1;
  for (const [colour, count] of counts) if (count > most) [best, most] = [colour, count];
  return { colour: best, share: most / n };
}

/** A colour 0xRRGGBB as red, green and blue in 0–1. */
const rgb = (colour: number): number[] => [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255].map((x) => x / 255);

/** The colour is the one the scene's window is cleared to (the background). */
const isClearColour = (colour: number, scene: Scene): boolean =>
  scene.clearColor !== null && rgb(colour).every((x, i) => Math.abs(x - Math.min(1, Math.max(0, scene.clearColor![i]!))) <= 3 / 255);

/**
 * The same shapes in another colour: where the pictures differ, each is mostly one colour, and neither of them is
 * the background (then something is missing or extra, not another colour).
 */
function colourCause(own: Observed, after: Observed, o: Frame, a: Frame, time: string): Explanation | null {
  if (o.width !== a.width || o.height !== a.height) return null;
  const mine = commonColour(o, a);
  const theirs = commonColour(a, o);
  if (mine === null || theirs === null || mine.share < 0.6 || theirs.share < 0.6) return null;
  if (isClearColour(mine.colour, own.scene) || isClearColour(theirs.colour, after.scene)) return null;
  return explanation("check.hint.colour", [
    ["time", time],
    ["yours", numbers(rgb(mine.colour))],
    ["expected", numbers(rgb(theirs.colour))],
  ]);
}

/**
 * What the learner's program still does differently from the course's solution after a task, in the respects the
 * task changes: the picture (not changed at all yet, or why it differs: a state the task turns on, another number of
 * vertices or draws, another value handed to the shaders, another colour; else where it differs most), the window's
 * title, the printed lines, the draws and the values. Null when the task changes none of them (its check looks at the
 * code) or the program did not run. Never the course's code: states, counts and values only.
 */
export function explain(c: CheckContext, chapter: string, task: string): Explanation | null {
  const { before, after } = courseStates(c.api, chapter, task, LookTimes);
  if (before === null || after === null) return null;
  const own = observe(c, LookTimes);
  if (own === null) return null;
  for (const t of LookTimes) {
    const b = before.frame(t);
    const a = after.frame(t);
    const o = own.frame(t);
    const step = frameDifference(b, a);
    if (step === null || step < 0.0005) continue;
    if (o === null || a === null) return null;
    const off = frameDifference(o, a)!;
    if (off <= Math.min(0.005, step / 3)) continue;
    const time = String(t);
    // A state the step turns on (the depth test …) that is still off: the most telling, even when nothing shows yet.
    const state = stateCause(own, before, after);
    if (state !== null) return state;
    // Like the picture before the step: none of what the step changes shows yet.
    const asBefore = frameDifference(o, b);
    if (asBefore !== null && asBefore <= Math.min(0.005, step / 3)) return explanation("check.hint.notYetVisible", [["time", time]]);
    return (
      countCause(own, after) ??
      valueCause(own, after) ??
      colourCause(own, after, o, a, time) ??
      explanation("check.hint.pictureDiffers", [
        ["time", time],
        ["percent", String(Math.max(1, Math.round(off * 100)))],
        ["area", `check.area.${differenceArea(o, a)}`],
      ])
    );
  }
  if (before.title !== after.title && own.title !== after.title)
    return explanation("check.hint.title", [["expected", after.title], ["yours", own.title]]);
  if (before.log !== after.log && own.log !== after.log) {
    const expected = after.log.split("\n").filter((l) => !before.log.split("\n").includes(l));
    return explanation("check.hint.printed", [["expected", expected[0] ?? after.log.split("\n")[0] ?? ""]]);
  }
  // Nothing visible changes: the draws and the values the task changes (as the check compares them).
  if (before.draws !== after.draws && own.draws !== after.draws)
    return countCause(own, after) ?? explanation("check.hint.draws", [["yours", String(own.draws)], ["expected", String(after.draws)]]);
  const changed = missingFrom(after.values, before.values);
  if (changed.length > 0 && missingFrom(changed, own.values).length > 0) return valueCause(own, after);
  return null;
}
