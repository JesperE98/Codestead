import { type CheckContext } from "../CheckContext.js";
import { perApi, type Checks } from "./TaskChecks.PerApi.js";

// Hello Triangle: the orange triangle, then the rectangle from an index buffer.
//
// The draw and the rectangle are checked in the picture. The steps before the first draw build shaders, buffers and
// state that show nothing yet, so they are checked in the code: the calls of the step and the arguments that matter
// (GL_VERTEX_SHADER, attribute 0 with 3 floats, the index buffer's target), not the names the learner gives the
// shaders, buffers and arrays (`@`), nor how the numbers are spelled (0.5f, 0.5, .5).

/** The orange of the course's first triangle: (1.0, 0.5, 0.2). */

export function orange(c: CheckContext, x: number, y: number): boolean {
  return c.pixelIs(x, y, 1.0, 0.5, 0.2);
}

/** The triangle (-0.5, -0.5), (0.5, -0.5), (0, 0.5) is drawn in orange (the same place on screen in every API). */

export function triangleDrawn(c: CheckContext): boolean {
  return orange(c, 0.5, 0.55) && c.isClear(0.1, 0.1);
}

/** The rectangle (±0.5, ±0.5): all four quarters are orange. */

export function rectangleDrawn(c: CheckContext): boolean {
  return orange(c, 0.3, 0.3) && orange(c, 0.7, 0.3) && orange(c, 0.3, 0.7) && orange(c, 0.7, 0.7) && c.isClear(0.1, 0.1);
}

/** The course's orange as a GLSL or HLSL colour: vec4(1.0, 0.5, 0.2, 1.0), float4(…) or vec4(vec3(…), 1.0). */
const OrangeColour = "(?:vec4|float4) \\( (?:(?:vec3|float3) \\( 1.0 , 0.5 , 0.2 \\) |1.0 , 0.5 , 0.2 ), 1.0 \\)";

