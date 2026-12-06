/** `Omit<T, K>` taken of each member of a union `T` on its own, so a discriminated union keeps its discriminant, as an object rest destructure does. */
export type WithoutKeys<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** A shallow copy of `record` without `keys`. The caller's object is not changed. PURE. */
export function withoutKeys<T extends object, K extends keyof T>(record: T, ...keys: K[]): WithoutKeys<T, K> {
  const copy: Partial<T> = { ...record };
  for (const key of keys) delete copy[key];
  return copy as WithoutKeys<T, K>;
}
