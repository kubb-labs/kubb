/**
 * The code that `@kubb/cli`, `@kubb/studio`, `@kubb/build`, and `unplugin-kubb` share: the config loader, the config
 * editor, and the run summary. It is an entry of `@kubb/core` so it ships once.
 *
 * Not a public API. It can change in any release.
 */
export { MAX_BUILD_BYTES, type BranchBuildChanges, type BuildChanges, type BuildUploadMetadata, type PublishedBuild } from './studio/build-upload.ts'
export type { LoadConfigFileOptions } from './config/config-file.ts'
export { KUBB_CONFIG_FILENAME, configFileCandidates, findConfigFile, getConfigFolder, loadConfigFile } from './config/config-file.ts'
export { loadConfigs } from './config/load-configs.ts'
export { BUNDLED_PACKAGES, KUBB_PACKAGE_NAME } from './config/kubb-package.ts'
export { exitCode } from './terminal/exit-code.ts'
export { generateConfigFile, initDefaults } from './config-editor/generate-config-file.ts'
export { DEFAULT_ADAPTER, editConfig, editConfigFile } from './config-editor/edit-config.ts'
export { readConfig, readImports } from './config-editor/read-config.ts'
export {
  isAllowedPlugin,
  isOptionValue,
  isOutputKey,
  isOutputValue,
  isPlainObject,
  isSafeKey,
  pickOutput,
  toExportName,
  toPackageName,
  toPluginName,
} from './config-editor/edit-rules.ts'
export {
  ConfigEditOperation,
  extensionKinds,
  type ConfigEdit,
  type ConfigEditOutcome,
  type ConfigFileView,
  type ConfigRef,
  type ConfigView,
  type ExtensionEntry,
  type InstalledExtensions,
  type OptionsView,
  type OptionValue,
  type PluginView,
} from './config-editor/config-edit.ts'
export { hashOf } from './generation/file-changes.ts'
export { type ChangedFile, generationFailure, toGenerationResult } from './generation/generation-result.ts'
export { logLevel } from './generation/log-level.ts'
export { formatters, linters } from '../output/output-tools.ts'
export { printSummary } from './summary/print-summary.ts'
export { createTimeline } from './generation/timeline.ts'
export type { Step, StepKey, StepLine, Timeline } from './generation/timeline.ts'
export { defaultStudioUrl, publicApiUrl, secureUrl } from './studio/studio-url.ts'
