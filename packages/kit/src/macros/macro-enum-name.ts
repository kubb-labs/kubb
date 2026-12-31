import { ast } from '@kubb/ast'
import { defineMacro } from './define-macro.ts'
import { enumPropName } from '../naming/schema-names.ts'

export type MacroEnumNameProps = {
  parentName: string | null | undefined
  propName: string
  enumSuffix: string
}

/**
 * Builds a macro that names an inline enum schema from its parent and property name. Boolean enums
 * are left anonymous. Non-enum nodes are returned unchanged.
 *
 * @example
 * ```ts
 * const macro = macroEnumName({ parentName: 'Pet', propName: 'status', enumSuffix: 'enum' })
 * const named = ast.macro.apply(propSchema, [macro], { depth: 'shallow' })
 * ```
 */
export function macroEnumName({ parentName, propName, enumSuffix }: MacroEnumNameProps): ast.Macro {
  return defineMacro({
    name: 'enum-name',
    schema(node) {
      const enumNode = ast.schema.narrow(node, 'enum')

      if (enumNode?.primitive === 'boolean') return { ...node, name: null }
      if (enumNode) return { ...node, name: enumPropName(parentName, propName, enumSuffix) }

      return undefined
    },
  })
}
