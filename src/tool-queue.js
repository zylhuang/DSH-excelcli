/**
 * In-process serial queue for ExcelMcp work. Excel COM is single-threaded and
 * concurrent CLI calls only add contention and timeout risk. No timer exists;
 * queued work starts only when a tool is actually invoked and the tail clears.
 */

export function createSerialQueue() {
  let tail = Promise.resolve()
  return function enqueue(task) {
    const result = tail.then(task, task)
    tail = result.then(() => undefined, () => undefined)
    return result
  }
}

const KEY = Symbol.for('dsh-excelcli.serial-queue')
/** Shared by every module generation in this DSH Host process (survives HMR). */
export const serialQueue = globalThis[KEY] ?? (globalThis[KEY] = createSerialQueue())
