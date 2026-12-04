import { type Rgba } from "../CheckContext.js";
import { courseChapter } from "./CourseState.js";
import { type ChapterChecks } from "./TaskChecks.PerApi.js";

// Lighting: what the program draws and hands its shaders, compared with the course's solution at the same step
// (CourseState): the coral object, the lamp, each light's contribution, the vertex data a step adds. Whatever the
// learner calls the shader's structs, functions and uniforms (Material, CalcDirLight, cutOff …), the same picture
// passes. Two steps change nothing the simulator can see and look at the code: the lamp's shader (the lamp is drawn
// in the next step) and the normal matrix (the course's cube is never scaled unevenly, so the picture is the same).

export function coral(p: Rgba): boolean {
  return Math.abs(p[0] - 1.0) < 0.03 && Math.abs(p[1] - 0.5) < 0.03 && Math.abs(p[2] - 0.31) < 0.03;
}

/** Coral, darkened: the same proportions of red, green and blue as coral, at under half its brightness. */
export function dimCoral(p: Rgba): boolean {
  return p[0] > 0.03 && p[0] < 0.5 && Math.abs(p[1] / p[0] - 0.5) < 0.1 && Math.abs(p[2] / p[0] - 0.31) < 0.1;
}

export function white(p: Rgba): boolean {
  return p[0] > 0.97 && p[1] > 0.97 && p[2] > 0.97;
}

export function lighting(): ChapterChecks {
  const colors = courseChapter("colors");
  const basic = courseChapter("basic-lighting");
  const materials = courseChapter("materials");
  const maps = courseChapter("lighting-maps");
  const casters = courseChapter("light-casters");
  const multiple = courseChapter("multiple-lights");
  return [
    ["colors", {
        "object-color": colors("object-color", (c) => c.anyDrawnPixel(coral)),
        // White, however it is written: vec4(1.0), vec4(1, 1, 1, 1), vec4(vec3(1.0), 1.0), float4(…). The lamp is not
        // drawn until the next step, so the shader's code is what there is to look at.
        "lamp-shader": c => c.built && c.hasInShaders("(?:vec4|float4) \\( 1.0 \\)|(?:vec4|float4) \\( 1.0(?: , 1.0){3} \\)|(?:vec4|float4) \\( (?:vec3|float3) \\( 1.0(?: , 1.0){0,2} \\) , 1.0 \\)"),
        "lamp": c => (c.scene?.draws.length ?? -1) >= 2 && c.anyDrawnPixel(white),
    }],
    ["basic-lighting", {
        // Only ambient light: the object is a dim coral (0.1 × coral in the course), whatever the strength is called.
        "ambient": c => c.drew && c.countPixels(dimCoral) > 300,
        // The normals in the vertex data (any attribute name or location).
        "normals": basic("normals"),
        "diffuse": basic("diffuse"),
        // Looks at the code: the course's cube is not scaled unevenly, so the normal matrix changes nothing visible.
        "normal-matrix": c => c.drew && c.hasInShaders("(?i)inverse|normalMatrix"),
        "specular": basic("specular"),
        "moving-light": basic("moving-light", (c) => c.changesOverTime),
    }],
    ["materials", {
        "material": materials("material"),
        "light": materials("light"),
        "light-color": materials("light-color", (c) => c.changesOverTime),
    }],
    ["lighting-maps", {
        "texcoords": maps("texcoords"),
        "diffuse-map": maps("diffuse-map"),
        "specular-map": maps("specular-map"),
        "emission": maps("emission"),
    }],
    ["light-casters", {
        "directional": casters("directional"),
        "point-light": casters("point-light"),
        "spotlight": casters("spotlight"),
        "soft-edges": casters("soft-edges"),
    }],
    ["multiple-lights", {
        "dir-light": multiple("dir-light"),
        "point-lights": multiple("point-lights"),
        "spot-light": multiple("spot-light"),
        "lamps": c => (c.scene?.draws.length ?? -1) >= 14 || multiple("lamps")(c),
    }],
  ];
}
