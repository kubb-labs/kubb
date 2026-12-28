import type { FileNode, InlineLanguage, UserFileNode } from '@kubb/ast'
import type { ExtensionFactory, ExtensionMeta, ExtensionNamed, ExtensionSetup } from './extension.ts'

/**
 * Converts a resolved {@link FileNode} into the final source string that gets
 * written to disk. Kubb ships with TypeScript and TSX parsers. Add your own
 * for new file types (JSON, Markdown, ...).
 */
export type Parser<TMeta extends object = object, TNode = unknown, TOptions extends object = object> = ExtensionNamed & {
  /**
   * The options passed to the parser factory.
   */
  options?: TOptions
  /**
   * Tells whether this parser prints the file. When several parsers match, the last one in the config wins. A file no
   * parser matches is written as its sources, joined. Kubb calls it again after `inline`, which can change `imports` and
   * `sources`, so check the path or `meta` instead.
   *
   * @example
   * `(file) => file.extname === '.md'`
   */
  match(file: FileNode<TMeta>): boolean
  /**
   * Serialize the file's AST into source code.
   */
  parse(file: FileNode<TMeta>): string
  /**
   * Finds the declarations in `text`: each name declared at the top level, with the UTF-16 offset where the name starts,
   * such as `Pet` in `export type Pet = {`. Kubb Studio uses it to link generated code to the spec. Omit it when the
   * language has no declarations to place.
   */
  find?(text: string): Array<{ name: string; offset: number }>
  /**
   * Turn the content of a `copy` file into a file node that `parse` prints. Omit to copy the file verbatim.
   */
  copy?(file: FileNode<TMeta>, source: string): UserFileNode<TMeta>
  /**
   * Render compiler AST nodes for this parser's language into source text.
   * Plugins call this to format the nodes they assemble before handing them
   * back to the parser as `FileNode.sources`.
   */
  print(...nodes: Array<TNode>): string
  /**
   * Moves what this parser's files import from virtual files (marked `inline`, so never written) into them. Kubb calls it
   * once with every file of the run, if this parser prints at least one of them, and it returns the files it rewrote. Omit
   * it when the language has no inline support.
   *
   * An `InlineLanguage` object still works here, through the shared resolver in `@kubb/ast`. That form is deprecated and
   * removed in v6.
   */
  inline?: InlineHook | InlineLanguage
}

/**
 * A parser's `inline` hook. `@kubb/parser-ts` also sets the `InlineLanguage` members on it, so a `@kubb/core` from before
 * the hook, which reads `inline` as an object, still inlines its files.
 */
export type InlineHook = (files: ReadonlyArray<FileNode>) => InlineResult

/**
 * What a parser's `inline` hook returns.
 */
export type InlineResult = {
  /**
   * Files that imported an inline name, rewritten to hold its definition.
   */
  files: Array<FileNode>
  /**
   * Paths of every virtual file of the run, which are not written.
   */
  virtualPaths: Array<string>
  /**
   * One message per name that could not be inlined.
   */
  problems: Array<{ path: string; message: string }>
}

/**
 * The object passed to `defineExtension` with `kind: 'parser'`: the members of a `Parser`, where `parse` also gets the
 * options `setup` set.
 */
export type ParserDefinition<
  TOptions extends object = object,
  TMeta extends object = object,
  TNode = unknown,
  TResolvedOptions extends object = TOptions,
> = Omit<Parser<TMeta, TNode>, 'name' | 'meta' | 'options' | 'parse'> & {
  meta: ExtensionMeta
  /**
   * Takes the user's options and sets the resolved options `parse` receives with `setOptions`. Without a call,
   * `parse` receives the user's options.
   */
  setup?: ExtensionSetup<TOptions, TResolvedOptions>
  /**
   * Serialize the file's AST into source code.
   */
  parse(file: FileNode<TMeta>, context: { options: TResolvedOptions }): string
}

/**
 * The function `defineExtension` returns for a parser. Call it with user options to get a `Parser`.
 */
export type ParserFactory<TOptions extends object = object, TMeta extends object = object, TNode = unknown> = ExtensionFactory<
  'parser',
  TOptions,
  Parser<TMeta, TNode, TOptions>
>
