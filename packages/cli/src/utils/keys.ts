import process from 'node:process'
import * as prompts from '@clack/prompts'

/** The parts of a TTY stdin that {@link KeyListener} uses, so tests can pass a fake. */
export type KeyInput = Pick<NodeJS.ReadStream, 'isTTY' | 'setRawMode' | 'resume' | 'pause' | 'setEncoding' | 'on' | 'off'>

/** Ctrl+C, which raw mode delivers as a key instead of `SIGINT`. */
export const CTRL_C = '\u0003'

export type KeyListenerOptions = {
  /**
   * Handlers by key, such as `r` or {@link CTRL_C}. A key matches with surrounding whitespace trimmed.
   */
  keys: Record<string, () => void>
  input?: KeyInput
}

/**
 * Reads single keys from an interactive stdin in raw mode. Raw mode turns Ctrl+C into a key, so
 * map {@link CTRL_C} to keep it working. While it listens, clack's Ctrl+C alias is lifted: a spinner
 * reads stdin too and would otherwise exit the process before the caller can clean up.
 */
class KeyListener {
  readonly #keys: Record<string, () => void>
  readonly #input: KeyInput
  readonly #cancelAlias: ReturnType<typeof prompts.settings.aliases.get>
  #restored = false

  constructor({ keys, input = process.stdin }: KeyListenerOptions) {
    this.#keys = keys
    this.#input = input
    this.#cancelAlias = prompts.settings.aliases.get(CTRL_C)
    prompts.settings.aliases.delete(CTRL_C)
    input.setEncoding('utf8')
    input.on('data', this.#onData)
    process.once('exit', this.restore)
    this.arm()
  }

  readonly #onData = (data: string | Buffer): void => {
    const text = data.toString()
    const handler = this.#keys[text] ?? this.#keys[text.trim()]
    handler?.()
  }

  /**
   * Turns raw mode back on. A clack spinner restores the terminal when it stops, so call it after each
   * spinner. Bound, since watch mode keeps it apart from the listener.
   */
  readonly arm = (): void => {
    if (this.#restored) return
    this.#input.setRawMode(true)
    this.#input.resume()
  }

  /**
   * Stops listening, puts the terminal back, and gives clack its Ctrl+C alias again. Safe to call
   * twice, and bound, so it can be passed on as a plain function.
   */
  readonly restore = (): void => {
    if (this.#restored) return
    this.#restored = true
    process.off('exit', this.restore)
    if (this.#cancelAlias) prompts.settings.aliases.set(CTRL_C, this.#cancelAlias)
    this.#input.off('data', this.#onData)
    this.#input.setRawMode(false)
    this.#input.pause()
  }
}

/**
 * Starts a {@link KeyListener} on an interactive stdin.
 *
 * @returns `undefined` when stdin is not a TTY, otherwise the listener.
 */
export function createKeyListener(options: KeyListenerOptions): { arm: () => void; restore: () => void } | undefined {
  if (!(options.input ?? process.stdin).isTTY) return undefined
  return new KeyListener(options)
}
