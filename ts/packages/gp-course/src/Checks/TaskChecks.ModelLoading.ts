import { given, type CheckContext, type Rgba } from "../CheckContext.js";
import { type ChapterChecks } from "./TaskChecks.PerApi.js";

// Model Loading: most steps build the mesh and model code without changing the picture (learnopengl's Mesh and Model
// chapters draw nothing new until the model is drawn), so they are checked in the code; the model itself and the
// lighting exercise are checked in the picture. Task ids differ a little per API (vulkan-tutorial has no Mesh class).

/**
 * The planet's north pole (white ice) at the top of the model: (400, 186) of the 800×600 window. Both poles of
 * planet_diffuse.png are white, so this says the planet is drawn, not which way up its texture is (textureUpright).
 */
export function poleIsIce(c: CheckContext): boolean {
  return given(c.pixel(0.5, 0.31), (p) => p[0] > 0.75 && p[1] > 0.75 && p[2] > 0.75);
}

/**
 * The texture is upright: the sea right below the pole, (380, 215), and the small round sea to its right, (437, 220),
 * are ocean blue. With the texture upside down (two flips, or none) both are land. Measured in the simulator: upright
 * ≈ 28,70,150 (lit by the exercise ≈ 15,38,82), upside down ≈ 66,122,51 and 95,135,57; every pixel within 3 px of
 * both points agrees. (Vulkan's picture cannot show a missing flip: the simulator runs vulkan-tutorial's loading loop
 * as written in the course, with v flipped, whatever the program's loop does.)
 */
export function textureUpright(c: CheckContext): boolean {
  const ocean = (p: Rgba) => p[2] > p[1] + 0.08 && p[2] > p[0] + 0.15;
  return given(c.pixel(380.5 / 800, 215.5 / 600), ocean) && given(c.pixel(437.5 / 800, 220.5 / 600), ocean);
}


// What the mesh's structs, members and functions are called is the learner's choice: the checks look at what they
// hold and do.
const VEC3 = "(?:glm :: )?vec3|XMFLOAT3";
const VEC2 = "(?:glm :: )?vec2|XMFLOAT2";
/** A vertex: a position and a normal (3 floats each) and texture coordinates (2), in that order (the attributes' offsets). */
const VERTEX = `struct \\w+ \\{ (?:${VEC3}) \\w+ ; (?:${VEC3}) \\w+ ; (?:${VEC2}) \\w+ ;`;
/** A list of 32-bit indices. */
const INDICES = "std :: vector < (?:unsigned int|unsigned|GLuint|uint32_t|UINT) > \\w+";
/** A vector of any element type taken by value or by reference (a parameter). */
const VECTOR_PARAM = "(?:const )?std :: vector < [^<>;,]+ > (?:const )?&? ?\\w+";

