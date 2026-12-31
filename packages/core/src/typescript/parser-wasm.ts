import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import process from 'node:process'
import { version } from 'yuku/package.json'

const WASM_PACKAGE = '@yuku-toolchain/wasm'

const require = createRequire(import.meta.url)

/**
 * Loads the parser's WebAssembly build, for a platform that has no native binary. The parser
 * calls this only after its native binary failed to load.
 *
 * The build is not bundled: it is 1.6 MB that a supported platform never reads. It comes from
 * `@yuku-toolchain/wasm`, an optional peer of `@kubb/core`.
 *
 * @throws {Error} When `@yuku-toolchain/wasm` is not installed.
 */
// oxlint-disable-next-line import/no-default-export -- replaces a module that `yuku` imports by its default export
export default function loadWasm(resolve: (id: string) => string = require.resolve): WebAssembly.Module {
  let file: string
  try {
    file = resolve(`${WASM_PACKAGE}/yuku.wasm`)
  } catch (cause) {
    throw new Error(
      `The Kubb parser has no native binary for ${process.platform}-${process.arch}. Install ${WASM_PACKAGE}@${version} to run its WebAssembly build.`,
      { cause },
    )
  }

  return new WebAssembly.Module(readFileSync(file))
}