export function helloTriangle(): Checks {
  return {
    // OpenGL
    "vertex-shader": perApi({
        // GL_VERTEX_SHADER in the call, or handed to a helper of the learner's that calls glCreateShader.
        opengl: c => c.built && c.has("glCreateShader \\( @ \\)") && c.has("GL_VERTEX_SHADER") && c.has("glCompileShader \\( @ \\)") && c.has("GL_COMPILE_STATUS"),
        // HLSL semantics are not case sensitive; the function and its parameters may have any name.
        d3d12: c => c.built && c.hasIn("shaders.hlsl", "(?i): POSITION\\b") && c.hasIn("shaders.hlsl", "(?i)SV_POSITION")}),
    "fragment-shader": c => c.built && c.has("GL_FRAGMENT_SHADER") && c.has("glCompileShader \\( @ \\)"),
    "shader-program": c => c.built && c.has("glLinkProgram \\( @ \\)") && c.has("GL_LINK_STATUS") && c.has("glAttachShader \\( @ , @ \\)"),
    // Attribute 0 is 3 floats, with glVertexAttribPointer or the separate format of OpenGL 4.3+ (DSA).
    "vertex-attributes": c => c.built && c.has("glBindVertexArray \\( @ \\)|glCreateVertexArrays \\(")
        && c.has("glVertexAttribPointer \\( 0 , 3 , GL_FLOAT|glVertexArrayAttribFormat \\( @ , 0 , 3 , GL_FLOAT")
        && c.has("glEnableVertexAttribArray \\( 0 \\)|glEnableVertexArrayAttrib \\( @ , 0 \\)"),
    // Looks at the code on purpose: the step is to use an index buffer, and the picture (one triangle) is the same
    // without one. Its data and target matter, not its name.
    "element-buffer": c => c.built && (c.has("glBufferData \\( GL_ELEMENT_ARRAY_BUFFER , @ , @ ,") && c.has("glBindBuffer \\( GL_ELEMENT_ARRAY_BUFFER , @ \\)")
        || c.has("glVertexArrayElementBuffer \\( @ , @ \\)")),
    "vertex-buffer": perApi({
        opengl: c => c.built && c.has("glGenBuffers \\( 1 , & @ \\)|glCreateBuffers \\( 1 , & @ \\)") && c.has("glBufferData \\( GL_ARRAY_BUFFER , @ , @ , @ \\)|glNamedBufferData \\( @ , @ , @ , @ \\)|glNamedBufferStorage \\( @ , @ , @ , @ \\)"),
        vulkan: c => c.built && c.has("VK_BUFFER_USAGE_VERTEX_BUFFER_BIT") && c.has("vkAllocateMemory") && c.has("vkMapMemory") && c.has("vkDestroyBuffer \\( @ , @ , @ \\)"),
        // The stride is the size of a vertex, written as the struct's size or as its floats.
        d3d12: c => c.built && c.has("D3D12_HEAP_TYPE_UPLOAD") && c.has("memcpy \\(") && c.has("StrideInBytes = @ ;")}),
    // Vulkan
    "shaders": c => c.built && c.hasIn("shader.vert", "layout \\( location = 0 \\) in vec[34] \\w+ ;") && c.hasIn("shader.vert", "gl_Position") && c.hasIn("shader.frag", "\\w+ = " + OrangeColour),
    "shader-modules": c => c.built && c.has("vkCreateShaderModule") && c.has("vert\\.spv") && c.has("vkDestroyShaderModule"),
    // A vertex type with a 2- or 3-float position, described to the pipeline, and the vertices in it.
    "vertex-input": c => c.built && c.has("struct \\w+ \\{ glm :: vec[23] \\w+ ;") && c.has("VkVertexInputAttributeDescription") && c.has("VkVertexInputBindingDescription"),
    // Looks at the code on purpose: no pipeline exists yet to read these from, and they are the step's settings.
    "fixed-functions": c => c.built && c.has("vkCreatePipelineLayout") && c.has("cullMode = VK_CULL_MODE_BACK_BIT") && c.has("frontFace = VK_FRONT_FACE_CLOCKWISE"),
    "pipeline": perApi({
        vulkan: c => c.built && c.has("vkCreateGraphicsPipelines") && c.has("vkDestroyPipeline \\( @ , @ , @ \\)"),
        d3d12: c => c.built && c.has("D3DCompile(?:FromFile)? \\(") && c.has("D3D12_INPUT_ELEMENT_DESC") && c.has("CreateGraphicsPipelineState \\(")}),
    "index-buffer": perApi({
        // Looks at the code on purpose: the triangle drawn before looks the same; the step is the buffer.
        vulkan: c => c.built && c.has("VK_BUFFER_USAGE_INDEX_BUFFER_BIT"),
        d3d12: rectangleDrawn}),
    // DirectX 12
    "pixel-shader": c => c.built && c.hasIn("shaders.hlsl", "(?i)float4 \\w+ \\([^)]*\\) : SV_TARGET") && c.hasIn("shaders.hlsl", OrangeColour),
    "root-signature": c => c.built && c.has("D3D12_ROOT_SIGNATURE_FLAG_ALLOW_INPUT_ASSEMBLER_INPUT_LAYOUT") && c.has("CreateRootSignature \\("),
    // The rectangle's two top corners in the vertex data: { { x, y, z } } or { XMFLOAT3(x, y, z) }. (Looks at the
    // code on purpose: the next step draws them; this one only adds them to the buffer.)
    "rectangle-vertices": c => c.built && c.has("(?:\\{|\\() -0.5f , 0.5f , 0.0f") && c.has("(?:\\{|\\() 0.5f , 0.5f , 0.0f"),
    // Every API
    "draw": triangleDrawn,
    "rectangle": rectangleDrawn,
    // Exercises, each on the finished rectangle (relative window points; the same place on screen in every API).
    "ex-colour": c => c.pixelIs(0.5, 0.6, 0.2, 0.8, 0.4) && c.pixelIs(0.3, 0.3, 0.2, 0.8, 0.4) && c.isClear(0.1, 0.1),
    // 0.4 wide and 1.6 high: orange near the top and bottom edges, the clear colour where the rectangle used to reach.
    "ex-tall": c => orange(c, 0.5, 0.15) && orange(c, 0.5, 0.85) && c.isClear(0.35, 0.5) && c.isClear(0.65, 0.5),
    // A roof above the rectangle: orange under the peak, clear beside it, and the body still there.
    "ex-house": c => orange(c, 0.5, 0.13) && c.isClear(0.3, 0.15) && c.isClear(0.7, 0.15) && rectangleDrawn(c),
    // Only the edges: the inside of both triangles is the clear colour, but orange lines are drawn.
    "ex-wireframe": c => c.isClear(0.35, 0.62) && c.isClear(0.62, 0.35) && c.anyDrawnPixel(p => p[0] > 0.8 && p[1] > 0.35 && p[1] < 0.65 && p[2] < 0.35),
  };
}
