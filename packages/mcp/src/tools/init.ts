import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { generateConfigFile, KUBB_CONFIG_FILENAME } from '@internals/shared'
import { defineTool } from 'tmcp/tool'
import { tool } from 'tmcp/utils'
import * as v from 'valibot'
import { Diagnostics } from '@kubb/core'
import { checkInputPath, checkOutputPath, formatDiagnostics, readClientSpec } from '../utils.ts'

const initSchema = v.object({
  inputPath: v.optional(
    v.pipe(
      v.string(),
      v.minLength(1),
      v.description('Path inside the working directory, or http(s) URL, of the OpenAPI spec, written to the config as `input` (default: ./openapi.yaml)'),
    ),
  ),
  outputPath: v.optional(
    v.pipe(
      v.string(),
      v.minLength(1),
      v.description('Directory inside the working directory for the generated files, written to the config as `output.path` (default: ./src/gen)'),
    ),
  ),
})

async function checkSpec({ input, base }: { input: string; base: string }): Promise<string | undefined> {
  if (!/^https?:\/+/i.test(input) && !existsSync(path.resolve(base, input))) return undefined
  try {
    await readClientSpec({ input, base })
    return undefined
  } catch (error) {
    return `Cannot read inputPath within the limits of the working directory and public hosts:\n${formatDiagnostics([Diagnostics.from(error)])}`
  }
}

export const initTool = defineTool(
  {
    name: 'kubb_init',
    title: 'Create a Kubb config',
    description:
      'Create a kubb.config.ts with an empty plugins array in the working directory, without prompts. Use it once, to set up Kubb in a project that has no Kubb config yet. Do not use it to change an existing config: it returns an error when kubb.config.ts exists, and it never overwrites one. It installs no packages and adds no plugins, so call `kubb_add` for each plugin afterwards, then `kubb_generate`. Returns the name of the file it created and the next steps.',
    schema: initSchema,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  async ({ inputPath = './openapi.yaml', outputPath = './src/gen' }) => {
    const base = path.resolve(process.cwd())
    // The config sets `output.clean`, so a later generation empties this folder.
    // A later `kubb_generate` without `inputPath` reads this input without the limits a client-supplied one gets.
    const refusal = (await checkOutputPath({ outputPath, root: base, base })) ?? (await checkInputPath({ input: inputPath, root: base, base }))
    if (refusal) return tool.error(refusal)
    // A later `kubb_generate` reads the config's input without the client limits, so check them now. A spec that does not exist yet is not checked.
    const unreadable = await checkSpec({ input: inputPath, base })
    if (unreadable) return tool.error(unreadable)
    const dest = path.join(base, KUBB_CONFIG_FILENAME)
    try {
      // `wx` creates the file only when it does not exist, so a config made in the meantime is never overwritten.
      await writeFile(dest, generateConfigFile({ inputPath, outputPath }), { encoding: 'utf-8', flag: 'wx' })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      return tool.error(`${KUBB_CONFIG_FILENAME} already exists at ${dest}. Edit that file, or delete it before calling kubb_init again.`)
    }
    return tool.text(
      `Created ${KUBB_CONFIG_FILENAME}\n\nInstall Kubb:\n  npm install -D kubb\n\nAdd each plugin with its registry id, which installs it and adds it to the config. Call the kubb_add tool, or run:\n  npx kubb add plugin-ts --yes\n\nThen call the kubb_generate tool, or run:\n  npx kubb generate`,
    )
  },
)
