import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { safeStorage } from "electron";
import type { SessionVault } from "../src/core/Account.js";

/**
 * The student's session in the hub's data folder (account.bin), encrypted with Electron's safeStorage: Windows' DPAPI,
 * macOS' Keychain, or the desktop's secret service on Linux. Where none of them is there (Linux without a keyring,
 * where safeStorage would only obscure the text), nothing is saved: the sign-in lasts until the hub quits.
 * Call it once the app is ready.
 */
export function safeSessionVault(directory: string): SessionVault {
  const path = join(directory, "account.bin");
  const secure = safeStorage.isEncryptionAvailable() && (process.platform !== "linux" || safeStorage.getSelectedStorageBackend() !== "basic_text");
  return {
    secure,
    load() {
      if (!secure) return null;
      try {
        return safeStorage.decryptString(readFileSync(path));
      } catch {
        return null;
      }
    },
    save(text) {
      try {
        if (text === null || !secure) {
          rmSync(path, { force: true });
          return;
        }
        mkdirSync(directory, { recursive: true });
        const tmp = path + ".tmp";
        writeFileSync(tmp, safeStorage.encryptString(text));
        renameSync(tmp, path);
      } catch {
        // Best effort: without the file the student signs in again next time.
      }
    },
  };
}
