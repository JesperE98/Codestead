import { type Checks } from "./TaskChecks.PerApi.js";

// Creating a window: OpenGL (GLFW + GLAD), Vulkan (instance, validation layers, devices), DirectX 12 (Win32
// window, debug layer, factory, device, command queue).
//
// Nothing is drawn yet, so these steps are checked in the code: that the calls of the step are there, with the
// arguments that matter (`@` is an argument of any name – what the learner calls the window, the device or the create
// info does not matter; nor does the helper function the course puts a step in).

export function creatingAWindow(): Checks {
  return {
    // OpenGL: 3.3 or newer (4.x is as right), core profile.
    "glfw-init": c => c.built && c.has("glfwInit \\( \\)") && c.has("GLFW_CONTEXT_VERSION_MAJOR , [34]\\b") && c.has("GLFW_CONTEXT_VERSION_MINOR , \\d") && c.has("GLFW_OPENGL_CORE_PROFILE"),
    "create-window": c => c.built && c.scene?.windowCreated === true && c.has("glfwMakeContextCurrent \\( @ \\)"),
    // GLAD 1's loader with any cast, or GLAD 2's gladLoadGL(glfwGetProcAddress).
    "glad": c => c.built && c.has("gladLoadGL(?:Loader)? \\([^;]*glfwGetProcAddress"),
    // At the end of main, with return 0, another value or no return (main returns 0 without one).
    // (main's last statements: the early returns on errors call glfwTerminate too.)
    "terminate": c => c.built && /glfwTerminate\s*\(\s*\)\s*;\s*(?:return\b[^;]*;\s*)?$/.test(c.functionBody("main") ?? ""),
    // Vulkan
    "instance": c => c.built && c.has("vkCreateInstance \\( @ , @ , @ \\)") && c.has("glfwGetRequiredInstanceExtensions") && c.has("vkDestroyInstance \\( @ , @ \\)"),
    "validation-layers": c => c.built && c.has("\"VK_LAYER_KHRONOS_validation\"") && c.has("ppEnabledLayerNames =") && c.has("vkEnumerateInstanceLayerProperties"),
    // The messenger's functions by vkGetInstanceProcAddr, in the course's helpers or not.
    "debug-messenger": c => c.built && c.has("CreateDebugUtilsMessengerEXT") && c.has("DestroyDebugUtilsMessengerEXT") && c.has("VK_EXT_DEBUG_UTILS_EXTENSION_NAME|\"VK_EXT_debug_utils\""),
    "physical-device": c => c.built && c.has("vkEnumeratePhysicalDevices") && c.has("VK_QUEUE_GRAPHICS_BIT") && c.has("vkGetPhysicalDeviceQueueFamilyProperties"),
    "logical-device": c => c.built && c.has("vkCreateDevice \\( @ , @ , @ , @ \\)") && c.has("vkGetDeviceQueue \\(") && c.has("vkDestroyDevice \\("),
    // DirectX 12
    "factory": c => c.built && c.has("CreateDXGIFactory2 \\(") && c.has("IDXGIFactory[4-7]"),
    "debug-layer": c => c.built && c.has("D3D12GetDebugInterface \\(") && c.has("EnableDebugLayer \\( \\)") && c.has("DXGI_CREATE_FACTORY_DEBUG"),
    // A hardware adapter (EnumAdapters1, or IDXGIFactory6's EnumAdapterByGpuPreference), feature level 11_0 or newer.
    "device": c => c.built && c.has("EnumAdapters1|EnumAdapterByGpuPreference") && c.has("DXGI_ADAPTER_FLAG_SOFTWARE") && c.has("D3D12CreateDevice \\( @ , D3D_FEATURE_LEVEL_1[12]_[01]"),
    "command-queue": c => c.built && c.has("CreateCommandQueue \\(") && c.has("D3D12_COMMAND_LIST_TYPE_DIRECT"),
  };
}
