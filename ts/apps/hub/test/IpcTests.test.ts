import { describe, expect, it } from "vitest";
import { emit, Ipc, type IpcSender, type MainIpc, type RendererIpc, serveIpc, windowIpc } from "../src/ipc.js";

/** A window's WebContents: what it was sent. */
function sender(destroyed = false) {
  const sent: unknown[][] = [];
  const s: IpcSender = { isDestroyed: () => destroyed, send: (channel, ...args) => void sent.push([channel, ...args]) };
  return { s, sent };
}

/** ipcMain and ipcRenderer joined directly: what the window sends arrives in the main process, from `from`. */
function wire(from: IpcSender) {
  const handlers = new Map<string, (event: { sender: IpcSender }, ...args: unknown[]) => unknown>();
  const listeners = new Map<string, (event: { sender: IpcSender; returnValue: unknown }, ...args: unknown[]) => void>();
  const main: MainIpc = {
    handle: (channel, listener) => void handlers.set(channel, listener),
    on: (channel, listener) => void listeners.set(channel, listener),
  };
  const events = new Map<string, (event: unknown, ...args: unknown[]) => void>();
  const renderer: RendererIpc = {
    invoke: async (channel, ...args) => handlers.get(channel)!({ sender: from }, ...args),
    sendSync: (channel, ...args) => {
      const event = { sender: from, returnValue: undefined as unknown };
      listeners.get(channel)!(event, ...args);
      return event.returnValue;
    },
    send: (channel, ...args) => listeners.get(channel)!({ sender: from, returnValue: undefined }, ...args),
    on: (channel, listener) => void events.set(channel, listener),
  };
  const deliver = (channel: string, ...args: unknown[]) => events.get(channel)?.({}, ...args);
  return { main, renderer, deliver };
}

describe("IpcTests", () => {
  it("varje namn i kontraktet har en egen kanal", () => {
    const channels = Object.values(Ipc);
    expect(new Set(channels).size).toBe(channels.length);
  });

  it("anrop, synkrona anrop, meddelanden och händelser går fram med sina argument", async () => {
    const window = sender();
    const { main, renderer, deliver } = wire(window.s);
    const served = serveIpc(main, (s) => s === window.s);
    const got: unknown[][] = [];
    served.handle("rollBack", (_sender, toolId) => (got.push(["rollBack", toolId]), null));
    served.handleSync("storageLoad", (toolId, name) => `${toolId}/${name}`);
    served.on("setTrayToolTip", (text) => void got.push(["tooltip", text]));

    const ipc = windowIpc(renderer);
    expect(await ipc.call("rollBack", "codestead-gp")).toBeNull();
    expect(ipc.callSync("storageLoad", "codestead-linux", "state")).toBe("codestead-linux/state");
    ipc.send("setTrayToolTip", "Codestead GP was updated");
    expect(got).toEqual([["rollBack", "codestead-gp"], ["tooltip", "Codestead GP was updated"]]);

    const progress: unknown[][] = [];
    ipc.on("progress", (call, fraction) => void progress.push([call, fraction]));
    emit(window.s, "progress", 3, 0.5);
    expect(window.sent).toEqual([[Ipc.progress, 3, 0.5]]);
    deliver(Ipc.progress, 3, 0.5);
    expect(progress).toEqual([[3, 0.5]]);
  });

  it("bara hubbens eget fönster: annat nekas, får null eller ignoreras", async () => {
    const window = sender();
    const other = sender();
    const { main, renderer } = wire(other.s);
    const served = serveIpc(main, (s) => s === window.s);
    let called = 0;
    served.handle("uninstall", () => (called++, { value: null }));
    served.handleSync("storageLoad", () => (called++, "{}"));
    served.on("quit", () => void called++);

    const ipc = windowIpc(renderer);
    await expect(ipc.call("uninstall", "codestead-linux")).rejects.toThrow("Not allowed.");
    expect(ipc.callSync("storageLoad", "codestead-linux", "state")).toBeNull();
    ipc.send("quit");
    expect(called).toBe(0);
  });

  it("en händelse till ett fönster som är borta skickas inte", () => {
    const gone = sender(true);
    emit(gone.s, "shown");
    expect(gone.sent).toEqual([]);
  });
});
