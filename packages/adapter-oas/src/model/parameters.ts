import { escapePointerToken } from '@internals/utils'
import { pascalCase } from '@kubb/core'
import { ast, macroEnumName } from '@kubb/kit'
import { pickExtensions } from '../oas.ts'
import type { OperationParseContext } from '../operation.ts'
import { scanSchema } from '../schemaDiagnostics.ts'
import type { ParameterObject, SchemaObject } from '../types.ts'
import { getEncodingFields, getExamples, getMediaType, pickStyleFields } from './content.ts'

/**
 * Converts one parameter into a `ParameterNode`, naming an inline schema after the operation and the parameter.
 */
export function parseParameter({
  param,
  pointer,
  parentName,
  options,
  parseSchema,
  refs,
}: Pick<OperationParseContext, 'options' | 'parseSchema' | 'refs'> & { param: ParameterObject; pointer: string; parentName?: string }): ast.ParameterNode {
  const schemaName = parentName && param.name ? pascalCase(`${parentName} ${param.name}`) : undefined
  // A parameter defines either `schema` or `content`, and `content` holds exactly one media type.
  const contentType = param.schema ? undefined : Object.keys(param.content ?? {})[0]
  const mediaType = getMediaType({ content: param.content, contentType, refs })
  const rawSchema = param.schema ?? mediaType?.schema
  const parsed: ast.SchemaNode = rawSchema
    ? parseSchema({ schema: rawSchema as SchemaObject, name: schemaName })
    : ast.factory.createSchema({ type: options.unknownType })
  // An inline enum gets `enumSuffix`, the same as an inline enum on an object property.
  const schema =
    parentName && param.name
      ? ast.macro.apply(parsed, [macroEnumName({ parentName, propName: param.name, enumSuffix: options.enumSuffix })], { depth: 'shallow' })
      : parsed
  if (rawSchema) scanSchema(schema, contentType ? `${pointer}/content/${escapePointerToken(contentType)}/schema` : `${pointer}/schema`)
  return ast.factory.createParameter({
    pointer,
    name: param.name,
    in: param.in,
    schema: {
      ...schema,
      description: param.description ?? schema.description,
    },
    required: param.required ?? false,
    ...pickStyleFields(param),
    ...(contentType !== undefined ? { contentType } : {}),
    ...(mediaType?.encoding && { encoding: getEncodingFields({ encoding: mediaType.encoding }).encoding }),
    ...getExamples(mediaType ?? param, refs),
    ...(param.deprecated && { deprecated: true }),
    ...(param.allowEmptyValue && { allowEmptyValue: true }),
    extensions: pickExtensions(param),
  })
}

/**
 * Spreads a form-encoded OpenAPI 3.2 `querystring` object into one query parameter per property. Another content type stays whole.
 */
export function spreadQuerystring(param: ast.ParameterNode): Array<ast.ParameterNode> {
  if (param.in !== 'querystring') return [param]
  const schema = ast.ref.getSchema(param.schema)
  const formEncoded = !param.contentType || ast.mediaType.getBase(param.contentType) === 'application/x-www-form-urlencoded'
  if (schema.type !== 'object' || !formEncoded) return [param]
  return schema.properties.map((property) => {
    const { style, explode, allowReserved } = param.encoding?.[property.name] ?? {}
    return ast.factory.createParameter({
      ...(param.pointer ? { pointer: param.pointer } : {}),
      name: property.name,
      in: 'query',
      schema: property.schema,
      required: param.required && property.required,
      ...(style !== undefined && { style }),
      ...(explode !== undefined && { explode }),
      ...(allowReserved !== undefined && { allowReserved }),
      ...(param.extensions && { extensions: param.extensions }),
    })
  })
}
