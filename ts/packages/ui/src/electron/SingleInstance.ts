import { rmSync } from "node:fs";
import { connect, createServer, type Server } from "node:net";
import { userInfo } from "node:os";
import { join } from "node:path";

/**
 * One running instance (of the hub per user, of a tool per data folder): a second start asks the first one to show its
 * window and exits. The first one listens on a local pipe (a named pipe on Windows, a Unix socket elsewhere).
 *
 * The pipe is taken before anything else ({@link claim}): listening either succeeds or fails at once, so two starts
 * close together (autostart and a click) cannot both go on – the second one finds the first, which answers from the
 * very start. Two instances would otherwise write over each other's saved files.
 *
 * The hub's pipe has the same name as the C# hub's (.NET's NamedPipe streams: \\.\pipe\&lt;name&gt; on Windows,
 * $TMPDIR/CoreFxPipe_&lt;name&gt; elsewhere), so either hub finds a running one.
 */
export class SingleInstance {
  private server: Server | null = null;
  readonly pipe: string;

  constructor(name: string, platform: string = process.platform, env: Readonly<Record<string, string | undefined>> = process.env) {
    const pipeName = `${name}-${userName()}`;
    // Path.GetTempPath on Unix: $TMPDIR or /tmp/.
    this.pipe = platform === "win32" ? `\\\\.\\pipe\\${pipeName}` : join(env.TMPDIR || "/tmp/", `CoreFxPipe_${pipeName}`);
  }

  /**
   * Becomes the one instance: true, and `onShow` is called every time a later start asks; or false when another
   * instance runs (it was asked to show itself, and this one should exit).
   */
  async claim(onShow: () => void): Promise<boolean> {
    for (let attempt = 0; attempt < 20; attempt++) {
      if (await this.listen(onShow)) return true;
      if (await this.notifyRunning()) return false;
      // Taken, but nobody answered: on Unix a socket file left by an instance that did not exit cleanly; on Windows
      // the other instance is going away. Try again.
      if (process.platform !== "win32" && attempt === 0) rmSync(this.pipe, { force: true });
      else await new Promise((r) => setTimeout(r, 250));
    }
    return true; // better to start than not to start at all
  }

  /** Asks a running instance to show itself. True when one answered. */
  notifyRunning(): Promise<boolean> {
    return new Promise((resolve) => {
      const client = connect(this.pipe);
      const timer = setTimeout(() => {
        client.destroy();
        resolve(false);
      }, 300);
      client.once("connect", () => {
        clearTimeout(timer);
        client.end(Buffer.from([1]), () => resolve(true));
      });
      client.once("error", () => {
        clearTimeout(timer);
        client.destroy();
        resolve(false);
      });
    });
  }

  /** Listens on the pipe; false when it is taken. */
  private listen(onShow: () => void): Promise<boolean> {
    return new Promise((resolve) => {
      const server = createServer((socket) => {
        let shown = false;
        const show = () => {
          if (shown) return;
          shown = true;
          socket.destroy();
          onShow();
        };
        // ReadByte: one byte, or the end of the stream.
        socket.once("data", show);
        socket.once("end", show);
        socket.once("error", () => socket.destroy());
      });
      server.once("error", () => resolve(false));
      server.listen(this.pipe, () => {
        this.server = server;
        resolve(true);
      });
    });
  }

  dispose(): void {
    this.server?.close();
    this.server = null;
  }
}

/** Environment.UserName. */
function userName(): string {
  try {
    return userInfo().username;
  } catch {
    return process.env.USER ?? process.env.USERNAME ?? "user";
  }
}
