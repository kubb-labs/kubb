import './global.ts'
export { DiagnosticError, Diagnostics } from './diagnostics/diagnostics.ts'
export type { DiagnosticFormatOptions, DiagnosticPosition, SerializedDiagnostic } from './diagnostics/format-diagnostic.ts'
export { camelCase, pascalCase } from '@internals/utils'
export { createKubb } from './generate/kubb.ts'
export { checkoutGitInput, type GitInputOptions } from './input/git-input.ts'
export { getInputKind } from './input/input.ts'

export { createRun, type Run, type RunEvent, type RunListener, type RunListenerPayloads, type RunOptions } from './run/create-run.ts'
export { eventName, isLossy, registerEventNames } from './run/events.ts'
export type { KubbActionKind, KubbEvent, KubbEventPayloads, KubbEventType, KubbStep, KubbEventInput } from './run/events.ts'
export { runCommand, type CommandResult, type FinishedCommand, type RunCommandOptions } from './output/run-command.ts'
export { hasOutputPasses, runOutputPasses, type RunOutputPassesOptions } from './output/run-output-passes.ts'

export type {
  Adapter,
  AdapterFactory,
  AdapterParseOptions,
  AdapterParseResult,
  AdapterSource,
  AdapterType,
  AdapterValidateOptions,
  SourceRange,
} from './extension/adapter.ts'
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
} from './diagnostics/diagnostics.ts'
export type { DiagnosticCodes } from './diagnostics/diagnostic-catalog.ts'
export type { ConfigGenerateResult, GenerateConfigsOptions, GenerateOptions, GenerateResult, Kubb, KubbOptions, MultiKubb } from './generate/kubb.ts'
export type { InputKind } from './input/input.ts'
export type {
  ExtensionDependencies,
  ExtensionDependency,
  ExtensionDependencyRecord,
  ExtensionFactory,
  ExtensionKind,
  ExtensionMeta,
  ExtensionSetup,
  ExtensionSetupContext,
} from './extension/extension.ts'
export { checkCompatibility, defineExtension, resolveMeta, resolveOptions } from './extension/extension.ts'
export { type InstalledPackage, readInstalledPackages } from './manifest/installed-packages.ts'
export { isExtensionManifest, isPackageName, isRegistryEntry, manifestProblems } from './manifest/manifest.ts'
export type {
  ExtensionManifest,
  ExtensionManifestOption,
  JSONValue,
  RegistryArtifact,
  RegistryDetail,
  RegistryEntry,
  RegistryGuide,
  RegistryIndex,
} from './manifest/manifest.ts'
export type { Memo, MemoKey, MemoValue } from './run/memo.ts'
export { createFilePrinter, FilePrinter, type FilePrinterOptions, type ImportExtension } from './typescript/file-printer.ts'
export type {
  Filter,
  KubbPluginSetupContext,
  NormalizedPlugin,
  Override,
  Plugin,
  PluginDefinition,
  PluginFactory,
  PluginOptions,
  PluginType,
  PluginName,
  PrinterContext,
  PrinterFactory,
  ProvideName,
  ResolvedPluginOptions,
  ResolvePluginOptions,
  ResolverFor,
  ResolverOf,
  Template,
  TemplateContext,
  TemplateKind,
  TemplateNode,
  TemplateOf,
  TemplateRenderer,
  TemplateResult,
} from './extension/plugin.ts'
export type { BannerMeta, BarrelConfig, BarrelType, Group, Output, OutputMode, OutputOptions, PluginBarrelConfig } from './extension/plugin-output.ts'
export type { FinalizeContext, PluginParts } from './extension/plugin-setup.ts'
export type { FileOptions, FileTarget } from './template/template-file.ts'
export type { From, FromResolver, RefName } from './template/template-from.ts'
export { createResolver, defineResolver, Resolver, toFilePath } from './resolver/resolver.ts'
export type { ResolveOptionsContext } from './resolver/filter-options.ts'
export type {
  ResolveBannerContext,
  ResolveBannerFile,
  ResolveFileOptions,
  ResolveNameOptions,
  ResolvePathOptions,
  ResolverBuildOptions,
  ResolverDefault,
  ResolverFile,
  ResolverFileParams,
  ResolverFilePathParams,
  ResolverInput,
  ResolverPatch,
  ResolverPathParams,
} from './resolver/resolver-options.ts'
export type { CLIOptions, Config, GeneratedFile, Input, PossibleConfig, PostGenerateCommand, UserConfig } from './config/config.ts'
