import type { ast } from '@kubb/kit'
import { getExternalDocs } from '@kubb/schema-json'
import type { TagObject } from '../document/document.ts'

export function toInputTags(tags: Array<TagObject>): Array<ast.InputTag> {
  return tags.filter((tag) => typeof tag.name === 'string').map(toInputTag)
}

function toInputTag({ name, summary, description, parent, kind, externalDocs }: TagObject): ast.InputTag {
  const docs = getExternalDocs(externalDocs)
  return {
    name,
    ...(typeof summary === 'string' && { summary }),
    ...(typeof description === 'string' && { description }),
    ...(typeof parent === 'string' && { parent }),
    ...(typeof kind === 'string' && { kind }),
    ...(docs && { externalDocs: docs }),
  }
}
