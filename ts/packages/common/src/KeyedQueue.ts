/**
 * Work per key, one at a time: work for a key starts when the work queued before it for the same key has finished
 * (whether it succeeded or failed); work for other keys does not wait. The hub runs each tool's install, uninstall,
 * roll-back and launch this way, so that two of them never touch the same tool's folder at once.
 */
export class KeyedQueue {
  private readonly tails = new Map<string, Promise<unknown>>();

  run<T>(key: string, work: () => T | Promise<T>): Promise<T> {
    const result = (this.tails.get(key) ?? Promise.resolve()).then(work);
    const tail = result.catch(() => {});
    this.tails.set(key, tail);
    void tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    return result;
  }

  /** True while work for this key runs or waits. */
  busy(key: string): boolean {
    return this.tails.has(key);
  }
}
