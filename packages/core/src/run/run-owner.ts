import { createRun, type Run, type RunListener, type RunListenerPayloads } from './create-run.ts'

/**
 * The run that one instance reports to. `Kubb` and `MultiKubb` listen to it, read it, and stop it the same way.
 */
export class RunOwner {
  protected readonly run: Run
  readonly #isOwnRun: boolean

  constructor(run: Run | undefined) {
    this.run = run ?? createRun()
    this.#isOwnRun = !run
  }

  /**
   * What happens while `generate()` runs, in order, for one reader. Read it beside `generate()`, not after it. The
   * instance has one run, so `events` ends with the first `generate()`. With `options.run`, it ends when the host closes
   * that run.
   *
   * @example
   * ```ts
   * const kubb = createKubb(config)
   * const reading = report(kubb.events).catch(console.error)
   * await kubb.generate()
   * await reading
   * ```
   */
  get events(): Run['events'] {
    return this.run.events
  }

  /**
   * Listens to a moment of the build, in this process. Same as `run.on`: the build waits for `listener`, and a
   * listener that throws fails the build. Returns a function that removes it.
   *
   * @example
   * ```ts
   * const off = kubb.on('kubb:plugins:done', ({ files }) => console.log(`Writing ${files.length} files`))
   * ```
   */
  on<TType extends keyof RunListenerPayloads>(type: TType, listener: RunListener<TType>): () => void {
    return this.run.on(type, listener)
  }

  /**
   * Stops `generate()` at its next checkpoint, which rejects it with `reason`. The instance stays canceled.
   */
  cancel(reason?: unknown): void {
    this.run.cancel(reason)
  }

  protected closeOwnRun(): void {
    if (this.#isOwnRun) this.run.close()
  }
}
