import { Simulator, type DrawCall, type Frame, type ShaderValue } from "@codestead/gp-gpu";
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
  frames: Map<number, Frame | null>;
  draws: number;
  title: string;
  log: string;
  /** Every number vector the draws hand their shaders, and a checksum of each vertex attribute, in no order. */
  values: number[][];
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
  const frames = new Map<number, Frame | null>();
  for (const t of times) frames.set(t, c.frameAt(t));
  const scene = c.sceneAt(times[0] ?? 1.0) ?? c.scene;
  let values: number[][] = [];
  try {
    values = valuesOf(scene.draws, times[0] ?? 1.0);
  } catch {
    // A uniform the simulator cannot evaluate: the other respects still tell.
  }
  return { frames, draws: scene.draws.length, title: c.windowTitleAt(times[0] ?? 1.0), log: c.output.join("\n"), values };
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

/** The course's solution before and after a task, observed (cached: the course does not change). */
const course = new Map<string, { before: Observed | null; after: Observed | null }>();

function courseStates(api: string, chapter: string, task: string, times: readonly number[]): { before: Observed | null; after: Observed | null } {
  const key = `${api}/${chapter}/${task}@${times.join(",")}`;
  let states = course.get(key);
  if (states !== undefined) return states;
  const project = GpCourse.startProject(chapter, api);
  let before: Observed | null = null;
  let after: Observed | null = null;
  for (const t of GpCourse.tasks(chapter, api)) {
    if (t.id === task) before = observe(new CheckContext(api, project.clone(), Simulator.build(project, api)), times);
    for (const edit of t.edits) Edits.apply(project, edit);
    if (t.id === task) {
      after = observe(new CheckContext(api, project.clone(), Simulator.build(project, api)), times);
      break;
    }
  }
  course.set(key, (states = { before, after }));
  return states;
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
  const { before, after } = courseStates(c.api, chapter, task, times);
  const own = observe(c, times);
  if (before === null || after === null || own === null) return false;
  // The picture first: where the task changes it, the picture is what counts (drawn with instancing or draw by draw,
  // with any uniforms – the same picture is the same result).
  let visible = false;
  for (const t of times) {
    const step = frameDifference(before.frames.get(t)!, after.frames.get(t)!);
    if (step === null || step < 0.0005) continue;
    visible = true;
    const off = frameDifference(own.frames.get(t)!, after.frames.get(t)!);
    if (off === null || off > Math.min(0.005, step / 3)) return false;
  }
  if (visible) return true;
  // Nothing visible changes: the state the task changes instead.
  let observable = false;
  if (before.draws !== after.draws) {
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
  const changed = missingFrom(after.values, before.values);
  if (changed.length > 0) {
    observable = true;
    if (missingFrom(changed, own.values).length > 0) return false;
  }
  return observable;
}
