import { matchesAll } from "../internal/regex.js";
import { CppSource } from "./CppSource.js";

// The readers know learnopengl's Shader, ComputeShader and Model classes themselves (they read the shader files and the
// model's file, and run the setters and Draw), by those names. A learner's own class that does the same job under
// other names – class Program with bind() and setUniform(), class Scene with render() – is that class to the readers:
// found by what its constructor and methods call (glCreateProgram, Assimp's ReadFile, glUseProgram, glUniform*), and
// its name and its methods' names are read as learnopengl's.

/** A class or struct of the program: its methods' bodies by name (overloads too), from inside the class and outside. */
interface ClassInfo {
  methods: Map<string, string[]>;
  /** The parameter lists of its constructors. */
  constructors: string[];
}

const ClassHead = /\b(?:class|struct)\s+(\w+)\s*(?:final\s*)?(?::[^{;]*)?\{/g;
const MethodHead = /(?<![\w.>:~])(~?[A-Za-z_]\w*)\s*\(([^;{}()]*(?:\([^()]*\)[^;{}()]*)*)\)\s*(?:const\s*)?(?:noexcept\s*)?(?:override\s*)?(?::[^{;]*)?\{/g;
const OutsideHead = /(?<![\w.>:])(\w+)\s*::\s*(~?\w+)\s*\(([^;{}()]*(?:\([^()]*\)[^;{}()]*)*)\)\s*(?:const\s*)?(?:noexcept\s*)?(?::[^{;]*)?\{/g;
const Keywords = new Set(["if", "for", "while", "switch", "catch", "return", "sizeof"]);

/** The classes of the program's files (comments blanked): their methods and constructors. */
function classesOf(codes: readonly string[]): Map<string, ClassInfo> {
  const classes = new Map<string, ClassInfo>();
  const info = (name: string): ClassInfo => {
    let c = classes.get(name);
    if (c === undefined) classes.set(name, (c = { methods: new Map(), constructors: [] }));
    return c;
  };
  const add = (cls: string, method: string, params: string, body: string): void => {
    const c = info(cls);
    if (method === cls) c.constructors.push(params);
    const list = c.methods.get(method) ?? [];
    list.push(body);
    c.methods.set(method, list);
  };
  for (const code of codes) {
    for (const m of matchesAll(ClassHead, code)) {
      const open = m.index + m[0].length - 1;
      const close = CppSource.matchBracket(code, open);
      if (close < 0) continue;
      const name = m[1]!;
      info(name);
      // The methods defined in the class body (at its own level: skip each method's body).
      const body = code.slice(open + 1, close);
      let i = 0;
      while (i < body.length) {
        const re = new RegExp(MethodHead.source, "g");
        re.lastIndex = i;
        const h = re.exec(body);
        if (h === null) break;
        const bodyOpen = h.index + h[0].length - 1;
        const bodyClose = CppSource.matchBracket(body, bodyOpen);
        if (bodyClose < 0) break;
        if (!Keywords.has(h[1]!)) add(name, h[1]!, h[2]!, body.slice(bodyOpen + 1, bodyClose));
        i = bodyClose + 1;
      }
    }
    for (const m of matchesAll(OutsideHead, code)) {
      const open = m.index + m[0].length - 1;
      const close = CppSource.matchBracket(code, open);
      if (close >= 0) add(m[1]!, m[2]!, m[3]!, code.slice(open + 1, close));
    }
  }
  return classes;
}

/** A method's code with the code of the class's other methods it calls (helpers: checkCompileErrors, loadModel). */
function expanded(c: ClassInfo, method: string, seen = new Set<string>()): string {
  if (seen.has(method)) return "";
  seen.add(method);
  let text = (c.methods.get(method) ?? []).join("\n");
  for (const m of matchesAll(/(?<![\w.>:])([A-Za-z_]\w*)\s*\(/g, text))
    if (m[1] !== method && c.methods.has(m[1]!)) text += "\n" + expanded(c, m[1]!, seen);
  return text;
}

/** The Shader class's setter that a method is, by the uniform call it makes (null: none of them). */
function shaderMethod(code: string): string | null {
  if (/\bglUseProgram\s*\(/.test(code)) return "use";
  const rules: [RegExp, string][] = [
    [/\bglUniformMatrix4fv\s*\(/, "setMat4"],
    [/\bglUniformMatrix3fv\s*\(/, "setMat3"],
    [/\bglUniformMatrix2fv\s*\(/, "setMat2"],
    [/\bglUniform4fv?\s*\(/, "setVec4"],
    [/\bglUniform3fv?\s*\(/, "setVec3"],
    [/\bglUniform2fv?\s*\(/, "setVec2"],
    [/\bglUniform1f\s*\(/, "setFloat"],
    [/\bglUniform1i\s*\(/, "setInt"],
  ];
  for (const [re, name] of rules) if (re.test(code)) return name;
  return null;
}

/** The learner's own names for learnopengl's classes and their methods. */
export interface ClassAliasMap {
  /** The learner's class → learnopengl's (Program → Shader). */
  classes: Map<string, string>;
  /** Per learner's class: its method → learnopengl's (bind → use). */
  methods: Map<string, Map<string, string>>;
}

const StringParam = /^\s*(?:const\s+)?(?:(?:const\s+)?(?:char|GLchar)\s*(?:const\s*)?\*|(?:std\s*::\s*)?(?:string|filesystem\s*::\s*path)\s*(?:const\s*)?&?)\s*\w*\s*(?:=[^,]*)?$/;

/** The program's classes that are learnopengl's Shader, ComputeShader or Model under names of the learner's own. */
export function classAliases(codes: readonly string[]): ClassAliasMap {
  const classes = classesOf(codes);
  const result: ClassAliasMap = { classes: new Map(), methods: new Map() };
  const known = ["Shader", "ComputeShader", "Model"];
  for (const [name, c] of classes) {
    if (known.includes(name) || c.constructors.length === 0) continue;
    const ctor = expanded(c, name);
    // Paths of files: the constructor's first parameters are strings (Shader("a.vs", "a.fs"), Model("planet.obj")).
    const paths = (params: string): number => {
      const list = CppSource.splitArgs(params);
      let n = 0;
      while (n < list.length && StringParam.test(list[n]!)) n++;
      return n;
    };
    const most = Math.max(...c.constructors.map(paths));
    let as: string | null = null;
    if (/\bglCreateProgram\s*\(/.test(ctor) && most >= 1)
      as = /\bGL_COMPUTE_SHADER\b/.test(ctor) ? "ComputeShader" : most >= 2 ? "Shader" : null;
    else if (/\b(?:ReadFile|aiImportFile)\s*\(/.test(ctor) && most >= 1) as = "Model";
    if (as === null || classes.has(as)) continue;
    result.classes.set(name, as);
    const methods = new Map<string, string>();
    if (as !== "Model")
      for (const method of c.methods.keys()) {
        if (method === name || method.startsWith("~")) continue;
        const canonical = shaderMethod(expanded(c, method));
        if (canonical !== null && canonical !== method) methods.set(method, canonical);
      }
    result.methods.set(name, methods);
  }
  return result;
}

/**
 * The program text with the learner's names for learnopengl's classes read as learnopengl's: the methods called on
 * an object of such a class (shader.bind() → shader.use()), then the class's name itself (Program → Shader).
 */
export function withClassAliases(text: string, aliases: ClassAliasMap): string {
  if (aliases.classes.size === 0) return text;
  const src = new CppSource("main", text);
  const edits: [start: number, end: number, to: string][] = [];
  for (const m of matchesAll(/(?<![\w.>])([A-Za-z_]\w*(?:\s*(?:\.|->)\s*[A-Za-z_]\w*|\[[^\[\]]*\])*)\s*(?:\.|->)\s*([A-Za-z_]\w*)(\s*\()/g, src.code)) {
    const last = /(\w+)\s*(?:\[[^\]]*\])?\s*$/.exec(m[1]!)?.[1] ?? "";
    const type = src.declaredType(last) ?? "";
    for (const [cls, methods] of aliases.methods) {
      const to = methods.get(m[2]!);
      if (to === undefined || !new RegExp(`\\b${cls}\\b`).test(type)) continue;
      const start = m.index + m[0].length - m[3]!.length - m[2]!.length;
      edits.push([start, start + m[2]!.length, to]);
      break;
    }
  }
  let out = text;
  for (const [start, end, to] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, start) + to + out.slice(end);
  for (const [cls, as] of aliases.classes) out = out.replace(new RegExp(`\\b${cls}\\b`, "g"), as);
  return out;
}
