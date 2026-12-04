import type { CheckContext } from "../CheckContext.js";
import type { TaskCheck } from "../TaskCheck.js";
import { looksLikeCourse } from "./CourseState.js";
import { advancedLighting } from "./TaskChecks.AdvancedLighting.js";
import { advancedLighting2 } from "./TaskChecks.AdvancedLighting2.js";
import { advancedLighting3 } from "./TaskChecks.AdvancedLighting3.js";
import { advancedLighting4 } from "./TaskChecks.AdvancedLighting4.js";
import { advancedOpenGL } from "./TaskChecks.AdvancedOpenGL.js";
import { advancedOpenGL3 } from "./TaskChecks.AdvancedOpenGL3.js";
import { creatingAWindow } from "./TaskChecks.CreatingAWindow.js";
import { exercisesAdvancedLightingAndPbr } from "./TaskChecks.ExercisesAdvancedLightingAndPbr.js";
import { exercisesGettingStarted } from "./TaskChecks.ExercisesGettingStarted.js";
import { exercisesGuestArticles } from "./TaskChecks.ExercisesGuestArticles.js";
import { exercisesInPractice } from "./TaskChecks.ExercisesInPractice.js";
import { exercisesModelsAndAdvancedOpenGL } from "./TaskChecks.ExercisesModelsAndAdvancedOpenGL.js";
import { guestArticles } from "./TaskChecks.GuestArticles.js";
import { guestArticles2 } from "./TaskChecks.GuestArticles2.js";
import { helloTriangle } from "./TaskChecks.HelloTriangle.js";
import { helloWindow } from "./TaskChecks.HelloWindow.js";
import { inPractice } from "./TaskChecks.InPractice.js";
import { inPractice2 } from "./TaskChecks.InPractice2.js";
import { inPractice3 } from "./TaskChecks.InPractice3.js";
import { lighting } from "./TaskChecks.Lighting.js";
import { modelLoading } from "./TaskChecks.ModelLoading.js";
import type { Checks } from "./TaskChecks.PerApi.js";
import { pbr } from "./TaskChecks.Pbr.js";
import { projects } from "./TaskChecks.Projects.js";
import { shaders } from "./TaskChecks.Shaders.js";
import { textures } from "./TaskChecks.Textures.js";
import { camera, coordinateSystems, transformations } from "./TaskChecks.Transformations.js";

/**
 * A task's own check, or else the general one: the program looks or prints like the course's solution after the task
 * ({@link looksLikeCourse}). The own check knows the task (and checks what nothing visible shows); the general one
 * keeps it from failing a learner who solved a visible task in a way its author did not foresee. Only asked when the
 * own check fails, so a passing program costs nothing more.
 */
function orLikeCourse(chapter: string, task: string, check: TaskCheck): TaskCheck {
  return (c: CheckContext) => {
    if (check(c)) return true;
    try {
      return looksLikeCourse(c, chapter, task);
    } catch {
      return false;
    }
  };
}

let all: Map<string, TaskCheck> | null = null;

function build(): Map<string, TaskCheck> {
  const d = new Map<string, TaskCheck>();
  const add = (chapter: string, checks: Checks): void => {
    for (const [task, check] of Object.entries(checks)) d.set(`${chapter}/${task}`, orLikeCourse(chapter, task, check));
  };
  add("creating-a-window", creatingAWindow());
  add("hello-window", helloWindow());
  add("hello-triangle", helloTriangle());
  add("shaders", shaders());
  add("textures", textures());
  add("transformations", transformations());
  add("coordinate-systems", coordinateSystems());
  add("camera", camera());
  for (const group of [
    lighting(),
    modelLoading(),
    advancedOpenGL(),
    advancedOpenGL3(),
    advancedLighting(),
    advancedLighting2(),
    advancedLighting3(),
    advancedLighting4(),
    pbr(),
    inPractice(),
    inPractice2(),
    inPractice3(),
    guestArticles(),
    guestArticles2(),
  ])
    for (const [chapter, checks] of group) add(chapter, checks);
  for (const group of [
    exercisesGettingStarted(),
    exercisesModelsAndAdvancedOpenGL(),
    exercisesAdvancedLightingAndPbr(),
    exercisesInPractice(),
    exercisesGuestArticles(),
    projects(),
  ])
    for (const [chapter, checks] of Object.entries(group)) add(chapter, checks);
  return d;
}

/**
 * Every task's check, by chapter and task id. A check may look at the API (c.api) when the APIs differ. The checks of
 * each chapter are in their own file (TaskChecks.&lt;Chapter&gt;.ts).
 */
export const TaskChecks = {
  for(chapterId: string, taskId: string): TaskCheck | null {
    return (all ??= build()).get(`${chapterId}/${taskId}`) ?? null;
  },
};
