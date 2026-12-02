import { BlendFactor } from "../Scene/BlendFactor.js";
import { BlendOp } from "../Scene/BlendOp.js";
import { BlendState } from "../Scene/BlendState.js";
import { CompareFunc } from "../Scene/CompareFunc.js";
import { StencilOp } from "../Scene/StencilOp.js";
import { StencilState } from "../Scene/StencilState.js";
import { Compare, Factor, Op, Stencil } from "./PipelineEnums.js";

/**
 * A pipeline's depth, stencil and blend state. `attachments`: blending per colour attachment when it differs between
 * them (D3D12's IndependentBlendEnable, Vulkan's pAttachments array), else null: every attachment blends with `blend`.
 * (A C# record: PipelineState.Fixed.)
 */
export class Fixed {
  constructor(
    readonly depthFunc: CompareFunc,
    readonly depthWrite: boolean,
    readonly stencil: StencilState | null,
    readonly blend: BlendState | null,
    readonly attachments: readonly (BlendState | null)[] | null = null,
  ) {}
}

type Field = (name: string) => string | null;

const sameBlend = (a: BlendState | null, b: BlendState | null): boolean => (a === null ? b === null : a.equals(b));

/** The attachments' blending, or null when they all blend alike. */
function distinct(blends: (BlendState | null)[]): (BlendState | null)[] | null {
  return blends.length > 1 && blends.slice(1).some((b) => !sameBlend(b, blends[0]!)) ? blends : null;
}

/**
 * The depth, stencil and blend state of a Vulkan pipeline or a DirectX 12 pipeline state object, read from the fields
 * the program assigns before creating it (depthStencil.depthCompareOp = …, psoDesc.DepthStencilState.DepthFunc = …).
 */
export const PipelineState = {
  /**
   * Vulkan: VkPipelineDepthStencilStateCreateInfo and VkPipelineColorBlendAttachmentState fields. `attachments`: the
   * fields of each element of pAttachments (attachmentCount of them), when the program sets them element by element.
   */
  vulkan(field: Field, num: (name: string) => number | null, attachments: readonly Field[] | null = null): Fixed {
    const d = field("depthCompareOp");
    const depthFunc = d !== null ? vkCompare(d) : CompareFunc.Less;
    const depthWrite = !/FALSE|^0$/.test(field("depthWriteEnable") ?? "VK_TRUE");
    let stencil: StencilState | null = null;
    if (/TRUE|^1$/.test(field("stencilTestEnable") ?? "")) {
      const c = field("compareOp");
      stencil = new StencilState(
        c !== null ? vkCompare(c) : CompareFunc.Always,
        num("reference") ?? 0,
        num("compareMask") ?? 0xff,
        num("writeMask") ?? 0xff,
        vkStencilOp(field("failOp")),
        vkStencilOp(field("depthFailOp")),
        vkStencilOp(field("passOp")));
    }
    const blend = (f: Field): BlendState | null => (!/TRUE|^1$/.test(f("blendEnable") ?? "") ? null
      : new BlendState(
        vkFactor(f("srcColorBlendFactor"), BlendFactor.One), vkFactor(f("dstColorBlendFactor"), BlendFactor.Zero),
        vkFactor(f("srcAlphaBlendFactor"), BlendFactor.One), vkFactor(f("dstAlphaBlendFactor"), BlendFactor.Zero),
        vkOp(f("colorBlendOp")), vkOp(f("alphaBlendOp"))));
    const perAttachment = attachments !== null && attachments.length > 1 ? distinct(attachments.map(blend)) : null;
    return new Fixed(depthFunc, depthWrite, stencil, attachments !== null && attachments.length > 0 ? blend(attachments[0]!) : blend(field), perAttachment);
  },

  /**
   * DirectX 12: D3D12_DEPTH_STENCIL_DESC and D3D12_RENDER_TARGET_BLEND_DESC fields. With IndependentBlendEnable, `target`
   * gives the fields of BlendState.RenderTarget[i] (otherwise every target blends as RenderTarget[0]).
   */
  d3d12(field: Field, num: (name: string) => number | null, target: ((i: number) => Field) | null = null): Fixed {
    const d = field("DepthFunc");
    const depthFunc = d !== null ? dxCompare(d) : CompareFunc.Less;
    const depthWrite = !(field("DepthWriteMask") ?? "").includes("ZERO");
    let stencil: StencilState | null = null;
    if (/TRUE|true|^1$/.test(field("StencilEnable") ?? "")) {
      const c = field("StencilFunc");
      stencil = new StencilState(
        c !== null ? dxCompare(c) : CompareFunc.Always,
        0,
        num("StencilReadMask") ?? 0xff,
        num("StencilWriteMask") ?? 0xff,
        dxStencilOp(field("StencilFailOp")),
        dxStencilOp(field("StencilDepthFailOp")),
        dxStencilOp(field("StencilPassOp")));
    }
    const blend = (f: Field): BlendState | null => (!/TRUE|true|^1$/.test(f("BlendEnable") ?? "") ? null
      : new BlendState(
        dxFactor(f("SrcBlend"), BlendFactor.One), dxFactor(f("DestBlend"), BlendFactor.Zero),
        dxFactor(f("SrcBlendAlpha"), BlendFactor.One), dxFactor(f("DestBlendAlpha"), BlendFactor.Zero),
        dxOp(f("BlendOp")), dxOp(f("BlendOpAlpha"))));
    if (target !== null) {
      // RenderTarget[0] is the blending of every target, unless IndependentBlendEnable lets each have its own.
      const first = blend(target(0));
      const perTarget = /TRUE|true|^1$/.test(field("IndependentBlendEnable") ?? "")
        ? distinct(Array.from({ length: 8 }, (_, i) => blend(target(i)))) : null;
      return new Fixed(depthFunc, depthWrite, stencil, first, perTarget);
    }
    return new Fixed(depthFunc, depthWrite, stencil, blend(field));
  },
};

function suffix(v: string, prefix: string): string {
  const t = v.trim().replace(/;+$/, "").trim();
  const i = t.indexOf(prefix);
  return i >= 0 ? t.slice(i + prefix.length) : t;
}

// The enums by name (PipelineEnums.ts: the three APIs side by side).
const vkCompare = (v: string): CompareFunc => Compare.of("vk", suffix(v, "VK_COMPARE_OP_"));
const dxCompare = (v: string): CompareFunc => Compare.of("dx", suffix(v, "D3D12_COMPARISON_FUNC_"));
const vkStencilOp = (v: string | null): StencilOp => Stencil.of("vk", suffix(v ?? "", "VK_STENCIL_OP_"));
const dxStencilOp = (v: string | null): StencilOp => Stencil.of("dx", suffix(v ?? "", "D3D12_STENCIL_OP_"));
const vkFactor = (v: string | null, fallback: BlendFactor): BlendFactor => (v === null ? fallback : Factor.of("vk", suffix(v, "VK_BLEND_FACTOR_"), fallback));
const dxFactor = (v: string | null, fallback: BlendFactor): BlendFactor => (v === null ? fallback : Factor.of("dx", suffix(v, "D3D12_BLEND_"), fallback));
const vkOp = (v: string | null): BlendOp => Op.of("vk", suffix(v ?? "", "VK_BLEND_OP_"));
const dxOp = (v: string | null): BlendOp => Op.of("dx", suffix(v ?? "", "D3D12_BLEND_OP_"));
