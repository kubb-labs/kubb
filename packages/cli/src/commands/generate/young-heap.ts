import process from 'node:process'
import v8 from 'node:v8'

const MB = 1024 * 1024

/**
 * A run that holds more than this is large. A 1 to 2 MB spec stays below it, and a 12 MB spec passes it while the plugins run.
 */
const LARGE_RUN_BYTES = 150 * MB

/**
 * The size at which the young heap of a large run stops growing.
 */
const MAX_YOUNG_HEAP_BYTES = 32 * MB

const CHECK_INTERVAL_MS = 25

const growthFactor = (factor: number) => v8.setFlagsFromString(`--semi-space-growth-factor=${factor}`)

function readYoungHeapSize(): number {
  return v8.getHeapSpaceStatistics().find((space) => space.space_name === 'new_space')?.space_size ?? 0
}

/**
 * Lets the young heap grow once the run is large, up to the limit. Returns what stops the checks.
 */
function growForLargeRun(): () => void {
  const timer = setInterval(() => {
    if (readYoungHeapSize() >= MAX_YOUNG_HEAP_BYTES) {
      growthFactor(1)
      clearInterval(timer)
      return
    }
    if (v8.getHeapStatistics().used_heap_size > LARGE_RUN_BYTES) growthFactor(2)
  }, CHECK_INTERVAL_MS)
  timer.unref()

  return () => clearInterval(timer)
}

/**
 * Keeps the part of the V8 heap for new objects at its current size while `task` runs, so garbage is collected sooner.
 * A run on a 1 MB spec then peaks about 27% lower at the same speed. Collecting that often slows a large run down, so there
 * it grows to 32 MB, which takes 7 to 8% less time on a 12 MB spec at about the same peak.
 * A `semi-space` option of the user's own wins, so `NODE_OPTIONS=--max-semi-space-size=16` turns this off.
 *
 * Call it once the code is loaded: V8 ignores the compile cache while the option differs from the one the cache was
 * written with. For the same reason the default is back once `task` ends.
 */
export async function withSmallYoungHeap<T>(task: () => Promise<T>): Promise<T> {
  const isNode = !process.versions.bun && !process.versions.deno
  // Node.js reads `--max_semi_space_size` like `--max-semi-space-size`.
  const isSetByUser = [process.env.NODE_OPTIONS, ...process.execArgv].some((option) => option && /semi[-_]space/.test(option))
  if (!isNode || isSetByUser) return task()

  growthFactor(1)
  const stopChecks = growForLargeRun()
  try {
    return await task()
  } finally {
    stopChecks()
    growthFactor(2)
  }
}
