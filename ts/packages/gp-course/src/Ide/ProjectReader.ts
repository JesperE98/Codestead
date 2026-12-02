import { CppSource, GpuProject } from "@codestead/gp-gpu";
import { GpCourse } from "../GpCourse.js";
import { defaultFileSystem, isIoError, type FileSystem } from "./FileSystem.js";
import { ProjectFiles } from "./ProjectFiles.js";
import { ProjectRead } from "./ProjectRead.js";

type Root = { root: string; files: string[] };

/** A file of the learner's project: the folder it was found in (an index into the roots) and its path there, with '/'. */
type Found = { root: number; path: string };

const mainFunction = /\b(?:w?WinMain|main)\s*\(/;

/** Path.GetFileName of a relative path with '/'. */
const fileName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** Path.GetExtension. */
function extension(path: string): string {
  const name = fileName(path);
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot);
}

/** string.Equals / EndsWith with StringComparison.OrdinalIgnoreCase (upper-case mapping, as .NET's simple case folding). */
const upper = (s: string): string => s.toUpperCase();
const equalsIgnoreCase = (a: string, b: string): boolean => a.length === b.length && upper(a) === upper(b);
const endsWithIgnoreCase = (s: string, end: string): boolean => s.length >= end.length && upper(s.slice(s.length - end.length)) === upper(end);

const depth = (f: string): number => f.split("/").length - 1;

/** string.CompareOrdinal. */
const ordinal = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function inLibrary(relative: string): boolean {
  return relative.split("/").slice(0, -1).some((d) => ProjectFiles.isLibraryDir(d));
}

/**
 * Reads the learner's code into a project the checks can look at. The learner picks the chapter's main file (any
 * name, anywhere: they organise their code as they like); the chapter's other files (its start files and the files
 * its tasks create: shaders, headers) are found by their path in the course or by name in the main file's folder and
 * the folders below it, else in the folder above it ("src/main.cpp" with "shaders/" beside "src/"), outside the build
 * folders. The images, models and fonts come from there when they are there, else from the course. Library code kept
 * in the project (GLAD, GLM, stb_image …) is not read: it is not the learner's, and the checks look at the learner's code.
 *
 * The learner's code may name its files otherwise and split itself over more files: the files the code names
 * (#include "renderer.h", Shader("triangle.vert", …), D3DCompileFromFile(L"lit.hlsl"), readFile("shaders/vert.spv")
 * for shaders/*.vert) are read as well, under their own paths, with the source file beside a header (renderer.h →
 * renderer.cpp). A course file the project has under another name is the learner's file in the same role (the
 * vertex shader the code names for "shader.vs", Camera.hpp for "camera.h"): the project knows it by the course's
 * path too ({@link GpuProject.aliases}), so the checks and the simulator find it by either.
 */
