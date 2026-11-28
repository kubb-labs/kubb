import { escapePointerToken } from '@internals/utils'
import { pascalCase } from '@kubb/core'
import { ast, macroEnumName } from '@kubb/kit'
import { pickExtensions } from '../oas.ts'
import type { OperationParseContext } from '../operation.ts'
import { scanSchema } from '../schemaDiagnostics.ts'
import type { MediaTypeObject, ParameterObject, SchemaObject } from '../types.ts'
import { getEncodingFields, getExamples, getMediaType, pickStyleFields } from './content.ts'

export type ParameterContext = Pick<OperationParseContext, 'options' | 'parseSchema' | 'refs'> & {
  param: ParameterObject
  pointer: string
  parentName?: string
}
type ResolvedMedia = { contentType?: string; mediaType: MediaTypeObject | null }

// An inline enum gets `enumSuffix`, the same as an inline enum on an object property.
function withEnumName({
  schema,
  param,
  parentName,
  options,
}: Pick<ParameterContext, 'param' | 'parentName' | 'options'> & { schema: ast.SchemaNode }): ast.SchemaNode {
  if (!parentName || !param.name) return schema
  return ast.macro.apply(schema, [macroEnumName({ parentName, propName: param.name, enumSuffix: options.enumSuffix })], { depth: 'shallow' })
}

function parseParameterSchema(ctx: ParameterContext & ResolvedMedia): ast.SchemaNode {
  const { param, pointer, parentName, options, parseSchema, contentType, mediaType } = ctx
  const rawSchema = param.schema ?? mediaType?.schema
  const schemaName = parentName && param.name ? pascalCase(`${parentName} ${param.name}`) : undefined
  const parsed = rawSchema ? parseSchema({ schema: rawSchema as SchemaObject, name: schemaName }) : ast.factory.createSchema({ type: options.unknownType })
  const schema = withEnumName({ schema: parsed, param, parentName, options })
  if (rawSchema) scanSchema(schema, contentType ? `${pointer}/content/${escapePointerToken(contentType)}/schema` : `${pointer}/schema`)
  return schema
}

function parameterFields({ param, refs, contentType, mediaType }: Pick<ParameterContext, 'param' | 'refs'> & ResolvedMedia) {
  return {
    ...pickStyleFields(param),
    ...(contentType !== undefined ? { contentType } : {}),
    ...(mediaType?.encoding && { encoding: getEncodingFields({ encoding: mediaType.encoding }).encoding }),
    ...getExamples(mediaType ?? param, refs),
    ...(param.deprecated && { deprecated: true }),
    ...(param.allowEmptyValue && { allowEmptyValue: true }),
  }
}

/**
 * Converts one parameter into a `ParameterNode`, naming an inline schema after the operation and the parameter.
 */
export function parseParameter(ctx: ParameterContext): ast.ParameterNode {
  const { param, pointer, refs } = ctx
  // A parameter defines either `schema` or `content`, and `content` holds exactly one media type.
  const contentType = param.schema ? undefined : Object.keys(param.content ?? {})[0]
  const mediaType = getMediaType({ content: param.content, contentType, refs })
  const schema = parseParameterSchema({ ...ctx, contentType, mediaType })
  return ast.factory.createParameter({
    pointer,
    name: param.name,
    in: param.in,
    schema: {
      ...schema,
      description: param.description ?? schema.description,
    },
    required: param.required ?? false,
    ...parameterFields({ param, refs, contentType, mediaType }),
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
