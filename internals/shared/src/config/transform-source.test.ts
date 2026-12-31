import { describe, expect, test } from 'vitest'
import { needsTransform, transformSource } from './transform-source.ts'

describe('needsTransform', () => {
  test.each([
    ['/a/generator.tsx', 'export const a = 1', true],
    ['/a/generator.jsx', 'export const a = 1', true],
    ['/a/kubb.config.ts', 'enum Mode { a }', true],
    ['/a/kubb.config.ts', 'export const a: number = 1', false],
    ['/a/kubb.config.js', 'enum Mode { a }', false],
  ])('%s with `%s` gives %s', (filePath, source, expected) => {
    expect(needsTransform(filePath, source)).toBe(expected)
  })
})

describe('transformSource', () => {
  test('compiles an element with props, a key and one child, and keeps the types', () => {
    const code = transformSource('export const file: unknown = <File name="pet.ts" key={id} isTypeOnly {...rest}>{source}</File>', '/a/generator.tsx')

    expect(code).toMatchInlineSnapshot(`
      "import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "@kubb/renderer-jsx/jsx-runtime";
      export const file: unknown = _jsx(File, { name: "pet.ts", isTypeOnly: true, ...rest, children: source }, id);"
    `)
  })

  test('compiles host tags, member tags, fragments and several children', () => {
    const code = transformSource('const a = <><div data-id="1" /><File.Source>\n  a &amp; b\n  {b}\n</File.Source>{...list}</>', '/a/generator.jsx')

    expect(code).toMatchInlineSnapshot(`
      "import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "@kubb/renderer-jsx/jsx-runtime";
      const a = _jsxs(_Fragment, { children: [_jsx("div", { "data-id": "1" }), _jsxs(File.Source, { children: ["a & b", b] }), ...list] });"
    `)
  })

  test('turns an enum into the object tsc emits, and leaves a declared enum for Node to strip', () => {
    const code = transformSource('enum Mode { split, single = "single" }\ndeclare enum Other { a }\n', '/a/kubb.config.ts')

    expect(code).toMatchInlineSnapshot(`
      "const Mode = { split: 0, "0": "split", single: "single" };
      declare enum Other {
        a
      }"
    `)
  })

  test('throws a SyntaxError that names the file', () => {
    expect(() => transformSource('const a = <div>', '/a/generator.tsx')).toThrow(/^\/a\/generator\.tsx: /)
  })
})