export const ProjectReader = {
  /** Larger text files are not the learner's code. */
  MaxTextSize: 2 * 1024 * 1024,

  /** How many files and folders a search looks at, and how deep: a folder like the home folder is not searched through. */
  MaxEntries: 20000,

  MaxDepth: 8,

  /** The chapter's code from the main file the learner picked and the folders around it. */
  readFrom(mainFile: string, chapterId: string, api: string, fs: FileSystem = defaultFileSystem()): ProjectRead {
    const folder = fs.directoryName(fs.fullPath(mainFile))!;
    const roots: Root[] = [{ root: folder, files: ProjectReader.list(folder, fs) }];
    const parent = fs.directoryName(folder);
    if (parent !== null) roots.push({ root: parent, files: ProjectReader.list(parent, fs) });
    // A picked main file that is gone is missing: another main file nearby is not the learner's choice.
    const main: Found | null = fs.fileExists(mainFile) ? { root: 0, path: fs.relative(folder, fs.fullPath(mainFile)).replaceAll("\\", "/") } : null;
    return read(roots, chapterId, api, main, true, false, fs);
  },

  /**
   * The chapter's code from a folder of its own: the main file is the course's, or the C++ file with main(); every
   * other source file in it (outside library and build folders) is the learner's code too.
   */
  read(folder: string, chapterId: string, api: string, fs: FileSystem = defaultFileSystem()): ProjectRead {
    const files = ProjectReader.list(folder, fs);
    const main = findMain(folder, files, fs);
    return read([{ root: folder, files }], chapterId, api, main === null ? null : { root: 0, path: main }, false, true, fs);
  },

  /** The files under the folder outside build, IDE and skipped folders (relative, with '/'). */
  list(folder: string, fs: FileSystem = defaultFileSystem()): string[] {
    const list: string[] = [];
    if (!fs.directoryExists(folder)) return list;
    const pending: { dir: string; depth: number }[] = [{ dir: folder, depth: 0 }];
    let entries = 0;
    while (pending.length > 0 && entries < ProjectReader.MaxEntries) {
      const { dir, depth } = pending.pop()!;
      try {
        for (const item of fs.entries(dir)) {
          if (item.isLink) continue;
          if (++entries > ProjectReader.MaxEntries) break;
          if (item.isDirectory) {
            if (depth + 1 <= ProjectReader.MaxDepth && !ProjectFiles.isSkippedDir(item.name) && !ProjectFiles.isBuildDir(item.name)) pending.push({ dir: item.fullPath, depth: depth + 1 });
            continue;
          }
          list.push(fs.relative(folder, item.fullPath).replaceAll("\\", "/"));
        }
      } catch (e) {
        if (!isIoError(e)) throw e;
      }
    }
    list.sort(ordinal);
    return list;
  },

  /**
   * A file of the course's project in the folder: at its path, else the file with its name whose path ends like the
   * course's ("src/shaders/shader.vert" for "shaders/shader.vert"), outside library folders, the shortest.
   */
  find(files: readonly string[], coursePath: string): string | null {
    const exact = files.find((f) => equalsIgnoreCase(f, coursePath));
    if (exact !== undefined) return exact;
    const name = fileName(coursePath);
    const key = (f: string): [number, number, number] => [endsWithIgnoreCase(f, "/" + coursePath) ? 0 : 1, inLibrary(f) ? 1 : 0, depth(f)];
    // OrderBy … ThenBy … (stable), first.
    const candidates = files.filter((f) => equalsIgnoreCase(fileName(f), name));
    candidates.sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2] || ordinal(a, b);
    });
    return candidates[0] ?? null;
  },
};

function read(roots: readonly Root[], chapterId: string, api: string, mainFile: Found | null, mainGiven: boolean, wholeFolder: boolean, fs: FileSystem): ProjectRead {
  const start = GpCourse.startProject(chapterId, api);
  const expected = [...new Set([...start.files.keys(), ...GpCourse.allTasks(chapterId, api).flatMap((t) => t.edits).map((e) => e.file)])];
  const project = new GpuProject();
  const startMain = start.mainFile;
  const files = new ProjectFileSet(roots, fs);
  const unresolved: string[] = [];
  for (const path of expected) {
    const found = path !== startMain ? locate(roots, path) : (mainFile ?? (mainGiven ? null : locate(roots, path)));
    if (found === null) {
      unresolved.push(path);
      continue;
    }
    const text = files.take(found);
    if (text !== null) project.files.set(path, text);
  }
  const own = files.own(wholeFolder).filter((o) => !project.files.has(o.at.path));
  // Course files under other names: the learner's file in the same role.
  const solution = unresolved.length === 0 ? project : GpCourse.solutionProject(chapterId, api);
  const aliases = sameRole(unresolved.filter((p) => p !== startMain), own, (p) => solution.files.get(p) ?? "", courseOrder(solution.files.get(startMain) ?? ""));
  for (const path of expected) {
    const target = aliases.get(path);
    if (target === undefined) continue;
    project.files.set(target.at.path, target.text);
    project.aliases.set(path, target.at.path);
  }
  for (const o of own) if (!project.files.has(o.at.path)) project.files.set(o.at.path, o.text);
  const missing = unresolved.filter((p) => start.files.has(p) && !aliases.has(p));
  for (const [path, bytes] of start.assets) {
    let own: Uint8Array | null = null;
    const at = locate(roots, path);
    const found = at === null ? null : fs.combine(roots[at.root]!.root, at.path);
    if (found !== null) {
      try {
        own = fs.readBytes(found);
      } catch (e) {
        if (!isIoError(e)) throw e;
      }
    }
    project.assets.set(path, own ?? bytes);
  }
  return new ProjectRead(project, missing);
}

