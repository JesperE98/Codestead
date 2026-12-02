// The fixed-function states' enums as each graphics API writes them: one row per value, the OpenGL, Vulkan and D3D12
// names side by side (Vulkan and D3D12 without their prefix, e.g. VK_COMPARE_OP_), so the three readers map them the
// same way (GlReader.Advanced.ts, PipelineState.ts). null: the API has no such value.

import { BlendFactor } from "../Scene/BlendFactor.js";
import { BlendOp } from "../Scene/BlendOp.js";
import { CompareFunc } from "../Scene/CompareFunc.js";
import { StencilOp } from "../Scene/StencilOp.js";

export type GraphicsApi = "gl" | "vk" | "dx";

type Row<T> = readonly [value: T, gl: string | null, vk: string | null, dx: string | null];

/** An enum's names in the three APIs, and its value for a name nobody wrote (the API's default). */
export class PipelineEnum<T> {
  private readonly byApi: Record<GraphicsApi, ReadonlyMap<string, T>>;

  constructor(
    readonly fallback: T,
    rows: readonly Row<T>[],
  ) {
    const column = (i: 1 | 2 | 3) => new Map(rows.flatMap((r) => (r[i] === null ? [] : [[r[i], r[0]] as const])));
    this.byApi = { gl: column(1), vk: column(2), dx: column(3) };
  }

  /** The value of a name (as written, without the Vulkan/D3D12 prefix), or the fallback. */
  of(api: GraphicsApi, name: string, fallback: T = this.fallback): T {
    return this.byApi[api].get(name) ?? fallback;
  }
}

export const Compare = new PipelineEnum<CompareFunc>(CompareFunc.Always, [
  [CompareFunc.Never, "GL_NEVER", "NEVER", "NEVER"],
  [CompareFunc.Less, "GL_LESS", "LESS", "LESS"],
  [CompareFunc.Equal, "GL_EQUAL", "EQUAL", "EQUAL"],
  [CompareFunc.LessEqual, "GL_LEQUAL", "LESS_OR_EQUAL", "LESS_EQUAL"],
  [CompareFunc.Greater, "GL_GREATER", "GREATER", "GREATER"],
  [CompareFunc.NotEqual, "GL_NOTEQUAL", "NOT_EQUAL", "NOT_EQUAL"],
  [CompareFunc.GreaterEqual, "GL_GEQUAL", "GREATER_OR_EQUAL", "GREATER_EQUAL"],
]);

export const Stencil = new PipelineEnum<StencilOp>(StencilOp.Keep, [
  [StencilOp.Zero, "GL_ZERO", "ZERO", "ZERO"],
  [StencilOp.Replace, "GL_REPLACE", "REPLACE", "REPLACE"],
  [StencilOp.Increment, "GL_INCR", "INCREMENT_AND_CLAMP", "INCR_SAT"],
  [StencilOp.IncrementWrap, "GL_INCR_WRAP", "INCREMENT_AND_WRAP", "INCR"],
  [StencilOp.Decrement, "GL_DECR", "DECREMENT_AND_CLAMP", "DECR_SAT"],
  [StencilOp.DecrementWrap, "GL_DECR_WRAP", "DECREMENT_AND_WRAP", "DECR"],
  [StencilOp.Invert, "GL_INVERT", "INVERT", "INVERT"],
]);

export const Factor = new PipelineEnum<BlendFactor>(BlendFactor.One, [
  [BlendFactor.Zero, "GL_ZERO", "ZERO", "ZERO"],
  [BlendFactor.One, "GL_ONE", "ONE", "ONE"],
  [BlendFactor.SrcColor, "GL_SRC_COLOR", "SRC_COLOR", "SRC_COLOR"],
  [BlendFactor.OneMinusSrcColor, "GL_ONE_MINUS_SRC_COLOR", "ONE_MINUS_SRC_COLOR", "INV_SRC_COLOR"],
  [BlendFactor.DstColor, "GL_DST_COLOR", "DST_COLOR", "DEST_COLOR"],
  [BlendFactor.OneMinusDstColor, "GL_ONE_MINUS_DST_COLOR", "ONE_MINUS_DST_COLOR", "INV_DEST_COLOR"],
  [BlendFactor.SrcAlpha, "GL_SRC_ALPHA", "SRC_ALPHA", "SRC_ALPHA"],
  [BlendFactor.OneMinusSrcAlpha, "GL_ONE_MINUS_SRC_ALPHA", "ONE_MINUS_SRC_ALPHA", "INV_SRC_ALPHA"],
  [BlendFactor.DstAlpha, "GL_DST_ALPHA", "DST_ALPHA", "DEST_ALPHA"],
  [BlendFactor.OneMinusDstAlpha, "GL_ONE_MINUS_DST_ALPHA", "ONE_MINUS_DST_ALPHA", "INV_DEST_ALPHA"],
  [BlendFactor.ConstantColor, "GL_CONSTANT_COLOR", "CONSTANT_COLOR", "BLEND_FACTOR"],
  [BlendFactor.OneMinusConstantColor, "GL_ONE_MINUS_CONSTANT_COLOR", "ONE_MINUS_CONSTANT_COLOR", "INV_BLEND_FACTOR"],
  [BlendFactor.ConstantAlpha, "GL_CONSTANT_ALPHA", "CONSTANT_ALPHA", null],
  [BlendFactor.OneMinusConstantAlpha, "GL_ONE_MINUS_CONSTANT_ALPHA", "ONE_MINUS_CONSTANT_ALPHA", null],
]);

export const Op = new PipelineEnum<BlendOp>(BlendOp.Add, [
  [BlendOp.Add, "GL_FUNC_ADD", "ADD", "ADD"],
  [BlendOp.Subtract, "GL_FUNC_SUBTRACT", "SUBTRACT", "SUBTRACT"],
  [BlendOp.ReverseSubtract, "GL_FUNC_REVERSE_SUBTRACT", "REVERSE_SUBTRACT", "REV_SUBTRACT"],
  [BlendOp.Min, "GL_MIN", "MIN", "MIN"],
  [BlendOp.Max, "GL_MAX", "MAX", "MAX"],
]);
