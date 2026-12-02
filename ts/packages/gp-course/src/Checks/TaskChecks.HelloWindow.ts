import { type CheckContext } from "../CheckContext.js";
import { perApi, type Checks } from "./TaskChecks.PerApi.js";

// Hello Window: a window that stays open, shows frames and is cleared to (0.2, 0.3, 0.3).
//
// The window is shown from the render loop on, and then the clear colour is read from what the program does. The
// setup steps before it draw nothing, so they are checked in the code: the calls of the step with the arguments that
// matter, whatever the learner names things (`@`) and whichever helper function the code is in.

/** C#: Teal(CheckContext), an overload of Teal(double[]) in TaskChecks.InPractice. */

export function tealClear(c: CheckContext): boolean {
  return c.clearedTo(0.2, 0.3, 0.3);
}

/** The program clears to teal: what it did when it ran (before frames are shown too), or the colour in its code. */
function clearsToTeal(c: CheckContext): boolean {
  const colour = c.built ? c.scene?.clearColor ?? null : null;
  if (colour !== null && [0.2, 0.3, 0.3].every((v, i) => Math.abs(colour[i]! - v) <= 0.01)) return true;
  return c.has("\\{ 0.2f , 0.3f , 0.3f , 1.0f \\}");
}

/** The render loop of a GLFW program. */
const GlfwLoop = "while \\( ! glfwWindowShouldClose \\( @ \\) \\)";

export function helloWindow(): Checks {
  return {
    // OpenGL
    "render-loop": c => c.shows,
    // A callback of any name (or a lambda) that sets the viewport to the new size.
    "viewport": c => c.built && c.has("glfwSetFramebufferSizeCallback \\( @ ,") && c.has("glViewport \\( 0 , 0 , @ , @ \\)"),
    "input": perApi({
        // Escape closes the window, checked each frame: in the render loop or in a function it calls.
        opengl: c => c.built && c.has("glfwSetWindowShouldClose \\( @ , (?:true|GLFW_TRUE|1) \\)") && c.inLoop(GlfwLoop, "glfwGetKey \\( @ , GLFW_KEY_ESCAPE \\) == GLFW_PRESS"),
        d3d12: c => c.built && c.has("WM_KEYDOWN") && c.has("VK_ESCAPE") && c.has("DestroyWindow \\(")}),
    "clear": perApi({opengl: tealClear, d3d12: c => c.built && c.has("ClearRenderTargetView \\(") && clearsToTeal(c) && c.count("ResourceBarrier \\(") >= 2}),
    // Vulkan
    "surface": c => c.built && c.has("glfwCreateWindowSurface \\( @ , @ , @ , @ \\)") && c.has("vkDestroySurfaceKHR \\("),
    // The present queue: a second vkGetDeviceQueue (or one in a loop over the queue families).
    "present-queue": c => c.built && c.has("vkGetPhysicalDeviceSurfaceSupportKHR") && (c.count("vkGetDeviceQueue \\(") >= 2 || c.has("for \\([^)]*\\) \\{?[^}]*vkGetDeviceQueue \\(")),
    // The swap chain extension on the device (the instance has extensions of its own), and what the surface supports.
    "swap-chain-support": c => c.built && c.has("VK_KHR_SWAPCHAIN_EXTENSION_NAME|\"VK_KHR_swapchain\"") && c.count("ppEnabledExtensionNames =") >= 2
        && c.has("vkGetPhysicalDeviceSurfaceCapabilitiesKHR") && c.has("vkGetPhysicalDeviceSurfaceFormatsKHR"),
    "swap-chain": perApi({
        vulkan: c => c.built && c.has("vkCreateSwapchainKHR \\( @ , @ , @ , @ \\)") && c.has("vkGetSwapchainImagesKHR") && c.has("vkDestroySwapchainKHR"),
        d3d12: c => c.built && c.has("CreateSwapChainForHwnd \\(") && c.has("DXGI_SWAP_EFFECT_FLIP_(?:DISCARD|SEQUENTIAL)") && c.has("GetCurrentBackBufferIndex \\( \\)")}),
    "image-views": c => c.built && c.has("vkCreateImageView") && c.has("vkDestroyImageView"),
    "render-pass": c => c.built && c.has("loadOp = VK_ATTACHMENT_LOAD_OP_CLEAR") && c.has("vkCreateRenderPass") && c.has("vkDestroyRenderPass"),
    "framebuffers": c => c.built && c.has("vkCreateFramebuffer") && c.has("vkDestroyFramebuffer"),
    "command-buffer": c => c.built && c.has("vkCreateCommandPool") && c.has("vkAllocateCommandBuffers") && c.has("vkDestroyCommandPool"),
    "record-commands": c => c.built && c.has("vkCmdBeginRenderPass") && c.has("vkCmdEndRenderPass") && clearsToTeal(c),
    "draw-frame": tealClear,
    // DirectX 12
    "render-targets": c => c.built && c.has("D3D12_DESCRIPTOR_HEAP_TYPE_RTV") && c.has("CreateRenderTargetView \\(") && c.has("GetBuffer \\("),
    "command-list": c => c.built && c.has("CreateCommandAllocator \\(") && c.has("CreateCommandList1? \\(") && c.has("(?:->|\\.) Close \\( \\)"),
    "fence": c => c.built && c.has("CreateFence \\(") && c.has("Signal \\(") && c.has("SetEventOnCompletion"),
    "render": tealClear,
  };
}
