// Small helpers the Vulkan and D3D12 readers share (VulkanReader.*.ts, D3D12Reader.*.ts).

import type { ShaderValue } from "../Shading/ShaderValue.js";

/** LINQ's Skip(skip).Take(take); negative counts are 0. */
export function skipTake<T>(list: readonly T[], skip: number, take: number): T[] {
  const from = Math.max(0, skip);
  return list.slice(from, from + Math.max(0, take));
}

/**
 * A field of a create-info or description by its name, anywhere in it (pColorBlendState → pAttachments →
 * dstColorBlendFactor): its own fields first, then theirs, then its first item's; at most 6 levels down.
 */
export function findField(v: ShaderValue | null | undefined, name: string, depth = 0): ShaderValue | null {
  if (v === null || v === undefined || depth > 6) return null;
  const f = v.fields;
  if (f !== null) {
    const direct = f.get(name);
    if (direct !== undefined) return direct;
    for (const child of f.values()) {
      const found = findField(child, name, depth + 1);
      if (found !== null) return found;
    }
  }
  const items = v.items;
  if (items !== null && items.length > 0) return findField(items[0], name, depth + 1);
  return null;
}

/** A value's numbers in order: its components, its packed bytes, or its items' numbers. */
export function flattenValue(v: ShaderValue, into: number[]): void {
  if (v.v !== null) for (const x of v.v) into.push(x);
  else if (v.packed !== null) for (const x of v.packed) into.push(x);
  else {
    const items = v.items;
    if (items !== null) for (const i of items) flattenValue(i, into);
  }
}