export function modelLoading(): ChapterChecks {
  return [
    ["mesh", {
        // OpenGL (mesh.h): a vertex, and a texture with its type and path (two strings)
        "vertex-struct": c => c.built && c.has(VERTEX) && c.has("struct \\w+ \\{[^}]*std :: string \\w+ ;[^}]*std :: string \\w+ ;"),
        "mesh-data": c => c.built && (c.api === "vulkan"
            ? c.has(INDICES)
            // a constructor taking the vertices, the indices and the textures, which sets up the buffers (a call)
            : c.has(`\\w+ \\( ${VECTOR_PARAM} , ${VECTOR_PARAM} , ${VECTOR_PARAM} \\) \\{[^}]*\\w+ \\( \\) ;`)),
        "setup-mesh": c => c.built && (c.api === "d3d12"
            ? c.has("\\. Format = DXGI_FORMAT_R32_UINT")
            : c.has("offsetof \\( \\w+ , \\w+ \\)") && c.has("gl(?:Named)?BufferData \\( (?:GL_ELEMENT_ARRAY_BUFFER|@)")),
        "draw-mesh": c => c.built && (c.api === "d3d12"
            ? c.has("DrawIndexedInstanced \\(")
            : c.has("glDrawElements \\( GL_TRIANGLES , @ , GL_UNSIGNED_INT")),
        // Vulkan: the vertex with its material index (an unsigned integer attribute); DirectX 12: a vertex as OpenGL's
        "vertex": c => c.built && (c.api === "vulkan"
            ? c.has("VK_FORMAT_R32_UINT") && c.hasInShaders("\\bin uint \\w+")
            : c.has(VERTEX)),
        // two vertices compared member by member, and a hash of a vertex (std::hash, or a hasher of its own)
        "vertex-equality": c => c.built && c.has("bool operator == \\( (?:const )?\\w+ (?:const )?&")
            && c.has("struct hash < \\w+ >|size_t operator \\( \\) \\( (?:const )?\\w+ (?:const )?&"),
        // the vertex and index buffers in device local memory, filled by a copy from a staging buffer
        "vertex-buffer": c => c.built && c.has("vkCmdCopyBuffer \\(") && c.has("VK_BUFFER_USAGE_VERTEX_BUFFER_BIT"),
        "index-buffer": c => c.built && c.has("vkCmdCopyBuffer \\(") && c.has("VK_BUFFER_USAGE_INDEX_BUFFER_BIT"),
        "draw": c => c.drew && c.has("VK_INDEX_TYPE_UINT32") && c.has("vkCmdDrawIndexed \\("),
        // DirectX 12: a class holding the vertices and the 32-bit indices
        "mesh-class": c => c.built && c.has(`(?:class|struct) \\w+ \\{[\\s\\S]*${INDICES} ;`) && c.has("std :: vector < \\w+ > \\w+ ;"),
        "mesh-textures": c => c.built && c.has("\"texture_diffuse\"") && c.has("\"texture_specular\"") && c.has("CreateShaderResourceView"),
    }],
    ["model", {
        "load-model": c => c.api === "vulkan"
            ? c.drew && c.has("tinyobj::LoadObj \\(")
            : c.built && c.has("ReadFile \\( @ , [^;]*aiProcess_Triangulate") && c.has("\\w+ \\( @ -> mRootNode , @ \\)"),
        "process-node": c => c.built && c.has("\\w+ \\( @ -> mChildren \\[ @ \\] , @ \\)"),
        "process-mesh": c => c.built && c.has("-> mVertices \\[ @ \\]") && c.has("mIndices \\[ @ \\]"),
        // a function that loads an image file into a new texture, whatever it is called
        "texture-from-file": c => c.built
            && c.functionsWith("gl(?:Gen|Create)Textures[\\s\\S]*stbi_load|stbi_load[\\s\\S]*gl(?:Gen|Create)Textures").length > 0,
        "material-textures": c => c.api === "vulkan"
            ? c.drew && c.hasInShaders("flat in uint") && poleIsIce(c) && textureUpright(c)
            : c.built && c.has("\\( @ , aiTextureType_DIFFUSE , @ \\)"),
        "draw-model": c => c.drew && poleIsIce(c) && textureUpright(c),
        // Vulkan: both models' diffuse images loaded, the descriptors, the specular images
        "textures": c => c.built && c.has("stbi_load \\(") && c.has("[(,] PLANET_DIFFUSE_PATH\\b") && c.has("[(,] RINGS_DIFFUSE_PATH\\b"),
        "descriptors": c => c.built && c.has("VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER") && c.has("\\. dstBinding = (?:static_cast < \\w+ > \\( )?(?:1 \\+ \\w+|\\w+ \\+ 1)\\b"),
        "specular-maps": c => c.built && c.has("[(,] \\w+_SPECULAR_PATH\\b"),
        // every API: the exercise
        "lighting": c => c.drew && c.hasInShaders("reflect \\(") && c.hasInShaders("pow \\(") && c.hasInShaders("(?i)specular"),
    }],
  ];
}
