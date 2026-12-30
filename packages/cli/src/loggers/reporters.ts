import { relative, resolve } from 'node:path'
import process from 'node:process'
import { toPosixPath } from '@internals/utils'
import { Diagnostics, getEventSource, type KubbEvent } from '@kubb/core'

/**
 * What `--reporter` accepts: the terminal output alone, one JSON event per line in its place, or GitHub annotations
 * beside it.
 */
export type Reporter = 'default' | 'json' | 'github'

const ANNOTATIONS = new Map([
  ['error', 'error'],
  ['warning', 'warning'],
  ['warn', 'warning'],
  ['info', 'notice'],
])

export type Annotation = { severity: string; title: string; message: string; position?: { file: string; line: number; column: number } }

// A message or a path can hold what a workflow command gives a meaning, so it is escaped as `@actions/core` does.
const escapeData = (text: string) => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
const escapeProperty = (text: string) => escapeData(text).replaceAll(':', '%3A').replaceAll(',', '%2C')

/**
 * One GitHub workflow command, which shows `message` on the workflow run and on the line of the pull request it is
 * about.
 *
 * @example
 * `formatAnnotation({ severity: 'error', title: 'KUBB_REF_NOT_FOUND', message: 'No Pet' }) // '::error title=KUBB_REF_NOT_FOUND::No Pet'`
 */
export function formatAnnotation({ severity, title, message, position }: Annotation): string {
  const { file, line, column } = position ?? {}
  const properties = Object.entries({ title, file, line, col: column }).flatMap(([key, value]) =>
    value === undefined ? [] : [`${key}=${escapeProperty(String(value))}`],
  )

  return `::${ANNOTATIONS.get(severity) ?? 'notice'} ${properties.join(',')}::${escapeData(message)}`
}

// GitHub reads a path from the root of the repository, and an event has it from the root of the config.
function toWorkspacePath({ file, root }: { file: string; root: string }): string {
  return toPosixPath(relative(process.env.GITHUB_WORKSPACE ?? process.cwd(), resolve(root, file)))
}

class GithubReporter {
  readonly #write: (line: string) => void
  #root = process.cwd()

  constructor(write: (line: string) => void) {
    this.#write = write
  }

  push(event: KubbEvent): void {
    if (event.type === 'kubb:start') this.#root = resolve(getEventSource(event)?.root ?? '.')
    if (event.type === 'kubb:message') this.#pushMessage(event.data)
    if (event.type === 'kubb:diagnostic') this.#pushDiagnostic(event.data)
  }

  #pushMessage({ level, message }: (KubbEvent & { type: 'kubb:message' })['data']): void {
    if (level === 'error' || level === 'warn') this.#write(formatAnnotation({ severity: level, title: 'Kubb', message }))
  }

  #pushDiagnostic({ code, severity, message, help, docsUrl, position }: (KubbEvent & { type: 'kubb:diagnostic' })['data']): void {
    if (code === Diagnostics.code.updateAvailable) return

    this.#write(
      formatAnnotation({
        severity,
        title: code,
        message: [message, help && `fix: ${help}`, docsUrl && `docs: ${docsUrl}`].filter(Boolean).join('\n'),
        position: position && { ...position, file: toWorkspacePath({ file: position.file, root: this.#root }) },
      }),
    )
  }
}

/**
 * What `reporter` does with each event of a run, or `undefined` for the terminal output alone. `write` gets one line.
 */
export function createReporter({ reporter, write }: { reporter: Reporter; write: (line: string) => void }): ((event: KubbEvent) => void) | undefined {
  if (reporter === 'json') return (event) => write(JSON.stringify(event))
  if (reporter === 'default') return undefined

  const github = new GithubReporter(write)

  return (event) => github.push(event)
}
