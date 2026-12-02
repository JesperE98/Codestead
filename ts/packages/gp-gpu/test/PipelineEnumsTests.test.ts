import { describe, expect, it } from "vitest";
import { Compare, Factor, Op, Stencil } from "../src/Readers/PipelineEnums.js";
import { BlendFactor } from "../src/Scene/BlendFactor.js";
import { BlendOp } from "../src/Scene/BlendOp.js";
import { CompareFunc } from "../src/Scene/CompareFunc.js";
import { StencilOp } from "../src/Scene/StencilOp.js";

describe("PipelineEnumsTests", () => {
  it("samma värde i OpenGL, Vulkan och D3D12 under var sitt namn", () => {
    expect([Compare.of("gl", "GL_LEQUAL"), Compare.of("vk", "LESS_OR_EQUAL"), Compare.of("dx", "LESS_EQUAL")]).toEqual(Array(3).fill(CompareFunc.LessEqual));
    expect([Stencil.of("gl", "GL_INCR"), Stencil.of("vk", "INCREMENT_AND_CLAMP"), Stencil.of("dx", "INCR_SAT")]).toEqual(Array(3).fill(StencilOp.Increment));
    expect([Stencil.of("gl", "GL_INCR_WRAP"), Stencil.of("vk", "INCREMENT_AND_WRAP"), Stencil.of("dx", "INCR")]).toEqual(Array(3).fill(StencilOp.IncrementWrap));
    expect([Factor.of("gl", "GL_ONE_MINUS_SRC_ALPHA"), Factor.of("vk", "ONE_MINUS_SRC_ALPHA"), Factor.of("dx", "INV_SRC_ALPHA")]).toEqual(
      Array(3).fill(BlendFactor.OneMinusSrcAlpha),
    );
    expect([Op.of("gl", "GL_FUNC_REVERSE_SUBTRACT"), Op.of("vk", "REVERSE_SUBTRACT"), Op.of("dx", "REV_SUBTRACT")]).toEqual(Array(3).fill(BlendOp.ReverseSubtract));
  });

  it("ett okänt namn ger API:ets standard, eller den som anroparen ger", () => {
    expect(Compare.of("gl", "GL_SOMETHING")).toBe(CompareFunc.Always);
    expect(Stencil.of("vk", "")).toBe(StencilOp.Keep);
    expect(Op.of("dx", "toString")).toBe(BlendOp.Add);
    expect(Factor.of("dx", "CONSTANT_ALPHA", BlendFactor.Zero)).toBe(BlendFactor.Zero); // D3D12 has none
    expect(Factor.of("vk", "constructor")).toBe(BlendFactor.One);
  });
});
