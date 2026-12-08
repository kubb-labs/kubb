import { fileURLToPath } from 'node:url'
import { refreshProject } from './utils/refreshProject.ts'

// The Dockerfile runs this before the runner, from dist/, next to the image/ folder it copied.
refreshProject({ image: fileURLToPath(new URL('../image', import.meta.url)) })
