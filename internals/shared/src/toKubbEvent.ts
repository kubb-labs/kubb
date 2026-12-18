import type { KubbEventPayloads, KubbEventType, GenerationHookPayloads, GenerationHookType, KubbStep } from './kubbEvents.ts'

/**
 * A Kubb event before it gets its envelope: the name and the payload.
 */
export type SerializedEvent = { [TType in KubbEventType]: { type: TType; data: KubbEventPayloads[TType] } }[KubbEventType]

// One entry per hook. `null` sends no event for a hook that says nothing the other events do not.
type Converters = { [TType in GenerationHookType]: (data: GenerationHookPayloads[TType]) => SerializedEvent | null }

const stepStart = (step: KubbStep) => (): SerializedEvent => ({ type: 'kubb:step:start', data: { step } })
const stepEnd = (step: KubbStep) => (): SerializedEvent => ({ type: 'kubb:step:end', data: { step } })
const message =
  (level: KubbEventPayloads['kubb:message']['level']) =>
  ([ctx]: [ctx: { message: string; info?: string; stack?: string }]): SerializedEvent => ({ type: 'kubb:message', data: { level, ...ctx } })

const converters: Converters = {
  'kubb:generation:start': ([ctx]) => ({ type: 'kubb:start', data: { command: 'generate', ...ctx } }),
  'kubb:build:start': ([ctx]) => ({ type: 'kubb:step:end', data: { step: 'parse', ...ctx } }),
  'kubb:build:end': ([ctx]) => ({ type: 'kubb:step:end', data: { step: 'plugins', ...ctx } }),
  'kubb:plugin:start': ([{ plugin }]) => ({
    type: 'kubb:action:start',
    data: { id: `plugin:${plugin.name}`, kind: 'plugin', step: 'plugins', name: plugin.name },
  }),
  'kubb:plugin:end': ([{ plugin, duration, success }]) => ({
    type: 'kubb:action:end',
    data: { id: `plugin:${plugin.name}`, kind: 'plugin', step: 'plugins', name: plugin.name, duration, success },
  }),
  'kubb:files:processing:start': ([{ total }]) => ({ type: 'kubb:step:start', data: { step: 'files', total } }),
  'kubb:files:processing:update': ([{ files }]) => ({
    type: 'kubb:step:progress',
    data: { step: 'files', completed: files.at(-1)?.processed, total: files.at(-1)?.total, items: files.map(({ file }) => file) },
  }),
  'kubb:files:processing:end': ([ctx]) => ({ type: 'kubb:step:end', data: { step: 'files', ...ctx } }),
  'kubb:format:start': stepStart('format'),
  'kubb:format:end': stepEnd('format'),
  'kubb:lint:start': stepStart('lint'),
  'kubb:lint:end': stepEnd('lint'),
  'kubb:commands:start': stepStart('commands'),
  'kubb:commands:end': stepEnd('commands'),
  'kubb:command:start': ([ctx]) => ({ type: 'kubb:action:start', data: { kind: 'command', ...ctx } }),
  'kubb:command:line': ([ctx]) => ({ type: 'kubb:action:output', data: ctx }),
  'kubb:command:end': ([ctx]) => ({ type: 'kubb:action:end', data: { kind: 'command', ...ctx } }),
  'kubb:info': message('info'),
  'kubb:success': message('success'),
  'kubb:warn': message('warn'),
  'kubb:error': message('error'),
  'kubb:diagnostic': ([ctx]) => ({ type: 'kubb:diagnostic', data: ctx }),
  'kubb:generation:summary': ([ctx]) => ({ type: 'kubb:result', data: ctx }),
  // `kubb:generation:summary` follows it and ends the run.
  'kubb:generation:end': () => null,
  'kubb:lifecycle:start': () => null,
  'kubb:lifecycle:end': () => null,
}

/**
 * The event of one hook payload, or `null` for a hook that sends none, such as `kubb:lifecycle:start`.
 *
 * @example
 * ```ts
 * toKubbEvent({ type: 'kubb:format:start', data: [] })
 * // { type: 'kubb:step:start', data: { step: 'format' } }
 * ```
 */
export function toKubbEvent<TType extends GenerationHookType>({ type, data }: { type: TType; data: GenerationHookPayloads[TType] }): SerializedEvent | null {
  const convert = converters[type] as (data: GenerationHookPayloads[TType]) => SerializedEvent | null

  return convert(data)
}
