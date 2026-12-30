import * as z from 'zod/mini'
import type { KubbActionKind, KubbCommand, KubbEventPayloads, KubbStep } from './kubbEvents.ts'

const text = z.optional(z.string())
const count = z.optional(z.number())
const texts = z.optional(z.array(z.string()))

// Annotated with the open type, so the names a reader can expect stay in the type and any other name still parses.
const step: z.ZodMiniType<KubbStep> = z.string().check(z.describe('`parse`, `plugins`, `files`, `format`, `lint`, `commands`, or a step a later runner adds.'))
const command: z.ZodMiniType<KubbCommand> = z.string().check(z.describe('What the run executes, such as `generate` or `validate`.'))
const actionKind: z.ZodMiniType<KubbActionKind> = z.string().check(z.describe('`plugin`, `command`, or a kind a later runner adds.'))
const status: z.ZodMiniType<KubbEventPayloads['kubb:result']['status']> = z
  .string()
  .check(z.describe('`success`, `failed`, `warning`, `planned`, `canceled`, or a status a later runner adds. Read one you do not know as a warning.'))

/**
 * The payload of each event as a schema. `kubbEvents.test.ts` fails when one differs from {@link KubbEventPayloads}.
 */
export const payloadSchemas = {
  'kubb:start': z.object({
    command,
    name: text.check(z.describe('The name of the config.')),
    plugins: count.check(z.describe('How many plugins the run starts.')),
    kubbVersion: text,
    capabilities: texts.check(z.describe('What the runner supports beside these events. Skip a value you do not know.')),
    protocol: count.check(z.describe('The version of this event format. A Kubb 5 runner leaves it out.')),
  }),
  'kubb:step:start': z.object({
    step,
    label: text.check(z.describe('The heading of a step the reader has no label for.')),
    total: count.check(z.describe('How many items the step works through, such as the files to write.')),
  }),
  'kubb:step:progress': z.object({
    step,
    completed: count,
    total: count,
    items: texts.check(z.describe('What the step just finished, such as the paths of the files it wrote.')),
    nodes: z
      .optional(z.object({ completed: z.number(), total: z.number() }))
      .check(z.describe('How many schemas and operations every plugin visited. Only the `plugins` step sends it.')),
  }),
  'kubb:step:end': z.object({
    step,
    config: z.optional(z.object({ name: text })),
    adapter: z.optional(z.object({ name: z.string() })),
    nodeCounts: z.optional(z.object({ schemas: z.number(), operations: z.number() })).check(z.describe('What the spec holds, from the `parse` step.')),
    title: text.check(z.describe("The spec's `info.title`.")),
    input: text.check(z.describe('The spec as a path relative to the project root, or a URL without its query.')),
    files: z.optional(z.array(z.object({ path: z.string(), name: z.string() }))).check(z.describe('The files the plugins built, from the `plugins` step.')),
    outputDir: text,
    total: count.check(z.describe('How many files the `files` step went through.')),
    unchanged: count.check(z.describe('How many of them already held the same content.')),
  }),
  'kubb:action:start': z.object({
    id: text,
    kind: actionKind,
    step: z.optional(step),
    name: text.check(z.describe('The plugin, or the label of a named `output.postGenerate` command.')),
    command: text,
    args: texts,
  }),
  'kubb:action:output': z.object({ id: z.string(), line: z.string() }),
  'kubb:action:end': z.object({
    id: text,
    kind: actionKind,
    step: z.optional(step),
    name: text,
    command: text,
    args: texts,
    success: z.boolean(),
    duration: count.check(z.describe("The plugin's own time in milliseconds.")),
    exitCode: count.check(z.describe('Set for a command that ran and failed.')),
    error: z.optional(z.object({ message: z.string(), stack: text })),
  }),
  'kubb:message': z.object({
    level: z.enum(['info', 'success', 'warn', 'error']),
    message: z.string(),
    info: text,
    stack: text,
    details: texts.check(z.describe('The lines under the message.')),
  }),
  'kubb:diagnostic': z.object({
    code: z.string().check(z.describe('A stable code, such as `KUBB_REF_NOT_FOUND`. `docsUrl` explains it.')),
    message: z.string(),
    severity: z.string().check(z.describe('`error`, `warning`, or `info`.')),
    location: z.optional(z.object({ kind: z.string(), pointer: text, ref: text })),
    help: text,
    plugin: text,
    stack: text,
    position: z
      .optional(z.object({ file: z.string(), line: z.number(), column: z.number() }))
      .check(z.describe('Where the problem sits in the spec. Left out for a URL, inline data, or a file outside the project root.')),
    docsUrl: text,
  }),
  'kubb:result': z.object({
    duration: z.number().check(z.describe('Milliseconds the run took.')),
    status,
    label: text.check(z.describe('The outcome in words.')),
    details: texts,
    fileCount: count,
    failedPlugins: count,
    errors: count,
    warnings: count,
  }),
}

/**
 * One event of a run, as `kubb generate --reporter json` prints it. `schemas/kubb-event.json` is generated from it: run
 * `pnpm test kubbEvents -u` after a change here.
 */
export const kubbEventSchema = z
  .union(
    Object.entries(payloadSchemas).map(([type, data]) =>
      z.object({
        seq: count.check(z.describe('The place of the event in its run, from 0. A gap is an event a full queue dropped.')),
        run: z.object({ id: z.string() }),
        timestamp: z.number().check(z.describe('When it happened, in milliseconds since 1970.')),
        type: z.literal(type),
        data,
      }),
    ),
  )
  .check(
    z.meta({
      $id: 'https://kubb.dev/schemas/kubb-event.json',
      title: 'Kubb event',
      description:
        'One event of a Kubb run. `kubb generate --reporter json` prints one per line, and a runner sends them to Kubb Studio. Skip an event type and a field you do not know: a later version can add one.',
    }),
  )
