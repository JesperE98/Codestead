import { matchesAll } from "../internal/regex.js";
import { CppSource } from "./CppSource.js";

// The readers run free functions of the program (drawTri(tri), with the struct by reference) – the course writes its
// own structures that way (scene-graph's updateSelfAndChild(Entity& entity, …)) – not methods called on an object
// (tri.draw()). A learner's own class with methods, in main.cpp or declared in tri.h and defined in tri.cpp
// (void Tri::draw() { … }), is read the course's way: its fields as a struct, its methods as free functions that take
// the object.
//
//   struct Tri { unsigned vao; void draw() { glBindVertexArray(vao); … } };   Tri tri(VAO); tri.draw();
// is read as
//   struct Tri { unsigned vao; };   Tri tri; Tri__Tri(tri, VAO); Tri__draw(tri);
//   void Tri__draw(Tri& self) { glBindVertexArray(self.vao); … }
//
// learnopengl's classes, which the readers know themselves (Shader, Model, Mesh, Camera …), and the class a Vulkan or
// Direct3D 12 program is written as (its window, device and frame loop) stay as they are, and so does a class whose
// methods nothing calls on an object.

/** Classes the readers run themselves, by name. */
export const NativeClasses = new Set(["Shader", "ComputeShader", "Model", "Mesh", "Camera", "Animator", "Animation", "Bone"]);
/** The application's own class: it makes the window or the device (HelloTriangleApplication, D3D12App). */
const AppClass = /\b(?:glfwCreateWindow|vkCreateInstance|D3D12CreateDevice|CreateWindowExW?|CreateWindowW?)\s*\(|\bglfwWindowShouldClose\b/;

const ClassHead = /\b(?:class|struct)\s+(\w+)\s*(?:final\s*)?(?::[^{;]*)?\{/g;
const Params = String.raw`([^;{}()]*(?:\([^()]*\)[^;{}()]*)*)`;
const MethodHead = new RegExp(String.raw`(?<![\w.>:~])(~?[A-Za-z_]\w*)\s*\(${Params}\)\s*(?:const\s*)?(?:noexcept\s*)?(?:override\s*)?(?::(?!:)([^{;]*))?\{`, "g");
const OutsideHead = new RegExp(String.raw`(?<![\w.>:])(\w+)\s*::\s*(~?\w+)\s*\(${Params}\)\s*(?:const\s*)?(?:noexcept\s*)?(?::(?!:)([^{;]*))?\{`, "g");
const MemberCall = /(?<![\w.>])([A-Za-z_]\w*(?:\s*(?:\.|->)\s*[A-Za-z_]\w*|\[[^\[\]]*\])*)\s*(\.|->)\s*([A-Za-z_]\w*)\s*\(/g;
const Keywords = new Set(["if", "for", "while", "switch", "catch", "return", "sizeof", "else", "do", "new", "delete", "case", "goto", "throw"]);
const StringLiteral = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g;

interface Method {
  name: string;
  /** The return type ("void", "glm::mat4"); "" for a constructor. */
  ret: string;
  params: string;
  body: string;
  /** A constructor's member initializers (": vao(v), count(3)"), or "". */
  inits: string;
}

interface ClassDef {
  name: string;
  methods: Method[];
  fields: Set<string>;
  /** Text ranges of method definitions and declarations, which leave the class (and the files outside it). */
  removals: [start: number, end: number][];
  /** The class's own syntax the readers do not read: the word class (read as struct) and access specifiers. */
  syntax: [start: number, end: number, to: string][];
}

/** Where a declaration starts: after the previous statement, brace, access specifier or preprocessor line. */
function declarationStart(code: string, nameAt: number): number {
  let i = nameAt - 1;
  while (i >= 0 && !";{}".includes(code[i]!) && !(code[i] === ":" && code[i - 1] !== ":" && code[i + 1] !== ":")) i--;
  let start = i + 1;
  // Preprocessor lines (#include "tri.h") and blank space before the declaration are not part of it.
  for (;;) {
    const m = /^\s*#[^\n]*\n/.exec(code.slice(start, nameAt));
    if (m === null) break;
    start += m[0].length;
  }
  while (start < nameAt && /\s/.test(code[start]!)) start++;
  return start;
}

const returnType = (code: string, start: number, nameAt: number): string =>
  code.slice(start, nameAt).replace(/\b(?:virtual|static|inline|explicit|constexpr)\b/g, "").replace(/\s+/g, " ").trim();

function classesIn(code: string): Map<string, ClassDef> {
  const classes = new Map<string, ClassDef>();
  for (const m of matchesAll(ClassHead, code)) {
    const name = m[1]!;
    const open = m.index + m[0].length - 1;
    const close = CppSource.matchBracket(code, open);
    if (close < 0) continue;
    const def: ClassDef = classes.get(name) ?? { name, methods: [], fields: new Set(), removals: [], syntax: [] };
    classes.set(name, def);
    if (m[0].startsWith("class")) def.syntax.push([m.index, m.index + 5, "struct"]);
    for (const a of matchesAll(/(?:public|private|protected)s*:(?!:)/g, code.slice(open + 1, close)))
      def.syntax.push([open + 1 + a.index, open + 1 + a.index + a[0].length, ""]);
    let fieldsText = "";
    let i = open + 1;
    while (i < close) {
      const re = new RegExp(MethodHead.source, "g");
      re.lastIndex = i;
      const h = re.exec(code);
      if (h === null || h.index >= close) {
        fieldsText += code.slice(i, close);
        break;
      }
      const bodyOpen = h.index + h[0].length - 1;
      const bodyClose = CppSource.matchBracket(code, bodyOpen);
      if (bodyClose < 0 || bodyClose > close) break;
      const start = declarationStart(code, h.index);
      // Not a method: a field's initializer (std::vector<int> v = std::vector<int>{ … }), a nested type.
      if (Keywords.has(h[1]!) || /=/.test(code.slice(start, h.index)) || /\b(?:class|struct|enum|union)\b/.test(code.slice(start, h.index))) {
        fieldsText += code.slice(i, bodyClose + 1);
        i = bodyClose + 1;
        continue;
      }
      fieldsText += code.slice(i, start);
      const method = h[1]!;
      const ret = method === name || method.startsWith("~") ? "" : returnType(code, start, h.index);
      def.methods.push({ name: method, ret, params: h[2]!.trim(), body: code.slice(bodyOpen + 1, bodyClose), inits: (h[3] ?? "").trim() });
      let end = bodyClose + 1;
      if (code[end] === ";") end++;
      def.removals.push([start, end]);
      i = end;
    }
    // The fields: each declaration's names (Type a = 1, b; Type c[4];). Method declarations (void draw();) leave.
    let at = 0;
    for (const statement of fieldsText.split(";")) {
      const s = statement.replace(/\b(?:public|private|protected)\s*:/g, " ").trim();
      at += statement.length + 1;
      if (s.length === 0 || /^(?:using|typedef|friend|enum|static_assert|template)\b/.test(s)) continue;
      if (/^[^=(]*\b~?\w+\s*\([^)]*\)\s*(?:const\s*)?(?:override\s*)?(?:=\s*(?:0|default|delete)\s*)?$/.test(s)) continue;
      for (const part of CppSource.splitArgs(s.replace(/\s*=\s*[^,]*/g, ""))) {
        const id = /([A-Za-z_]\w*)\s*(?:\[[^\]]*\])*\s*(?:\{[^}]*\})?\s*$/.exec(part.trim())?.[1];
        if (id !== undefined) def.fields.add(id);
      }
    }
    void at;
    for (const d of matchesAll(/[^;{}]*?\b(~?[A-Za-z_]\w*)\s*\([^;{}()]*(?:\([^()]*\)[^;{}()]*)*\)\s*(?:const\s*)?(?:override\s*)?(?:=\s*(?:0|default|delete)\s*)?;/g, code.slice(open + 1, close))) {
      const text = d[0];
      if (/=(?!\s*(?:0|default|delete)\s*;)/.test(text) || Keywords.has(d[1]!)) continue;
      const startInBody = open + 1 + d.index;
      // Only a declaration at the class's own level (not inside a method body, which is removed anyway).
      if (def.removals.some(([s, e]) => startInBody >= s && startInBody < e)) continue;
      const nameAt = open + 1 + d.index + text.search(new RegExp(`\\b${d[1]!.replace("~", "~?")}\\s*\\(`));
      def.removals.push([declarationStart(code, nameAt), open + 1 + d.index + text.length]);
    }
  }
  for (const m of matchesAll(OutsideHead, code)) {
    const def = classes.get(m[1]!);
    if (def === undefined) continue;
    const open = m.index + m[0].length - 1;
    const close = CppSource.matchBracket(code, open);
    if (close < 0) continue;
    const method = m[2]!;
    const start = declarationStart(code, m.index);
    const ret = method === def.name || method.startsWith("~") ? "" : returnType(code, start, m.index);
    def.methods.push({ name: method, ret, params: m[3]!.trim(), body: code.slice(open + 1, close), inits: (m[4] ?? "").trim() });
    def.removals.push([start, close + 1]);
  }
  return classes;
}

/** Applies a replacement to the code outside string and character literals. */
function outsideStrings(code: string, replace: (part: string) => string): string {
  let out = "";
  let last = 0;
  for (const m of matchesAll(StringLiteral, code)) {
    out += replace(code.slice(last, m.index)) + m[0];
    last = m.index + m[0].length;
  }
  return out + replace(code.slice(last));
}

/** A method's body as a free function's: the object's fields and methods through self. */
function freeBody(def: ClassDef, method: Method): string {
  const params = new Set(CppSource.splitArgs(method.params).map((p) => /(\w+)\s*(?:\[[^\]]*\])?\s*(?:=[^,]*)?$/.exec(p.trim())?.[1] ?? ""));
  const locals = new Set<string>();
  for (const l of matchesAll(/\b([\w:<>]+)[\s*&]+([A-Za-z_]\w*)\s*(?=[=;(\[{,):])/g, method.body))
    if (!Keywords.has(l[1]!) && !/^(?:return|else)$/.test(l[1]!)) locals.add(l[2]!);
  const names = new Set(def.methods.map((m) => m.name));
  return outsideStrings(method.body, (part) =>
    part
      .replace(/\bthis\s*->\s*/g, "self.")
      .replace(/\(\s*\*\s*this\s*\)/g, "self")
      .replace(/\*\s*this\b/g, "self")
      // The class's own methods: n(…) → C__n(self, …).
      .replace(/(?<![\w.>:])([A-Za-z_]\w*)\s*\(\s*(\))?/g, (whole, n: string, closed: string | undefined) =>
        names.has(n) && n !== def.name && !locals.has(n) ? `${def.name}__${n}(self${closed !== undefined ? ")" : ", "}` : whole)
      // Fields: vao → self.vao (not after . -> ::, not a local or a parameter).
      .replace(/(?<![\w.>:])([A-Za-z_]\w*)\b(?!\s*::)/g, (whole, n: string) =>
        def.fields.has(n) && !params.has(n) && !locals.has(n) ? `self.${n}` : whole),
  );
}

/** Calls of the chosen classes' methods in a piece of code: obj.draw(x) → Tri__draw(obj, x), p->draw() → Tri__draw(*p). */
function callEdits(code: string, offset: number, typeOf: (target: string) => ClassDef | null): [number, number, string][] {
  const edits: [number, number, string][] = [];
  for (const m of matchesAll(MemberCall, code)) {
    const def = typeOf(m[1]!);
    if (def === null || !def.methods.some((x) => x.name === m[3] && x.name !== def.name)) continue;
    const open = m.index + m[0].length - 1;
    const close = CppSource.matchBracket(code, open);
    if (close < 0) continue;
    const target = m[1]!.trim();
    const object = m[2] === "->" ? `*${target}` : target;
    const empty = code.slice(open + 1, close).trim().length === 0;
    edits.push([offset + m.index, offset + open + 1, `${def.name}__${m[3]}(${object}${empty ? "" : ", "}`]);
  }
  return edits;
}

/** Applies edits from the end; an edit inside another one's range is dropped (a call inside a removed method). */
function applyEdits(text: string, edits: [number, number, string][]): string {
  const kept = edits.filter((e) => !edits.some((o) => o !== e && o[0] <= e[0] && e[1] <= o[1] && (o[0] < e[0] || e[1] < o[1])));
  let out = text;
  for (const [start, end, to] of kept.sort((a, b) => b[0] - a[0])) out = out.slice(0, start) + to + out.slice(end);
  return out;
}

/** The program's text with its own classes' methods as free functions taking the object (see the file's comment). */
export function withMemberFunctions(text: string): string {
  const src = new CppSource("main", text);
  const code = src.code;
  const classes = classesIn(code);
  const chosen = new Map<string, ClassDef>();
  for (const [name, def] of classes)
    if (!NativeClasses.has(name) && def.methods.length > 0 && !def.methods.some((m) => AppClass.test(m.body))) chosen.set(name, def);
  if (chosen.size === 0) return text;
  const typeOf = (target: string): ClassDef | null => {
    const last = /(\w+)\s*(?:\[[^\]]*\])?\s*$/.exec(target)?.[1] ?? "";
    if (last === "self") return null;
    const type = src.declaredType(last) ?? "";
    for (const [name, def] of chosen) if (new RegExp(`\\b${name}\\b`).test(type)) return def;
    return null;
  };
  const edits = callEdits(code, 0, typeOf);
  const used = new Set(edits.map((e) => e[2].slice(0, e[2].indexOf("__"))));
  // Declarations that run a constructor: Tri tri(VAO); → Tri tri; Tri__Tri(tri, VAO);
  for (const [name, def] of chosen) {
    const ctors = def.methods.filter((m) => m.name === name);
    if (ctors.length === 0) continue;
    for (const d of matchesAll(new RegExp(`(?<![\\w:<])${name}\\s+([A-Za-z_]\\w*)\\s*(\\(|;)`, "g"), code)) {
      if (def.removals.some(([s, e]) => d.index >= s && d.index < e)) continue;
      if (d[2] === ";") {
        if (!ctors.some((c) => c.params === "" || c.params === "void")) continue;
        edits.push([d.index + d[0].length - 1, d.index + d[0].length, `; ${name}__${name}(${d[1]});`]);
      } else {
        const open = d.index + d[0].length - 1;
        const close = CppSource.matchBracket(code, open);
        if (close < 0 || !/^\s*;/.test(code.slice(close + 1))) continue;
        const args = code.slice(open + 1, close).trim();
        edits.push([open, close + 1, `; ${name}__${name}(${d[1]}${args.length > 0 ? ", " + args : ""})`]);
      }
      used.add(name);
    }
  }
  if (used.size === 0) return text;
  const functions: string[] = [];
  for (const name of used) {
    const def = chosen.get(name)!;
    for (const [s, e] of def.removals) edits.push([s, e, ""]);
    edits.push(...def.syntax);
    for (const m of def.methods) {
      if (m.name.startsWith("~")) continue;
      const self = `${name}& self${m.params.length > 0 && m.params !== "void" ? ", " + m.params : ""}`;
      let body = freeBody(def, m);
      if (m.name === name && m.inits.length > 0)
        body = CppSource.splitArgs(m.inits).map((init) => {
          const f = /^(\w+)\s*[({]([\s\S]*)[)}]$/.exec(init.trim());
          return f === null ? "" : ` self.${f[1]} = ${f[2]};`;
        }).join("") + body;
      functions.push(`${m.name === name ? "void" : m.ret} ${name}__${m.name}(${self}) {${body}}`);
    }
  }
  // Calls inside the methods themselves (self.child.draw(), other->draw()): their types are the original text's.
  const fnText = functions.join("\n\n");
  const inner = applyEdits(fnText, callEdits(fnText, 0, typeOf));
  return applyEdits(text, edits) + "\n// ---- the program's own classes' methods ----\n" + inner + "\n";
}
