import { matchesAll } from "./internal/regex.js";
import { classAliases, withClassAliases } from "./Readers/ClassAliases.js";
import { CppSource } from "./Readers/CppSource.js";
import { NativeClasses, withMemberFunctions } from "./Readers/MemberFunctions.js";

/** Path.GetFileName on a path with forward slashes. */
const fileNameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** name.Replace('\\', '/').TrimStart('.', '/'). */
const normalize = (name: string): string => name.replaceAll("\\", "/").replace(/^[./]+/, "");

const sourceExtensions = [".cpp", ".cc", ".cxx"];
const cppExtensions = [...sourceExtensions, ".h", ".hpp"];
const mainFunction = /\b(?:w?WinMain|main)\s*\(/;

/** The classes a file defines or defines methods of (class Tri { … }, void Tri::draw() { … }). */
const classNames = (code: string): string[] => [
  ...new Set([
    ...matchesAll(/\b(?:class|struct)\s+(\w+)\s*(?:final\s*)?(?::[^{;]*)?\{/g, code),
    ...matchesAll(/(?<![\w:])(\w+)\s*::\s*~?\w+\s*\([^;{]*\)\s*(?:const\s*)?(?::[^{;]*)?\{/g, code),
  ].map((m) => m[1]!)),
];

/** The learner's project: its files by path ("main.cpp", "shaders/shader.vert"), in the order they are shown. */
export class GpuProject {
  /** The files by path, in order (C#'s OrderedDictionary: a Map keeps insertion order). */
  files = new Map<string, string>();

  /** Binary files the code loads (images), by path. They are shown but not edited. */
  assets = new Map<string, Uint8Array>();

  /**
   * Other paths of files: a course path ("shaders/shader.vert") that the learner's project has under a name of its own
   * ("shaders/triangle.vert"), so that the course's name finds the learner's file.
   */
  aliases = new Map<string, string>();

  constructor(files?: Iterable<[string, string]>) {
    if (files) for (const [k, v] of files) this.files.set(k, v.replaceAll("\r\n", "\n"));
  }

  clone(): GpuProject {
    const copy = new GpuProject(this.files);
    for (const [k, v] of this.assets) copy.assets.set(k, v);
    for (const [k, v] of this.aliases) copy.aliases.set(k, v);
    return copy;
  }

  /** An asset by its path or by its name alone, or null. */
  findAsset(name: string): Uint8Array | null {
    name = normalize(name);
    const data = this.assets.get(name);
    if (data !== undefined) return data;
    const file = fileNameOf(name);
    for (const [k, v] of this.assets) if (fileNameOf(k) === file) return v;
    return null;
  }

  /** A file by its path, or by its name alone ("shader.vs" finds "shaders/shader.vs"), or by another path of it. */
  find(name: string): string | null {
    const path = this.pathOf(name);
    return path === null ? null : this.files.get(path)!;
  }

  pathOf(name: string): string | null {
    name = normalize(name);
    if (this.files.has(name)) return name;
    const file = fileNameOf(name);
    for (const k of this.files.keys()) if (fileNameOf(k) === file) return k;
    const alias = this.aliases.get(name) ?? [...this.aliases].find(([k]) => fileNameOf(k) === file)?.[1];
    return alias !== undefined && this.files.has(alias) ? alias : null;
  }

  /**
   * The main file's text as the simulator reads it: the project's headers it includes that hold data (const float
   * LTC1[] = { … }) and free functions but no classes are appended after it, so their arrays and functions are known
   * (the main file's own offsets and lines stay as they are). So are the project's other C++ source files without
   * classes and without a main() of their own (a renderer.cpp with the functions main() calls), with the headers
   * they include. Headers and sources with classes of the learner's own (struct Tri with draw(), declared in tri.h
   * and defined in tri.cpp) are read too, their methods as free functions (MemberFunctions); learnopengl's classes,
   * which the readers have themselves (Shader, Model, Mesh – also under the learner's own names, ClassAliases), are not.
   */
  mainText(): string {
    const main = this.mainFile;
    const text = this.files.get(main) ?? "";
    const aliases = classAliases(this.cppFiles.map(([, v]) => CppSource.blankComments(v)));
    // A file with one of learnopengl's classes (or the learner's under another name) is the readers' own.
    const readersOwn = (code: string): boolean => {
      const names = classNames(code);
      return names.some((n) => NativeClasses.has(n) || aliases.classes.has(n));
    };
    const seen = new Set<string>([main]);
    let appended = "";
    const headers = (source: string): void => {
      for (const m of matchesAll(/^[ \t]*#\s*include\s*"([^"]+)"/gm, source)) {
        const path = this.pathOf(m[1]!);
        if (path === null || seen.has(path)) continue;
        seen.add(path);
        const code = CppSource.blankComments(this.files.get(path)!);
        // A header with learnopengl's classes (Shader, Model, Mesh: the reader has them itself) is not read; data,
        // free functions (assimp_glm_helpers.h's ConvertMatrixToGLMFormat) and the learner's own classes are.
        if (readersOwn(code)) continue;
        appended += "\n// ---- " + m[1] + " ----\n" + code;
      }
    };
    headers(text);
    for (const [path, source] of this.files) {
      if (seen.has(path) || !sourceExtensions.some((e) => path.endsWith(e))) continue;
      const code = CppSource.blankComments(source);
      if (mainFunction.test(code) || readersOwn(code)) continue;
      seen.add(path);
      headers(source);
      appended += "\n// ---- " + path + " ----\n" + code;
    }
    const whole = appended.length === 0 ? text : text + "\n" + appended;
    return withMemberFunctions(withClassAliases(whole, aliases));
  }

  /** The C++ sources (.cpp, .cc, .cxx, .h and .hpp files). */
  get cppFiles(): [string, string][] {
    return [...this.files].filter(([k]) => cppExtensions.some((e) => k.endsWith(e)));
  }

  /** The file that has main() (or WinMain/wWinMain), else the first .cpp file. */
  get mainFile(): string {
    const cpp = this.cppFiles;
    return cpp.find(([, v]) => mainFunction.test(v))?.[0] ?? cpp[0]?.[0] ?? this.files.keys().next().value ?? "main.cpp";
  }
}
