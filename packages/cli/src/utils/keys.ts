import process from 'node:process'
import * as prompts from '@clack/prompts'

/** The parts of a TTY stdin that {@link listenForKeys} uses, so tests can pass a fake. */
export type KeyInput = Pick<NodeJS.ReadStream, 'isTTY' | 'setRawMode' | 'resume' | 'pause' | 'setEncoding' | 'on' | 'off'>

/** Ctrl+C, which raw mode delivers as a key instead of `SIGINT`. */
export const CTRL_C = '\u0003'

export type KeyListener = {
  /**
   * Turns raw mode back on. A clack spinner restores the terminal when it stops, so call it after each spinner.
   */
  arm: () => void
  /**
   * Stops listening, puts the terminal back, and gives clack its Ctrl+C alias again. Safe to call twice.
   */
  restore: () => void
}

export type ListenForKeysOptions = {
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
 *
 * @returns `undefined` when stdin is not a TTY, otherwise the {@link KeyListener}.
 */
export function listenForKeys({ keys, input = process.stdin }: ListenForKeysOptions): KeyListener | undefined {
  if (!input.isTTY) return undefined

  const onData = (data: string | Buffer) => {
    const text = data.toString()
    const handler = keys[text] ?? keys[text.trim()]
    handler?.()
  }
  const cancelAlias = prompts.settings.aliases.get(CTRL_C)
  prompts.settings.aliases.delete(CTRL_C)
  let restored = false
  const restore = () => {
    if (restored) return
    restored = true
    process.off('exit', restore)
    if (cancelAlias) prompts.settings.aliases.set(CTRL_C, cancelAlias)
    input.off('data', onData)
    input.setRawMode(false)
    input.pause()
  }
  const arm = () => {
    if (restored) return
    input.setRawMode(true)
    input.resume()
  }

  input.setEncoding('utf8')
  input.on('data', onData)
  process.once('exit', restore)
  arm()

  return { arm, restore }
}
