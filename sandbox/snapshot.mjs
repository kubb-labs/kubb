// Boots the sandbox once, starts the runner, runs one generation so Kubb is loaded and warm, and saves the machine,
// which the page restores instead of booting.
// Usage: node snapshot.mjs <dist> <project on the disk>, on Node 24 or later.
import { writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { gzipSync } from 'node:zlib'
import { createKernel, encodeSnapshot, fetchRoutes, openDisk } from 'unkernel'
import { openRunnerSession } from './client.mjs'

const [dist, project] = process.argv.slice(2)

const kernel = await createKernel({
  distro: `${dist}/alpine.erofs`,
  disks: [await openDisk(`${dist}/kubb.erofs`, { readOnly: true })],
  memoryMiB: 1024,
  // A network card that reaches nothing here. The page restores with routes to the npm registry and the Kubb registry, so `kubb add` works there.
  net: fetchRoutes(undefined, {}),
})
// The distro is the first disk, so the sandbox disk is the second. It is read-only, so what the guest writes, such
// as an extension `kubb add` installs, goes to memory on top of it.
const mounted = await kernel.exec(
  'sh',
  [
    '-c',
    [
      'mkdir -p /opt/kubb /mnt/kubb /run/kubb',
      'mount -o ro /dev/wdb /mnt/kubb',
      'mount -t tmpfs tmpfs /run/kubb',
      'mkdir /run/kubb/upper /run/kubb/work',
      'mount -t overlay overlay -o lowerdir=/mnt/kubb,upperdir=/run/kubb/upper,workdir=/run/kubb/work /opt/kubb',
    ].join(' && '),
  ],
  { user: 'root' },
)
if (mounted.exitCode !== 0) throw new Error(`Could not mount the sandbox disk: ${mounted.stderr}`)
// The guest speaks plain HTTP to the npm registry and the Kubb registry, which the page answers with fetch(). runner.mjs
// serves the Kubb registry on port 7001 and the npm registry on port 7002.
const env = [
  'PATH=/opt/kubb/bin:$PATH',
  'LD_LIBRARY_PATH=/opt/kubb/lib',
  'NODE_ENV=production',
  // `kubb add` saves an extension as a devDependency, which npm skips under NODE_ENV=production.
  'NPM_CONFIG_INCLUDE=dev',
  'NPM_CONFIG_REGISTRY=http://localhost:7002/',
  'NPM_CONFIG_UPDATE_NOTIFIER=false',
  // Kubb v6 has only the registry at kubb.dev, so registry.mjs hands that request to port 7001. v5 takes the address.
  'NODE_OPTIONS=--import=/opt/kubb/project/registry.mjs',
  'KUBB_REGISTRY=http://localhost:7001/registry',
  'KUBB_DISABLE_TELEMETRY=1',
].join(' ')
// In a session of its own, so it outlives this command and the snapshot. As root, which owns the disk's files.
await kernel.exec('sh', ['-c', `${env} setsid node runner.mjs >/tmp/runner.log 2>&1 </dev/null &`], { cwd: '/opt/kubb/project', user: 'root' })

const { runner, close } = await openRunnerSession(kernel, project)
await runner.connect({ managed: true, runner: { slug: 'sandbox' }, studioVersion: 'snapshot' })
// Loads Kubb. The config has no plugin yet, so no file comes out.
await runner.startGeneration({ run: { id: 'warm-up' }, config: {} }).result()
await close()
// Lets the runner see the connection end, so the snapshot holds an idle runner.
await delay(500)

const snapshot = encodeSnapshot(await kernel.snapshot({ stop: true }))
writeFileSync(`${dist}/kubb.snap.gz`, gzipSync(snapshot, { level: 9 }))
console.log(`Warmed up. Snapshot: ${Math.round(snapshot.length / 2 ** 20)} MiB.`)
// No process.exit() here: the stopped kernel leaves nothing that keeps the process alive, and on Node 24 process.exit()
// can wait forever for a V8 thread that waits for a garbage collection (https://github.com/nodejs/node/issues/64274).
