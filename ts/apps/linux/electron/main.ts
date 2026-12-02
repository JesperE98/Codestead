// The Electron main process of Codestead Linux: the learning app's (@codestead/ui/learning-app) – the window, the
// tool's files in the C# app's data folder, web links, file pickers, updates, quitting and the --smoke-test result
// (which solves a task in the simulator).

import { runLearningApp, runVelopackHooks } from "@codestead/ui/learning-app";
import iconDataUrl from "../../../../src/Linux/Codestead.Linux/Assets/icon.png";
import { ProductInfo } from "../src/ProductInfo.js";

// Velopack's install/update hooks first (C#: VelopackApp.Build().Run() first in Program.Main); it ends the process
// when Setup.exe or an update started the app for one of them.
runVelopackHooks();

// The public key of the signed catalog (build/catalog-signing.pub.pem), built in as in the hub: the native update takes
// its version and the package's SHA-256 only from a catalog signed with it. Nothing can give the app another key.
const catalogKeys = import.meta.glob<string>("../../../../build/catalog-signing.pub.pem", { query: "?raw", import: "default", eager: true });

runLearningApp({
  product: ProductInfo,
  icon: iconDataUrl,
  catalogPublicKey: Object.values(catalogKeys)[0] ?? null,
  appDirectory: __dirname,
});
