import { createPrinter as astCreatePrinter, defineMacro as astDefineMacro } from '@kubb/ast'

export const definePrinter: typeof astCreatePrinter = astCreatePrinter
/** @deprecated Use `definePrinter`. Removed in Kubb v6. */
export const createPrinter: typeof astCreatePrinter = astCreatePrinter
export const defineMacro: typeof astDefineMacro = astDefineMacro
