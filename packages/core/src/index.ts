export { injectFile, kubbContext, memo, requirePlugin, setOptions, tryUseKubb, useConfig, useKubb, useOptions, withContext } from './composables.ts'
export type { KubbContext } from './composables.ts'
export { DiagnosticError, Diagnostics } from './diagnostics.ts'
export type { DiagnosticFormatOptions, DiagnosticPosition, SerializedDiagnostic } from './formatDiagnostic.ts'
export { camelCase, pascalCase } from '@internals/utils'
export { createKubb, hasOutputPasses, Kubb } from './kubb.ts'
export { logLevel } from './generationResult.ts'
export { type PrintSummaryOptions, printSummary } from './summary/printSummary.ts'
export { createRenderer, defineRenderer } from './renderer.ts'
export { createStorage, defineStorage } from './storage.ts'
export {
  type AdapterDefinition,
  createAdapter,
  defineParser,
  type DeprecatedParsers,
  type InlineHook,
  type Parser,
  type ParserBuildDefinition,
  type ParserDefinition,
  type ParserFactory,
} from './deprecated.ts'
export { assertPluginOption, definePlugin } from './plugin.ts'
export { Driver, KubbDriver } from './driver.ts'
export { checkoutGitInput } from './gitInput.ts'
export { createHarness, defaultSecurity, Harness, nodeTransport } from './harness/index.ts'
export type { Security, SecurityNet, SecurityRead, Transport } from './harness/index.ts'
export { isPublicAddress } from '@internals/utils'
export { getInputKind } from './input.ts'
export { cacheStorage, resolveCacheDir } from './storages/cacheStorage.ts'
export { createLockfile, LOCKFILE_NAME, Lockfile } from './lockfile.ts'
export type { LockfileOptions } from './lockfile.ts'
export { fsStorage } from './storages/fsStorage.ts'
export { kubbStorage, resolveKubbDir } from './storages/kubbStorage.ts'
export { memoryStorage } from './storages/memoryStorage.ts'
export { addGenerator, addMacro, createResolver, defineGenerator, defineResolver, Resolver, setMacros, setResolver, toFilePath } from './moved.ts'

export { Hookable } from './hookable.ts'
export { runCommand, type CommandResult, type RunCommandOptions } from './output/runCommand.ts'
export { runHook, type HookResult, type RunHookOptions } from './output/runHook.ts'
export { runOutputPasses, type RunOutputPassesOptions } from './output/runOutputPasses.ts'

export type {
  Adapter,
  AdapterFactory,
  AdapterFactoryOptions,
  AdapterParseOptions,
  AdapterParseResult,
  AdapterSource,
  AdapterType,
  AdapterValidateOptions,
  SourceRange,
} from './adapter.ts'
export type {
  Diagnostic,
  DiagnosticDoc,
  DiagnosticKind,
  DiagnosticLocation,
  DiagnosticSeverity,
  PerformanceDiagnostic,
  ProblemCode,
  ProblemDiagnostic,
  ProblemOptions,
  UpdateDiagnostic,
} from './diagnostics.ts'
export type { CreateKubbOptions, KubbOptions, GenerateConfigsOptions, ConfigGenerateResult, GenerateOptions, GenerateResult } from './kubb.ts'
export type { FileChange, FileChanges, FileStatus, GenerationResult, Versions } from './generationResult.ts'
export { formatFileRow } from './summary/plainSummary.ts'
export type { SummaryRenderer } from './summary/summary.ts'
export type { Report } from './summary/report.ts'
export type { Renderer, RendererFactory } from './renderer.ts'
export type { Storage } from './storage.ts'
export type { InputKind } from './input.ts'
export type {
  ExtensionDependencies,
  ExtensionDependency,
  ExtensionDependencyRecord,
  ExtensionFactory,
  ExtensionKind,
  ExtensionMeta,
  ExtensionSetup,
  ExtensionSetupContext,
} from './extension.ts'
export { checkCompatibility, defineExtension, resolveMeta, resolveOptions } from './extension.ts'
export { type InstalledPackage, readInstalledPackages } from './installedPackages.ts'
export { isExtensionManifest, isPackageName, isRegistryEntry, manifestProblems } from './manifest.ts'
export type {
  ExtensionManifest,
  ExtensionManifestCapability,
  ExtensionManifestOption,
  JSONValue,
  RegistryArtifact,
  RegistryDetail,
  RegistryEntry,
  RegistryGuide,
  RegistryIndex,
} from './manifest.ts'
export type { Memo, MemoKey, MemoValue } from './memo.ts'
export {
  createFileInliner,
  createFilePrinter,
  FileInliner,
  type FileInlinerOptions,
  FilePrinter,
  type FilePrinterOptions,
  findDeclarations,
  type ImportExtension,
  type InlineResult,
  type InlineTarget,
  print,
  type TsNode,
} from './typescript/index.ts'
export type {
  Exclude,
  Filter,
  Group,
  Include,
  KubbPluginEndContext,
  KubbPluginSetupContext,
  KubbPluginStartContext,
  NormalizedPlugin,
  Output,
  OutputMode,
  OutputOptions,
  Override,
  Plugin,
  PluginDefinition,
  PluginFactory,
  PluginOptions,
  PluginType,
  PluginName,
  PluginVisitContext,
  PluginVisitHooks,
  ResolvedPluginOptions,
  ResolvePluginOptions,
  BannerMeta,
} from './plugin.ts'
export * from './types.ts'
