/** `db`, with `count` selects from the nth on throwing; without a count, every one. */
export function failingFromSelect<T extends object>(db: T, nth: number, count = Infinity): T {
  let selects = 0
  return new Proxy(db, {
    get(target, prop) {
      const value = Reflect.get(target, prop) as unknown
      if (typeof value !== 'function') return value
      if (prop !== 'select') return value.bind(target) as unknown
      return (...args: unknown[]) => {
        selects += 1
        if (selects >= nth && selects < nth + count) throw new Error('read failed')
        return (value as (...a: unknown[]) => unknown).apply(target, args)
      }
    },
  })
}
