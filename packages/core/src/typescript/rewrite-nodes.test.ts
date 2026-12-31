import { describe, expect, it } from 'vitest'
import { ast, type CodeNode } from '@kubb/ast'
import { rewriteNodes } from './rewrite-nodes.ts'
import type { InlineTextKind } from './rewrite-nodes.ts'

const { createArrowFunction, createConst, createFunction, createText } = ast.factory

function kinds(nodes: Array<CodeNode>): Array<[string, InlineTextKind]> {
  const found: Array<[string, InlineTextKind]> = []
  rewriteNodes(nodes, (text, kind) => {
    found.push([text, kind])
    return text
  })
  return found
}

describe('rewriteNodes', () => {
  it.each([
    {
      node: createFunction({ name: 'f', params: 'pet: Pet', generics: 'T = Pet', returnType: 'Pet', nodes: [createText('return pet')] }),
      expected: [
        ['pet: Pet', 'parameters'],
        ['T = Pet', 'typeParameters'],
        ['Pet', 'type'],
        ['return pet', 'body'],
      ],
    },
    {
      node: createConst({ name: 'c', nodes: [createArrowFunction({ name: 'f', params: 'pet: Pet', nodes: [createText('pet')] })] }),
      expected: [
        ['pet: Pet', 'parameters'],
        ['pet', 'code'],
      ],
    },
  ])('passes each text of a $node.kind with what it holds', ({ node, expected }) => {
    expect(kinds([node])).toEqual(expected)
  })
})
