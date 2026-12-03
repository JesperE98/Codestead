// The learner's own classes in the simulated GPU: learnopengl's Shader and Model under names of the learner's own
// (found by what they do), and classes of the learner's own whose methods draw – in main.cpp or declared in a header
// and defined in a .cpp file. Each case rewrites the course's finished program the way a learner might have written
// it and expects the same picture as the course's own program, and the chapter's last task's check to pass.
import { Simulator } from "@codestead/gp-gpu";
import { describe, expect } from "vitest";
import { CheckContext, GpCourse, TaskChecks } from "../src/index.js";
import { itNeeds } from "./Repo.js";

type Files = Map<string, string>;

function sub(files: Files, file: string, find: RegExp | string, to: string): void {
  const text = files.get(file);
  if (text === undefined) throw new Error(`${file} is not in the project`);
  const changed = typeof find === "string" ? text.replace(find, to) : text.replace(find, to);
  if (changed === text) throw new Error(`the rewrite of ${file} changes nothing: ${String(find)}`);
  files.set(file, changed);
}

/** The hello-triangle rectangle's draw call in the render loop. */
const RectangleDraw = /glBindVertexArray\(VAO\); \/\/ seeing[^\n]*\n\s*glDrawElements\(GL_TRIANGLES, 6, GL_UNSIGNED_INT, 0\);/;

interface Case {
  chapter: string;
  what: string;
  rewrite: (files: Files) => void;
}

const cases: Case[] = [
  {
    chapter: "textures", what: "Shader-klassen heter Program och metoderna bind, seti och setf",
    rewrite: (f) => {
      for (const k of ["main.cpp", "shader_s.h"]) {
        sub(f, k, /\bShader\b/g, "Program");
        sub(f, k, /\buse\(/g, "bind(");
        sub(f, k, /\bsetInt\(/g, "seti(");
        sub(f, k, /\bsetFloat\(/g, "setf(");
      }
    },
  },
  {
    chapter: "model", what: "Model-klassen heter Planet och ritas med render()",
    rewrite: (f) => {
      for (const k of ["main.cpp", "model.h"]) sub(f, k, /\bModel\b/g, "Planet");
      sub(f, "model.h", "void Draw(Shader &shader)", "void render(Shader &shader)");
      sub(f, "main.cpp", "ourModel.Draw(", "ourModel.render(");
    },
  },
  {
    chapter: "hello-triangle", what: "en egen struct med en ritmetod i main.cpp",
    rewrite: (f) => {
      sub(f, "main.cpp", "int main()", "struct Tri {\n    unsigned int vao = 0;\n    void draw() {\n        glBindVertexArray(vao);\n        glDrawElements(GL_TRIANGLES, 6, GL_UNSIGNED_INT, 0);\n    }\n};\n\nint main()");
      sub(f, "main.cpp", RectangleDraw, "Tri tri; tri.vao = VAO; tri.draw();");
    },
  },
  {
    chapter: "hello-triangle", what: "en egen klass i tri.h och tri.cpp, med konstruktor och en hjälpmetod",
    rewrite: (f) => {
      f.set("tri.h", "#pragma once\n\nclass Tri {\npublic:\n    Tri(unsigned int vertexArray);\n    void draw() const;\nprivate:\n    void bind() const;\n    unsigned int vao;\n    int count = 6;\n};\n");
      f.set("tri.cpp", "#include <glad/glad.h>\n#include \"tri.h\"\n\nTri::Tri(unsigned int vertexArray) : vao(vertexArray) {}\n\nvoid Tri::bind() const {\n    glBindVertexArray(this->vao);\n}\n\nvoid Tri::draw() const {\n    bind();\n    glDrawElements(GL_TRIANGLES, count, GL_UNSIGNED_INT, 0);\n}\n");
      sub(f, "main.cpp", "#include <iostream>", "#include <iostream>\n#include \"tri.h\"");
      sub(f, "main.cpp", RectangleDraw, "Tri tri(VAO);\n        tri.draw();");
    },
  },
  {
    chapter: "hello-triangle", what: "en egen klass som ritas genom en pekare",
    rewrite: (f) => {
      sub(f, "main.cpp", "int main()", "struct Tri {\n    unsigned int vao = 0;\n    void draw() {\n        glBindVertexArray(vao);\n        glDrawElements(GL_TRIANGLES, 6, GL_UNSIGNED_INT, 0);\n    }\n};\n\nint main()");
      sub(f, "main.cpp", RectangleDraw, "Tri tri; tri.vao = VAO; Tri* p = &tri; p->draw();");
    },
  },
];

describe("OwnClassesTests", () => {
  for (const k of cases)
    itNeeds(["opengl"], `egna klasser körs i simulatorn: ${k.what} (opengl, ${k.chapter})`, () => {
      const course = GpCourse.solutionProject(k.chapter, "opengl");
      const own = course.clone();
      k.rewrite(own.files);
      const a = new CheckContext("opengl", own, Simulator.build(own, "opengl"));
      const b = new CheckContext("opengl", course, Simulator.build(course, "opengl"));
      expect(a.built, a.build.diagnostics.map((d) => d.toString()).join("\n")).toBe(true);
      for (const time of [1.0, 2.0]) {
        const fa = a.frameAt(time);
        const fb = b.frameAt(time);
        expect(fa !== null && fb !== null, `frames at ${time} s`).toBe(true);
        let differ = 0;
        for (let i = 0; i < fa!.pixels.length; i += 4)
          if ([0, 1, 2].some((ch) => Math.abs(fa!.pixels[i + ch]! - fb!.pixels[i + ch]!) > 8)) differ++;
        expect(differ / (fa!.pixels.length / 4), `the picture at ${time} s differs from the course's`).toBeLessThan(0.01);
      }
      const tasks = GpCourse.tasks(k.chapter, "opengl");
      const last = tasks[tasks.length - 1]!;
      expect(TaskChecks.for(k.chapter, last.id)!(a), `${k.chapter}/${last.id}`).toBe(true);
    });
});
