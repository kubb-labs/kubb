import type { GenerationEventPayloads, GenerationEventType, GenerationHookPayloads, GenerationHookType, GenerationStep } from './generationEvents.ts'

type Upgraded = { [TType in GenerationEventType]: { type: TType; data: GenerationEventPayloads[TType] } }[GenerationEventType]

// One entry per older name. `null` drops an event that says nothing the newer names do not.
type Upgrades = { [TType in GenerationHookType]?: (data: GenerationHookPayloads[TType]) => Upgraded | null }

const stepStart = (step: GenerationStep) => (): Upgraded => ({ type: 'kubb:step:start', data: { step } })
const stepEnd = (step: GenerationStep) => (): Upgraded => ({ type: 'kubb:step:end', data: { step } })
const message =
  (level: GenerationEventPayloads['kubb:message']['level']) =>
  ([ctx]: [ctx: { message: string; info?: string; stack?: string }]): Upgraded => ({ type: 'kubb:message', data: { level, ...ctx } })

const upgrades: Upgrades = {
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
  'kubb:command:line': ([ctx]) => ({ type: 'kubb:action:line', data: ctx }),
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
 * Turns an event an older runner sends into its `currentGenerationEventTypes` form, and returns `null` for one the newer
 * names leave out. An older event carries its payload as a list, which is how one is told from a newer event: that
 * one comes back as it is. An envelope that carries a `version` comes back as version 2.
 *
 * @example
 * ```ts
 * upgradeEvent({ type: 'kubb:format:start', data: [] })
 * // { type: 'kubb:step:start', data: { step: 'format' } }
 * ```
 */
export function upgradeEvent<TEvent extends { type: string; data: unknown }>(event: TEvent): TEvent | null {
  if (!Array.isArray(event.data) || !Object.hasOwn(upgrades, event.type)) return event

  const upgrade = upgrades[event.type as GenerationHookType] as (data: unknown) => Upgraded | null
  const upgraded = upgrade(event.data)

  if (!upgraded) return null

  // An envelope moves to version 2 with its payload, so its version says which names and shape it carries.
  return { ...event, ...upgraded, ...('version' in event && { version: 2 }) }
}