/** A course file in the first folder that has it. */
function locate(roots: readonly Root[], coursePath: string): Found | null {
  for (let i = 0; i < roots.length; i++) {
    const found = ProjectReader.find(roots[i]!.files, coursePath);
    if (found !== null) return { root: i, path: found };
  }
  return null;
}

/** The source files of the learner's code: C++ and shaders. */
const sourceExtensions = [".cpp", ".cc", ".cxx", ".h", ".hpp", ".glsl", ".vert", ".frag", ".geom", ".tesc", ".tese", ".comp", ".vs", ".fs", ".gs", ".hlsl"];
const cppSourceExtensions = [".cpp", ".cc", ".cxx"];
const headerExtensions = [".h", ".hpp"];

/** The shader stage of a file's extension (.vs and .vert are both vertex shaders). */
const stages: Readonly<Record<string, string>> = {
  ".vert": "vert", ".vs": "vert", ".frag": "frag", ".fs": "frag", ".geom": "geom", ".gs": "geom", ".tesc": "tesc", ".tcs": "tesc",
  ".tese": "tese", ".tes": "tese", ".comp": "comp", ".glsl": "glsl", ".hlsl": "hlsl",
};

/** Libraries' single headers kept beside the learner's code (stb_image.h, d3dx12.h …): not the learner's code. */
const libraryHeader =
  /^(?:stb_\w+|glad|khrplatform|d3dx12|tiny_obj_loader|tiny_gltf|json|miniaudio|dr_\w+|imgui\w*|imconfig|imstb\w*|glfw3\w*|cgltf|vk_mem_alloc|DirectXMath\w*|DDSTextureLoader\w*|WICTextureLoader\w*|irrKlang|ik_\w+|ft2build)\.(?:h|hpp)$/i;

/** A file's role: its shader stage, else header or C++ source, else null. */
function roleOf(path: string): string | null {
  const ext = extension(path).toLowerCase();
  return stages[ext] ?? (headerExtensions.includes(ext) ? "h" : cppSourceExtensions.includes(ext) ? "cpp" : null);
}

/** The file name without its extension, upper-cased (as names compare without case). */
function stem(path: string): string {
  const name = fileName(path);
  const dot = name.lastIndexOf(".");
  return upper(dot < 0 ? name : name.slice(0, dot));
}

const directoryOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf("/")));

/** a/b/../c → a/c; null for a path that leaves the folder. */
function joinPath(path: string): string | null {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join("/");
}

const isSource = (path: string): boolean => sourceExtensions.includes(extension(path).toLowerCase());

/** The learner's own source file: not in a library folder, not a library's single header. */
const isOwnSource = (path: string): boolean => isSource(path) && !inLibrary(path) && !libraryHeader.test(fileName(path));

/** The file names in the code's string literals ("shaders/a.vs", L"lit.hlsl", #include "renderer.h"), in order. */
function references(text: string): string[] {
  const list: string[] = [];
  for (const m of CppSource.blankComments(text).matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) {
    const name = m[1]!.replaceAll("\\\\", "/").replaceAll("\\", "/").trim();
    if (/^[\w\-. /]+\.\w+$/.test(name)) list.push(name);
  }
  return list;
}

type Own = { at: Found; text: string };

