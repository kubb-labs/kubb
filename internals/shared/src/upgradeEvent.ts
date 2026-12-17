import type { GenerationEventPayloads, GenerationEventType, GenerationHookPayloads, GenerationHookType, GenerationStep } from './generationEvents.ts'

type Upgraded = { [TType in GenerationEventType]: { type: TType; data: GenerationEventPayloads[TType] } }[GenerationEventType]

// One entry per older name. `null` drops an event that says nothing the newer names do not.
type Upgrades = { [TType in GenerationHookType]?: (data: GenerationHookPayloads[TType]) => Upgraded | null }

const stepStart = (step: GenerationStep) => (): Upgraded => ({ type: 'kubb:step:start', data: [{ step }] })
const stepEnd = (step: GenerationStep) => (): Upgraded => ({ type: 'kubb:step:end', data: [{ step }] })
const message =
  (level: GenerationEventPayloads['kubb:message'][0]['level']) =>
  ([ctx]: [ctx: { message: string; info?: string; stack?: string }]): Upgraded => ({ type: 'kubb:message', data: [{ level, ...ctx }] })

const upgrades: Upgrades = {
  'kubb:generation:start': (data) => ({ type: 'kubb:start', data }),
  'kubb:build:start': ([ctx]) => ({ type: 'kubb:step:end', data: [{ step: 'parse', ...ctx }] }),
  'kubb:build:end': ([ctx]) => ({ type: 'kubb:step:end', data: [{ step: 'plugins', ...ctx }] }),
  'kubb:plugin:start': ([{ plugin }]) => ({ type: 'kubb:action:start', data: [{ id: `plugin:${plugin.name}`, step: 'plugins', name: plugin.name }] }),
  'kubb:plugin:end': ([{ plugin, duration, success }]) => ({
    type: 'kubb:action:end',
    data: [{ id: `plugin:${plugin.name}`, step: 'plugins', name: plugin.name, duration, success }],
  }),
  'kubb:files:processing:start': ([{ total }]) => ({ type: 'kubb:step:start', data: [{ step: 'files', total }] }),
  'kubb:files:processing:update': ([{ files }]) => ({
    type: 'kubb:step:progress',
    data: [{ step: 'files', completed: files.at(-1)?.processed, total: files.at(-1)?.total, items: files.map(({ file }) => file) }],
  }),
  'kubb:files:processing:end': ([ctx]) => ({ type: 'kubb:step:end', data: [{ step: 'files', ...ctx }] }),
  'kubb:format:start': stepStart('format'),
  'kubb:format:end': stepEnd('format'),
  'kubb:lint:start': stepStart('lint'),
  'kubb:lint:end': stepEnd('lint'),
  'kubb:commands:start': stepStart('commands'),
  'kubb:commands:end': stepEnd('commands'),
  'kubb:command:start': (data) => ({ type: 'kubb:action:start', data }),
  'kubb:command:line': (data) => ({ type: 'kubb:action:line', data }),
  'kubb:command:end': (data) => ({ type: 'kubb:action:end', data }),
  'kubb:info': message('info'),
  'kubb:success': message('success'),
  'kubb:warn': message('warn'),
  'kubb:error': message('error'),
  'kubb:generation:summary': (data) => ({ type: 'kubb:result', data }),
  // `kubb:generation:summary` follows it and ends the run.
  'kubb:generation:end': () => null,
  'kubb:lifecycle:start': () => null,
  'kubb:lifecycle:end': () => null,
}

/**
 * Turns an event under a name an older runner sends into its `generationEventTypes` form, and returns `null` for one
 * the newer names leave out. An event that already has a newer name comes back as it is.
 *
 * @example
 * ```ts
 * upgradeEvent({ type: 'kubb:format:start', data: [] })
 * // { type: 'kubb:step:start', data: [{ step: 'format' }] }
 * ```
 */
export function upgradeEvent<TEvent extends { type: string; data: unknown }>(event: TEvent): TEvent | null {
  if (!Object.hasOwn(upgrades, event.type)) return event

  const upgrade = upgrades[event.type as GenerationHookType] as (data: unknown) => Upgraded | null
  const upgraded = upgrade(event.data)

  return upgraded && { ...event, ...upgraded }
}
