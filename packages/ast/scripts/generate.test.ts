import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { generate, generatedDir, readSchema } from './generate.ts'

describe('generate', () => {
  test('src/generated matches schema/ast.json', async () => {
    const files = await generate(readSchema())

    expect(readdirSync(generatedDir).sort()).toStrictEqual(Object.keys(files).sort())
    for (const [name, code] of Object.entries(files)) {
      expect(readFileSync(path.join(generatedDir, name), 'utf8'), `src/generated/${name} is stale. Run \`pnpm --filter @kubb/ast generate\`.`).toBe(code)
    }
  })

  test('rejects a reference to an unknown type', async () => {
    const schema = readSchema()
    schema.types.push({ name: 'Broken', fields: [{ name: 'value', type: 'Missing' }] })

    await expect(generate(schema)).rejects.toThrow('type "Broken" refers to unknown type "Missing"')
  })
})
