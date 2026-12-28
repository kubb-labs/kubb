export { ast } from '@kubb/ast'
export * as casing from './casing.ts'
export * as text from './text.ts'
export {
  addGenerator,
  addMacro,
  addTemplate,
  camelCase,
  createPrinter,
  defineGenerator,
  extractRefName,
  injectFile,
  isStringType,
  macroSimplifyUnion,
  pascalCase,
  provide,
  setMacros,
  setOptions,
  setPrinter,
  setResolver,
  syncSchemaRef,
} from './deprecated.ts'
export type { Generator, GeneratorContext } from './deprecated.ts'
export { defineMacro, definePrinter } from './authoring.ts'
export { Url } from './url.ts'
export { createRenamer, Renamer } from '@internals/utils'
export type { RenamerAssignOptions, RenamerEmits } from '@internals/utils'
export { macroDedupeUnion } from './macros/macroDedupeUnion.ts'
export { enumPrimitive, macroDiscriminatorEnum } from './macros/macroDiscriminatorEnum.ts'
export { macroEnumName } from './macros/macroEnumName.ts'
export { operationKey } from './resolvers/operationKey.ts'
export { resolverCasedFile } from './resolvers/resolverCasedFile.ts'
export { resolverOperationParams } from './resolvers/resolverOperationParams.ts'
export { resolverOperationResponse } from './resolvers/resolverOperationResponse.ts'
export { mergeAdjacentObjectsLazy } from './utils/mergeAdjacentSchemas.ts'
export { childName, enumPropName } from './utils/names.ts'
export { assertPluginOption, assertValidConfig, assertTree } from './asserts.ts'
export { snapshotTree } from './snapshotTree.ts'
export {
  createAdapter,
  createHarness,
  createRenderer,
  createStorage,
  defineParser,
  defineStorage,
  Diagnostics,
  fsStorage,
  Harness,
  Hookable,
  isExtensionManifest,
  kubbContext,
  manifestProblems,
  memo,
  memoryStorage,
  requirePlugin,
  tryUseKubb,
  useConfig,
  useKubb,
  useOptions,
  withContext,
} from '@kubb/core'
export { getResolver } from './composables.ts'
export { defineTemplate } from './template.ts'
export { file } from './file.ts'
export type { FileOptions, FileTarget } from './file.ts'
export { code } from './code.ts'
export type { Code, CodeValue } from './code.ts'
export { from } from './from.ts'
export type { From, FromResolver, RefName } from './from.ts'
export { createResolver, defineResolver, Resolver, toFilePath } from './resolver/resolver.ts'
export { defineExtension, definePlugin } from './extension.ts'
export type { KitSetupContext } from './extension.ts'
export type { PluginParts, ProvidedPart } from './setup.ts'
export type { AdapterContext, AdapterDefinition } from './adapter/specAdapter.ts'
export type { AdapterDocument } from './adapter/document.ts'
export type { ProvideName, PluginType, PrinterContext, PrinterFactory, Template, TemplateContext, TemplateKind } from './types.ts'
export type { ResolveOptionsContext } from './resolver/resolveOptions.ts'
export type {
  ResolveBannerContext,
  ResolveBannerFile,
  ResolveFileOptions,
  ResolveImportsOptions,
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
} from './resolver/types.ts'
export type {
  Adapter,
  AdapterFactory,
  AdapterFactoryOptions,
  AdapterParseOptions,
  AdapterParseResult,
  AdapterSource,
  AdapterType,
  AdapterValidateOptions,
  BannerMeta,
  Config,
  Diagnostic,
  DiagnosticLocation,
  Exclude,
  ExtensionDependencies,
  ExtensionDependency,
  ExtensionDependencyRecord,
  ExtensionFactory,
  ExtensionKind,
  ExtensionManifest,
  ExtensionManifestCapability,
  ExtensionManifestOption,
  ExtensionMeta,
  ExtensionSetup,
  ExtensionSetupContext,
  Filter,
  Group,
  Include,
  InlineResult,
  KubbHooks,
  KubbPluginEndContext,
  KubbPluginSetupContext,
  KubbPluginStartContext,
  Memo,
  NormalizedPlugin,
  Output,
  OutputOptions,
  Override,
  Parser,
  ParserDefinition,
  ParserFactory,
  Plugin,
  PluginDefinition,
  PluginFactory,
  PluginOptions,
  PluginVisitContext,
  PluginVisitHooks,
  Renderer,
  RendererFactory,
  ResolvedPluginOptions,
  Security,
  Storage,
  Transport,
} from '@kubb/core'
