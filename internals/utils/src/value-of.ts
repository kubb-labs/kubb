/**
 * Union of the values of an object type, such as `ValueOf<typeof nodeKinds>` for an `as const` table.
 */
export type ValueOf<T> = T[keyof T]