/** The files of the learner's project as they are read, each once (by its full path). */
class ProjectFileSet {
  private readonly taken = new Set<string>();
  private readonly read: Own[] = [];

  constructor(
    private readonly roots: readonly Root[],
    private readonly fs: FileSystem,
  ) {}

  /** A file's text, read once (null when it was read already, cannot be read or is not accepted). */
  take(at: Found, accept: (text: string) => boolean = () => true): string | null {
    const full = this.fs.fullPath(this.fs.combine(this.roots[at.root]!.root, at.path));
    const key = this.fs.caseSensitive ? full : upper(full);
    if (this.taken.has(key)) return null;
    this.taken.add(key);
    const text = readText(full, this.fs)?.replaceAll("\r\n", "\n") ?? null;
    if (text === null || !accept(text)) return null;
    this.read.push({ at, text });
    return text;
  }

  /**
   * The learner's other files: the ones the code read so far names, and the ones they name, in the order they are
   * named; with a whole folder, every other source file in it too. C++ files with a main() of their own are other
   * programs.
   */
  own(wholeFolder: boolean): Own[] {
    const own: Own[] = [];
    const add = (at: Found): void => {
      if (!isOwnSource(at.path)) return;
      const cpp = cppSourceExtensions.includes(extension(at.path).toLowerCase());
      const text = this.take(at, (t) => !cpp || !mainFunction.test(CppSource.blankComments(t)));
      if (text !== null) own.push({ at, text });
    };
    for (let i = 0; i < this.read.length; i++) {
      const { at, text } = this.read[i]!;
      for (const name of references(text)) {
        const found = this.resolve(at, name);
        if (found === null) continue;
        add(found);
        // A header's functions are defined in the source file of its name beside it (renderer.h → renderer.cpp).
        if (headerExtensions.includes(extension(found.path).toLowerCase()))
          for (const e of cppSourceExtensions) {
            const beside = found.path.slice(0, found.path.length - extension(found.path).length) + e;
            const file = this.roots[found.root]!.files.find((f) => equalsIgnoreCase(f, beside));
            if (file !== undefined) add({ root: found.root, path: file });
          }
      }
    }
    if (wholeFolder) for (const path of this.roots[0]!.files) add({ root: 0, path });
    return own;
  }

  /** The file a name in the code means: beside the file that names it, else at that path or by name in the folders. */
  private resolve(from: Found, name: string): Found | null {
    if (endsWithIgnoreCase(name, ".spv")) return this.shaderOf(from, name.slice(0, -4));
    if (!isSource(name)) return null;
    const dir = directoryOf(from.path);
    const beside = joinPath((dir.length > 0 ? dir + "/" : "") + name);
    const files = this.roots[from.root]!.files;
    const here = beside === null ? undefined : files.find((f) => equalsIgnoreCase(f, beside));
    if (here !== undefined && !inLibrary(here)) return { root: from.root, path: here };
    const path = name.replace(/^[./]+/, "");
    for (let i = 0; i < this.roots.length; i++) {
      const found = ProjectReader.find(this.roots[i]!.files, path);
      if (found !== null && !inLibrary(found)) return { root: i, path: found };
    }
    return null;
  }

  /**
   * The shader source behind a SPIR-V file: "shaders/lit.vert.spv" → shaders/lit.vert; "shaders/vert.spv" → the
   * folder's one vertex shader, or the one whose name the SPIR-V name holds ("triangle_vert.spv" → triangle.vert).
   */
  private shaderOf(from: Found, source: string): Found | null {
    if (stages[extension(source).toLowerCase()] !== undefined) return this.resolve(from, source);
    const name = upper(fileName(source));
    const stage = ["vert", "frag", "geom", "tesc", "tese", "comp"].find((s) => name.includes(upper(s)));
    if (stage === undefined) return null;
    const dir = upper(joinPath(directoryOf(source.replace(/^[./]+/, ""))) ?? "");
    for (let i = 0; i < this.roots.length; i++) {
      const candidates = this.roots[i]!.files.filter(
        (f) => !inLibrary(f) && stages[extension(f).toLowerCase()] === stage && (dir === "" || upper(directoryOf(f)) === dir || endsWithIgnoreCase(directoryOf(f), "/" + dir)),
      );
      const named = candidates.filter((f) => name.includes(stem(f)));
      const one = named.length === 1 ? named[0] : candidates.length === 1 ? candidates[0] : undefined;
      if (one !== undefined) return { root: i, path: one };
    }
    return null;
  }
}

