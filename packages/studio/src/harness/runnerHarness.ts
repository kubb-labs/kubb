import path from 'node:path'
import type { Config, Harness } from '@kubb/core'
import { isFileInput } from '../managedInput.ts'
import type { RunnerType } from '../protocol.ts'
import { createHarness, hostKey } from './harness.ts'

type Trusted = { folders: Array<string>; hosts: Array<string> }

// What the `input` of a config opens: the folder of a file, or the host of a URL or git repository.
function trustedBy({ root, input }: Pick<Config, 'root' | 'input'>): Trusted {
  if (typeof input !== 'string') return { folders: [], hosts: [] }
  if (isFileInput(input)) return { folders: [path.dirname(path.resolve(root, input))], hosts: [] }
  // A git input names its repository after `git+`.
  const target = input.replace(/^git\+/i, '')
  if (!/^https?:\/\//i.test(target) || !URL.canParse(target)) return { folders: [], hosts: [] }

  return { folders: [], hosts: [hostKey(new URL(target))] }
}

/**
 * The harness for a run on each kind of runner. `configs` are the entries on disk the run generates.
 *
 * Studio may have picked the spec, so a managed runner reads no local file but the git checkouts it made itself, and
 * reaches public hosts only. A project runner also reads its `root`, the folder of each file `input`, and the host of
 * each URL or git `input`.
 */
export function runnerHarness({
  runnerType,
  root,
  configs,
  checkoutDirs = [],
}: {
  runnerType: RunnerType
  root: string
  configs: ReadonlyArray<Pick<Config, 'root' | 'input'>>
  checkoutDirs?: ReadonlyArray<string>
}): Harness {
  if (runnerType === 'managed') return createHarness({ root, folders: checkoutDirs })
  const trusted = configs.map(trustedBy)

  return createHarness({ root, folders: [root, ...trusted.flatMap(({ folders }) => folders)], hosts: trusted.flatMap(({ hosts }) => hosts) })
}
