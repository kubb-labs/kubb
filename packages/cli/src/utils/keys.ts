import process from 'node:process'
import * as prompts from '@clack/prompts'

export type KeyInput = Pick<NodeJS.ReadStream, 'isTTY' | 'setRawMode' | 'resume' | 'pause' | 'setEncoding' | 'on' | 'off'>

/**
 * Ctrl+C, which raw mode delivers as a key instead of `SIGINT`.
 */
export const CTRL_C = '\u0003'

export type KeyListenerOptions = {
  /**
   * Handlers by key, such as `r` or {@link CTRL_C}. A key matches with surrounding whitespace trimmed.
   */
  keys: Record<string, () => void>
  input?: KeyInput
}

class KeyListener {
  readonly #keys: Record<string, () => void>
  readonly #input: KeyInput
  readonly #cancelAlias: ReturnType<typeof prompts.settings.aliases.get>
  #restored = false

  constructor({ keys, input = process.stdin }: KeyListenerOptions) {
    this.#keys = keys
    this.#input = input
    // A clack spinner reads stdin too and would exit the process on Ctrl+C before the caller cleans up.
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
   * Turns raw mode back on, which a clack spinner turns off when it stops.
   */
  readonly arm = (): void => {
    if (this.#restored) return
    this.#input.setRawMode(true)
    this.#input.resume()
  }

  /**
   * Stops listening and puts the terminal and clack's Ctrl+C alias back. Safe to call twice.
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
 * Reads single keys from stdin in raw mode, or returns `undefined` when stdin is not a TTY. Map {@link CTRL_C}, since raw mode turns it into a key.
 */
export function createKeyListener(options: KeyListenerOptions): { arm: () => void; restore: () => void } | undefined {
  if (!(options.input ?? process.stdin).isTTY) return undefined
  return new KeyListener(options)
}