/**
 * The learner's files for course files not found by name, by role: first the file of the same name in another
 * spelling (Camera.hpp for camera.h, shader.vert for shader.vs), then a header with the course header's classes
 * (ShaderProgram.h with class Shader for shader_s.h), then a shader of the same stage in the order the code names
 * them (the course's shaders in the order the course's code names them).
 */
function sameRole(unresolved: readonly string[], own: readonly Own[], courseText: (path: string) => string, order: (path: string) => number): Map<string, Own> {
  const result = new Map<string, Own>();
  const used = new Set<Own>();
  const take = (path: string, match: Own | undefined): void => {
    if (match === undefined || result.has(path)) return;
    result.set(path, match);
    used.add(match);
  };
  for (const path of unresolved) {
    const role = roleOf(path);
    if (role !== null) take(path, own.find((o) => !used.has(o) && roleOf(o.at.path) === role && stem(o.at.path) === stem(path)));
  }
  for (const path of unresolved.filter((p) => roleOf(p) === "h")) {
    const classes = [...CppSource.blankComments(courseText(path)).matchAll(/\b(?:class|struct)\s+(\w+)\s*(?::[^{;]*)?\{/g)].map((m) => m[1]!);
    if (classes.length === 0) continue;
    const declares = (text: string): boolean => classes.some((c) => new RegExp(String.raw`\b(?:class|struct)\s+` + c + String.raw`\b\s*(?::[^{;]*)?\{`).test(CppSource.blankComments(text)));
    take(path, own.find((o) => !used.has(o) && roleOf(o.at.path) === "h" && declares(o.text)));
  }
  const shaders = unresolved.filter((p) => !result.has(p) && stages[extension(p).toLowerCase()] !== undefined);
  shaders.sort((a, b) => order(a) - order(b)); // stable
  for (const path of shaders) take(path, own.find((o) => !used.has(o) && roleOf(o.at.path) === roleOf(path)));
  return result;
}

/** Where the course's finished main file first names a file (vulkan-tutorial's shader.vert as vert.spv). */
function courseOrder(text: string): (path: string) => number {
  return (path) => {
    const name = fileName(path);
    const spv = name === "shader.vert" || name === "shader.frag" ? name.slice(7) + ".spv" : name + ".spv";
    const at = [text.indexOf(name), text.indexOf(spv)].filter((i) => i >= 0);
    return at.length === 0 ? Number.MAX_SAFE_INTEGER : Math.min(...at);
  };
}

/** The learner's C++ file with main() or WinMain(), outside library folders. */
function findMain(folder: string, files: readonly string[], fs: FileSystem): string | null {
  const cpp = files.filter((f) => !inLibrary(f) && [".cpp", ".cc", ".cxx"].includes(extension(f).toLowerCase()));
  cpp.sort((a, b) => depth(a) - depth(b)); // OrderBy: stable
  for (const f of cpp) {
    const text = readText(fs.combine(folder, f), fs);
    if (text !== null && mainFunction.test(CppSource.blankComments(text))) return f;
  }
  return null;
}

/** File.ReadAllText (UTF-8, a byte order mark dropped), or null for a missing or too large file. */
function readText(path: string, fs: FileSystem): string | null {
  try {
    const size = fs.fileSize(path);
    return size !== null && size <= ProjectReader.MaxTextSize ? new TextDecoder().decode(fs.readBytes(path)) : null;
  } catch (e) {
    if (!isIoError(e)) throw e;
    return null;
  }
}
