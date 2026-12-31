// Checks a build the way the page uses it: restores the snapshot, adds an extension from the registry, and generates.
// Usage: node verify.js <dist> <project on the disk>, on Node 24 or later.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createKernel, decodeSnapshot, fetchRoutes, openDisk } from 'unkernel'
import { openRunnerSession } from './client.js'

const [dist, project] = process.argv.slice(2)

const started = performance.now()
const kernel = await createKernel({
  distro: `${dist}/alpine.erofs`,
  disks: [await openDisk(`${dist}/kubb.erofs`, { readOnly: true })],
  restore: decodeSnapshot(gunzipSync(readFileSync(`${dist}/kubb.snap.gz`))),
  // The two hosts the guest asks, as README.md lists them for the page.
  net: fetchRoutes(undefined, { 'registry.npmjs.org': 'https://registry.npmjs.org', 'kubb.dev': 'https://kubb.dev' }),
})

const { runner } = await openRunnerSession(kernel, project)
const session = { managed: true, runner: { slug: 'sandbox' }, studioVersion: 'verify' }
await runner.connect(session)
// What a visitor waits for after the download.
console.log(`Restored and connected in ${Math.round(performance.now() - started)} ms.`)

const adding = performance.now()
const added = await runner.installExtension({ id: 'plugin-ts' })
const addSeconds = Math.round((performance.now() - adding) / 1000)
if (!added.installed) throw new Error(`Could not add plugin-ts: ${added.reason}`)
// Studio connects again after an install, to read the config with its new plugin.
await runner.connect(session)
const { fileCount } = await runner.startGeneration({ run: { id: 'verify' }, config: {} }).result()
if (!fileCount) throw new Error('The generation with plugin-ts wrote no files')

console.log(`Added plugin-ts in ${addSeconds} s and generated ${fileCount} files.`)
// oxlint-disable-next-line unicorn/no-process-exit -- The kernel's threads keep the process alive.
process.exit(0)
