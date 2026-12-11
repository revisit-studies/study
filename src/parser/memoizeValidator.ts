/** Builds a value on first use and returns the same one afterwards. */
export function memoizeValidator<T>(create: () => T): () => T {
  let value: T | undefined;
  let created = false;
  return () => {
    if (!created) {
      value = create();
      created = true;
    }
    return value as T;
  };
}
