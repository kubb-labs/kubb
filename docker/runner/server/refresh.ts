import { fileURLToPath } from 'node:url'
import { createProjectRefresher } from './utils/projectRefresher.ts'

// The Dockerfile runs this before the runner, from dist/, next to the image/ folder it copied.
createProjectRefresher({ image: fileURLToPath(new URL('../image', import.meta.url)) }).refresh()
