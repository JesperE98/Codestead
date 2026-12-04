import type { CheckMessage } from "./CheckMessage.js";

/**
 * A task's check on the learner's code: its id, progress key, whether it passed, and whether it can be checked at all
 * (an exercise without a check is ticked by the learner), and for a task that did not pass, what the program still does
 * differently from the course's solution (its picture, its window title, what it prints), when the simulator can tell.
 */
export class TaskResult {
  constructor(
    readonly taskId: string,
    readonly key: string,
    readonly passed: boolean,
    readonly checkable = true,
    readonly hint: CheckMessage | null = null,
  ) {}
}
