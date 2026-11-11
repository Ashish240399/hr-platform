/**
 * Runs tasks one at a time. Each request is a load → run → commit cycle;
 * serializing them keeps read-modify-write steps (approvals, seat limits,
 * compare-and-set updates) consistent within one server process.
 */
export class Mutex {
  private tail: Promise<unknown> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task, task);
    this.tail = result.catch(() => undefined);
    return result;
  }
}
